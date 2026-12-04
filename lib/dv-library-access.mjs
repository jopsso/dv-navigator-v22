const GUIDE_GROUPS = Object.freeze({
  intro: ['photo'],
  pre_entry: ['photo','eligibility','entry-rules','anti-scam'],
  full: ['photo','eligibility','entry-rules','anti-scam','documents','ds260','interview','medical'],
});

const LEGACY_PLAN_IDS = Object.freeze({
  photo_pass: 'legacy_photo_pass',
  premium: 'family_season',
  winner_plus: 'winner_60d',
});

export function normalizeLibraryPlanId(planId, entitlements = []) {
  if (['free','solo_season','family_season','winner_60d','agency_pack_25','legacy_photo_pass'].includes(planId)) return planId;
  const entitlement = (Array.isArray(entitlements) ? entitlements : [])
    .slice()
    .sort((a,b) => Date.parse(b?.expires_at || 0) - Date.parse(a?.expires_at || 0))[0];
  return LEGACY_PLAN_IDS[entitlement?.tier] || 'free';
}

export function getUnlockedGuideIds(planId, isAdmin = false) {
  if (isAdmin) return [...GUIDE_GROUPS.full];
  const normalized = normalizeLibraryPlanId(planId);
  const access = normalized === 'solo_season'
    ? 'pre_entry'
    : ['family_season','winner_60d','agency_pack_25'].includes(normalized)
      ? 'full'
      : 'intro';
  return [...GUIDE_GROUPS[access]];
}

export function getGuideForPlan(guide, planId, isAdmin = false) {
  const unlocked = getUnlockedGuideIds(planId, isAdmin).includes(guide.id);
  if (unlocked) return { ...guide, preview: false, locked: false, requiredPlan: null };
  const firstChapter = Array.isArray(guide.sections) ? guide.sections.slice(0,1) : [];
  const lead = firstChapter[0]?.paragraphs?.[0] || guide.summary || '';
  const postSelectionGuides = new Set(['documents','ds260','interview','medical']);
  const requiredPlan = postSelectionGuides.has(guide.id)
    || ['selected','winner','after-selection','after_selection'].includes(guide.stage)
    ? 'family_season'
    : 'solo_season';
  return {
    id: guide.id,
    number: guide.number,
    stage: guide.stage,
    accent: guide.accent,
    icon: guide.icon,
    keywords: guide.keywords,
    category: guide.category,
    title: guide.title,
    summary: guide.summary,
    lead,
    readingMinutes: guide.readingMinutes,
    lastReviewed: guide.lastReviewed,
    preview: true,
    locked: true,
    requiredPlan,
    sections: firstChapter,
    sources: [],
  };
}

export function getGuidesForPlan(guides, planId, isAdmin = false) {
  return (Array.isArray(guides) ? guides : []).map(guide => getGuideForPlan(guide, planId, isAdmin));
}

export function getGuideCatalogForPlan(guides, planId, isAdmin = false) {
  return getGuidesForPlan(guides, planId, isAdmin).map(guide => guide.locked
    ? { ...guide, sections: [], sources: [] }
    : guide
  );
}
