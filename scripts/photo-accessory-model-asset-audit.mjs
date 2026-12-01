import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const MODEL_ZIP_URL = 'https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/face_attrib_net/releases/v0.67.0/face_attrib_net-onnx-w8a8.zip';
const MODEL_OUTPUT = path.resolve('public/models/face_attrib_net_w8a8.onnx');
const MODEL_MANIFEST_OUTPUT = path.resolve('public/models/face-attrib-net-manifest.json');
const EXTERNAL_DATA_ROOT = path.resolve('public/models/face-attrib-net-external');
const MODEL_ARCHIVE_SHA256 = 'd260a841e31008e46a0d0c33353ae15ab0bf16030ea4b01a902ee7d536c56860';
const MODEL_SHA256 = '438a3692c4cb1a5756053bc5d6991f56a7038a081d780b853faf8b069fa1392f';
const EXTERNAL_DATA_SHA256 = '6c1bdb0339a3533b329de28c719b9e50cfa92724727312d36a3a441ce6014830';
const MAX_ZIP_BYTES = 64 * 1024 * 1024;
const MAX_MODEL_BYTES = 32 * 1024 * 1024;
const MAX_ARCHIVE_EXPANDED_BYTES = 64 * 1024 * 1024;
const ORT_VERSION = '1.31.1';
const ORT_BASE_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@' + ORT_VERSION + '/dist/';
const ORT_OUTPUT_DIR = path.resolve('public/models/onnxruntime');
const ORT_ASSETS = [
  { file: 'ort.wasm.min.mjs', sha256: 'c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234', maxBytes: 8 * 1024 * 1024 },
  { file: 'ort-wasm-simd-threaded.mjs', sha256: '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3', maxBytes: 8 * 1024 * 1024 },
  { file: 'ort-wasm-simd-threaded.wasm', sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d', maxBytes: 64 * 1024 * 1024 },
];

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  return value >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes) crc = crcTable[(crc ^ value) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function safeArchivePath(name) {
  if (!name || name.includes('\\') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) {
    throw new Error('Unsafe absolute or platform-specific path in model archive.');
  }
  const segments = name.split('/');
  if (segments.some(segment => segment === '..' || segment === '.')) {
    throw new Error('Model archive contains a path traversal entry.');
  }
  return segments.filter(Boolean).join('/');
}

function findEndOfCentralDirectory(zip) {
  const minimum = Math.max(0, zip.length - 22 - 0xffff);
  for (let offset = zip.length - 22; offset >= minimum; offset -= 1) {
    if (zip.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error('Model archive has no valid ZIP central directory.');
}

function extractModelArchive(zip) {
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

  const archiveEntries = [];
  const extractedFiles = [];
  let expandedBytes = 0;
  let cursor = centralOffset;
  for (let index = 0; index < entries; index += 1) {
    if (cursor + 46 > zip.length || zip.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Model archive central directory is malformed.');
    }

    const madeBy = zip.readUInt16LE(cursor + 4);
    const flags = zip.readUInt16LE(cursor + 8);
    const method = zip.readUInt16LE(cursor + 10);
    const expectedCrc = zip.readUInt32LE(cursor + 16);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const uncompressedSize = zip.readUInt32LE(cursor + 24);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const externalAttributes = zip.readUInt32LE(cursor + 38);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    const rawName = zip.toString('utf8', nameStart, nameStart + nameLength);
    cursor = nameStart + nameLength + extraLength + commentLength;

    const isDirectory = rawName.endsWith('/');
    const name = safeArchivePath(isDirectory ? rawName.slice(0, -1) : rawName);
    if (!name) continue;
    const unixMode = (madeBy >>> 8) === 3 ? (externalAttributes >>> 16) : 0;
    if ((unixMode & 0xf000) === 0xa000) throw new Error('Model archive contains a symbolic link.');
    archiveEntries.push({ name, compressedSize, uncompressedSize, method, crc32: expectedCrc });

    if (isDirectory) continue;
    if ((flags & 1) !== 0) throw new Error('Encrypted files in the model archive are not supported.');
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error('ZIP64 entries are not supported in the model archive.');
    }
    expandedBytes += uncompressedSize;
    if (expandedBytes > MAX_ARCHIVE_EXPANDED_BYTES) {
      throw new Error('Expanded model archive exceeds the 64 MiB limit.');
    }
    if (localOffset + 30 > zip.length || zip.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error('Model archive local file header is malformed.');
    }
    const localNameLength = zip.readUInt16LE(localOffset + 26);
    const localExtraLength = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zip.length) throw new Error('Model archive entry is truncated.');

    const compressed = zip.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed, { maxOutputLength: MAX_ARCHIVE_EXPANDED_BYTES });
    else throw new Error('Unsupported ZIP compression method ' + method + ' for ' + name + '.');
    if (data.length !== uncompressedSize) throw new Error('Expanded size mismatch for ' + name + '.');
    if (crc32(data) !== expectedCrc) throw new Error('CRC-32 mismatch for ' + name + '.');
    extractedFiles.push({ name, data });
  }

  const onnxCandidates = extractedFiles.filter(file => file.name.toLowerCase().endsWith('.onnx'));
  const modelFile = onnxCandidates.find(file => /face_attrib_net[^/]*\.onnx$/i.test(file.name))
    || (onnxCandidates.length === 1 ? onnxCandidates[0] : null);
  if (!modelFile) throw new Error('Expected one FaceAttribNet ONNX graph; found ' + onnxCandidates.length + '.');
  if (modelFile.data.length > MAX_MODEL_BYTES) throw new Error('ONNX graph exceeds the 32 MiB limit.');

  const companionFiles = extractedFiles.filter(file => file !== modelFile
    && !/\.(?:json|txt|md|pdf|yaml|yml|csv|xml)$/i.test(file.name));
  const companionNames = new Set();
  for (const file of companionFiles) {
    const base = path.posix.basename(file.name);
    if (companionNames.has(base)) throw new Error('Model archive has duplicate external-data basenames: ' + base);
    companionNames.add(base);
  }

  const metadataFile = extractedFiles.find(file => path.posix.basename(file.name) === 'metadata.json');
  let releaseMetadata = null;
  if (metadataFile) {
    try { releaseMetadata = JSON.parse(metadataFile.data.toString('utf8')); }
    catch { throw new Error('Qualcomm archive metadata.json is not valid JSON.'); }
  }
  return { modelFile, companionFiles, archiveEntries, releaseMetadata };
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
  if (digest !== expectedSha256) throw new Error(label + ' SHA-256 mismatch; refusing to publish the asset.');
  await writeFile(filePath, bytes);
  return { bytes: bytes.length, sha256: digest, cached: false };
}

