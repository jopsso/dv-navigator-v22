import { PHOTO_MAX_BYTES, PHOTO_MIN_BYTES } from './photo-requirements.mjs';

const QUALITY_SEARCH_ITERATIONS = 16;

function encodeJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(blob => {
        if (!blob) {
          reject(new Error('Браузер не смог создать JPEG. Попробуйте другой браузер или исходное фото.'));
          return;
        }
        resolve(blob);
      }, 'image/jpeg', quality);
    } catch (error) {
      reject(error instanceof Error ? error : new Error('Не удалось создать JPEG.'));
    }
  });
}

/**
 * Produce a 600 × 600 JPEG that satisfies both constraints:
 * - 24-bit RGB compression ratio <= 20:1 (at least 54,000 bytes)
 * - total JPEG size <= 240,000 bytes
 *
 * The quality search is monotonic and bounded. It never pads a JPEG with
 * arbitrary bytes or relaxes the technical validator to force a pass.
 */
export async function createDvJpegBlob(canvas) {
  if (!canvas || typeof canvas.toBlob !== 'function') {
    throw new Error('Браузер не поддерживает подготовку JPEG.');
  }

  const maxQualityBlob = await encodeJpeg(canvas, 1);
  if (maxQualityBlob.size < PHOTO_MIN_BYTES) {
    const ratio = (600 * 600 * 3) / Math.max(1, maxQualityBlob.size);
    throw new Error(
      'При максимальном качестве браузер создал JPEG размером '
      + (maxQualityBlob.size / 1000).toFixed(1)
      + ' kB. Для коэффициента сжатия не выше 20:1 при 600 × 600 px требуется не менее '
      + (PHOTO_MIN_BYTES / 1000).toFixed(1)
      + ' kB (текущий расчётный коэффициент '
      + ratio.toFixed(1)
      + ':1). Браузер не может повысить качество выше максимального. Попробуйте другой исходный кадр или браузер.'
    );
  }

  if (maxQualityBlob.size <= PHOTO_MAX_BYTES) {
    return { blob: maxQualityBlob, quality: 1, attempts: 1 };
  }

  let lowerQuality = 0;
  let upperQuality = 1;
  let bestBlob = null;
  let bestQuality = null;
  let attempts = 1;

  for (let index = 0; index < QUALITY_SEARCH_ITERATIONS; index += 1) {
    const quality = (lowerQuality + upperQuality) / 2;
    const candidate = await encodeJpeg(canvas, quality);
    attempts += 1;

    if (candidate.size > PHOTO_MAX_BYTES) {
      upperQuality = quality;
      continue;
    }

    if (candidate.size < PHOTO_MIN_BYTES) {
      lowerQuality = quality;
      continue;
    }

    // Keep the highest quality found while staying under the size ceiling.
    bestBlob = candidate;
    bestQuality = quality;
    lowerQuality = quality;
  }

  if (bestBlob) {
    return { blob: bestBlob, quality: bestQuality, attempts };
  }

  throw new Error(
    'Не удалось подобрать JPEG, который одновременно укладывается в '
    + (PHOTO_MIN_BYTES / 1000).toFixed(1)
    + '–'
    + (PHOTO_MAX_BYTES / 1000).toFixed(0)
    + ' kB и проходит проверку сжатия 20:1. Попробуйте другое исходное фото или браузер.'
  );
}
