import { createHash } from 'node:crypto';

const MODEL_URL = 'https://github.com/yakhyo/face-attribute/releases/download/weights/face_attrib_net.onnx';
const MAX_MODEL_BYTES = 64 * 1024 * 1024;

async function main() {
  const response = await fetch(MODEL_URL, {
    redirect: 'follow',
    signal: AbortSignal.timeout(90_000),
    headers: { 'user-agent': 'DV-Navigator-Photo-Model-Asset-Audit/1.0' },
  });

  if (!response.ok) {
    throw new Error('Accessory model download failed: HTTP ' + response.status);
  }
  if (!response.body) throw new Error('Accessory model download returned no response stream.');

  const contentLength = Number(response.headers.get('content-length')) || null;
  if (contentLength && contentLength > MAX_MODEL_BYTES) {
    throw new Error('Accessory model exceeds the 64 MiB download budget.');
  }

  const hash = createHash('sha256');
  let byteCount = 0;
  const reader = response.body.getReader();

  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      byteCount += chunk.value.byteLength;
      if (byteCount > MAX_MODEL_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error('Accessory model exceeds the 64 MiB download budget.');
      }
      hash.update(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }

  if (byteCount < 1024 * 1024) {
    throw new Error('Accessory model is unexpectedly small; refusing to pin an HTML/error response.');
  }

  console.log('PHOTO_ACCESSORY_MODEL_ASSET');
  console.log('url=' + response.url);
  console.log('bytes=' + byteCount);
  console.log('sha256=' + hash.digest('hex'));
  console.log('license=BSD-3-Clause (repository/model attribution must be retained)');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Accessory model asset audit failed.');
  process.exitCode = 1;
});
