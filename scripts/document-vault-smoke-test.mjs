import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DOCUMENT_VAULT_STORAGE_KEY,
  ELIGIBILITY_BIRTH_COUNTRY_STORAGE_KEY,
  DOCUMENT_VAULT_EVENT,
  createEmptyDocumentVaultProfile,
  normalizeDocumentVaultProfile,
  transliterateToLatin,
  readEligibilityBirthCountry,
  readDocumentVaultProfile,
  writeDocumentVaultProfile,
  subscribeDocumentVault,
  getDocumentVaultPhotoParticipants,
} from '../lib/document-vault.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const memory = new Map();
const listeners = new Map();
globalThis.window = {
  localStorage: {
    getItem: key => memory.has(key) ? memory.get(key) : null,
    setItem: (key, value) => memory.set(key, String(value)),
  },
  dispatchEvent: event => {
    for (const callback of listeners.get(event.type) || []) callback(event);
    return true;
  },
  addEventListener: (type, callback) => {
    const bucket = listeners.get(type) || new Set();
    bucket.add(callback);
    listeners.set(type, bucket);
  },
  removeEventListener: (type, callback) => listeners.get(type)?.delete(callback),
};

const empty = createEmptyDocumentVaultProfile();
assert.equal(empty.applicant.middleMode, 'none');
assert.equal(empty.originalChecks.length, 4);
assert.equal(empty.afterSelectionChecks.length, 8);
assert.equal(transliterateToLatin('Иванов-Петров'), 'IVANOV-PETROV');
assert.equal(transliterateToLatin('Ёлкин'), 'YOLKIN');

const normalized = normalizeDocumentVaultProfile({
  applicant: { firstName: 'IVAN', lastName: 'IVANOV', passportExpiry: '2028-12-30' },
  family: [
    { id: 'spouse-1', role: 'spouse', firstName: 'ANNA', lastName: 'IVANOVA' },
    { id: 'child-1', role: 'child', firstName: 'PETR', lastName: 'IVANOV' },
  ],
  originalChecks: [true, false, true, false],
  afterSelectionChecks: [true, true, false],
});
assert.equal(normalized.family.length, 2);
assert.equal(normalized.originalChecks.length, 4);
assert.equal(normalized.afterSelectionChecks.length, 8);
assert.equal(normalized.afterSelectionChecks[0], true);
assert.equal(normalized.afterSelectionChecks[7], false);

const country = { code: 'RUS', label: 'Russia' };
memory.set(ELIGIBILITY_BIRTH_COUNTRY_STORAGE_KEY, JSON.stringify(country));
assert.deepEqual(readEligibilityBirthCountry(), country);

let notified = 0;
const unsubscribe = subscribeDocumentVault(profile => {
  notified += 1;
  assert.equal(profile.applicant.firstName, 'IVAN');
});
const profile = {
  ...normalized,
  applicant: { ...normalized.applicant, firstName: 'IVAN' },
};
assert.equal(writeDocumentVaultProfile(profile), true);
assert.equal(memory.has(DOCUMENT_VAULT_STORAGE_KEY), true);
assert.equal(notified, 1);
assert.equal(readDocumentVaultProfile().family.length, 2);
assert.equal(DOCUMENT_VAULT_EVENT, 'dv-document-vault-updated');

const photoParticipants = getDocumentVaultPhotoParticipants();
assert.deepEqual(photoParticipants.map(person => person.role), ['Заявитель', 'Супруг / Супруга', 'Ребёнок']);
assert.deepEqual(photoParticipants.map(person => person.displayName), ['IVAN IVANOV', 'ANNA IVANOVA', 'PETR IVANOV']);
assert.deepEqual(photoParticipants.map(person => person.id), ['applicant', 'spouse-1', 'child-1']);
unsubscribe();

const page = read('../app/documents/page.js');
const component = read('../app/components/DocumentsVault.js');
const styles = read('../app/components/documents-vault.css');
const photo = read('../app/photo/page.js');
const plan = read('../app/preparation/page.js');
const eligibility = read('../app/eligibility/page.js');
const tools = read('../app/tools/page.js');
const shell = read('../app/components/NativeShell.js');
const globalProvider = read('../app/GlobalProvider.js');

