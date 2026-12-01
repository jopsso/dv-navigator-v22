import * as ort from '/models/onnxruntime/ort.wasm.min.mjs';

const MANIFEST_URL = '/models/face-attrib-net-manifest.json';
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
      const manifestResponse = await fetch(MANIFEST_URL, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      if (!manifestResponse.ok) throw new Error('Accessory model manifest returned HTTP ' + manifestResponse.status + '.');
      const manifest = await manifestResponse.json();
      if (!manifest?.model?.url || !/^[a-f0-9]{64}$/.test(manifest.model.sha256)
        || !Array.isArray(manifest.externalData)) throw new Error('Accessory model manifest is invalid.');

      const response = await fetch(manifest.model.url, {
        credentials: 'same-origin',
        cache: 'force-cache',
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error('Local accessory model returned HTTP ' + response.status + '.');
      const modelBytes = new Uint8Array(await response.arrayBuffer());
      if (modelBytes.byteLength !== manifest.model.bytes) throw new Error('Local accessory model size does not match the verified build manifest.');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', modelBytes));
      if (toHex(digest) !== manifest.model.sha256) throw new Error('Local accessory model SHA-256 mismatch.');
      const externalData = [];
      for (const asset of manifest.externalData) {
        if (!asset?.url || !asset?.path || !/^[a-f0-9]{64}$/.test(asset.sha256)) {
          throw new Error('Accessory external-data manifest entry is invalid.');
        }
        const externalResponse = await fetch(asset.url, {
          credentials: 'same-origin',
          cache: 'force-cache',
          signal: AbortSignal.timeout(30_000),
        });
        if (!externalResponse.ok) throw new Error('Accessory external weights returned HTTP ' + externalResponse.status + '.');
        const data = new Uint8Array(await externalResponse.arrayBuffer());
        if (data.byteLength !== asset.bytes) throw new Error('Accessory external-data size mismatch.');
        const externalDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
        if (toHex(externalDigest) !== asset.sha256) throw new Error('Accessory external-data SHA-256 mismatch.');
        externalData.push({ path: asset.path, data });
      }
      return ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        externalData,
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
    if (!(tensorData instanceof Uint8Array) || tensorData.length !== 3 * 128 * 128) {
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
      [inputName]: new ort.Tensor('uint8', tensorData, tensorShape),
    };
    const outputs = await session.run(feeds);
    const output = outputs[outputName];
    const rawValues = output && output.data ? Array.from(output.data, Number) : [];
    const modelInfo = manifest.archive?.metadata?.model_files?.find(item => item.outputs?.some(spec => spec.name === outputName));
    const outputSpec = modelInfo?.outputs?.find(item => item.name === outputName);
    const quantizationScale = Number(outputSpec?.quantization_parameters?.scale);
    const zeroPoint = Number(outputSpec?.quantization_parameters?.zero_point ?? 0);
    if (output?.type !== 'uint8' || rawValues.length !== 5
      || !Number.isFinite(quantizationScale) || quantizationScale <= 0
      || !rawValues.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) {
      throw new Error('Accessory model returned an unexpected quantized five-attribute output.');
    }
    const values = rawValues.map(value => (value - zeroPoint) * quantizationScale);
    if (!values.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
      throw new Error('Accessory model output dequantization is outside the probability range.');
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
