import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const page = read('app/page.js');
const shell = read('app/components/NativeShell.js');
const css = read('app/design-system.css');
const journeyCard = read('app/components/PersonalJourneyCard.js');
const pkg = JSON.parse(read('package.json'));

assert.match(page, /const \[greetingTime, setGreetingTime\] = useState/);
assert.match(page, /new Date\(\)\.getHours\(\)/);
assert.match(page, /Доброе утро/);
assert.match(page, /Добрый день/);
assert.match(page, /Добрый вечер/);
assert.match(page, /Доброй ночи/);
assert.match(page, /window\.setInterval\(updateGreeting, 60000\)/);
assert.match(page, /visibilitychange/);
assert.match(page, /userName/);
assert.match(page, /className="apple-home-header/);
assert.doesNotMatch(page, /apple-home-eyebrow|DV NAVIGATOR|DV Navigator/);
assert.match(page, /Ваш помощник по подготовке к DV/);
assert.match(page, /showIcon=\{false\}/);
assert.match(journeyCard, /showIcon = true/);
assert.match(journeyCard, /showIcon \? \([\s\S]*home-focus-icon[\s\S]*\) : null/);
assert.match(page, /className="hero-card/);
assert.match(page, /const personalJourney = winnerJourney \|\| preparationJourney/);
assert.match(page, /<PersonalJourneyCard[\s\S]*journey=\{personalJourney\}/);
assert.match(page, /buildPreparationJourney/);
assert.match(page, /buildWinnerJourney/);
assert.match(page, /hasWinnerPlusAccess/);
assert.match(page, /\/api\/winner-center\/content/);
assert.match(page, /user_checklist_items/);
assert.match(page, /user_eligibility_checks/);
assert.match(page, /dv_winner_profiles/);
assert.match(page, /dv_winner_checklist_items/);
assert.match(page, /news_articles/);
assert.match(page, /dv_programs/);

const routes = ['eligibility', 'photo', 'assistant', 'documents', 'library', 'news'];
for (const route of routes) assert.ok(page.includes("handleNav('" + route + "')"), 'Missing home app shortcut: ' + route);
assert.equal((page.match(/className="ios-app-item"/g) || []).length, 6);
assert.match(page, /aria-labelledby="apple-apps-title"/);

assert.doesNotMatch(shell, /className="topbar"|SECTION_LABELS|Инструменты/);
assert.match(shell, /label: 'Сервисы', short: 'Сервисы', icon: 'check'/);
assert.match(shell, /PremiumNavIcon/);
assert.match(shell, /aria-current=\{activeNavId === item\.id \? 'page' : undefined\}/);
for (const route of ['eligibility', 'photo', 'news', 'documents', 'assistant', 'winner', 'premium']) {
  assert.ok(shell.includes("'" + route + "'"), 'Missing active navigation route mapping: ' + route);
}
for (const icon of ['home', 'check', 'clipboard', 'book', 'user']) {
  assert.ok(shell.includes("name === '" + icon + "'"), 'Missing custom dock SVG: ' + icon);
}
assert.match(shell, /router\.replace\('\/' \+ requested\)/, 'Legacy section query redirects must remain');

assert.match(css, /\.wizard-header-native h2\s*\{[^}]*font-size:\s*32px[^}]*font-weight:\s*800/s);
assert.match(css, /\.wizard-header-native\s*\{[^}]*padding:\s*8px 20px 24px/s);
assert.match(css, /:is\\(\\.apple-home, \\.native-preparation-page\\) \\.hero-card/);
assert.match(css, /\.apple-home-title\s*\{[^}]*font-size:\s*clamp\(29px, 7\.2vw, 38px\)/s);
assert.match(css, /:is\\(\\.apple-home, \\.native-preparation-page\\) \\.hero-card h2\\s*\\{[^}]*font-size:\\s*clamp\\(23px, 4\\.8vw, 29px\\)/s);
assert.match(css, /:is\\(\\.apple-home, \\.native-preparation-page\\) \\.hero-card > p\\s*\\{[^}]*font-size:\\s*15px/s);
assert.match(css, /:is\\(\\.apple-home, \\.native-preparation-page\\) \\.hero-card \\.home-focus-button\\s*\\{[^}]*font-size:\\s*14px/s);
assert.match(css, /:is\\(\\.apple-home, \\.native-preparation-page\\) \\.hero-card \\.home-focus-footnote\\s*\\{[^}]*font-size:\\s*11px/s);
assert.match(css, /\.ios-app-grid\s*\{[^}]*repeat\(3, minmax\(0, 1fr\)\)/s);
assert.match(css, /\.native-app-shell \.mobile-nav\s*\{[^}]*position: fixed/s);
assert.match(css, /backdrop-filter: saturate\(190%\) blur\(28px\)/);
assert.match(css, /env\(safe-area-inset-bottom\)/);
assert.match(css, /\.native-app-shell \.mobile-nav button\.active small/);
assert.match(css, /prefers-reduced-motion: reduce/);
assert.match(css, /\.native-app-shell \.bottom-action-bar \{ bottom: calc\(94px/);

assert.equal(pkg.scripts['test:apple-home'], 'node scripts/apple-home-smoke-test.mjs');
assert.match(pkg.scripts.build, /test:apple-home/);

console.log('Apple home, local-time greeting, navigation and floating dock smoke tests passed.');
