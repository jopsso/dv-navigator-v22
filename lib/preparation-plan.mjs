export const PREPARATION_STORAGE_EVENT = 'dv-preparation-storage-updated';
export const PREPARATION_TIMER_KEY = 'dv-preparation-entry-timer-v1';
export const PREPARATION_CONFIRMATION_KEY = 'dv-preparation-confirmation-v1';
export const PREPARED_PHOTOS_KEY = 'dv-preparation-photos-v1';

function readJson(key, fallback) {
  if (typeof window === 'undefined') return fallback;
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || 'null');
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(PREPARATION_STORAGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function normalizePreparationTimer(value) {
  const timestamp = Number(value?.startedAt);
  return Number.isFinite(timestamp) && timestamp > 0 ? { startedAt: timestamp } : null;
}

export function readPreparationTimer() {
  return normalizePreparationTimer(readJson(PREPARATION_TIMER_KEY, null));
}

export function writePreparationTimer(startedAt) {
  return writeJson(PREPARATION_TIMER_KEY, normalizePreparationTimer({ startedAt }));
}

export function normalizeConfirmationRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { code: '', lastName: '', birthYear: '' };
  }
  const code = String(value.code || '').toUpperCase().replace(/\s+/g, '').slice(0, 16);
  const lastName = String(value.lastName || '').trim().slice(0, 80);
  const birthYear = /^\d{4}$/.test(String(value.birthYear || '')) ? String(value.birthYear) : '';
  return { code, lastName, birthYear };
}

export function isConfirmationNumberValid(value) {
  return /^\d{4}[A-Z0-9]{12}$/.test(String(value || '').toUpperCase().replace(/\s+/g, ''));
}

export function readConfirmationRecord() {
  return normalizeConfirmationRecord(readJson(PREPARATION_CONFIRMATION_KEY, null));
}

export function writeConfirmationRecord(value) {
  const record = normalizeConfirmationRecord(value);
  if (!isConfirmationNumberValid(record.code) || !record.lastName || !record.birthYear) return false;
  return writeJson(PREPARATION_CONFIRMATION_KEY, record);
}

export function normalizePreparedPhotoEntries(value) {
  if (!Array.isArray(value)) return [];
  const entries = new Map();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const participantId = String(item.participantId || '').slice(0, 80);
    if (!participantId) continue;
    const width = Number(item.width);
    const height = Number(item.height);
    const sizeBytes = Number(item.sizeBytes);
    if (width !== 600 || height !== 600 || !Number.isFinite(sizeBytes) || sizeBytes < 54000 || sizeBytes > 240000) continue;
    entries.set(participantId, {
      participantId,
      displayName: String(item.displayName || '').slice(0, 100),
      role: String(item.role || '').slice(0, 40),
      width: 600,
      height: 600,
      sizeBytes,
      format: 'jpeg',
      preparedAt: Number.isFinite(Number(item.preparedAt)) ? Number(item.preparedAt) : Date.now(),
    });
  }
  return [...entries.values()];
}

export function readPreparedPhotoEntries() {
  return normalizePreparedPhotoEntries(readJson(PREPARED_PHOTOS_KEY, []));
}

export function writePreparedPhotoEntries(entries) {
  return writeJson(PREPARED_PHOTOS_KEY, normalizePreparedPhotoEntries(entries));
}

export function markPreparedPhoto(entry) {
  const normalized = normalizePreparedPhotoEntries([entry])[0];
  if (!normalized) return false;
  const current = readPreparedPhotoEntries().filter(item => item.participantId !== normalized.participantId);
  return writePreparedPhotoEntries([...current, normalized]);
}

export function removePreparedPhoto(participantId) {
  const key = String(participantId || '');
  if (!key) return false;
  return writePreparedPhotoEntries(readPreparedPhotoEntries().filter(item => item.participantId !== key));
}

export function clearPreparedPhotos() {
  return writePreparedPhotoEntries([]);
}

export function subscribePreparationStorage(callback) {
  if (typeof window === 'undefined' || typeof callback !== 'function') return () => {};
  const update = () => callback();
  const handleStorage = event => {
    if (!event.key || [
      PREPARATION_TIMER_KEY,
      PREPARATION_CONFIRMATION_KEY,
      PREPARED_PHOTOS_KEY,
    ].includes(event.key)) update();
  };
  window.addEventListener(PREPARATION_STORAGE_EVENT, update);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(PREPARATION_STORAGE_EVENT, update);
    window.removeEventListener('storage', handleStorage);
  };
}
