import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const manifestPath = path.resolve('public/models/face-attrib-net-manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const modelPath = path.resolve('public', manifest.model.url.replace(/^\//, ''));
const runtimeDir = path.resolve('public/models/onnxruntime');
const runtimeEntry = path.join(runtimeDir, 'ort.wasm.min.mjs');
const runtimeWasm = path.join(runtimeDir, 'ort-wasm-simd-threaded.wasm');
const runtimeGlue = path.join(runtimeDir, 'ort-wasm-simd-threaded.mjs');

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

const modelBuffer = await readFile(modelPath);
assert.equal(modelBuffer.length, manifest.model.bytes, 'model graph size must match the generated manifest');
assert.equal(sha256(modelBuffer), manifest.model.sha256, 'model graph SHA-256 must match the generated manifest');
const model = new Uint8Array(modelBuffer);

const externalData = [];
for (const entry of manifest.externalData) {
  const localPath = path.resolve('public', entry.url.replace(/^\//, ''));
  const data = await readFile(localPath);
  assert.equal(data.length, entry.bytes, 'external weight size must match the generated manifest: ' + entry.archivePath);
  assert.equal(sha256(data), entry.sha256, 'external weight SHA-256 must match the generated manifest: ' + entry.archivePath);
  externalData.push({ path: entry.path, data: new Uint8Array(data) });
}
const runtimeFiles = [
  { file: runtimeEntry, name: 'ort.wasm.min.mjs' },
  { file: runtimeGlue, name: 'ort-wasm-simd-threaded.mjs' },
  { file: runtimeWasm, name: 'ort-wasm-simd-threaded.wasm' },
];
for (const item of runtimeFiles) {
  const bytes = await readFile(item.file);
  assert.ok(bytes.length > 0, item.name + ' must exist in the generated static assets');
  assert.equal(sha256(bytes), manifest.runtime.sha256[item.name], item.name + ' must match the pinned SHA-256');
}
assert.match((await readFile(runtimeEntry, 'utf8')).slice(0, 800), /ONNX Runtime Web/i,
  'the ONNX Runtime entry must be a valid JavaScript module');

const ort = await import(pathToFileURL(runtimeEntry).href);
assert.ok(ort.InferenceSession && ort.Tensor && ort.env?.wasm, 'ONNX Runtime Web WASM API must load');
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = {
  wasm: pathToFileURL(runtimeWasm).href,
  mjs: pathToFileURL(runtimeGlue).href,
};

const session = await ort.InferenceSession.create(model, {
  executionProviders: ['wasm'],
  externalData,
  graphOptimizationLevel: 'all',
  executionMode: 'sequential',
  intraOpNumThreads: 1,
  interOpNumThreads: 1,
});
try {
  assert.equal(session.inputNames.length, 1, 'FaceAttribNet must expose one image input');
  assert.ok(session.outputNames.length >= 1, 'FaceAttribNet must expose at least one output');
  const inputName = session.inputNames[0];
  const inputMetadata = session.inputMetadata?.[inputName] || session.inputMetadata?.[0] || null;
  console.log('FaceAttribNet input metadata:', JSON.stringify(inputMetadata));
  const input = new ort.Tensor('uint8', new Uint8Array(3 * 128 * 128).fill(128), [1, 3, 128, 128]);
  const outputs = await session.run({ [inputName]: input });
  const output = outputs[session.outputNames[0]];
  const values = output?.data ? Array.from(output.data, Number) : [];
  assert.equal(values.length, 5, 'the accessory model must return five independent face attributes');
  assert.ok(values.every(Number.isFinite), 'model outputs must be finite numeric values');
  console.log('FaceAttribNet output metadata:', JSON.stringify(session.outputMetadata));
  console.log('FaceAttribNet ONNX/WASM inference produced five outputs:', JSON.stringify(values.map(value => Number(value.toFixed(4)))));
  console.log('External weight assets loaded:', externalData.length);
} finally {
  if (typeof session.release === 'function') await session.release();
}
