import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isConfirmationNumberValid,
  normalizeConfirmationRecord,
  normalizePreparedPhotoEntries,
  normalizePreparationTimer,
} from '../lib/preparation-plan.mjs';

const page = fs.readFileSync('app/preparation/page.js', 'utf8');
const assistant = fs.readFileSync('app/components/DvAssistantPanel.js', 'utf8');
const css = fs.readFileSync('app/preparation/preparation.css', 'utf8');
const photo = fs.readFileSync('app/photo/page.js', 'utf8');
const documents = fs.readFileSync('app/components/DocumentsVault.js', 'utf8');
const documentVault = fs.readFileSync('lib/document-vault.mjs', 'utf8');
const winner = fs.readFileSync('app/winner/page.js', 'utf8');

assert.equal(isConfirmationNumberValid('20261O0DZWY3DOV9'), true);
assert.equal(isConfirmationNumberValid('2026-1O0DZWY3DOV9'), false);
assert.equal(isConfirmationNumberValid('1234567890123456'), true);
assert.equal(isConfirmationNumberValid('123456789012345'), false);
assert.equal(normalizeConfirmationRecord({ code: ' 20261o0d zwy3dov9 ', lastName: ' IVANOV ', birthYear: '1998' }).code, '20261O0DZWY3DOV9');
assert.equal(normalizeConfirmationRecord({ code: '20261O0DZWY3DOV9', birthYear: '98' }).birthYear, '');
assert.equal(normalizePreparationTimer({ startedAt: '1700000000000' }).startedAt, 1700000000000);
assert.equal(normalizePreparationTimer({ startedAt: -10 }), null);
const photos = normalizePreparedPhotoEntries([
  { participantId: 'applicant', width: 600, height: 600, sizeBytes: 120000, role: 'Заявитель' },
  { participantId: 'child-1', width: 500, height: 500, sizeBytes: 100000 },
  { participantId: 'applicant', width: 600, height: 600, sizeBytes: 140000, role: 'Заявитель' },
]);
assert.equal(photos.length, 1);
assert.equal(normalizePreparedPhotoEntries([{ participantId: 'too-large', width: 600, height: 600, sizeBytes: 240001 }]).length, 0);
assert.equal(normalizePreparedPhotoEntries([{ participantId: 'too-small', width: 600, height: 600, sizeBytes: 53999 }]).length, 0);
assert.equal(photos[0].sizeBytes, 140000);

