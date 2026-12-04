export const SEASON_END_DATE = '2027-01-15T23:59:59Z';

export const DV_PLANS = Object.freeze({
  free: Object.freeze({
    planId: 'free',
    title: 'Бесплатный',
    priceStars: 0,
    oldPriceStars: null,
    durationType: 'permanent',
    durationDays: null,
    maxProfiles: 0,
    aiQuotaType: 'lifetime',
    aiQuotaLimit: 2,
    libraryAccess: 'intro',
    photoMode: 'diagnostic_only',
    winnerCenterAccess: false,
    accessTier: null,
    purchaseRank: 0,
    active: true,
  }),
  solo_season: Object.freeze({
    planId: 'solo_season',
    title: '1 Заявитель',
    priceStars: 249,
    oldPriceStars: null,
    durationType: 'season',
    durationDays: null,
    maxProfiles: 1,
    aiQuotaType: 'lifetime_bonus',
    aiQuotaLimit: 5,
    libraryAccess: 'pre_entry',
    photoMode: 'export_single',
    winnerCenterAccess: false,
    accessTier: 'photo_pass',
    purchaseRank: 10,
    active: true,
    description: 'Полный сезон DV-2027 для одного заявителя.',
  }),
  family_season: Object.freeze({
    planId: 'family_season',
    title: 'Семья + AI',
    priceStars: 399,
    oldPriceStars: 499,
    durationType: 'season',
    durationDays: null,
    maxProfiles: 8,
    aiQuotaType: 'daily',
    aiQuotaLimit: 20,
    libraryAccess: 'full',
    photoMode: 'export_family',
    winnerCenterAccess: false,
    accessTier: 'premium',
    purchaseRank: 20,
    active: true,
    description: 'Полный сезон DV-2027 для семьи до 8 человек.',
  }),
  winner_60d: Object.freeze({
    planId: 'winner_60d',
    title: 'Winner Plus',
    priceStars: 1499,
    oldPriceStars: null,
    durationType: 'days',
    durationDays: 60,
    maxProfiles: 8,
    aiQuotaType: 'daily',
    aiQuotaLimit: 30,
    libraryAccess: 'full',
    photoMode: 'export_family',
    winnerCenterAccess: true,
    accessTier: 'winner_plus',
    purchaseRank: 30,
    active: true,
    description: 'Расширенный маршрут после отбора на 60 дней.',
  }),
  agency_pack_25: Object.freeze({
    planId: 'agency_pack_25',
    title: 'Агентство 25',
    priceStars: 2499,
    oldPriceStars: null,
    durationType: 'days',
    durationDays: 30,
    maxProfiles: 25,
    aiQuotaType: 'daily',
    aiQuotaLimit: 50,
    libraryAccess: 'full',
    photoMode: 'export_agency',
    winnerCenterAccess: false,
    accessTier: 'premium',
    purchaseRank: 40,
    active: true,
    description: 'Клиентский пакет агентства на 30 дней.',
  }),
});

export const PAID_PLAN_IDS = Object.freeze(
  Object.keys(DV_PLANS).filter((planId) => planId !== 'free'),
);

const LEGACY_TIER_TO_PLAN = Object.freeze({
  photo_pass: 'solo_season',
  premium: 'family_season',
  winner_plus: 'winner_60d',
});

export function isDvPlanId(value) {
  return typeof value === 'string' && Object.hasOwn(DV_PLANS, value);
}

export function getDvPlan(planId) {
  return isDvPlanId(planId) ? DV_PLANS[planId] : null;
}

export function resolveEntitlementPlanId(entitlement) {
  if (isDvPlanId(entitlement?.plan_id)) return entitlement.plan_id;
  return LEGACY_TIER_TO_PLAN[entitlement?.tier] || 'free';
}

export function getActiveEntitlements(entitlements, now = Date.now()) {
  return (Array.isArray(entitlements) ? entitlements : []).filter((item) => {
    const expiry = Date.parse(item?.expires_at || '');
    const start = item?.starts_at ? Date.parse(item.starts_at) : Number.NEGATIVE_INFINITY;
    return (!item?.status || item.status === 'active')
      && Number.isFinite(expiry) && expiry > now && (!Number.isFinite(start) || start <= now);
  });
}

export function canPurchaseDvPlan(targetPlanId, entitlements, now = Date.now()) {
  const target = getDvPlan(targetPlanId);
  if (!target || targetPlanId === 'free' || !target.active) return false;

  const active = getActiveEntitlements(entitlements, now);
  if (!active.length) return true;

  const currentPlanIds = active.map(resolveEntitlementPlanId);
  if (currentPlanIds.includes(targetPlanId)) return false;

  // Agency and Winner Plus are distinct business cases. Do not silently trade
  // the Winner Center for more client slots, or the client pack for Winner Plus.
  if ((targetPlanId === 'agency_pack_25' && currentPlanIds.includes('winner_60d'))
    || (targetPlanId === 'winner_60d' && currentPlanIds.includes('agency_pack_25'))) {
    return false;
  }

  const highestCurrentRank = Math.max(
    ...currentPlanIds.map((planId) => getDvPlan(planId)?.purchaseRank || 0),
  );
  return target.purchaseRank > highestCurrentRank;
}

export function getAiQuotaConfig(entitlements, now = Date.now()) {
  const active = getActiveEntitlements(entitlements, now)
    .sort((a, b) => {
      const aPlan = getDvPlan(resolveEntitlementPlanId(a));
      const bPlan = getDvPlan(resolveEntitlementPlanId(b));
      return (bPlan?.purchaseRank || 0) - (aPlan?.purchaseRank || 0);
    });

  const entitlement = active[0] || null;
  const planId = entitlement ? resolveEntitlementPlanId(entitlement) : 'free';
  const plan = getDvPlan(planId) || DV_PLANS.free;

  // Historic 30-day products predate the five-plan catalog. Preserve their
  // established 20/day allowance instead of retroactively upgrading it.
  if (entitlement && !isDvPlanId(entitlement.plan_id)) {
    if (entitlement.tier === 'premium' || entitlement.tier === 'winner_plus') {
      return { planId: 'legacy_' + entitlement.tier, quotaType: 'daily', quotaLimit: 20, entitlement };
    }
    return { planId: 'legacy_photo_pass', quotaType: 'daily', quotaLimit: 2, entitlement };
  }

  return {
    planId,
    quotaType: plan.aiQuotaType,
    quotaLimit: plan.aiQuotaLimit,
    entitlement,
  };
}
