import assert from 'node:assert/strict';
import { deriveDvAccess, hasActiveTier, getNextAccessBoundary } from '../lib/access-control.mjs';

const now = Date.parse('2026-12-04T12:00:00.000Z');
const photoPass = [{ tier: 'photo_pass', starts_at: '2026-12-01T00:00:00.000Z', expires_at: '2027-01-15T23:59:59.000Z' }];
const premium = [{ tier: 'premium', starts_at: '2026-12-01T00:00:00.000Z', expires_at: '2027-01-15T23:59:59.000Z' }];
const winner = [{ tier: 'winner_plus', starts_at: '2026-12-01T00:00:00.000Z', expires_at: '2027-01-15T23:59:59.000Z' }];
const expired = [{ tier: 'premium', starts_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-11-30T23:59:59.000Z' }];
const future = [{ tier: 'premium', starts_at: '2026-12-10T00:00:00.000Z', expires_at: '2027-01-15T23:59:59.000Z' }];

const checks = [
  ['Photo Pass unlocks photo export only', () => assert.deepEqual(deriveDvAccess(photoPass, false, now), { isAdmin: false, photoPass: true, premium: false, winnerPlus: false })],
  ['Premium includes Photo Pass', () => assert.deepEqual(deriveDvAccess(premium, false, now), { isAdmin: false, photoPass: true, premium: true, winnerPlus: false })],
  ['Winner Plus includes all lower tiers', () => assert.deepEqual(deriveDvAccess(winner, false, now), { isAdmin: false, photoPass: true, premium: true, winnerPlus: true })],
  ['expired entitlement grants no access', () => assert.equal(hasActiveTier(expired, 'premium', now), false)],
  ['future entitlement does not grant early access', () => assert.equal(hasActiveTier(future, 'premium', now), false)],
  ['missing expiry never grants access', () => assert.equal(hasActiveTier([{ tier: 'premium' }], 'premium', now), false)],
  ['admin receives all access tiers', () => assert.deepEqual(deriveDvAccess([], true, now), { isAdmin: true, photoPass: true, premium: true, winnerPlus: true })],
  ['active entitlement schedules its expiry boundary', () => assert.equal(getNextAccessBoundary(premium, now), Date.parse('2027-01-15T23:59:59.000Z'))],
  ['future entitlement schedules its start boundary', () => assert.equal(getNextAccessBoundary(future, now), Date.parse('2026-12-10T00:00:00.000Z'))],
  ['expired entitlement does not schedule a timer', () => assert.equal(getNextAccessBoundary(expired, now), null)],
];

for (const [name, run] of checks) {
  run();
  process.stdout.write('PASS ' + name + '\n');
}
process.stdout.write('All ' + checks.length + ' active access-control smoke tests passed.\n');
