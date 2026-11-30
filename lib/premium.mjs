export function hasActiveTier(entitlements, tier, now = Date.now()) {
  return (Array.isArray(entitlements) ? entitlements : []).some((item) => {
    if (item?.tier !== tier || !Number.isFinite(Date.parse(item.expires_at)) || Date.parse(item.expires_at) <= now) return false;
    const startsAt = item?.starts_at ? Date.parse(item.starts_at) : Number.NEGATIVE_INFINITY;
    return !Number.isFinite(startsAt) || startsAt <= now;
  });
}

export function hasPhotoPassAccess(entitlements, now = Date.now()) {
  return hasActiveTier(entitlements, 'photo_pass', now)
    || hasPremiumAccess(entitlements, now);
}

export function hasPremiumAccess(entitlements, now = Date.now()) {
  return hasActiveTier(entitlements, 'premium', now) || hasActiveTier(entitlements, 'winner_plus', now);
}

export function hasWinnerPlusAccess(entitlements, now = Date.now()) {
  return hasActiveTier(entitlements, 'winner_plus', now);
}

export function validateStarsPayment(order, payment, telegramId) {
  if (!order || !payment) return { ok: false, reason: 'missing_order_or_payment' };
  if (String(order.telegram_id) !== String(telegramId)) return { ok: false, reason: 'telegram_user_mismatch' };
  if (order.status !== 'pending') return { ok: false, reason: 'order_not_pending' };
  if (order.currency !== 'XTR' || payment.currency !== 'XTR') return { ok: false, reason: 'wrong_currency' };
  if (Number(order.amount_stars) !== Number(payment.total_amount)) return { ok: false, reason: 'amount_mismatch' };
  if (!payment.telegram_payment_charge_id) return { ok: false, reason: 'missing_charge_id' };
  return { ok: true };
}

export function isStarsPaymentsEnabled(serverValue) {
  return serverValue === 'true';
}
