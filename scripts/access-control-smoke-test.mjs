import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deriveDvAccess, hasActiveTier, getNextAccessBoundary, getPurchaseConflictTiers } from '../lib/access-control.mjs';

const now = Date.parse('2026-11-27T12:00:00.000Z');
const activePhotoPass = [{ tier: 'photo_pass', starts_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-12-01T00:00:00.000Z' }];
const activePremium = [{ tier: 'premium', starts_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-12-01T00:00:00.000Z' }];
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
  ['active Premium includes Photo Pass', () => assert.deepEqual(deriveDvAccess(activePremium, false, now), { isAdmin: false, photoPass: true, premium: true, winnerPlus: false })],
  ['active Premium does not unlock Winner Center', () => assert.equal(deriveDvAccess(activePremium, false, now).winnerPlus, false)],
  ['active Winner Plus includes all lower tiers', () => assert.deepEqual(deriveDvAccess(activeWinner, false, now), { isAdmin: false, photoPass: true, premium: true, winnerPlus: true })],
  ['expired Premium grants no access', () => assert.equal(deriveDvAccess(expiredPremium, false, now).premium, false)],
  ['future Premium grants no access', () => assert.equal(deriveDvAccess(futurePremium, false, now).premium, false)],
  ['expired Photo Pass grants no photo access', () => assert.equal(deriveDvAccess([{ tier: 'photo_pass', starts_at: '2026-10-01T00:00:00.000Z', expires_at: '2026-11-01T00:00:00.000Z' }], false, now).photoPass, false)],
  ['admin bypasses all paid tier requirements', () => assert.deepEqual(deriveDvAccess([], true, now), { isAdmin: true, photoPass: true, premium: true, winnerPlus: true })],
  ['unknown tiers do not grant access', () => assert.equal(deriveDvAccess([{ tier: 'enterprise', expires_at: '2027-01-01T00:00:00.000Z' }], false, now).premium, false)],
  ['missing expiry does not grant access', () => assert.equal(hasActiveTier([{ tier: 'premium' }], 'premium', now), false)],
  ['active entitlement schedules its expiry boundary', () => assert.equal(getNextAccessBoundary(activePremium, now), Date.parse('2026-12-01T00:00:00.000Z'))],
  ['future entitlement schedules its start boundary', () => assert.equal(getNextAccessBoundary(futurePremium, now), Date.parse('2026-12-01T00:00:00.000Z'))],
  ['nearest future start or expiry wins', () => assert.equal(getNextAccessBoundary([{ starts_at: '2026-12-10T00:00:00.000Z', expires_at: '2026-12-15T00:00:00.000Z' }, { starts_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-11-30T00:00:00.000Z' }], now), Date.parse('2026-11-30T00:00:00.000Z'))],
  ['expired entitlements do not schedule a timer', () => assert.equal(getNextAccessBoundary(expiredPremium, now), null)],
  ['empty entitlement snapshots do not schedule a timer', () => assert.equal(getNextAccessBoundary([], now), null)],

  ['mixed expired and active rows retain valid access', () => assert.equal(deriveDvAccess([...expiredPremium, ...activePremium], false, now).premium, true)],
  ['Photo Pass purchase conflicts with all active tiers', () => assert.deepEqual(getPurchaseConflictTiers('photo_pass'), ['photo_pass', 'premium', 'winner_plus'])],
  ['Premium purchase is blocked by Premium or Winner Plus', () => assert.deepEqual(getPurchaseConflictTiers('premium'), ['premium', 'winner_plus'])],
  ['Premium holder can upgrade to Winner Plus', () => assert.deepEqual(getPurchaseConflictTiers('winner_plus'), ['winner_plus'])],
  ['Winner Center tables retain entitlement-based RLS', () => { assert.match(migration, /dv_winner_profiles/); assert.match(migration, /dv_winner_checklist_items/); assert.match(migration, /dv_has_current_access\('winner_plus'\)/); assert.match(migration, /p_required_tier = 'photo_pass'/); }],
  ['Winner Center static content is not imported into the client app', () => { assert.doesNotMatch(appSource, /from ['"]..\/lib\/winner-center\.mjs['"]/); assert.match(winnerRoute, /WINNER_TASK_GROUPS/); }],
  ['Premium library endpoint verifies entitlement on the server', () => { assert.match(premiumRoute, /userClient\.auth\.getUser/); assert.match(premiumRoute, /deriveDvAccess/); assert.match(premiumRoute, /status: 403/); }],
];

for (const [name, run] of checks) {
  run();
  process.stdout.write(`PASS ${name}\n`);
}
process.stdout.write(`All ${checks.length} access-control smoke tests passed.\n`);
