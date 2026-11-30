/**
 * DV Navigator access rules shared by the browser UI, server routes and tests.
 * Higher tiers include lower tiers. Expired/future entitlements never grant access.
 */
export const DV_ACCESS_TIERS = Object.freeze({
  PHOTO_PASS: 'photo_pass',
  PREMIUM: 'premium',
  WINNER_PLUS: 'winner_plus',
});

export function hasActiveTier(entitlements, tier, now = Date.now()) {
  if (!Array.isArray(entitlements)) return false;
  return entitlements.some((item) => {
    if (item?.tier !== tier) return false;
    const expiry = Date.parse(item?.expires_at || '');
    const start = item?.starts_at ? Date.parse(item.starts_at) : Number.NEGATIVE_INFINITY;
    return Number.isFinite(expiry) && expiry > now && (!Number.isFinite(start) || start <= now);
  });
}

export function deriveDvAccess(entitlements, isAdmin = false, now = Date.now()) {
  const admin = Boolean(isAdmin);
  const winnerPlus = admin || hasActiveTier(entitlements, DV_ACCESS_TIERS.WINNER_PLUS, now);
  const premium = admin || winnerPlus || hasActiveTier(entitlements, DV_ACCESS_TIERS.PREMIUM, now);
  const photoPass = admin || premium || hasActiveTier(entitlements, DV_ACCESS_TIERS.PHOTO_PASS, now);
  return Object.freeze({ isAdmin: admin, photoPass, premium, winnerPlus });
}

/**
 * Existing higher access blocks a duplicate/lower purchase. A Premium holder may
 * upgrade to Winner Plus; a Photo Pass holder may upgrade to either higher tier.
 */
export function getPurchaseConflictTiers(tier) {
  if (tier === DV_ACCESS_TIERS.PHOTO_PASS) return ['photo_pass', 'premium', 'winner_plus'];
  if (tier === DV_ACCESS_TIERS.PREMIUM) return ['premium', 'winner_plus'];
  if (tier === DV_ACCESS_TIERS.WINNER_PLUS) return ['winner_plus'];
  return [];
}
