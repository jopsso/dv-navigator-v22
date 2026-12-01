import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const MODEL_ZIP_URL = 'https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/face_attrib_net/releases/v0.67.0/face_attrib_net-onnx-w8a8.zip';
const MODEL_OUTPUT = path.resolve('public/models/face_attrib_net_w8a8.onnx');
const MODEL_SHA256 = '438a3692c4cb1a5756053bc5d6991f56a7038a081d780b853faf8b069fa1392f';
const MAX_ZIP_BYTES = 64 * 1024 * 1024;
const MAX_MODEL_BYTES = 32 * 1024 * 1024;
const ORT_VERSION = '1.31.1';
const ORT_BASE_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@' + ORT_VERSION + '/dist/';
const ORT_OUTPUT_DIR = path.resolve('public/models/onnxruntime');
const ORT_ASSETS = [
  { file: 'ort.wasm.min.mjs', sha256: 'PENDING_PIN_AFTER_FIRST_AUDIT', maxBytes: 8 * 1024 * 1024 },
  { file: 'ort-wasm-simd-threaded.mjs', sha256: 'PENDING_PIN_AFTER_FIRST_AUDIT', maxBytes: 8 * 1024 * 1024 },
  { file: 'ort-wasm-simd-threaded.wasm', sha256: 'PENDING_PIN_AFTER_FIRST_AUDIT', maxBytes: 64 * 1024 * 1024 },
];

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function findEndOfCentralDirectory(zip) {
  const minimum = Math.max(0, zip.length - 22 - 0xffff);
  for (let offset = zip.length - 22; offset >= minimum; offset -= 1) {
    if (zip.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error('Model archive has no valid ZIP central directory.');
}

function extractOnnxModel(zip) {
  if (!Buffer.isBuffer(zip) || zip.length < 22 || zip.length > MAX_ZIP_BYTES) {
    throw new Error('Model archive size is outside the permitted limit.');
  }
  const end = findEndOfCentralDirectory(zip);
  const diskNumber = zip.readUInt16LE(end + 4);
  const centralDisk = zip.readUInt16LE(end + 6);
  const entries = zip.readUInt16LE(end + 10);
  const centralSize = zip.readUInt32LE(end + 12);
  const centralOffset = zip.readUInt32LE(end + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || entries === 0xffff
    || centralOffset + centralSize > end) {
    throw new Error('Unsupported multi-disk or ZIP64 model archive.');
  }

  const candidates = [];
  const archiveEntries = [];
  let cursor = centralOffset;
  for (let index = 0; index < entries; index += 1) {
    if (cursor + 46 > zip.length || zip.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Model archive central directory is malformed.');
    }
    const flags = zip.readUInt16LE(cursor + 8);
    const method = zip.readUInt16LE(cursor + 10);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const uncompressedSize = zip.readUInt32LE(cursor + 24);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    const name = zip.toString('utf8', nameStart, nameStart + nameLength);
    archiveEntries.push({ name, compressedSize, uncompressedSize, method });
    cursor = nameStart + nameLength + extraLength + commentLength;

    if (!name.toLowerCase().endsWith('.onnx')) continue;
    if ((flags & 1) !== 0) throw new Error('Encrypted ONNX assets are not supported.');
    if (uncompressedSize <= 0 || uncompressedSize > MAX_MODEL_BYTES) {
      throw new Error('ONNX model size is outside the permitted limit.');
    }
    if (localOffset + 30 > zip.length || zip.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error('ONNX model local ZIP header is malformed.');
    }
    const localNameLength = zip.readUInt16LE(localOffset + 26);
    const localExtraLength = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zip.length) throw new Error('ONNX model data is truncated.');

    const compressed = zip.subarray(dataStart, dataEnd);
    let model;
    if (method === 0) model = Buffer.from(compressed);
    else if (method === 8) model = inflateRawSync(compressed, { maxOutputLength: MAX_MODEL_BYTES });
    else throw new Error('Unsupported ONNX ZIP compression method: ' + method);
    if (model.length !== uncompressedSize) throw new Error('ONNX model size does not match ZIP metadata.');
    candidates.push({ name, model });
  }

  const exact = candidates.find(item => /face_attrib_net[^/]*\.onnx$/i.test(item.name));
  if (exact) return exact;
  if (candidates.length === 1) return candidates[0];
  throw new Error('Expected one FaceAttribNet ONNX file in the model archive; found ' + candidates.length + '.');
}

async function fetchBuffer(url, maxBytes, label) {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(90_000),
    headers: { 'user-agent': 'DV-Navigator-Photo-Model-Asset-Audit/1.0' },
  });
  if (!response.ok) throw new Error(label + ' download failed: HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > maxBytes) throw new Error(label + ' size is outside the permitted limit.');
  return { bytes, finalUrl: response.url };
}

