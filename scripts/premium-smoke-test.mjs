import assert from 'node:assert/strict';
import { hasActiveTier, hasPhotoPassAccess, hasPremiumAccess, hasWinnerPlusAccess, validateStarsPayment, isStarsPaymentsEnabled } from '../lib/premium.mjs';

const now = Date.parse('2026-11-26T18:00:00.000Z');
const activePhotoPass = [{ tier: 'photo_pass', starts_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-12-26T18:00:00.000Z' }];
const activePremium = [{ tier: 'premium', expires_at: '2026-12-26T18:00:00.000Z' }];
const activeWinner = [{ tier: 'winner_plus', expires_at: '2026-12-26T18:00:00.000Z' }];
const expired = [{ tier: 'premium', expires_at: '2026-11-25T18:00:00.000Z' }];

const tests = [
  ['active photo pass tier', () => assert.equal(hasActiveTier(activePhotoPass, 'photo_pass', now), true)],
  ['Photo Pass unlocks photo export', () => assert.equal(hasPhotoPassAccess(activePhotoPass, now), true)],
  ['Photo Pass does not unlock Premium', () => assert.equal(hasPremiumAccess(activePhotoPass, now), false)],
  ['Premium includes Photo Pass', () => assert.equal(hasPhotoPassAccess(activePremium, now), true)],
  ['Winner Plus includes Photo Pass', () => assert.equal(hasPhotoPassAccess(activeWinner, now), true)],
  ['active premium tier', () => assert.equal(hasActiveTier(activePremium, 'premium', now), true)],
  ['expired entitlement is inactive', () => assert.equal(hasActiveTier(expired, 'premium', now), false)],
  ['winner plus also unlocks premium', () => assert.equal(hasPremiumAccess(activeWinner, now), true)],
  ['premium does not unlock winner plus', () => assert.equal(hasWinnerPlusAccess(activePremium, now), false)],
  ['winner plus access is recognized', () => assert.equal(hasWinnerPlusAccess(activeWinner, now), true)],
  ['payment amount and currency match', () => assert.equal(validateStarsPayment({ telegram_id: '123', status: 'pending', currency: 'XTR', amount_stars: 299 }, { currency: 'XTR', total_amount: 299, telegram_payment_charge_id: 'charge-1' }, '123').ok, true)],
  ['wrong Telegram user is rejected', () => assert.equal(validateStarsPayment({ telegram_id: '123', status: 'pending', currency: 'XTR', amount_stars: 299 }, { currency: 'XTR', total_amount: 299, telegram_payment_charge_id: 'charge-1' }, '456').reason, 'telegram_user_mismatch')],
  ['wrong currency is rejected', () => assert.equal(validateStarsPayment({ telegram_id: '123', status: 'pending', currency: 'XTR', amount_stars: 299 }, { currency: 'USD', total_amount: 299, telegram_payment_charge_id: 'charge-1' }, '123').reason, 'wrong_currency')],
  ['wrong amount is rejected', () => assert.equal(validateStarsPayment({ telegram_id: '123', status: 'pending', currency: 'XTR', amount_stars: 299 }, { currency: 'XTR', total_amount: 300, telegram_payment_charge_id: 'charge-1' }, '123').reason, 'amount_mismatch')],
  ['duplicate order is rejected', () => assert.equal(validateStarsPayment({ telegram_id: '123', status: 'paid', currency: 'XTR', amount_stars: 299 }, { currency: 'XTR', total_amount: 299, telegram_payment_charge_id: 'charge-1' }, '123').reason, 'order_not_pending')],
  ['missing charge id is rejected', () => assert.equal(validateStarsPayment({ telegram_id: '123', status: 'pending', currency: 'XTR', amount_stars: 299 }, { currency: 'XTR', total_amount: 299 }, '123').reason, 'missing_charge_id')],
  ['payments are disabled unless explicitly enabled', () => assert.equal(isStarsPaymentsEnabled('false'), false)],
  ['payments can be enabled explicitly', () => assert.equal(isStarsPaymentsEnabled('true'), true)],
];

for (const [name, test] of tests) {
  test();
  process.stdout.write(`PASS ${name}\n`);
}
process.stdout.write(`All ${tests.length} Premium smoke tests passed.\n`);
