export const PHOTO_MAX_BYTES = 240_000;

/**
 * Evaluate only file-level DV entry requirements.
 * Does not assess face position, expression, background, image recency, or acceptance.
 */
export function evaluatePhotoMetadata({ jpegSignature, sizeBytes, width, height, readable }) {
  const checks = [
    {
      id: 'format',
      label: 'Формат JPEG (.jpg)',
      passed: Boolean(jpegSignature),
      detail: jpegSignature ? 'Файл распознан как JPEG.' : 'Нужен настоящий JPEG-файл с расширением .jpg или .jpeg.',
    },
    {
      id: 'size',
      label: 'Размер файла не превышает 240 kB',
      passed: Number.isFinite(sizeBytes) && sizeBytes > 0 && sizeBytes <= PHOTO_MAX_BYTES,
      detail: Number.isFinite(sizeBytes) && sizeBytes > 0 && sizeBytes <= PHOTO_MAX_BYTES
        ? `${(sizeBytes / 1000).toFixed(1)} kB — в пределах ограничения.`
        : `Размер ${(Math.max(0, Number(sizeBytes) || 0) / 1000).toFixed(1)} kB. Допускается не более 240 kB.`,
    },
    {
      id: 'dimensions',
      label: 'Размер изображения ровно 600 × 600 px',
      passed: Boolean(readable) && width === 600 && height === 600,
      detail: !readable
        ? 'Не удалось прочитать изображение. Сохраните файл повторно как JPEG.'
        : width === 600 && height === 600
          ? 'Размер изображения соответствует DV-требованию.'
          : `Обнаружен размер ${width || 'неизвестно'} × ${height || 'неизвестно'} px; для DV-заявки требуется 600 × 600 px.`,
    },
  ];
  const passedCount = checks.filter((item) => item.passed).length;
  return {
    checks,
    passedCount,
    technicalStatus: passedCount === checks.length ? 'pass' : 'fail',
  };
}
