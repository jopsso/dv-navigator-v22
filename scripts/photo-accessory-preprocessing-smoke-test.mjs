import assert from 'node:assert/strict';
import { prepareFaceAttribNetTensor } from '../lib/photo-accessory-inference.mjs';

class MockOffscreenCanvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8ClampedArray(width * height * 4);
  }

  getContext() {
    const canvas = this;
    return {
      drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh) {
        if (!source?.pixels || !Number.isInteger(source.width) || !Number.isInteger(source.height)) {
          throw new Error('Mock canvas received an unsupported image source.');
        }
        if (dw !== sw || dh !== sh) throw new Error('This preprocessing fixture expects an unscaled source crop.');
        for (let y = 0; y < dh; y += 1) {
          for (let x = 0; x < dw; x += 1) {
            const sourceOffset = ((Math.floor(sy) + y) * source.width + Math.floor(sx) + x) * 4;
            const targetOffset = ((dy + y) * canvas.width + dx + x) * 4;
            canvas.pixels.set(source.pixels.subarray(sourceOffset, sourceOffset + 4), targetOffset);
          }
        }
      },
      getImageData() {
        return { data: canvas.pixels };
      },
    };
  }
}

const width = 64;
const height = 48;
const rgba = new Uint8ClampedArray(width * height * 4);
for (let i = 0; i < width * height; i += 1) {
  rgba[i * 4] = 255;
  rgba[i * 4 + 1] = 128;
  rgba[i * 4 + 2] = 32;
  rgba[i * 4 + 3] = 255;
}
const image = { width, height, naturalWidth: width, naturalHeight: height, pixels: rgba };
const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
landmarks[10] = { x: 0.5, y: 0.1, z: 0 };
landmarks[152] = { x: 0.5, y: 0.9, z: 0 };
landmarks[234] = { x: 0.25, y: 0.5, z: 0 };
landmarks[454] = { x: 0.75, y: 0.5, z: 0 };

const originalOffscreenCanvas = globalThis.OffscreenCanvas;
globalThis.OffscreenCanvas = MockOffscreenCanvas;
try {
  const tensor = prepareFaceAttribNetTensor(image, landmarks);
  assert.ok(tensor instanceof Float32Array);
  assert.equal(tensor.length, 3 * 128 * 128);
  const plane = 128 * 128;

  // The 32×38 crop is letterboxed to 107×128: ten black columns at left/right.
  assert.equal(tensor[0], 0);
  assert.equal(tensor[9], 0);
  assert.equal(tensor[10], 1);
  assert.equal(tensor[116], 1);
  assert.equal(tensor[117], 0);
  assert.equal(tensor[64 * 128 + 64], 1);
  assert.ok(Math.abs(tensor[plane + 64 * 128 + 64] - 128 / 255) < 1e-6);
  assert.ok(Math.abs(tensor[plane * 2 + 64 * 128 + 64] - 32 / 255) < 1e-6);
  assert.equal(rgba[0], 255, 'preprocessing must not mutate the original photo pixels');

  assert.throws(
    () => prepareFaceAttribNetTensor(image, []),
    /landmarks are unavailable/i,
    'missing face landmarks must fail closed',
  );

  // Typical portrait downscale: a 256×384 face crop becomes 85×128 and
  // is letterboxed with 21 black columns on either side.
  const largeWidth = 512;
  const largeHeight = 512;
  const largePixels = new Uint8ClampedArray(largeWidth * largeHeight * 4);
  for (let y = 0; y < largeHeight; y += 1) {
    for (let x = 0; x < largeWidth; x += 1) {
      const offset = (y * largeWidth + x) * 4;
      largePixels[offset] = Math.round(x * 255 / (largeWidth - 1));
      largePixels[offset + 1] = Math.round(y * 255 / (largeHeight - 1));
      largePixels[offset + 2] = 200;
      largePixels[offset + 3] = 255;
    }
  }
  const largeImage = {
    width: largeWidth,
    height: largeHeight,
    naturalWidth: largeWidth,
    naturalHeight: largeHeight,
    pixels: largePixels,
  };
  const largeLandmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  largeLandmarks[10] = { x: 0.5, y: 0.125, z: 0 };
  largeLandmarks[152] = { x: 0.5, y: 0.875, z: 0 };
  largeLandmarks[234] = { x: 0.25, y: 0.5, z: 0 };
  largeLandmarks[454] = { x: 0.75, y: 0.5, z: 0 };

  const downscaled = prepareFaceAttribNetTensor(largeImage, largeLandmarks);
  const downscaledPlane = 128 * 128;
  const centerOffset = 64 * 128 + 63; // Center of the 85-pixel active width.
  assert.equal(downscaled[0], 0);
  assert.equal(downscaled[20], 0);
  assert.notEqual(downscaled[21], 0);
  assert.equal(downscaled[106], 0);
  assert.ok(Math.abs(downscaled[centerOffset] - 128 / 255) < 0.02,
    'area downscale must preserve the centre red-channel average');
  assert.ok(Math.abs(downscaled[downscaledPlane + centerOffset] - 128 / 255) < 0.02,
    'area downscale must preserve the centre green-channel average');
  assert.ok(Math.abs(downscaled[downscaledPlane * 2 + centerOffset] - 200 / 255) < 1e-6,
    'area downscale must preserve the constant blue channel');
  assert.equal(largePixels[0], 0, 'area downscale must not mutate the source photo');

  console.log('FaceAttribNet browser preprocessing smoke tests passed (NCHW RGB, up/downscale, letterbox, range and immutability).');
} finally {
  if (originalOffscreenCanvas === undefined) delete globalThis.OffscreenCanvas;
  else globalThis.OffscreenCanvas = originalOffscreenCanvas;
}
