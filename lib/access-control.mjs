/**
 * DV Navigator access rules shared by the browser UI, server routes and tests.
 * Expired entitlements never grant access. Winner Plus includes Premium.
 */
export const DV_ACCESS_TIERS = Object.freeze({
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
  const winnerPlus = Boolean(isAdmin) || hasActiveTier(entitlements, DV_ACCESS_TIERS.WINNER_PLUS, now);
  const premium = Boolean(isAdmin) || winnerPlus || hasActiveTier(entitlements, DV_ACCESS_TIERS.PREMIUM, now);
  return Object.freeze({ isAdmin: Boolean(isAdmin), premium, winnerPlus });
}
