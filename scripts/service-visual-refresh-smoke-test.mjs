import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const library = read('app/library/[guideId]/page.js');
const profile = read('app/profile/page.js');
const eligibility = read('app/eligibility/page.js');
const photo = read('app/photo/page.js');
const live = read('app/PhotoLiveGuide.js');
const documents = read('app/documents/page.js');
const passport = read('app/components/PassportReadinessChecker.js');
const assistantPage = read('app/assistant/page.js');
const assistant = read('app/components/DvAssistantPanel.js');
const news = read('app/news/page.js');
const shell = read('app/components/NativeShell.js');
const tools = read('app/tools/page.js');
const css = read('app/design-system.css');

assert.match(library, /guide-reader-toolbar--compact/);
assert.match(library, /guide-checklist--modern/);
assert.match(library, /guide-reader-finish-actions/);
assert.match(profile, /native-profile-icon-blue[\s\S]*?<Icon name="shield" size=\{19\} \/>[\s\S]*?<strong>Уровень доступа<\/strong>/);
assert.match(eligibility, /service-workspace--eligibility/);
assert.match(eligibility, /service-step-panel/);
assert.doesNotMatch(eligibility, /triggerNativeSelectionHaptic/);
assert.match(photo, /service-workspace--photo/);
assert.match(photo, /<div className="bottom-action-bar">/);
assert.match(photo, /photoMeta && <>/);
assert.doesNotMatch(photo, /Вернуться на главную/);
assert.match(live, /photo-live-card--modern/);
assert.match(documents, /PassportReadinessChecker/);
assert.doesNotMatch(documents, /На главную|Спросить AI|DocumentReadinessChecker/);
assert.match(passport, /inspectDocumentFile/);
assert.match(passport, /PASSPORT_STORAGE_PREFIX/);
assert.match(passport, /не подтверждает подлинность документа/);
assert.match(assistantPage, /DvAssistantPanel/);
assert.doesNotMatch(assistantPage, /На главную|Сервисы|bottom-action-bar/);
assert.match(assistant, /fetch\('\/api\/ai-assistant'/);
assert.match(assistant, /Authorization: 'Bearer ' \+ session\.access_token/);
assert.match(assistant, /payload\.sources/);
assert.match(assistant, /onQuotaUpdate/);
assert.match(news, /service-workspace--news/);
assert.doesNotMatch(news, /На главную|bottom-action-bar|useRouter/);
assert.match(tools, /Проверка загранпаспорта/);
assert.doesNotMatch(shell, /'documents', 'assistant', 'news'/);
for (const token of ['.passport-checker-layout', '.dv-assistant-panel--modern', '.photo-live-card--modern', '.guide-reader-toolbar--compact']) {
  assert.ok(css.includes(token), 'Missing visual styles: ' + token);
}
console.log('All Service UI Refresh checks passed.');
