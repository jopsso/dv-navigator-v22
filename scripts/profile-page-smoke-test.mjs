import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = path => fs.readFileSync(path, 'utf8');
const page = read('app/profile/page.js');
const css = read('app/profile/profile.css');
const provider = read('app/GlobalProvider.js');
const assistantPage = read('app/assistant/page.js');
const assistant = read('app/components/DvAssistantPanel.js');
const eligibility = read('app/eligibility/page.js');
const appUi = read('app/components/AppUi.js');
const packageJson = JSON.parse(read('package.json'));
const supportSection = page.slice(page.indexOf('aria-label="Поддержка"'), page.indexOf('aria-label="Администрирование"'));

const checks = [
  ['Profile uses a single large title and its own responsive stylesheet',
    page.includes('<h1 className="t-display">Профиль</h1>') && page.includes("import './profile.css'") && css.includes('.profile-v2-header h1')],
  ['Account identity is one compact card with a 56px avatar and an Admin pill',
    page.includes('<span className="profile-v2-badge is-admin">Admin</span>') && page.includes("{isAdmin || activeEntitlement ? 'Активен' : 'Базовый'}") && !page.includes("{isAdmin ? 'Admin' : activeEntitlement ? 'Активен' : 'Базовый'}")],
  ['Name editing is inline and only shows save controls while editing',
    page.includes('editingName') && page.includes('Изменить имя') && page.includes('onSubmit={saveProfile}') && page.includes('Сохранить')],
  ['The old technical access row and oversized reader settings are gone',
    !page.includes('Уровень доступа') && !page.includes('До 15 вопросов') && !page.includes('Размер текста в библиотеке') && !page.includes('readerScale')],
  ['Tariff card reflects actual entitlement tiers and active expiration',
    page.includes('getPlanTitle') && page.includes("entitlement?.tier === 'premium'") && page.includes('Сезон DV-2027 · Активен') && !page.includes('latestEntitlementExpiry') && page.includes('Тарифы и условия')],
  ['Admin role is shown beside the user name only; the tariff card shows an active status',
    page.includes('profile-v2-badge is-admin\">Admin') && page.includes("{isAdmin || activeEntitlement ? 'Активен' : 'Базовый'}") && !page.includes("{isAdmin ? 'Admin' : activeEntitlement ? 'Активен' : 'Базовый'}")],
  ['Admin and active Pro accounts get full photo access and the tariff overview action',
    page.includes('const hasFullPhotoAccess = isAdmin || hasPremiumAccess;') &&
    page.includes("'Полный доступ · до 8 человек'") &&
    page.includes("const hasEightPersonPhotoAccess = isAdmin || ['family_season', 'winner_60d'].includes(currentPlanId);") &&
    page.includes("'Полный доступ · до ' + agencyProfileLimit + ' клиентских мест'") &&
    page.includes('if (hasFullPhotoAccess)') &&
    page.includes("handleNav('/premium')") &&
    page.includes("'Тарифы и условия'")],
  ['Both tariff service rows have matching navigation chevrons',
    (page.match(/className="profile-v2-metric-action"/g) || []).length === 2 && page.includes("aria-label=\"Открыть проверку фото\"") && page.includes("handleNav('/photo')")],
  ['AI and photo service icons keep their distinct blue and violet anchors',
    page.includes('profile-v2-metric-icon--ai') && page.includes('profile-v2-metric-icon--photo') && css.includes('color: #0a84ff;') && css.includes('color: #bf5af2;')],
  ['Preparation icon is blue from zero to four steps and green only at five of five',
    page.includes("journeyProgress.completed === journeyProgress.total ? ' is-complete' : ''") && css.includes('.profile-v2-journey-icon.is-complete') && css.includes('color: #30d158;')],
  ['Support row uses a real message-bubble glyph instead of the AI fallback spark',
    page.includes('profile-v2-support-link') &&
    supportSection.includes('Icon name="message-circle"') &&
    !supportSection.includes('Icon name="spark"') &&
    appUi.includes("'message-circle':") &&
    css.includes('color: #ffffff;')],
  ['Admin and legal list titles share the same neutral foreground color in dark mode',
    css.includes('.profile-v2-page .profile-v2-group .profile-v2-row-copy strong') &&
    css.includes('color: #FFFFFF;')],
  ['AI assistant quota uses the current daily limit and a same-day returned snapshot',
    page.includes('planQuotaDefaults = { free: 2, solo_season: 7, family_season: 20, winner_60d: 30, agency_pack_25: 50 }') && page.includes('aiQuotaSnapshot?.remaining') && page.includes('quotaType') && page.includes('Осталось ') && page.includes("'До ' + quotaLimit")],
  ['Photo access clearly distinguishes single-user and family access',
    page.includes('Безлимитный экспорт 600×600 (1 чел. / до 8 чел.)') && page.includes('Одиночный режим') && page.includes('Проверка фото')],
  ['Preparation card mirrors the five real preparation criteria',
    page.includes('const completion = [eligibilityReady, passportReady, familyReady, photosReady, feeReady]') && !page.includes('applicant.passportScanPrepared') && page.includes('completion.length') && page.includes('journeyProgress.total') && page.includes('Сборка заявки ·')],
  ['Journey progress reads the same cloud checklist and local photo/document data as My Plan',
    page.includes("from('user_checklist_items')") && page.includes("from('user_eligibility_checks')") && page.includes('readDocumentVaultProfile()') && page.includes('readPreparedPhotoEntries()')],
  ['A single active cycle is configured centrally and old local selections cannot override it',
    provider.includes('ACTIVE_PROGRAM_CYCLE') && !provider.includes('dv-navigator-selected-cycle-v1') && assistantPage.includes('cycle={ACTIVE_PROGRAM_CYCLE}') && assistant.includes('const selectedCycle = ACTIVE_PROGRAM_CYCLE') && eligibility.includes('cycle: ACTIVE_PROGRAM_CYCLE')],
  ['Cycle selectors are removed from profile, eligibility and AI assistant',
    !page.includes('Программный цикл по умолчанию') && !eligibility.includes('<option value="DV-2026">') && !assistant.includes('<option value="DV-2028">')],
  ['Profile reminder stays local and points users to the separate Telegram start-alert on Home',
    page.includes('REMINDERS_STORAGE_KEY') && page.includes('localStorage.setItem(REMINDERS_STORAGE_KEY') && page.includes('Подписка на сообщение от @DVNavigatorAppBot') && page.includes('включается на Главной')],
  ['Local vault cleanup removes private device data but preserves cloud checklist progress',
    page.includes('DOCUMENT_VAULT_STORAGE_KEY') && page.includes('PREPARATION_CONFIRMATION_KEY') && page.includes('PREPARED_PHOTOS_KEY') && page.includes('clearPreparedPhotos()') && page.includes('Облачный прогресс плана сохранён') && page.includes('без шифрования') && page.includes('JPEG-файлы эта команда не удаляет')],
  ['Account management sheet separates local cleanup and profile-deletion request',
    page.includes("setActiveSheet('account')") && page.includes("setActiveSheet('vault')") && page.includes('deletionRequestUrl') && page.includes('https://t.me/dvn_support?text=')],
  ['Admin management sits after support and before legal information',
    page.indexOf('aria-label="Поддержка"') < page.indexOf('aria-label="Администрирование"') && page.indexOf('aria-label="Администрирование"') < page.indexOf('aria-label="Правовая информация и аккаунт"')],
  ['Admin pages remain gated by a verified admin role',
    page.includes('!accessLoading && isAdmin') && page.includes('href="/admin"') && page.includes('href="/admin/payments"')],
  ['Sign-out is shown only for standalone web sessions',
    page.includes('session && isTelegramMiniApp === false') && page.includes('window.Telegram?.WebApp?.initData') && page.includes('supabase.auth.signOut()')],
  ['Legal footer contains the independent-service disclaimer and version',
    page.includes('не связанный с Госдепартаментом США. Версия 1.0') && page.includes('href="/privacy"') && page.includes('href="/terms"')],
  ['Grouped-list separators, iOS toggle and dark theme are styled consistently',
    css.includes('left: 60px;') && css.includes('.profile-v2-switch') && css.includes('font-size: 12px; font-weight: 400;') && css.includes('rgba(235, 235, 245, .35)') && css.includes('html[data-dv-theme="dark"]') && css.includes('@media (max-width: 700px)')],
  ['The Profile regression suite runs before the production build',
    packageJson.scripts.prebuild.includes('npm run test:profile-ui') && packageJson.scripts['test:profile-ui'] === 'node scripts/profile-page-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed += 1;
}
console.log((checks.length - failed) + '/' + checks.length + ' Profile UI checks passed.');
if (failed) process.exit(1);