async function writeVerifiedAsset({ url, filePath, expectedSha256, maxBytes, label }) {
  await mkdir(path.dirname(filePath), { recursive: true });
  try {
    const existing = await readFile(filePath);
    const digest = sha256(existing);
    if (digest === expectedSha256) return { bytes: existing.length, sha256: digest, cached: true };
    await rm(filePath, { force: true });
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error;
  }

  const { bytes, finalUrl } = await fetchBuffer(url, maxBytes, label);
  const digest = sha256(bytes);
  console.log('PHOTO_ACCESSORY_ASSET ' + label);
  console.log('url=' + finalUrl);
  console.log('bytes=' + bytes.length);
  console.log('sha256=' + digest);
  console.log('expected_sha256=' + expectedSha256);
  if (digest !== expectedSha256 && expectedSha256 !== 'PENDING_PIN_AFTER_FIRST_AUDIT') {
    throw new Error(label + ' SHA-256 mismatch; refusing to publish the asset.');
  }
  await writeFile(filePath, bytes);
  return { bytes: bytes.length, sha256: digest, cached: false };
}

async function prepareAssets() {
  let archive;
  try {
    const { bytes } = await fetchBuffer(MODEL_ZIP_URL, MAX_ZIP_BYTES, 'FaceAttribNet W8A8 archive');
    archive = bytes;
  } catch (error) {
    const existing = await readFile(MODEL_OUTPUT).catch(() => null);
    if (!existing || sha256(existing) !== MODEL_SHA256) throw error;
  }

  if (archive) {
    const extracted = extractOnnxModel(archive);
    const digest = sha256(extracted.model);
    if (digest !== MODEL_SHA256) throw new Error('FaceAttribNet model SHA-256 mismatch; refusing to publish.');
    await mkdir(path.dirname(MODEL_OUTPUT), { recursive: true });
    await writeFile(MODEL_OUTPUT, extracted.model);
    console.log('FaceAttribNet W8A8 archive bytes=' + archive.length);
    console.log('FaceAttribNet archive entries=' + JSON.stringify(extracted.archiveEntries));
    console.log('FaceAttribNet ONNX graph bytes=' + extracted.model.length + ' sha256=' + digest);
  }

  let runtimeErrors = [];
  for (const asset of ORT_ASSETS) {
    try {
      const result = await writeVerifiedAsset({
        url: ORT_BASE_URL + asset.file,
        filePath: path.join(ORT_OUTPUT_DIR, asset.file),
        expectedSha256: asset.sha256,
        maxBytes: asset.maxBytes,
        label: 'ONNX Runtime Web ' + ORT_VERSION + ' ' + asset.file,
      });
      if (result.cached) console.log('Verified cached ' + asset.file + ' sha256=' + result.sha256);
    } catch (error) {
      runtimeErrors.push(error);
    }
  }
  if (runtimeErrors.length) throw runtimeErrors[0];
}

prepareAssets().catch(async error => {
  await rm(MODEL_OUTPUT, { force: true }).catch(() => {});
  await rm(ORT_OUTPUT_DIR, { recursive: true, force: true }).catch(() => {});
  if (process.env.PHOTO_ACCESSORY_MODEL_REQUIRED === 'true') {
    console.error(error instanceof Error ? error.message : 'Photo accessory assets preparation failed.');
    process.exitCode = 1;
  } else {
    console.warn('Photo accessory assets unavailable; accessory analysis will remain manual-only.');
    console.warn(error instanceof Error ? error.message : 'Unknown photo accessory asset error.');
  }
});
