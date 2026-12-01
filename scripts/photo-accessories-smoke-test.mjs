import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve('public');
const manifestPath = path.join(root, 'models/face-attribnet-manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const modelPath = path.resolve(root, manifest.model.url.replace(/^\//, ''));
const runtimeDir = path.join(root, 'models/onnxruntime');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

assert.equal(manifest.license.identifier, 'BSD-3-Clause');
assert.equal(manifest.runtime.license.identifier, 'MIT');
assert.equal(manifest.runtime.license.notice, '/model-notices/onnxruntime-web-MIT.txt');
const runtimeNotice = await readFile(path.join(root, manifest.runtime.license.notice.replace(/^\\//, '')), 'utf8');
assert.match(runtimeNotice, /MIT License/);
assert.match(runtimeNotice, /Copyright \\(c\\) Microsoft Corporation/);
assert.match(manifest.runtime.license.thirdPartyNotices, /onnxruntime\\/blob\\/v1\\.31\\.1\\/ThirdPartyNotices\\.txt/);
assert.deepEqual(manifest.input.shape, [1, 3, 128, 128]);
assert.deepEqual(manifest.output.independentAttributes,
  ['left_eye_open', 'right_eye_open', 'eyeglasses', 'mask', 'sunglasses']);

const modelBytes = await readFile(modelPath);
assert.equal(modelBytes.length, manifest.model.bytes);
assert.equal(sha256(modelBytes), manifest.model.sha256);
assert.ok(modelBytes.length <= 64 * 1024 * 1024, 'FaceAttribNet model must remain within the 64 MiB budget');

const runtimeFiles = ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];
for (const file of runtimeFiles) {
  const bytes = await readFile(path.join(runtimeDir, file));
  assert.ok(bytes.length > 0, file + ' must exist');
  assert.equal(sha256(bytes), manifest.runtime.files[file], file + ' SHA-256 must match the pinned runtime manifest');
}

const runtimeEntry = pathToFileURL(path.join(runtimeDir, 'ort.wasm.min.mjs')).href;
const runtimeWasm = pathToFileURL(path.join(runtimeDir, 'ort-wasm-simd-threaded.wasm')).href;
const runtimeGlue = pathToFileURL(path.join(runtimeDir, 'ort-wasm-simd-threaded.mjs')).href;
const ort = await import(runtimeEntry);
assert.ok(ort.InferenceSession && ort.Tensor && ort.env?.wasm);
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { wasm: runtimeWasm, mjs: runtimeGlue };

const startedAt = performance.now();
const session = await ort.InferenceSession.create(new Uint8Array(modelBytes), {
  executionProviders: ['wasm'],
  graphOptimizationLevel: 'all',
  executionMode: 'sequential',
  intraOpNumThreads: 1,
  interOpNumThreads: 1,
});
try {
  assert.equal(session.inputNames.length, 1);
  assert.equal(session.outputNames.length, 1);
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  const inputMetadata = session.inputMetadata?.[inputName] || session.inputMetadata?.[0] || null;
  const outputMetadata = session.outputMetadata?.[outputName] || session.outputMetadata?.[0] || null;
  assert.equal(inputMetadata?.type, 'float32');
  assert.ok(inputMetadata?.shape?.[0] === 1 || inputMetadata?.shape?.[0] === 'batch_size',
  'FaceAttribNet export must allow the documented dynamic batch dimension');
assert.deepEqual(inputMetadata?.shape?.slice(1), [3, 128, 128]);
  assert.equal(outputMetadata?.type, 'float32');
  assert.ok(outputMetadata?.shape?.[0] === 1 || outputMetadata?.shape?.[0] === 'batch_size',
  'FaceAttribNet output must allow a dynamic batch dimension');
assert.equal(outputMetadata?.shape?.[1], 5);

  const tensor = new ort.Tensor('float32', new Float32Array(3 * 128 * 128).fill(0.5), [1, 3, 128, 128]);
  const outputs = await session.run({ [inputName]: tensor });
  const output = outputs[outputName];
  const scores = output?.data ? Array.from(output.data, Number) : [];
  assert.equal(output?.type, 'float32');
  assert.deepEqual(output?.dims, [1, 5]);
  assert.equal(scores.length, 5);
  assert.ok(scores.every(value => Number.isFinite(value) && value >= 0 && value <= 1),
    'five independent model outputs must be finite scores in [0, 1]');

  console.log('FaceAttribNet float32 ONNX/WASM CPU inference passed.');
  console.log('model_bytes=' + modelBytes.length);
  console.log('model_sha256=' + manifest.model.sha256);
  console.log('input_metadata=' + JSON.stringify(inputMetadata));
  console.log('output_metadata=' + JSON.stringify(outputMetadata));
  console.log('scores=' + JSON.stringify(scores.map(value => Number(value.toFixed(5)))));
  console.log('session_and_inference_ms=' + Number((performance.now() - startedAt).toFixed(1)));
} finally {
  if (typeof session.release === 'function') await session.release();
}