async function prepareAssets() {
  if (process.env.PHOTO_ACCESSORY_MODEL_REQUIRED !== 'true'
    && process.env.NEXT_PUBLIC_DV_PHOTO_ACCESSORY_MODEL_ENABLED !== 'true') {
    console.log('PHOTO accessory model assets skipped: feature flag is disabled.');
    return;
  }

  const { bytes: archive, finalUrl } = await fetchBuffer(MODEL_ZIP_URL, MAX_ZIP_BYTES, 'FaceAttribNet W8A8 archive');
  const archiveHash = sha256(archive);
  if (archiveHash !== MODEL_ARCHIVE_SHA256) throw new Error('Qualcomm model archive SHA-256 mismatch; refusing to publish.');
  const modelArchive = extractModelArchive(archive);
  const graphHash = sha256(modelArchive.modelFile.data);
  if (graphHash !== MODEL_SHA256) throw new Error('FaceAttribNet ONNX graph SHA-256 mismatch; refusing to publish.');

  await mkdir(path.dirname(MODEL_OUTPUT), { recursive: true });
  await writeFile(MODEL_OUTPUT, modelArchive.modelFile.data);

  const externalData = [];
  for (const file of modelArchive.companionFiles) {
    const name = safeArchivePath(file.name);
    const outputPath = path.join(EXTERNAL_DATA_ROOT, name);
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, file.data);
    const externalHash = sha256(file.data);
    if (path.posix.basename(name) === 'face_attrib_net.data' && externalHash !== EXTERNAL_DATA_SHA256) {
      throw new Error('Qualcomm external tensor SHA-256 mismatch; refusing to publish.');
    }
    externalData.push({
      path: path.posix.basename(name),
      archivePath: name,
      url: '/models/face-attrib-net-external/' + name.split('/').map(encodeURIComponent).join('/'),
      bytes: file.data.length,
      sha256: externalHash,
    });
  }

  const manifest = {
    model: {
      url: '/models/face_attrib_net_w8a8.onnx',
      bytes: modelArchive.modelFile.data.length,
      sha256: graphHash,
      archivePath: modelArchive.modelFile.name,
    },
    archive: {
      url: finalUrl,
      bytes: archive.length,
      sha256: archiveHash,
      entries: modelArchive.archiveEntries,
      metadata: modelArchive.releaseMetadata,
    },
    externalData,
    runtime: { version: ORT_VERSION, sha256: Object.fromEntries(ORT_ASSETS.map(asset => [asset.file, asset.sha256])) },
  };
  await writeFile(MODEL_MANIFEST_OUTPUT, JSON.stringify(manifest, null, 2) + '\n');

  console.log('PHOTO_ACCESSORY_MODEL_ARCHIVE');
  console.log('archive_bytes=' + archive.length);
  console.log('archive_sha256=' + manifest.archive.sha256);
  console.log('model_graph=' + modelArchive.modelFile.name);
  console.log('model_graph_bytes=' + modelArchive.modelFile.data.length);
  console.log('model_graph_sha256=' + graphHash);
  console.log('archive_entries=' + JSON.stringify(modelArchive.archiveEntries));
  console.log('external_data=' + JSON.stringify(externalData.map(({ path: itemPath, archivePath, bytes, sha256: digest }) => ({ path: itemPath, archivePath, bytes, sha256: digest }))));
  console.log('release_metadata=' + JSON.stringify(modelArchive.releaseMetadata));

  for (const asset of ORT_ASSETS) {
    const result = await writeVerifiedAsset({
      url: ORT_BASE_URL + asset.file,
      filePath: path.join(ORT_OUTPUT_DIR, asset.file),
      expectedSha256: asset.sha256,
      maxBytes: asset.maxBytes,
      label: 'ONNX Runtime Web ' + ORT_VERSION + ' ' + asset.file,
    });
    if (result.cached) console.log('Verified cached ' + asset.file + ' sha256=' + result.sha256);
  }
}

prepareAssets().catch(async error => {
  await rm(MODEL_OUTPUT, { force: true }).catch(() => {});
  await rm(MODEL_MANIFEST_OUTPUT, { force: true }).catch(() => {});
  await rm(EXTERNAL_DATA_ROOT, { recursive: true, force: true }).catch(() => {});
  await rm(ORT_OUTPUT_DIR, { recursive: true, force: true }).catch(() => {});
  if (process.env.PHOTO_ACCESSORY_MODEL_REQUIRED === 'true') {
    console.error(error instanceof Error ? error.message : 'Photo accessory assets preparation failed.');
    process.exitCode = 1;
  } else {
    console.warn('Photo accessory assets unavailable; accessory analysis will remain manual-only.');
    console.warn(error instanceof Error ? error.message : 'Unknown photo accessory asset error.');
  }
});
