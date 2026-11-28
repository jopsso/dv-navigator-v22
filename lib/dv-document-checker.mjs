export const DV_DOCUMENT_MAX_BYTES = 12 * 1024 * 1024;

const FORMATS = Object.freeze({
  '.pdf': { mime: 'application/pdf', label: 'PDF', magic: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  '.jpg': { mime: 'image/jpeg', label: 'JPEG', magic: [0xff, 0xd8, 0xff] },
  '.jpeg': { mime: 'image/jpeg', label: 'JPEG', magic: [0xff, 0xd8, 0xff] },
  '.png': { mime: 'image/png', label: 'PNG', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
});

function getExtension(name) {
  const match = String(name || '').toLowerCase().match(/\.[a-z0-9]+$/);
  return match?.[0] || '';
}

export function validateDocumentFileMetadata(file) {
  if (!file || typeof file !== 'object') return { ok: false, code: 'missing', message: 'Выберите файл.' };
  const extension = getExtension(file.name);
  const format = FORMATS[extension];
  if (!format) return { ok: false, code: 'format', message: 'Поддерживаются только PDF, JPG/JPEG и PNG.' };
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, code: 'empty', message: 'Файл пустой или имеет некорректный размер.' };
  if (file.size > DV_DOCUMENT_MAX_BYTES) {
    return { ok: false, code: 'size', message: 'Размер файла превышает 12 МБ. Уменьшите файл локально и повторите проверку.' };
  }
  const declaredType = String(file.type || '').toLowerCase();
  if (declaredType && declaredType !== 'application/octet-stream' && declaredType !== format.mime) {
    return { ok: false, code: 'mime', message: 'Расширение файла не совпадает с заявленным типом.' };
  }
  return { ok: true, extension, mime: format.mime, format: format.label, sizeBytes: file.size, magic: format.magic };
}

export async function inspectDocumentFile(file) {
  const metadata = validateDocumentFileMetadata(file);
  if (!metadata.ok) return metadata;

  if (typeof file.slice !== 'function') {
    return { ok: false, code: 'unreadable', message: 'Браузер не может прочитать заголовок файла.' };
  }

  let bytes;
  try {
    bytes = new Uint8Array(await file.slice(0, metadata.magic.length).arrayBuffer());
  } catch {
    return { ok: false, code: 'unreadable', message: 'Не удалось прочитать файл на этом устройстве.' };
  }

  const signatureMatches = metadata.magic.every((value, index) => bytes[index] === value);
  if (!signatureMatches) {
    return { ok: false, code: 'signature', message: 'Содержимое файла не похоже на указанный формат. Файл отклонён.' };
  }

  return {
    ok: true,
    format: metadata.format,
    sizeBytes: metadata.sizeBytes,
    message: 'Формат и размер файла прошли базовую проверку на этом устройстве.',
    limitation: 'Это не проверяет подлинность документа, его содержание, полноту, перевод или соответствие требованиям консульства.',
  };
}