assert.match(page, /Мой план/);
assert.match(page, /Сборка заявки/);
assert.match(page, /Подача и код/);
assert.match(page, /После отбора/);
assert.match(page, /Готовность пакета к подаче/);
assert.match(page, /Право на участие и страна приписки/);
assert.match(page, /Паспорт и написание ФИО латиницей/);
assert.doesNotMatch(page, /Паспорт, латиница ФИО и скан разворота|Отметьте готовность JPEG-скана|Скан: JPEG\/JFIF/);
assert.match(page, /Аудит состава семьи/);
assert.match(page, /Пакет фотографий 600/);
assert.match(page, /54–240 КБ/);
assert.match(page, /Подготовить актуальные фото и сверить данные паспорта/);
assert.match(page, /В приложении указываются только текстовые сведения о документе/);
assert.doesNotMatch(page, /скан паспорта|PDF не принимается/i);
assert.doesNotMatch(page, new RegExp('JPEG/JFIF до 5 МБ', 'i'));
assert.match(page, /не использовано в прошлых циклах/);
assert.match(page, /официального сбора \$1/);
assert.ok(page.includes('не визовый сбор $330'));
assert.match(page, /не использовано в прошлых циклах/);
assert.match(page, /Данные для быстрой вставки в анкету/);
assert.match(page, /Country of Eligibility/);
assert.match(page, /renderCountryFields/);
assert.match(page, /Last \/ Family Name/);
assert.match(page, /Middle Name/);
assert.match(page, /Таймер заполнения E-DV/);
assert.match(page, /TIMER_DURATION_MS = 60 \* 60 \* 1000/);
assert.doesNotMatch(page, /ровно 30 минут|30-минут/);
assert.match(page, /Confirmation Number/);
assert.match(page, /DV_ENTRY_FEE_URL/);
assert.match(page, /latestEligibility\?\.result\?\.country/);
assert.match(page, /eligibilityCountryPath\?\.spouse\?\.label/);
assert.match(page, /eligibilityCountryPath\?\.parent\?\.label/);
assert.match(page, /16 символов/);
assert.match(page, /не передаются на серверы приложения/);
assert.doesNotMatch(page, /не передаются в Supabase/);
assert.match(page, /Сейф Confirmation Number/);
assert.match(page, /Как оплатить \$1 из РФ и СНГ/);
assert.match(page, /disabled aria-describedby="pp-payment-guide-status"/);
assert.match(page, /Официальный сайт E-DV/);
assert.match(page, /isTelegramMiniApp \? \(/);
assert.match(page, /openTool\('\/library\/entry-rules'\)/);
assert.match(page, /Памятка готовится/);
assert.doesNotMatch(page, /applicant\.passportScanPrepared/);
assert.match(page, /pp-step-open--payment/);
assert.match(page, /pp-step-payment-main/);
assert.match(page, /pp-step-marker/);
assert.match(page, /pp-confirmation-heading/);
assert.match(page, /Подтвердить и закрыть/);
assert.match(page, /selected_result_confirmed/);
assert.match(page, /selected_ds260_submitted/);
assert.match(page, /selected_documents_prepared/);
assert.match(page, /selected_interview_prepared/);
assert.match(assistant, /URLSearchParams\(window\.location\.search\)/);
assert.match(page, /family_spouse_confirmed/);
assert.match(page, /family_children_confirmed/);
assert.match(page, /family_documents_confirmed/);
assert.match(page, /documents\?from=preparation&tab=after-selection/);
assert.match(page, /winner\?tab=ds260/);
assert.doesNotMatch(page, /supporting documents|spelling|Winner Center/);
assert.match(page, /subscribeDocumentVault/);
assert.match(page, /readPreparedPhotoEntries/);
assert.match(page, /user_checklist_items/);

assert.match(css, /\.pp-stage-switch/);
assert.match(css, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
assert.match(css, /\.pp-step-indicator\.is-complete/);
assert.match(css, /\.pp-step-row\s*\{[^}]*align-items:\s*flex-start/s);
assert.match(css, /\.pp-step-indicator\s*\{[^}]*width:\s*28px;[^}]*height:\s*28px;[^}]*margin-top:\s*2px/s);
assert.match(css, /\.pp-step-open--payment\s*\{/);
assert.match(css, /\.pp-step-followup\s*\{[^}]*margin-top:\s*10px/s);
assert.match(css, /\.pp-confirmation-heading\s*\{/);
assert.match(css, /gap:\s*8px 14px/);
assert.match(css, /\.pp-footer a\s*\{[^}]*text-decoration:\s*none/s);
assert.match(css, /#30D158/);
assert.match(css, /\.pp-family-sheet/);
assert.match(css, /border: 1\.5px solid rgba\(255, 255, 255, 0\.28\)/);
assert.match(css, /background: transparent/);
assert.match(css, /calc\(24px \+ env\(safe-area-inset-bottom\)\)/);
assert.match(css, /:has\(\.preparation-plan\.has-family-sheet-open\)/);
assert.match(css, /\.pp-selected-number\.is-complete/);
assert.match(css, /prefers-reduced-motion/);
assert.match(css, /min-width: 0/);

assert.match(photo, /markPreparedPhoto\(/);
assert.match(photo, /clearPreparedPhotos\(\)/);
assert.match(photo, /removePreparedPhoto\(/);
assert.match(photo, /requestedPhotoParticipant/);
assert.match(photo, /setActiveFamilySheetIndex\(requestedPhotoParticipant\.index\)/);
assert.doesNotMatch(documentVault, /passportScanPrepared/);
assert.match(documentVault, /id: 'applicant'/);
assert.ok(documents.includes('Мы принципиально не запрашиваем номер и скан вашего паспорта — все данные сохраняются только на вашем устройстве.'));
assert.doesNotMatch(documents, /passportScanPrepared/);
assert.match(documents, /params\.get\('tab'\) === 'after-selection'/);
assert.match(winner, /winnerTab/);
assert.match(winner, /Маршрут после отбора/);

console.log('Preparation application pipeline smoke tests passed.');
