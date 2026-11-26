import assert from 'node:assert/strict';
import { evaluatePhotoMetadata, PHOTO_MAX_BYTES } from '../lib/photo-checker.mjs';

const valid = { jpegSignature: true, sizeBytes: 180_000, width: 600, height: 600, readable: true };
const cases = [
  ['valid DV JPEG passes technical checks', valid, 'pass'],
  ['non-JPEG fails', { ...valid, jpegSignature: false }, 'fail'],
  ['file larger than 240 kB fails', { ...valid, sizeBytes: PHOTO_MAX_BYTES + 1 }, 'fail'],
  ['wrong dimensions fail', { ...valid, width: 1200, height: 1200 }, 'fail'],
  ['non-square dimensions fail', { ...valid, width: 800, height: 600 }, 'fail'],
  ['unreadable file fails', { ...valid, readable: false }, 'fail'],
  ['240 kB boundary passes', { ...valid, sizeBytes: PHOTO_MAX_BYTES }, 'pass'],
  ['zero-byte file fails', { ...valid, sizeBytes: 0 }, 'fail'],
];

for (const [name, input, expected] of cases) {
  const result = evaluatePhotoMetadata(input);
  assert.equal(result.technicalStatus, expected, name);
  console.log(`PASS ${name}`);
}
console.log(`All ${cases.length} photo checker tests passed.`);
