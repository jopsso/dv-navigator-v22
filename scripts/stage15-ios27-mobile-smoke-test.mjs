import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../app/design-system.css', import.meta.url), 'utf8');
const layout = await readFile(new URL('../app/layout.js', import.meta.url), 'utf8');
const marker = '/* Stage 15 — iOS 27 mobile readability and cool Liquid Glass palette.';
const start = css.lastIndexOf(marker);
assert.notEqual(start, -1, 'Stage 15 mobile readability layer must exist');
const stage = css.slice(start);

const required = [
  '--ios27-canvas: #f2f4f8',
  '--ios27-accent: #0a84ff',
  '--ios27-indigo: #5856d6',
  '--green: #0868c9',
  'font-family: -apple-system',
  '.app-shell .main-area .content-wrap .hero-panel',
  '.app-shell .mobile-nav',
  'grid-template-columns: repeat(2,minmax(0,1fr))',
  'min-height: 48px',
  'font-size: 16px',
  '@media (max-width: 380px)',
  '@media (prefers-reduced-transparency: reduce)',
  '@media (prefers-reduced-motion: reduce)',
  '@media (forced-colors: active)',
];

for (const token of required) {
  assert.ok(stage.includes(token), `Missing Stage 15 requirement: ${token}`);
}

const mobileStart = stage.indexOf('@media (max-width: 700px)');
const mobileEnd = stage.indexOf('@media (max-width: 380px)', mobileStart);
assert.ok(mobileStart >= 0 && mobileEnd > mobileStart, 'Mobile layout rules must be explicit');
const mobile = stage.slice(mobileStart, mobileEnd);
assert.ok(mobile.includes('.page-heading h1'), 'Mobile page title typography must be covered');
assert.ok(mobile.includes('.section-title-row h2'), 'Mobile section typography must be covered');
assert.ok(mobile.includes('.tool-card'), 'Mobile tool cards must be covered');
assert.ok(mobile.includes('.mobile-nav button'), 'Mobile navigation touch targets must be covered');

assert.ok(!layout.includes('fonts.googleapis.com'), 'External web font dependency should be removed');
assert.ok(layout.includes("themeColor: '#f2f4f8'"), 'Browser theme color should match the new palette');

console.log('All Stage 15 iOS mobile readability and palette smoke checks passed.');
