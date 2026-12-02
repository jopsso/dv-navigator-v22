import * as ort from '/models/onnxruntime/ort.wasm.min.mjs';

const MODEL_MANIFEST_URL = '/models/face-attribnet-manifest.json';
const ATTRIBUTE_NAMES = ['left_eye_open', 'right_eye_open', 'eyeglasses', 'mask', 'sunglasses'];
let sessionPromise = null;
let modelLoadMs = null;

function toHex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

async function getSession() {
  if (!sessionPromise) {
    const loadStartedAt = performance.now();
    sessionPromise = (async () => {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = {
        wasm: '/models/onnxruntime/ort-wasm-simd-threaded.wasm',
        mjs: '/models/onnxruntime/ort-wasm-simd-threaded.mjs',
      };

      const manifestResponse = await fetch(MODEL_MANIFEST_URL, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      if (!manifestResponse.ok) throw new Error('Accessory model manifest returned HTTP ' + manifestResponse.status + '.');
      const manifest = await manifestResponse.json();
      if (manifest?.license?.identifier !== 'BSD-3-Clause'
        || manifest?.input?.type !== 'float32'
        || manifest?.input?.shape?.join(',') !== '1,3,128,128'
        || manifest?.output?.independentAttributes?.join(',') !== ATTRIBUTE_NAMES.join(',')
        || !manifest?.model?.url
        || !/^[a-f0-9]{64}$/.test(manifest.model.sha256)) {
        throw new Error('FaceAttribNet manifest is invalid or does not match the pinned model contract.');
      }

      const response = await fetch(manifest.model.url, {
        credentials: 'same-origin',
        cache: 'force-cache',
        signal: AbortSignal.timeout(90_000),
      });
      if (!response.ok) throw new Error('FaceAttribNet model returned HTTP ' + response.status + '.');
      const modelBytes = new Uint8Array(await response.arrayBuffer());
      if (modelBytes.byteLength !== manifest.model.bytes || modelBytes.byteLength > 64 * 1024 * 1024) {
        throw new Error('FaceAttribNet model size does not match its generated manifest.');
      }
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', modelBytes));
      if (toHex(digest) !== manifest.model.sha256) throw new Error('FaceAttribNet model SHA-256 mismatch.');

      const session = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
        executionMode: 'sequential',
        intraOpNumThreads: 1,
        interOpNumThreads: 1,
      });
      modelLoadMs = Number((performance.now() - loadStartedAt).toFixed(1));
      return session;
    })().catch(error => {
      sessionPromise = null;
      modelLoadMs = null;
      throw error;
    });
  }
  return sessionPromise;
}

self.addEventListener('message', async event => {
  const message = event.data || {};
  if (message.type !== 'analyze' || !Number.isSafeInteger(message.requestId)) return;

  const { requestId, tensorData, tensorShape } = message;
  const startedAt = performance.now();
  try {
    if (!(tensorData instanceof Float32Array) || tensorData.length !== 3 * 128 * 128) {
      throw new Error('FaceAttribNet input tensor must be Float32Array with 3×128×128 values.');
    }
    if (!Array.isArray(tensorShape) || tensorShape.join(',') !== '1,3,128,128') {
      throw new Error('FaceAttribNet input dimensions must be NCHW 1×3×128×128.');
    }
    for (const value of tensorData) {
      if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw new Error('FaceAttribNet RGB input values must be finite and in [0, 1].');
      }
    }

    const session = await getSession();
    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    if (!inputName || !outputName) throw new Error('FaceAttribNet model has no input or output tensor.');

    const inferenceStartedAt = performance.now();
    const outputs = await session.run({
      [inputName]: new ort.Tensor('float32', tensorData, tensorShape),
    });
    const inferenceMs = Number((performance.now() - inferenceStartedAt).toFixed(1));
    const output = outputs[outputName];
    const values = output?.data ? Array.from(output.data, Number) : [];
    if (output?.type !== 'float32' || values.length !== 5
      || !values.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
      throw new Error('FaceAttribNet must return five finite independent probabilities in [0, 1].');
    }

    const attributes = Object.fromEntries(ATTRIBUTE_NAMES.map((name, index) => [name, values[index]]));
    self.postMessage({
      type: 'result',
      requestId,
      available: true,
      source: 'face-attribnet-bsd3-onnx-wasm',
      attributes,
      modelLoadMs,
      inferenceMs,
      requestMs: Number((performance.now() - startedAt).toFixed(1)),
      calibrated: false,
    });
  } catch (error) {
    self.postMessage({
      type: 'result',
      requestId,
      available: false,
      calibrated: false,
      reason: error && typeof error.message === 'string' ? error.message.slice(0, 240) : 'accessory-model-unavailable',
    });
  }
});
