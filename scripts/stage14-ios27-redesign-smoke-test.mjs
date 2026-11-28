import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../app/design-system.css', import.meta.url), 'utf8');
const marker = '/* Stage 14 — iOS 27-inspired full interface redesign.';
const start = css.lastIndexOf(marker);
assert.notEqual(start, -1, 'Stage 14 redesign layer must exist');
const stage = css.slice(start);

const required = [
  '--ios27-canvas:',
  '--ios27-glass:',
  '--ios27-shadow-raised:',
  '.app-shell .sidebar',
  '.app-shell .topbar',
  '.app-shell .main-area .content-wrap :is(',
  '.hero-panel',
  '.journey-card',
  '.tool-card',
  '.tools-hub-card',
  '.form-card',
  '.status-badge',
  '.progress-track',
  '.check-row',
  '.dv-assistant-panel',
  '.photo-upload-card',
  '.library-guide-card',
  '.premium-product-card',
  '.winner-overview-hero',
  '@supports not ((backdrop-filter: blur(1px))',
  '@media (prefers-reduced-transparency: reduce)',
  '@media (prefers-reduced-motion: reduce)',
  '@media (max-width: 700px)',
];

for (const token of required) {
  assert.ok(stage.includes(token), `Missing full redesign rule: ${token}`);
}

const mobile = stage.slice(stage.indexOf('@media (max-width: 700px)'));
assert.ok(mobile.includes('.tool-card'), 'Mobile layout must cover dashboard cards');
assert.ok(mobile.includes('.form-card'), 'Mobile layout must cover form surfaces');

console.log('All Stage 14 iOS 27 full redesign smoke checks passed.');
