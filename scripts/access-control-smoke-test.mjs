import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deriveDvAccess, hasActiveTier, getPurchaseConflictTiers } from '../lib/access-control.mjs';

const now = Date.parse('2026-11-27T12:00:00.000Z');
const activePhotoPass = [{ tier: 'photo_pass', starts_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-12-01T00:00:00.000Z' }];
const expiredPremium = [{ tier: 'premium', starts_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-12-01T00:00:00.000Z' }];
const activeWinner = [{ tier: 'winner_plus', starts_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-12-01T00:00:00.000Z' }];
const expiredPremium = [{ tier: 'premium', starts_at: '2026-10-01T00:00:00.000Z', expires_at: '2026-11-01T00:00:00.000Z' }];
const futurePremium = [{ tier: 'premium', starts_at: '2026-12-01T00:00:00.000Z', expires_at: '2027-01-01T00:00:00.000Z' }];

const migration = fs.readFileSync(path.resolve('supabase/ACCESS_CONTROL.sql'), 'utf8');
const appSource = fs.readFileSync(path.resolve('app/page.js'), 'utf8');
const premiumRoute = fs.readFileSync(path.resolve('app/api/premium/library/route.js'), 'utf8');
const winnerRoute = fs.readFileSync(path.resolve('app/api/winner-center/content/route.js'), 'utf8');

const checks = [
  ['free user receives no paid access', () => assert.deepEqual(deriveDvAccess([], false, now), { isAdmin: false, photoPass: false, premium: false, winnerPlus: false })],
  ['active Photo Pass unlocks photo export only', () => assert.deepEqual(deriveDvAccess(activePhotoPass, false, now), { isAdmin: false, photoPass: true, premium: false, winnerPlus: false })],
  ['Premium includes Photo Pass', () => assert.equal(deriveDvAccess(activePremium, false, now).photoPass, true)],
  ['Winner Plus includes Photo Pass', () => assert.equal(deriveDvAccess(activeWinner, false, now).photoPass, true)],
  ['Photo Pass purchase conflicts with any paid tier', () => assert.deepEqual(getPurchaseConflictTiers('photo_pass'), ['photo_pass', 'premium', 'winner_plus'])],
  ['Premium purchase conflicts with Premium and Winner Plus', () => assert.deepEqual(getPurchaseConflictTiers('premium'), ['premium', 'winner_plus'])],
  ['Winner Plus remains upgradeable from Premium', () => assert.deepEqual(getPurchaseConflictTiers('winner_plus'), ['winner_plus'])],
  ['active Premium unlocks Premium library', () => assert.equal(deriveDvAccess(activePremium, false, now).premium, true)],
  ['active Premium does not unlock Winner Center', () => assert.equal(deriveDvAccess(activePremium, false, now).winnerPlus, false)],
  ['active Winner Plus unlocks Winner Center', () => assert.equal(deriveDvAccess(activeWinner, false, now).winnerPlus, true)],
  ['Winner Plus includes Premium', () => assert.equal(deriveDvAccess(activeWinner, false, now).premium, true)],
  ['expired Premium grants no access', () => assert.equal(deriveDvAccess(expiredPremium, false, now).premium, false)],
  ['future Premium grants no access', () => assert.equal(deriveDvAccess(futurePremium, false, now).premium, false)],
  ['admin bypasses paid tier requirements', () => assert.deepEqual(deriveDvAccess([], true, now), { isAdmin: true, photoPass: true, premium: true, winnerPlus: true })],
  ['expired Photo Pass grants no access', () => assert.equal(deriveDvAccess([{ tier: 'photo_pass', starts_at: '2026-10-01T00:00:00.000Z', expires_at: '2026-11-01T00:00:00.000Z' }], false, now).photoPass, false)],
  ['unknown tiers do not grant access', () => assert.equal(deriveDvAccess([{ tier: 'enterprise', expires_at: '2027-01-01T00:00:00.000Z' }], false, now).premium, false)],
  ['missing expiry does not grant access', () => assert.equal(hasActiveTier([{ tier: 'premium' }], 'premium', now), false)],
  ['expired rows do not count when mixed with active rows', () => assert.equal(deriveDvAccess([...expiredPremium, ...activePremium], false, now).premium, true)],
  ['admin flag is explicit in returned access state', () => assert.equal(deriveDvAccess([], true, now).isAdmin, true)],
  ['Winner Center tables receive entitlement-based RLS', () => { assert.match(migration, /dv_winner_profiles/); assert.match(migration, /dv_winner_checklist_items/); assert.match(migration, /dv_has_current_access\('winner_plus'\)/); assert.match(migration, /p_required_tier = 'photo_pass'/); }],
  ['Winner Center static content is not imported into the client app', () => { assert.doesNotMatch(appSource, /from ['"]..\/lib\/winner-center\.mjs['"]/); assert.match(winnerRoute, /WINNER_TASK_GROUPS/); }],
  ['Premium library endpoint verifies the entitlement on the server', () => { assert.match(premiumRoute, /admin\.auth\.getUser/); assert.match(premiumRoute, /deriveDvAccess/); assert.match(premiumRoute, /status: 403/); }],
];

for (const [name, run] of checks) {
  run();
  process.stdout.write(`PASS ${name}\n`);
}

process.stdout.write(`All ${checks.length} access-control smoke tests passed.\n`);
