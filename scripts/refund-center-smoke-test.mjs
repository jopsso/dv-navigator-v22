import assert from 'node:assert/strict';
import {
  UUID_RE,
  validateEntitlementAction,
  canRefundStarsOrder,
  computeExtendedExpiry,
  entitlementState,
} from '../lib/refund-center.mjs';

const validUser = '123e4567-e89b-42d3-a456-426614174000';
const run = (name, fn) => { fn(); process.stdout.write(`PASS ${name}\n`); };

run('valid UUID is accepted', () => assert.equal(UUID_RE.test(validUser), true));
run('malformed UUID is rejected', () => assert.equal(UUID_RE.test('not-a-uuid'), false));
run('Premium extension accepts 30 days', () => assert.equal(validateEntitlementAction({ userId: validUser, tier: 'premium', action: 'extend', days: 30, reason: 'Support compensation' }).ok, true));
run('Photo Pass extension accepts 7 days', () => assert.equal(validateEntitlementAction({ userId: validUser, tier: 'photo_pass', action: 'extend', days: 7, reason: 'Photo Pass support grant' }).ok, true));
run('Winner Plus extension accepts 365 days', () => assert.equal(validateEntitlementAction({ userId: validUser, tier: 'winner_plus', action: 'extend', days: 365, reason: 'Annual goodwill grant' }).ok, true));
run('extension rejects zero days', () => assert.equal(validateEntitlementAction({ userId: validUser, tier: 'premium', action: 'extend', days: 0, reason: 'Support issue' }).ok, false));
run('extension rejects more than 365 days', () => assert.equal(validateEntitlementAction({ userId: validUser, tier: 'premium', action: 'extend', days: 366, reason: 'Support issue' }).ok, false));
run('unknown tier is rejected', () => assert.equal(validateEntitlementAction({ userId: validUser, tier: 'admin', action: 'extend', days: 30, reason: 'Support issue' }).ok, false));
run('short audit reason is rejected', () => assert.equal(validateEntitlementAction({ userId: validUser, tier: 'premium', action: 'revoke', days: 0, reason: 'bad' }).ok, false));
run('revoke does not require duration', () => assert.equal(validateEntitlementAction({ userId: validUser, tier: 'premium', action: 'revoke', days: 0, reason: 'Customer requested cancellation' }).ok, true));
run('extension is added after a future expiry', () => {
  const now = Date.parse('2026-01-01T00:00:00.000Z');
  assert.equal(computeExtendedExpiry('2026-01-11T00:00:00.000Z', 5, now), '2026-01-16T00:00:00.000Z');
});
run('extension starts from now when old access expired', () => {
  const now = Date.parse('2026-01-11T00:00:00.000Z');
  assert.equal(computeExtendedExpiry('2026-01-01T00:00:00.000Z', 5, now), '2026-01-16T00:00:00.000Z');
});
run('refund requires paid order and Telegram charge id', () => assert.equal(canRefundStarsOrder({ status: 'paid', telegram_payment_charge_id: 'charge-123', telegram_id: '123456' }), true));
run('pending order cannot be refunded', () => assert.equal(canRefundStarsOrder({ status: 'pending', telegram_payment_charge_id: 'charge-123', telegram_id: '123456' }), false));
run('expired entitlements are not active', () => assert.equal(entitlementState('2025-01-01T00:00:00.000Z', Date.parse('2026-01-01T00:00:00.000Z')), 'expired'));
run('future entitlements are active', () => assert.equal(entitlementState('2027-01-01T00:00:00.000Z', Date.parse('2026-01-01T00:00:00.000Z')), 'active'));

console.log('All 15 Refund Center smoke tests passed.');
