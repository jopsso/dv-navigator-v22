import * as ort from '/models/onnxruntime/ort.wasm.min.mjs';

const MODEL_URL = '/models/face_attrib_net_w8a8.onnx';
const MODEL_SHA256 = '438a3692c4cb1a5756053bc5d6991f56a7038a081d780b853faf8b069fa1392f';
const MODEL_ATTRIBUTES = ['left_eye_open', 'right_eye_open', 'eyeglasses', 'mask', 'sunglasses'];
let sessionPromise = null;

function toHex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

async function getSession() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = {
        wasm: '/models/onnxruntime/ort-wasm-simd-threaded.wasm',
        mjs: '/models/onnxruntime/ort-wasm-simd-threaded.mjs',
      };
      const response = await fetch(MODEL_URL, {
        credentials: 'same-origin',
        cache: 'force-cache',
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error('Local accessory model returned HTTP ' + response.status + '.');
      const modelBytes = new Uint8Array(await response.arrayBuffer());
      if (modelBytes.byteLength !== 211871) throw new Error('Local accessory model size does not match the pinned manifest.');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', modelBytes));
      if (toHex(digest) !== MODEL_SHA256) throw new Error('Local accessory model SHA-256 mismatch.');
      return ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
        executionMode: 'sequential',
        intraOpNumThreads: 1,
        interOpNumThreads: 1,
      });
    })().catch(error => {
      sessionPromise = null;
      throw error;
    });
  }
  return sessionPromise;
}

self.addEventListener('message', async event => {
  const message = event.data || {};
  if (message.type !== 'analyze' || !Number.isSafeInteger(message.requestId)) return;
  const { requestId, tensorData, tensorShape } = message;
  try {
    if (!(tensorData instanceof Float32Array) || tensorData.length !== 3 * 128 * 128) {
      throw new Error('Accessory model input tensor has an invalid shape.');
    }
    if (!Array.isArray(tensorShape) || tensorShape.join(',') !== '1,3,128,128') {
      throw new Error('Accessory model input dimensions do not match NCHW 128x128.');
    }

    const session = await getSession();
    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    if (!inputName || !outputName) throw new Error('Accessory model has no input or output tensor.');

    const feeds = {
      [inputName]: new ort.Tensor('float32', tensorData, tensorShape),
    };
    const outputs = await session.run(feeds);
    const output = outputs[outputName];
    const values = output && output.data ? Array.from(output.data, Number) : [];
    if (values.length !== 5 || !values.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
      throw new Error('Accessory model returned an unexpected five-attribute probability vector.');
    }

    const attributes = Object.fromEntries(MODEL_ATTRIBUTES.map((name, index) => [name, values[index]]));
    self.postMessage({ type: 'result', requestId, available: true, source: 'local-face-attrib-net-w8a8', attributes });
  } catch (error) {
    self.postMessage({
      type: 'result',
      requestId,
      available: false,
      reason: error && typeof error.message === 'string' ? error.message.slice(0, 240) : 'accessory-model-unavailable',
    });
  }
});
