import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const MODEL_ZIP_URL = 'https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/face_attrib_net/releases/v0.67.0/face_attrib_net-onnx-w8a8.zip';
const MODEL_OUTPUT = path.resolve('public/models/face_attrib_net_w8a8.onnx');
const MAX_ZIP_BYTES = 64 * 1024 * 1024;
const MAX_MODEL_BYTES = 32 * 1024 * 1024;
const EXPECTED_MODEL_SHA256 = 'PENDING_PIN_AFTER_FIRST_AUDIT';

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

async function prepareModel() {
  let model;
  try {
    const existing = await readFile(MODEL_OUTPUT);
    const digest = sha256(existing);
    if (EXPECTED_MODEL_SHA256 !== 'PENDING_PIN_AFTER_FIRST_AUDIT' && digest !== EXPECTED_MODEL_SHA256) {
      await rm(MODEL_OUTPUT, { force: true });
      throw new Error('Cached accessory model SHA-256 does not match the pinned manifest.');
    }
    if (EXPECTED_MODEL_SHA256 === 'PENDING_PIN_AFTER_FIRST_AUDIT') {
      console.log('PHOTO_ACCESSORY_MODEL_ASSET existing bytes=' + existing.length + ' sha256=' + digest);
    } else {
      console.log('Verified cached FaceAttribNet W8A8 model. bytes=' + existing.length + ' sha256=' + digest);
    }
    return;
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error;
  }

  const response = await fetch(MODEL_ZIP_URL, {
    redirect: 'follow',
    signal: AbortSignal.timeout(90_000),
    headers: { 'user-agent': 'DV-Navigator-Photo-Model-Asset-Audit/1.0' },
  });
  if (!response.ok) throw new Error('FaceAttribNet W8A8 archive download failed: HTTP ' + response.status);
  const archive = Buffer.from(await response.arrayBuffer());
  if (archive.length > MAX_ZIP_BYTES) throw new Error('FaceAttribNet archive exceeds the 64 MiB download budget.');

  const extracted = extractOnnxModel(archive);
  model = extracted.model;
  const digest = sha256(model);

  if (EXPECTED_MODEL_SHA256 !== 'PENDING_PIN_AFTER_FIRST_AUDIT' && digest !== EXPECTED_MODEL_SHA256) {
    throw new Error('FaceAttribNet W8A8 SHA-256 mismatch. Model will not be published.');
  }

  await mkdir(path.dirname(MODEL_OUTPUT), { recursive: true });
  await writeFile(MODEL_OUTPUT, model);
  console.log('PHOTO_ACCESSORY_MODEL_ASSET');
  console.log('source=' + response.url);
  console.log('archive_bytes=' + archive.length);
  console.log('model_file=' + extracted.name);
  console.log('model_bytes=' + model.length);
  console.log('sha256=' + digest);
  console.log('expected_sha256=' + EXPECTED_MODEL_SHA256);
}

prepareModel().catch(async error => {
  await rm(MODEL_OUTPUT, { force: true }).catch(() => {});
  if (process.env.PHOTO_ACCESSORY_MODEL_REQUIRED === 'true') {
    console.error(error instanceof Error ? error.message : 'FaceAttribNet asset preparation failed.');
    process.exitCode = 1;
  } else {
    console.warn('FaceAttribNet asset unavailable; accessory analysis will remain manual-only.');
    console.warn(error instanceof Error ? error.message : 'Unknown model asset error.');
  }
});
