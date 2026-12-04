import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../../lib/telegram-stars-server';
import { createSupabaseUserClient } from '../../../../lib/telegram-stars-server';
import { getActiveEntitlements, resolveEntitlementPlanId, getDvPlan, getAiQuotaConfig, SEASON_END_DATE } from '../../../../lib/dv-plans.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };

export async function GET(request) {
  const token = readBearerToken(request);
  if (!token) return NextResponse.json({ ok: false, error: 'Требуется авторизация.' }, { status: 401, headers: noStore });

  let userClient;
  let admin;
  try {
    userClient = createSupabaseUserClient(token);
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ ok: false, error: 'Сервис доступа временно недоступен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user?.id) {
    return NextResponse.json({ ok: false, error: 'Сессия истекла. Откройте Mini App через Telegram заново.' }, { status: 401, headers: noStore });
  }

  const { data: account, error: accountError } = await admin
    .from('telegram_accounts')
    .select('telegram_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (accountError || !account) {
    return NextResponse.json({ ok: false, error: 'Telegram-профиль не найден.' }, { status: 403, headers: noStore });
  }

  const { error: seasonSyncError } = await admin.rpc('sync_dv_seasonal_entitlements', {
    p_season_end_at: SEASON_END_DATE,
  });
  if (seasonSyncError) {
    console.error('DV seasonal entitlement refresh failed:', seasonSyncError.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить сезонный доступ.' }, { status: 503, headers: noStore });
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const nextAiResetAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  // Expiry is persisted, not merely hidden by client-side filtering.
  const expiredUpdate = await admin.from('dv_user_entitlements')
    .update({ status: 'expired', updated_at: nowIso })
    .eq('user_id', user.id)
    .eq('status', 'active')
    .lte('expires_at', nowIso);
  if (expiredUpdate.error) {
    console.error('DV expired entitlement update failed:', expiredUpdate.error.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить срок доступа.' }, { status: 503, headers: noStore });
  }

  // Reset daily allowances lazily on first authenticated access after the
  // previous 24-hour window has elapsed.
  const dailyReset = await admin.from('dv_user_entitlements')
    .update({ ai_used_count: 0, ai_reset_at: nextAiResetAt, updated_at: nowIso })
    .eq('user_id', user.id)
    .eq('status', 'active')
    .eq('ai_quota_type', 'daily')
    .lte('starts_at', nowIso)
    .gt('expires_at', nowIso)
    .or('ai_reset_at.is.null,ai_reset_at.lte.' + nowIso);
  if (dailyReset.error) {
    console.error('DV daily AI quota reset failed:', dailyReset.error.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить суточную квоту AI.' }, { status: 503, headers: noStore });
  }

  const [adminResult, entitlementsResult] = await Promise.all([
    userClient.rpc('is_dv_admin'),
    userClient.from('dv_user_entitlements')
      .select('plan_id,tier,status,starts_at,expires_at,max_profiles,used_profiles_count,ai_quota_type,ai_quota_limit,ai_used_count,ai_reset_at,profile_slots')
      .eq('user_id', user.id),
  ]);

  if (adminResult.error || entitlementsResult.error) {
    console.error('DV entitlement refresh failed:', adminResult.error?.message || entitlementsResult.error?.message);
    return NextResponse.json({ ok: false, error: 'Не удалось загрузить права доступа.' }, { status: 503, headers: noStore });
  }

  const isAdmin = adminResult.data === true;
  const active = getActiveEntitlements(entitlementsResult.data || []);
  const current = active
    .map((item) => ({ ...item, planId: resolveEntitlementPlanId(item) }))
    .sort((a, b) => (getDvPlan(b.planId)?.purchaseRank || 0) - (getDvPlan(a.planId)?.purchaseRank || 0))[0] || null;
  const planId = isAdmin ? 'admin' : current?.planId || 'free';
  const plan = isAdmin
    ? { planId: 'admin', title: 'Полный доступ', maxProfiles: 25, photoMode: 'export_agency', libraryAccess: 'full', winnerCenterAccess: true }
    : getDvPlan(planId) || getDvPlan('free');
  const quotaConfig = isAdmin
    ? { planId: 'admin', quotaType: 'daily', quotaLimit: 20 }
    : getAiQuotaConfig(active);
  const quotaSnapshotResult = await admin.rpc('get_dv_plan_ai_quota_snapshot', {
    p_user_id: user.id,
    p_plan_id: quotaConfig.planId,
    p_quota_type: quotaConfig.quotaType,
    p_quota_limit: quotaConfig.quotaLimit,
    p_is_admin: isAdmin,
  });
  if (quotaSnapshotResult.error) {
    console.error('DV AI quota snapshot failed:', quotaSnapshotResult.error.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить остаток AI-вопросов.' }, { status: 503, headers: noStore });
  }
  const quotaSnapshot = Array.isArray(quotaSnapshotResult.data) ? quotaSnapshotResult.data[0] : quotaSnapshotResult.data;
  const isLegacyPhotoPass = current?.tier === 'photo_pass' && current?.plan_id == null;
  const unlockedGuides = isAdmin || ['family_season','winner_60d','agency_pack_25'].includes(planId)
    ? ['photo','eligibility','entry-rules','anti-scam','documents','ds260','interview','medical']
    : planId === 'solo_season' && !isLegacyPhotoPass
      ? ['photo','eligibility','entry-rules','anti-scam']
      : ['photo'];
  const currentProfileSlots = current?.profile_slots && Array.isArray(current.profile_slots) ? current.profile_slots : [];
  let agencyExtraPacks = 0;
  let agencyCapacity = null;
  if (!isAdmin && planId === 'agency_pack_25') {
    const capacityResult = await admin.rpc('get_dv_agency_profile_capacity', { p_user_id: user.id });
    if (capacityResult.error) {
      console.error('DV Agency profile capacity lookup failed:', capacityResult.error.message);
      return NextResponse.json({ ok: false, error: 'Не удалось обновить места агентского пакета.' }, { status: 503, headers: noStore });
    }
    agencyCapacity = Array.isArray(capacityResult.data) ? capacityResult.data[0] : capacityResult.data;
    if (!agencyCapacity) {
      return NextResponse.json({ ok: false, error: 'Активный пакет агентства не найден.' }, { status: 409, headers: noStore });
    }
    agencyExtraPacks = Number(agencyCapacity.extra_packs || 0);
  }
  const maxProfiles = isAdmin ? 25
    : planId === 'agency_pack_25'
      ? Number(agencyCapacity?.max_profiles ?? plan.maxProfiles)
      : Number(current?.max_profiles ?? plan.maxProfiles) || 0;

  return NextResponse.json({
    ok: true,
    isAdmin,
    planId,
    plan_id: planId,
    plan_name: plan.title,
    expires_at: current?.expires_at || null,
    can_export_photo: isAdmin || plan.photoMode !== 'diagnostic_only',
    max_profiles: maxProfiles,
    agency_extra_packs: agencyExtraPacks,
    used_profiles_count: isAdmin ? 0 : Number(agencyCapacity?.used_profiles_count ?? current?.used_profiles_count ?? 0),
    profile_slots: isAdmin ? [] : currentProfileSlots,
    ai_remaining: Math.max(0, Number(quotaSnapshot?.remaining ?? 0)),
    ai_package_remaining: quotaSnapshot?.package_remaining == null ? null : Math.max(0, Number(quotaSnapshot.package_remaining)),
    ai_quota_limit: Number(quotaSnapshot?.quota_limit ?? quotaConfig.quotaLimit),
    ai_quota_type: quotaConfig.quotaType,
    ai_used_count: Number(quotaSnapshot?.used ?? 0),
    ai_reset_at: quotaSnapshot?.resets_at || current?.ai_reset_at || null,
    unlocked_guides: unlockedGuides,
    has_winner_access: isAdmin || plan.winnerCenterAccess === true,
    entitlements: active,
    current,
    telegramId: account.telegram_id,
    seasonEndAt: SEASON_END_DATE,
  }, { headers: noStore });
}
