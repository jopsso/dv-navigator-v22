import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const modelPath = path.resolve('public/models/face_attrib_net_w8a8.onnx');
const runtimeDir = path.resolve('public/models/onnxruntime');
const runtimeEntry = path.join(runtimeDir, 'ort.wasm.min.mjs');
const runtimeWasm = path.join(runtimeDir, 'ort-wasm-simd-threaded.wasm');
const runtimeGlue = path.join(runtimeDir, 'ort-wasm-simd-threaded.mjs');

const model = new Uint8Array(await readFile(modelPath));
assert.equal(model.byteLength, 211871, 'pinned FaceAttribNet model must have the expected byte length');
const runtimeBytes = await Promise.all([runtimeEntry, runtimeWasm, runtimeGlue].map(file => readFile(file)));
assert.ok(runtimeBytes.every(item => item.length > 0), 'the self-hosted ONNX Runtime WASM assets must exist');
assert.match(runtimeBytes[0].toString('utf8', 0, 500), /onnxruntime|WASM|wasm/i, 'the runtime entry must be a JavaScript module');

const moduleUrl = pathToFileURL(runtimeEntry).href;
const ort = await import(moduleUrl);
assert.ok(ort.InferenceSession && ort.Tensor && ort.env?.wasm, 'ONNX Runtime Web WASM API must load');
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = {
  wasm: pathToFileURL(runtimeWasm).href,
  mjs: pathToFileURL(runtimeGlue).href,
};

const session = await ort.InferenceSession.create(model, {
  executionProviders: ['wasm'],
  graphOptimizationLevel: 'all',
  executionMode: 'sequential',
  intraOpNumThreads: 1,
  interOpNumThreads: 1,
});
try {
  assert.equal(session.inputNames.length, 1, 'FaceAttribNet must expose one image input');
  assert.ok(session.outputNames.length >= 1, 'FaceAttribNet must expose at least one output');
  const inputName = session.inputNames[0];
  const input = new ort.Tensor('float32', new Float32Array(3 * 128 * 128).fill(0.5), [1, 3, 128, 128]);
  const outputs = await session.run({ [inputName]: input });
  const output = outputs[session.outputNames[0]];
  const values = output?.data ? Array.from(output.data, Number) : [];
  assert.equal(values.length, 5, 'the accessory model must return five independent face attributes');
  assert.ok(values.every(value => Number.isFinite(value) && value >= 0 && value <= 1),
    'model outputs must be finite probabilities in [0, 1]');
  console.log('FaceAttribNet ONNX/WASM inference passed:', JSON.stringify(values.map(value => Number(value.toFixed(4)))));
} finally {
  if (typeof session.release === 'function') await session.release();
}