assert.match(page, /<DocumentsVault/);
assert.match(page, /components\/documents-vault\.css/);
assert.match(component, /Хранится только на устройстве/);
assert.match(component, /Для заявки/);
assert.match(component, /После отбора/);
assert.match(component, /Скопировать/);
assert.match(component, /Нет в паспорте/);
assert.match(component, /Указано в паспорте/);
assert.match(component, /P<RUS/);
assert.match(component, /страница подтверждения DS-260 \(Confirmation Page\)/);
assert.doesNotMatch(component, /DS-260 confirmation page/);
assert.doesNotMatch(component, /не загружает сюда паспортные сканы/);
assert.match(component, /срока действия паспорта/);
assert.ok(component.includes('Мы принципиально не запрашиваем номер и скан вашего паспорта. Вся подготовка данных проходит локально на вашем устройстве.'));
assert.ok(component.includes('Как самому сделать JPEG-скан паспорта ≤ 5 МБ за 10 секунд'));
assert.match(component, /Quick Actions[\s\S]*Convert Image[\s\S]*JPEG/);
assert.match(component, /High efficiency pictures|HEIF/);
assert.doesNotMatch(component, /passportScanPrepared|загрузку скана биографической и подписной страниц|готов к загрузке в E-DV/);
assert.match(component, /params\.get\('tab'\) === 'after-selection'/);
assert.match(component, /подписанным заявлением переводчика/);
assert.match(component, /ДД\.ММ\.ГГГГ/);
assert.match(component, /Скопировано ✓/);
assert.match(component, /Образование, паспорт и подтверждение интервью/);
assert.match(component, /Подтверждающие документы для DV/);
assert.doesNotMatch(component, /country reciprocity|high school|Supporting documents для DV/);
assert.match(component, /if \(!String\(value \|\| ''\)\.trim\(\)\) return null/);
assert.match(component, /не является универсальным требованием Госдепартамента/);
assert.match(component, /страна ареста/);
assert.doesNotMatch(component, /import\s+[^;]*supabase|supabase\.from|FormData|fetch\(|input[^>]+type=["']file/i);
assert.match(styles, /\.dv-vault__tabs/);
assert.match(styles, /\.dv-vault__inline-check input\[type="checkbox"\][\s\S]*background: transparent/);
assert.match(styles, /\.dv-vault__date-placeholder/);
assert.match(styles, /\.dv-vault__date-icon/);
assert.match(styles, /\.dv-vault__date-control input\[type="date"\][\s\S]*box-sizing: border-box;[\s\S]*width: 100%;[\s\S]*max-width: 100%;[\s\S]*min-width: 0/);
assert.match(styles, /\.dv-vault__date-control[\s\S]*overflow: hidden/);
assert.match(styles, /\.dv-vault__field-with-action[\s\S]*min-height: 44px;[\s\S]*flex-wrap: nowrap/);
assert.doesNotMatch(styles, /\.dv-vault__field-with-action \{\s*flex-wrap: wrap/);
assert.match(shell, /documents-app-shell/);
assert.match(globalProvider, /visualViewport\?\.addEventListener\('resize', syncViewportHeight/);
assert.match(globalProvider, /document\.addEventListener\('focusin', syncViewportHeight, true/);
assert.match(globalProvider, /document\.addEventListener\('focusout', syncViewportHeight, true/);
assert.match(styles, /\.documents-app-shell\[data-keyboard-open="true"\] \.mobile-nav/);
assert.match(styles, /display: none !important;[\s\S]*visibility: hidden !important/);
assert.match(styles, /\.dv-vault__sheet/);
assert.match(photo, /getDocumentVaultPhotoParticipants/);
assert.match(plan, /subscribeDocumentVault/);
assert.match(plan, /documents\?from=preparation/);
assert.match(eligibility, /dv-document-vault-eligibility-country-v1/);
assert.match(tools, /readDocumentVaultProfile/);

console.log('Documents Vault local storage, privacy boundaries, eligibility handoff, family sync and UI checks passed.');
