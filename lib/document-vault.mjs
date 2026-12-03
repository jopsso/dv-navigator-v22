export const DOCUMENT_VAULT_STORAGE_KEY = 'dv-document-vault-v1';
export const ELIGIBILITY_BIRTH_COUNTRY_STORAGE_KEY = 'dv-document-vault-eligibility-country-v1';
export const DOCUMENT_VAULT_EVENT = 'dv-document-vault-updated';

export function createEmptyDocumentVaultProfile() {
  return {
    version: 1,
    applicant: {
      lastName: '',
      firstName: '',
      middleName: '',
      middleMode: 'none',
      passportExpiry: '',
      noPassport: false,
      passportScanPrepared: false,
      birthCity: '',
      cityUnknown: false,
      birthCountry: '',
    },
    family: [],
    originalChecks: Array.from({ length: 4 }, () => false),
    afterSelectionChecks: Array.from({ length: 8 }, () => false),
  };
}

export function normalizeDocumentVaultProfile(value) {
  const empty = createEmptyDocumentVaultProfile();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return empty;
  const applicant = value.applicant && typeof value.applicant === 'object' ? value.applicant : {};
  const family = Array.isArray(value.family) ? value.family.slice(0, 7) : [];
  return {
    version: 1,
    applicant: {
      ...empty.applicant,
      lastName: String(applicant.lastName || '').slice(0, 80),
      firstName: String(applicant.firstName || '').slice(0, 80),
      middleName: String(applicant.middleName || '').slice(0, 80),
      middleMode: applicant.middleMode === 'passport' ? 'passport' : 'none',
      passportExpiry: /^\d{4}-\d{2}-\d{2}$/.test(String(applicant.passportExpiry || '')) ? applicant.passportExpiry : '',
      noPassport: Boolean(applicant.noPassport),
      passportScanPrepared: Boolean(applicant.passportScanPrepared),
      birthCity: String(applicant.birthCity || '').slice(0, 100),
      cityUnknown: Boolean(applicant.cityUnknown),
      birthCountry: String(applicant.birthCountry || '').slice(0, 100),
    },
    family: family.filter(item => item && typeof item === 'object').map((item, index) => ({
      id: String(item.id || 'family-' + index),
      role: item.role === 'spouse' ? 'spouse' : 'child',
      lastName: String(item.lastName || '').slice(0, 80),
      firstName: String(item.firstName || '').slice(0, 80),
      middleName: String(item.middleName || '').slice(0, 80),
      birthDate: /^\d{4}-\d{2}-\d{2}$/.test(String(item.birthDate || '')) ? item.birthDate : '',
      birthCity: String(item.birthCity || '').slice(0, 100),
      birthCountry: String(item.birthCountry || '').slice(0, 100),
    })),
    originalChecks: Array.from({ length: 4 }, (_, index) => Boolean(value.originalChecks?.[index])),
    afterSelectionChecks: Array.from({ length: 8 }, (_, index) => Boolean(value.afterSelectionChecks?.[index])),
  };
}

export function transliterateToLatin(value) {
  const map = {
    А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ё: 'YO', Ж: 'ZH', З: 'Z', И: 'I',
    Й: 'Y', К: 'K', Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T',
    У: 'U', Ф: 'F', Х: 'KH', Ц: 'TS', Ч: 'CH', Ш: 'SH', Щ: 'SHCH', Ъ: '', Ы: 'Y',
    Ь: '', Э: 'E', Ю: 'YU', Я: 'YA',
  };
  return String(value || '')
    .toUpperCase()
    .split('')
    .map(character => map[character] ?? character)
    .join('')
    .replace(/[^A-Z\s'-]/g, '')
    .replace(/\s{2,}/g, ' ')
    .slice(0, 100);
}

export function readEligibilityBirthCountry() {
  if (typeof window === 'undefined') return null;
  try {
    const value = JSON.parse(window.localStorage.getItem(ELIGIBILITY_BIRTH_COUNTRY_STORAGE_KEY) || 'null');
    if (!value || typeof value !== 'object') return null;
    return {
      code: String(value.code || '').slice(0, 12),
      label: String(value.label || value.code || '').slice(0, 100),
    };
  } catch {
    return null;
  }
}

export function readDocumentVaultProfile() {
  if (typeof window === 'undefined') return createEmptyDocumentVaultProfile();
  try {
    return normalizeDocumentVaultProfile(JSON.parse(window.localStorage.getItem(DOCUMENT_VAULT_STORAGE_KEY) || 'null'));
  } catch {
    return createEmptyDocumentVaultProfile();
  }
}

export function writeDocumentVaultProfile(profile) {
  if (typeof window === 'undefined') return false;
  try {
    const normalized = normalizeDocumentVaultProfile(profile);
    window.localStorage.setItem(DOCUMENT_VAULT_STORAGE_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new Event(DOCUMENT_VAULT_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function subscribeDocumentVault(callback) {
  if (typeof window === 'undefined' || typeof callback !== 'function') return () => {};
  const handleVaultUpdate = () => callback(readDocumentVaultProfile());
  const handleStorage = event => {
    if (!event.key || event.key === DOCUMENT_VAULT_STORAGE_KEY) handleVaultUpdate();
  };
  window.addEventListener(DOCUMENT_VAULT_EVENT, handleVaultUpdate);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(DOCUMENT_VAULT_EVENT, handleVaultUpdate);
    window.removeEventListener('storage', handleStorage);
  };
}

export function getDocumentVaultPhotoParticipants() {
  const profile = readDocumentVaultProfile();
  const applicant = profile.applicant;
  const participants = [{
    id: 'applicant',
    displayName: [applicant.firstName, applicant.lastName].filter(Boolean).join(' ').trim(),
    role: 'Заявитель',
  }];
  const spouse = profile.family.find(person => person.role === 'spouse');
  const children = profile.family.filter(person => person.role === 'child');
  if (spouse) {
    participants.push({
      id: String(spouse.id || 'spouse'),
      displayName: [spouse.firstName, spouse.lastName].filter(Boolean).join(' ').trim(),
      role: 'Супруг / Супруга',
    });
  }
  children.forEach(child => participants.push({
    id: String(child.id || 'child'),
    displayName: [child.firstName, child.lastName].filter(Boolean).join(' ').trim(),
    role: 'Ребёнок',
  }));
  return participants;
}
