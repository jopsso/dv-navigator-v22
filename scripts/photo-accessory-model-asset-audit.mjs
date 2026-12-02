import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MODEL_URL = 'https://github.com/yakhyo/face-attribute/releases/download/weights/face_attrib_net.onnx';
const MODEL_PATH = path.resolve('public/models/face_attrib_net_float32.onnx');
const MANIFEST_PATH = path.resolve('public/models/face-attribnet-manifest.json');
const MODEL_SHA256 = '1bf7c6453bec2fb28e0830f3a76dceb9ffd020124f87b28da5355940a7bc6e48';
const MODEL_BYTES = 43_296_036;
const MAX_MODEL_BYTES = 64 * 1024 * 1024;
const ORT_VERSION = '1.31.1';
const ORT_BASE_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@' + ORT_VERSION + '/dist/';
const ORT_DIR = path.resolve('public/models/onnxruntime');
const ORT_ASSETS = [
  { file: 'ort.wasm.min.mjs', sha256: 'c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234', maxBytes: 8 * 1024 * 1024 },
  { file: 'ort-wasm-simd-threaded.mjs', sha256: '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3', maxBytes: 8 * 1024 * 1024 },
  { file: 'ort-wasm-simd-threaded.wasm', sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d', maxBytes: 64 * 1024 * 1024 },
];

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

async function download(url, maxBytes, label) {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(180_000),
    headers: { 'user-agent': 'DV-Navigator-FaceAttribNet-Asset-Audit/1.0' },
  });
  if (!response.ok) throw new Error(label + ' download failed: HTTP ' + response.status);
  const declared = Number(response.headers.get('content-length')) || 0;
  if (declared > maxBytes) throw new Error(label + ' exceeded the permitted size before download.');
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.length || data.length > maxBytes) throw new Error(label + ' size is outside the permitted limit.');
  return { data, finalUrl: response.url };
}

async function materializeModel() {
  await mkdir(path.dirname(MODEL_PATH), { recursive: true });
  let bytes = null;
  try {
    const cached = await readFile(MODEL_PATH);
    const digest = sha256(cached);
    if (cached.length === MODEL_BYTES && digest === MODEL_SHA256) {
      bytes = cached;
      console.log('Using cached FaceAttribNet asset. bytes=' + cached.length + ' sha256=' + digest);
    } else {
      await rm(MODEL_PATH, { force: true });
    }
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error;
  }

  let finalUrl = MODEL_URL;
  if (!bytes) {
    const result = await download(MODEL_URL, MAX_MODEL_BYTES, 'FaceAttribNet BSD-3 ONNX model');
    bytes = result.data;
    finalUrl = result.finalUrl;
    await writeFile(MODEL_PATH, bytes);
  }
  const digest = sha256(bytes);
  if (bytes.length !== MODEL_BYTES || digest !== MODEL_SHA256) {
    await rm(MODEL_PATH, { force: true });
    throw new Error('FaceAttribNet byte length or SHA-256 mismatch; refusing to publish the model.');
  }
  console.log('FACE_ATTRIBNET_ASSET');
  console.log('url=' + finalUrl);
  console.log('bytes=' + bytes.length);
  console.log('sha256=' + digest);
  console.log('expected_sha256=' + MODEL_SHA256);
  if (digest !== MODEL_SHA256) {
    await rm(MODEL_PATH, { force: true });
    throw new Error('FaceAttribNet SHA-256 mismatch; refusing to publish the asset.');
  }
  return { bytes: bytes.length, sha256: digest, url: '/models/face_attrib_net_float32.onnx' };
}

async function materializeRuntime() {
  await mkdir(ORT_DIR, { recursive: true });
  for (const asset of ORT_ASSETS) {
    const filePath = path.join(ORT_DIR, asset.file);
    let existing = null;
    try { existing = await readFile(filePath); } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error;
    }
    if (existing && sha256(existing) === asset.sha256) continue;
    const { data, finalUrl } = await download(ORT_BASE_URL + asset.file, asset.maxBytes, 'ONNX Runtime Web ' + asset.file);
    const digest = sha256(data);
    console.log('ORT_ASSET ' + asset.file + ' bytes=' + data.length + ' sha256=' + digest);
    if (digest !== asset.sha256) throw new Error('ONNX Runtime asset SHA-256 mismatch for ' + asset.file + ' (' + finalUrl + ').');
    await writeFile(filePath, data);
  }
}

async function main() {
  const required = process.env.PHOTO_ACCESSORY_MODEL_REQUIRED === 'true';
  const enabled = process.env.NEXT_PUBLIC_DV_PHOTO_ACCESSORY_MODEL_ENABLED === 'true';
  if (!required && !enabled) {
    await Promise.all([
      rm(MODEL_PATH, { force: true }),
      rm(MANIFEST_PATH, { force: true }),
      rm(ORT_DIR, { recursive: true, force: true }),
    ]);
    console.log('FaceAttribNet assets skipped; stale generated assets removed because the experimental model flag is disabled.');
    return;
  }

  const model = await materializeModel();
  await materializeRuntime();
  const manifest = {
    model,
    license: {
      identifier: 'BSD-3-Clause',
      source: 'https://github.com/yakhyo/face-attribute/blob/main/LICENSE',
      notice: '/model-notices/face-attribute-BSD-3-Clause.txt',
    },
    input: { name: 'input', type: 'float32', shape: [1, 3, 128, 128], layout: 'NCHW', colorSpace: 'RGB', range: [0, 1] },
    output: { type: 'float32', shape: [1, 5], independentAttributes: ['left_eye_open', 'right_eye_open', 'eyeglasses', 'mask', 'sunglasses'] },
    runtime: {
      name: 'ONNX Runtime Web',
      version: ORT_VERSION,
      license: {
        identifier: 'MIT',
        source: 'https://github.com/microsoft/onnxruntime/blob/v1.31.1/js/web/package.json',
        notice: '/model-notices/onnxruntime-web-MIT.txt',
        thirdPartyNotices: 'https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt',
      },
      files: Object.fromEntries(ORT_ASSETS.map(item => [item.file, item.sha256])),
    },
    calibratedForDvPhotos: false,
  };
  await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log('FaceAttribNet manifest written.');
}

main().catch(async error => {
  await rm(MODEL_PATH, { force: true }).catch(() => {});
  await rm(MANIFEST_PATH, { force: true }).catch(() => {});
  await rm(ORT_DIR, { recursive: true, force: true }).catch(() => {});
  console.error(error instanceof Error ? error.message : 'FaceAttribNet asset preparation failed.');
  process.exitCode = 1;
});
