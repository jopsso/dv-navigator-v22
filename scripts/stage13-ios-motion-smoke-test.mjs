import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../app/design-system.css', import.meta.url), 'utf8');
const marker = '/* Stage 13 — iOS Motion layer.';
const stageStart = css.lastIndexOf(marker);

assert.notEqual(stageStart, -1, 'Stage 13 motion layer must exist');
const stage = css.slice(stageStart);

for (const rule of [
  '--ios-spring: cubic-bezier(.16,1,.3,1);',
  '-webkit-tap-highlight-color: transparent;',
  'button:focus-visible, a:focus-visible, [role="button"]:focus-visible',
  '.nav-active-indicator {',
  '@media (hover: none) and (pointer: coarse)',
  '@media (prefers-reduced-motion: reduce)',
]) {
  assert.ok(stage.includes(rule), `Missing Stage 13 rule: ${rule}`);
}

const reducedMotion = stage.slice(stage.indexOf('@media (prefers-reduced-motion: reduce)'));
assert.ok(reducedMotion.includes('animation: none !important;'), 'Reduced-motion mode must disable animation');
assert.ok(reducedMotion.includes('transition: none !important;'), 'Reduced-motion mode must disable transitions');

console.log('All Stage 13 iOS motion smoke checks passed.');
