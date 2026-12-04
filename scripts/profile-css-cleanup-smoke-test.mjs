import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const page = read('app/profile/page.js');
const css = read('app/design-system.css');
const routeCss = read('app/profile/profile.css');

assert.ok(page.includes("import './profile.css'"));
assert.ok(page.includes('profile-v2-page'));
assert.ok(routeCss.includes('.profile-v2-page'));
assert.doesNotMatch(css, /Stage 10 — Profile as a personal DV control center/);
assert.doesNotMatch(css, /Apple Profile — iOS Settings groups/);
assert.doesNotMatch(css, /native-profile/i);
assert.doesNotMatch(css, /\.profile-hero|\.profile-summary-card|\.profile-next-step/);
assert.match(css, /\.profile-admin-panel/);
assert.match(css, /\.native-premium-center \.native-product-card/);
console.log('Obsolete Profile CSS cleanup checks passed.');
