import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const exists = (path) => assert.ok(existsSync(resolve(root, path)), `Expected route file: ${path}`);

const layout = read('app/layout.js');
const provider = read('app/GlobalProvider.js');
const shell = read('app/components/NativeShell.js');
const home = read('app/page.js');
const nextConfig = read('next.config.mjs');
const tools = read('app/tools/page.js');
const documents = read('app/documents/page.js');
const assistant = read('app/assistant/page.js');
const preparation = read('app/preparation/page.js');
const news = read('app/news/page.js');

for (const path of [
  'app/tools/page.js',
  'app/documents/page.js',
  'app/assistant/page.js',
  'app/preparation/page.js',
  'app/news/page.js',
]) exists(path);

assert.match(layout, /<GlobalProvider>[\s\S]*<NativeShell>\{children\}<\/NativeShell>[\s\S]*<\/GlobalProvider>/);
assert.match(provider, /onAuthStateChange/);
assert.match(provider, /signInWithTelegram\(supabase\)/);
assert.match(provider, /deriveDvAccess\(premiumEntitlements, isAdmin, accessClock\)/);
assert.match(provider, /viewportChanged/);
assert.match(provider, /tma-scroll-locked/);
assert.match(shell, /usePathname\(\)/);
assert.match(shell, /useRouter\(\)/);
assert.match(shell, /className=\{['"]mobile-nav['"] \+/ , 'The mobile tab bar keeps its base class while allowing route-specific modifiers');
assert.match(shell, /currentRoute === ['"]photo['"] \? ['"] photo-mobile-nav['"] : ['"]['"]/, 'Photo Checker receives its route-scoped iOS tab-bar modifier');
assert.match(home, /useGlobal\(\)/);
assert.doesNotMatch(home, /section === ['"](?:tools|documents|assistant|preparation|news)['"]/);

for (const [name, source] of [
  ['Tools', tools],
  ['Documents', documents],
  ['Assistant', assistant],
  ['Preparation', preparation],
  ['News', news],
]) assert.match(source, /^'use client';/, `${name} page must be a client route`);

for (const destination of ['eligibility', 'photo', 'documents', 'assistant', 'news']) {
  assert.ok(tools.includes(`'${destination}'`), `Services hub links to ${destination}`);
}
assert.match(shell, /id: 'preparation', label: 'Мой план'/, 'Preparation remains available in primary navigation');

assert.match(documents, /DocumentsVault/);
assert.match(documents, /documents-vault\.css/);
assert.match(documents, /service-workspace--documents/);
assert.match(assistant, /DvAssistantPanel/);
assert.match(assistant, /onQuotaUpdate=\{setAiQuotaSnapshot\}/);
assert.match(assistant, /session=\{session\}/);

assert.match(preparation, /useChecklistProgress\(\)/);
assert.match(preparation, /const result = await checklist\.toggle\(taskKey, persist\)/);
assert.match(preparation, /\.upsert\(/);
assert.match(preparation, /\.delete\(\)/);
assert.match(preparation, /savingIds\.includes\(taskKey\)/);
assert.match(preparation, /const STAGES = \[/);
assert.match(preparation, /TIMER_DURATION_MS = 60 \* 60 \* 1000/);
assert.match(preparation, /readConfirmationRecord/);
assert.match(preparation, /readPreparedPhotoEntries/);
assert.match(preparation, /from '\.\.\/\.\.\/lib\/supabase'/);
assert.match(preparation, /from '\.\.\/\.\.\/lib\/preparation-plan\.mjs'/);

assert.match(news, /\.eq\('status', 'published'\)/);
assert.match(news, /ACTIVE_PROGRAM_CYCLE/);
assert.doesNotMatch(news, /newsCycleFilter|newsCycles|Фильтр по циклам/);
assert.match(news, /renderNewsBody\(item\.body\)/);
assert.match(news, /item\.last_verified_at/);
assert.match(news, /item\.source_url/);

const legacyRewriteBlock = nextConfig.match(/const legacySectionRoutes = \[([\s\S]*?)\];/)?.[1] || '';
for (const routeName of ['tools', 'documents', 'assistant', 'preparation', 'news']) {
  assert.doesNotMatch(legacyRewriteBlock, new RegExp(`['"]${routeName}['"]`), `/${routeName} must not be rewritten to the home page`);
}

let cssDepth = 0;
for (const char of read('app/design-system.css')) {
  if (char === '{') cssDepth += 1;
  else if (char === '}') cssDepth -= 1;
  assert.ok(cssDepth >= 0, 'Design-system CSS braces remain nested');
}
assert.equal(cssDepth, 0, 'Design-system CSS braces balance');

console.log('All App Router Package 1 route, provider, shell and import checks passed.');
