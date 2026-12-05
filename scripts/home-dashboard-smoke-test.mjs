import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const page = read('app/page.js');
const css = read('app/home.css');
const globalCss = read('app/design-system.css');
const helper = read('lib/preparation-progress.mjs');

assert.match(page, /lg-island/);
assert.match(page, /lg-hero-pass/);
assert.match(page, /lg-studio-stage/);
assert.match(page, /lg-readiness-dock/);
assert.match(page, /lg-bento-dock/);
assert.match(page, /lg-family-pass/);
assert.match(page, /lg-ticker-rail/);
assert.match(page, /import '\.\/home\.css';/);
assert.equal((page.match(/id: '(?:ivannikov-hearing|passport-fee-rules|why-cycle)'/g) || []).length, 3);
assert.doesNotMatch(page, /DV-2026|PersonalJourneyCard|ios-app-grid/);
assert.ok(page.includes('Почему ближайший цикл называется DV-2027, а не DV-2028'));
assert.match(page, /impactOccurred\('light'\)/);
assert.match(css, /padding-top:\s*max\(12px,\s*env\(safe-area-inset-top\)\)/);
assert.match(css, /padding-bottom:\s*calc\(116px \+ env\(safe-area-inset-bottom\)\)/);
assert.match(css, /min-height:\s*var\(--tg-viewport-stable-height,\s*100dvh\)/);
assert.match(css, /margin-inline:\s*-16px;/);
assert.match(css, /flex:\s*0 0 74%;/);
assert.match(css, /width:\s*clamp\(74px,\s*21vw,\s*90px\);/);
assert.match(css, /\.lg-title/);
assert.match(globalCss, /--lg-canvas-bg:\s*#F4F6FA;/);
assert.match(helper, /'eligibility', 'passport', 'family', 'photo', 'fee'/);
assert.ok(css.includes('html[data-dv-theme="dark"] .lg-sheet'));

console.log('Liquid Glass home dashboard structure, 5-step progress and layout regression checks passed.');
