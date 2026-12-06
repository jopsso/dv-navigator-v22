import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const tokens = read('app/typography.css');
const layout = read('app/layout.js');
const home = read('app/page.js');
const homeDashboard = read('app/components/ReadinessDashboard.jsx');
const profile = read('app/profile/page.js');
const library = read('app/library/page.js');
const reader = read('app/library/[guideId]/page.js');
const tools = read('app/tools/page.js');
const shell = read('app/components/NativeShell.js');
const assistant = read('app/components/DvAssistantPanel.js');
const paywall = read('app/components/PaywallSheetHost.js');
const paywallCss = read('app/components/paywall-sheet.css');
const packageJson = JSON.parse(read('package.json'));
const workflow = read('.github/workflows/e2e.yml');

const expected = {
  display: ['28px', '1.18'],
  h1: ['24px', '1.22'],
  h2: ['20px', '1.25'],
  titleLg: ['16px', '1.30'],
  titleSm: ['15px', '1.32'],
  body: ['16px', '1.55'],
  callout: ['14px', '1.42'],
  sub: ['13px', '1.38'],
  caption: ['12px', '1.35'],
  overline: ['11px', '1.20'],
  badge: ['11px', '1.10'],
  tab: ['10px', '1.10'],
};
for (const [name, [size, leading]] of Object.entries(expected)) {
  assert.ok(tokens.includes(`--t-${name === 'titleLg' ? 'title-lg' : name === 'titleSm' ? 'title-sm' : name}: ${size};`), `missing ${name} size token`);
  assert.ok(tokens.includes(`--t-${name === 'titleLg' ? 'title-lg' : name === 'titleSm' ? 'title-sm' : name}-line-height: ${leading};`), `missing ${name} line-height token`);
}
for (const className of ['t-display','t-h1','t-h2','t-title-lg','t-title-sm','t-body','t-callout','t-sub','t-caption','t-overline','t-badge','t-tab','t-num']) {
  assert.ok(tokens.includes(`.${className} {`), `missing .${className} utility`);
}
assert.ok(layout.includes("import './typography.css';"), 'typography stylesheet must load globally after the app styles');
assert.ok(tokens.includes('-webkit-text-size-adjust: 100%') && tokens.includes('text-size-adjust: 100%'), 'WebView text autosizing must be fixed');
assert.ok(tokens.includes('-webkit-font-smoothing: antialiased') && tokens.includes('-moz-osx-font-smoothing: grayscale'), 'font smoothing must remain enabled');
assert.ok(tokens.includes('font-variant-numeric: tabular-nums'), 'tabular numerals must be available');
assert.ok(tokens.includes('font-feature-settings: "cv02" 1, "cv03" 1, "cv04" 1, "cv11" 1, "tnum" 1;'), 'tabular numerals must preserve the existing Manrope alternates');
assert.ok(!/--lg-|\.lg-/.test(tokens), 'The former Liquid Glass typography and layout overrides must stay removed');
assert.ok(!/font:\s*var\(--t-/.test(tokens), 'tokens must use valid longhand CSS, not invalid font shorthand');

assert.ok(home.includes("import ReadinessDashboard from './components/ReadinessDashboard'"));
assert.ok(home.includes('<ReadinessDashboard'));
assert.ok(homeDashboard.includes('DV Navigator'));
assert.ok(homeDashboard.includes('Проверка допуска'));
assert.ok(homeDashboard.includes('Photo Check'));
assert.ok(homeDashboard.includes('aiBadge || "AI"'));
assert.ok(!/lg-home|lg-island|lg-bento-dock|lg-bento-quota/.test(home + homeDashboard), 'The former Liquid Glass homepage must stay removed');
assert.ok(profile.includes('<h1 className="t-display">Профиль</h1>'));
assert.ok(profile.includes('className="t-title-sm">Сейф и кэш</strong>'));
assert.ok(profile.includes('className="t-h2">'));
assert.ok(library.includes('<h2 className="t-display">Библиотека</h2>'));
assert.ok(library.includes('t-title-sm'));
assert.ok(reader.includes('<h1 className="t-h1">'));
assert.ok(reader.includes('<h2 className="t-h2">'));
assert.ok(reader.includes('guide-reader-current-chapter t-caption t-num'));
assert.ok(reader.includes('guide-reader-disclaimer t-callout'));
assert.ok(library.includes('library-guide-meta t-caption'));
assert.ok(reader.includes('[15, 16, 18]'));
assert.ok(reader.includes('storedSize === 20') && reader.includes("setFontSize(18)"), 'legacy 20px selection should migrate to 18px');
assert.ok(reader.includes("'--guide-line-height': fontSize === 15 ? 1.52 : fontSize === 18 ? 1.58 : 1.55"));
assert.ok(!reader.includes('[16, 18, 20]'), 'obsolete 16/18/20 reader scale must be removed');
assert.ok(tools.includes('<h2 className="t-display">Сервисы</h2>'));
assert.ok(shell.includes('single-page-backbar'));
assert.ok(!/mobile-nav|sidebar|topbar|PremiumNavIcon/.test(shell), 'the new shell must not reintroduce legacy navigation chrome');
assert.ok(assistant.includes('<p className="t-body">{message.text}</p>'));
assert.ok(paywall.includes('dv-paywall-price t-h2 t-num') && paywall.includes('t-sub t-num'), 'Paywall current and former prices must use the numeric scale');
assert.ok(paywall.includes('className="dv-paywall-heading"') && paywall.includes('className="dv-paywall-primary t-title-lg"'));
assert.equal((paywall.match(/className="dv-paywall-primary t-title-lg"/g) || []).length, 3, 'main, Agency and Winner CTAs must use title-lg');
assert.ok(paywall.includes('<h2 id="dv-agency-paywall-title" className="t-h1">'));
assert.ok(paywall.includes('<h2 id="dv-winner-paywall-title" className="t-h1">'));
assert.ok(paywall.includes('className="t-h2 t-num">2 499 ⭐</strong>'));
assert.ok(paywall.includes('className="t-h2 t-num">1 499 ⭐</strong>'));
assert.ok(!paywallCss.includes('font-size:30px; font-weight:800;'), 'Agency and Winner special prices must not override the 20px scale');
assert.ok(!paywallCss.includes('font-size:18px; font-weight:750;'), 'hard-coded Paywall current price must not override the shared 20px token');
assert.equal(packageJson.scripts['test:typography'], 'node scripts/typography-system-smoke-test.mjs');
assert.ok(workflow.includes('npm run test:typography'), 'typography regression must run in CI');

let depth = 0;
for (const ch of tokens) {
  if (ch === '{') depth++;
  else if (ch === '}') depth--;
  assert.ok(depth >= 0, 'typography CSS braces must remain balanced');
}
assert.equal(depth, 0, 'typography CSS braces must balance');
console.log('PASS: all 12 typography tokens and utility classes');
console.log('PASS: Home, Profile, Library, Services, Assistant, tabs and Paywall class wiring');
console.log('PASS: reader 15/16/18 controls, 3 matching line heights and legacy-size migration');
console.log('PASS: WebView text-size guard, smoothing and tabular numerals');
console.log('All typography system checks passed.');
