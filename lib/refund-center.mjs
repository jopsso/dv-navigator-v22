export const VALID_TIERS = Object.freeze(['photo_pass', 'premium', 'winner_plus']);
export const VALID_ADMIN_ACCESS_ACTIONS = Object.freeze(['extend', 'revoke']);
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateEntitlementAction(input = {}) {
  const userId = typeof input.userId === 'string' ? input.userId : '';
  const tier = input.tier;
  const action = input.action;
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  const days = Number(input.days);

  if (!UUID_RE.test(userId)) return { ok: false, error: 'Неверный идентификатор пользователя.' };
  if (!VALID_TIERS.includes(tier)) return { ok: false, error: 'Неизвестный тариф.' };
  if (!VALID_ADMIN_ACCESS_ACTIONS.includes(action)) return { ok: false, error: 'Неизвестное действие.' };
  if (reason.length < 5 || reason.length > 500) return { ok: false, error: 'Укажите причину длиной от 5 до 500 символов.' };
  if (action === 'extend' && (!Number.isInteger(days) || days < 1 || days > 365)) {
    return { ok: false, error: 'Продление должно составлять от 1 до 365 дней.' };
  }
  return { ok: true, value: { userId, tier, action, reason, days: action === 'extend' ? days : 0 } };
}

export function canRefundStarsOrder(order) {
  if (!order || order.status !== 'paid' || !order.telegram_payment_charge_id) return false;
  const telegramId = Number(order.telegram_id);
  return Number.isSafeInteger(telegramId) && telegramId > 0;
}

export function computeExtendedExpiry(currentExpiry, days, now = Date.now()) {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new RangeError('days must be between 1 and 365');
  const parsed = currentExpiry ? Date.parse(currentExpiry) : NaN;
  const base = Number.isFinite(parsed) && parsed > now ? parsed : now;
  return new Date(base + days * 24 * 60 * 60 * 1000).toISOString();
}

export function entitlementState(expiresAt, now = Date.now()) {
  const expiry = Date.parse(expiresAt || '');
  return Number.isFinite(expiry) && expiry > now ? 'active' : 'expired';
}
