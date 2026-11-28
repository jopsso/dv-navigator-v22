import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const page = readFileSync(resolve(root, 'app/page.js'), 'utf8');
const journeyCard = readFileSync(resolve(root, 'app/components/PersonalJourneyCard.js'), 'utf8');
const css = readFileSync(resolve(root, 'app/globals.css'), 'utf8');

const homeStart = page.indexOf("{section === 'home' && <div className={");
const homeEnd = page.indexOf("{section === 'tools' &&", homeStart);
assert.ok(homeStart >= 0 && homeEnd > homeStart, 'Homepage route block must exist.');
const home = page.slice(homeStart, homeEnd);

assert.match(home, /<PersonalJourneyCard journey=\{personalJourney\}/, 'Dashboard must render the reusable next-step card.');
assert.match(journeyCard, /home-focus-card/, 'Reusable journey card must preserve the established dashboard styles.');
assert.match(home, /personalJourney\.type === 'winner'/, 'Dashboard copy must distinguish the post-selection route.');
assert.match(home, /onOpen=\{openPersonalJourney\}/, 'The next-step action must open the resolved journey destination.');
assert.match(journeyCard, /onClick=\{onOpen\}/, 'The reusable journey card must invoke its navigation callback.');
assert.match(journeyCard, /role="progressbar"/, 'Journey progress must expose accessible progress semantics.');
assert.match(home, /OFFICIAL_DV_INSTRUCTIONS/, 'Official instructions must remain directly reachable.');
assert.match(home, /currentProgram\?\.cycle/, 'The authoritative program-status panel must remain visible.');
assert.match(home, /filteredNews\.slice\(0, 3\)/, 'The latest-news preview must remain available.');
assert.doesNotMatch(home, /progress-panel|home-next-step/, 'Duplicate dashboard progress panels must not return.');

assert.match(css, /\.home-dashboard \.home-hero-focused/, 'Focused hero styles must exist.');
assert.match(css, /\.home-focus-card/, 'Next-step card styles must exist.');
assert.match(css, /@media \(max-width:700px\)[\s\S]*?\.home-focus-card/, 'The next-step card must have mobile-specific styles.');

console.log('All 12 homepage dashboard smoke checks passed.');
