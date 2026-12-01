import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getThemeChromeColors, resolveThemeMode } from '../lib/theme-mode.mjs';

const read = (path) => readFileSync(path, 'utf8');
const provider = read('app/GlobalProvider.js');
const layout = read('app/layout.js');
const css = read('app/design-system.css');

assert.equal(resolveThemeMode('dark', false), 'dark', 'Telegram dark mode must win over a light system theme');
assert.equal(resolveThemeMode('light', true), 'light', 'Telegram light mode must win over a dark system theme');
assert.equal(resolveThemeMode(undefined, true), 'dark', 'System dark mode is the fallback outside Telegram');
assert.equal(resolveThemeMode(undefined, false), 'light', 'System light mode is the fallback outside Telegram');

assert.deepEqual(getThemeChromeColors('dark'), {
  background: '#000000',
  header: '#000000',
  bottomBar: '#000000',
});
assert.deepEqual(getThemeChromeColors('light'), {
  background: '#EDF2EF',
  header: '#F2F2F7',
  bottomBar: '#EDF2EF',
});

assert.match(provider, /resolveThemeMode\(telegramApp\?\.colorScheme/);
assert.match(provider, /onEvent\?\.\('themeChanged', syncTheme\)/);
assert.match(provider, /offEvent\?\.\('themeChanged', syncTheme\)/);
assert.match(provider, /setBackgroundColor/);
assert.match(provider, /setHeaderColor/);
assert.match(provider, /setBottomBarColor/);
assert.match(layout, /name="color-scheme" content="light dark"/);
assert.match(css, /html\[data-dv-theme="dark"\]/);
assert.match(css, /:root\s*\{[\s\S]*?--bg:\s*#f6f8f5;/, 'Original light palette remains the default');
assert.match(css, /--surface:\s*#ffffff;/, 'Original light card surfaces remain intact');
assert.match(css, /--bg:\s*#000000/);
assert.match(layout, /themeColor:\s*'#F2F2F7'/, 'The initial light Telegram chrome color remains unchanged');
assert.match(provider, /if \(previousTheme === null\) html\.removeAttribute\('data-dv-theme'\)/);
assert.match(css, /--surface:\s*#1C1C1E/);
assert.match(css, /--brand-blue:\s*#0A84FF/);
assert.match(css, /\.service-workspace--assistant \.dv-assistant-composer/);

console.log('Theme mode checks passed (Telegram priority, system fallback, chrome sync, OLED tokens).');


// Regression guard: the shell has its own legacy light token scope. Dark mode
// must override it locally, and the fixed dock must defeat its light !important.
const nativeDarkTokens = css.match(/html\[data-dv-theme="dark"\]\s+\.native-app-shell\s*\{([\s\S]*?)\}/);
assert.ok(nativeDarkTokens, 'Native shell must declare its own OLED token scope');
assert.match(nativeDarkTokens[1], /--surface:\s*#1C1C1E/);
assert.match(nativeDarkTokens[1], /--ink:\s*#FFFFFF/);
assert.match(nativeDarkTokens[1], /--bg:\s*#000000/);
assert.match(css, /html\[data-dv-theme="dark"\]\s+\.native-app-shell\s+\.mobile-nav\s*\{[\s\S]*?background:\s*rgba\(28, 28, 30, 0\.88\)\s*!important/);
assert.match(css, /hero-card\.personal-journey-card\s*\{[\s\S]*?background:\s*#1C1C1E\s*!important/);
assert.match(css, /native-check-row\s*\{[\s\S]*?background:\s*#1C1C1E\s*!important/);
assert.match(css, /native-premium-center\s*\{[\s\S]*?--surface:\s*#1C1C1E/);

console.log('Native OLED override checks passed (shell tokens, grouped surfaces, journey card, glass dock, checklist).');


// Full-scope regression guard for public sections, legal content and the bundled admin screens.
const premiumCss = read('app/monetization-native.css');
const analyticsCss = read('app/admin/analytics/analytics.css');
const refundsCss = read('app/admin/refunds/refunds.css');
const paymentsCss = read('app/admin/payments/header-links.css');

assert.match(css, /home-focus-card\\.personal-journey-card\\s*>\\s*button\\.home-focus-button[\\s\\S]*?background-color:\\s*#0A84FF\\s*!important/);
assert.match(css, /terms-page-card[\\s\\S]*?background:\\s*#1C1C1E\\s*!important/);
assert.match(css, /native-preparation-reminder \\.list-icon[\\s\\S]*?background:\\s*#2C2C2E\\s*!important/);
assert.match(css, /native-library-locked-panel \\.bento-icon[\\s\\S]*?background:\\s*#2C2C2E\\s*!important/);
assert.match(premiumCss, /html\\[data-dv-theme="dark"\\][\\s\\S]*?quick-purchase-products[\\s\\S]*?background: #1C1C1E !important/);
assert.match(analyticsCss, /html\\[data-dv-theme="dark"\\][\\s\\S]*?\\.aa-section[\\s\\S]*?background:#1C1C1E !important/);
assert.match(refundsCss, /html\\[data-dv-theme="dark"\\][\\s\\S]*?\\.rc-workspace[\\s\\S]*?background:#1C1C1E !important/);
assert.match(paymentsCss, /html\\[data-dv-theme="dark"\\]/);

console.log('All-section OLED regression checks passed (public pages, legal, admin, Premium and native inline surfaces).');
