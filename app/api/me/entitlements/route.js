import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken, createSupabaseUserClient } from '../../../../lib/telegram-stars-server';
import {
  getActiveEntitlements, resolveEntitlementPlanId, getDvPlan, getAiQuotaConfig, SEASON_END_DATE,
} from '../../../../lib/dv-plans.mjs';
import { getUnlockedGuideIds } from '../../../../lib/dv-library-access.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };
const DAY_MS = 24 * 60 * 60 * 1000;
const firstRow = (value) => Array.isArray(value) ? value[0] || null : value || null;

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
  if (authError || !user?.id) return NextResponse.json({ ok: false, error: 'Сессия истекла. Откройте Mini App через Telegram заново.' }, { status: 401, headers: noStore });

  // Fetch the user's small profile snapshot alongside the Telegram account check.
  // It is returned only to this authenticated user, so the client does not need a second request.
  const profilePromise = admin.from('user_profiles')
    .select('display_name,dv_alerts_enabled')
    .eq('id', user.id)
    .maybeSingle();

  const { data: account, error: accountError } = await admin
    .from('telegram_accounts').select('telegram_id').eq('user_id', user.id).maybeSingle();
  if (accountError || !account) return NextResponse.json({ ok: false, error: 'Telegram-профиль не найден.' }, { status: 403, headers: noStore });

  const { error: seasonSyncError } = await admin.rpc('sync_dv_seasonal_entitlements', { p_season_end_at: SEASON_END_DATE });
  if (seasonSyncError) {
    console.error('DV seasonal entitlement refresh failed:', seasonSyncError.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить сезонный доступ.' }, { status: 503, headers: noStore });
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const nextResetAt = new Date(now.getTime() + DAY_MS).toISOString();

  // Scoped, row-locking UPDATEs keep expiry/reset state authoritative for this user.
  // Backfill legacy null statuses before applying the current-state transitions.
  const { error: legacyExpiredError } = await admin.from('dv_user_entitlements')
    .update({ status: 'expired', updated_at: nowIso })
    .eq('user_id', user.id).is('status', null).lte('expires_at', nowIso);
  if (legacyExpiredError) {
    console.error('DV legacy entitlement expiry update failed:', legacyExpiredError.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить старые записи доступа.' }, { status: 503, headers: noStore });
  }
  const { error: legacyActiveError } = await admin.from('dv_user_entitlements')
    .update({ status: 'active', updated_at: nowIso })
    .eq('user_id', user.id).is('status', null).gt('expires_at', nowIso);
  if (legacyActiveError) {
    console.error('DV legacy entitlement activation failed:', legacyActiveError.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить старые записи доступа.' }, { status: 503, headers: noStore });
  }

  const { error: expiryError } = await admin.from('dv_user_entitlements')
    .update({ status: 'expired', updated_at: nowIso })
    .eq('user_id', user.id).eq('status', 'active').lte('expires_at', nowIso);
  if (expiryError) {
    console.error('DV entitlement expiry update failed:', expiryError.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить срок действия тарифа.' }, { status: 503, headers: noStore });
  }

  const { error: resetError } = await admin.from('dv_user_entitlements')
    .update({ ai_used_count: 0, ai_reset_at: nextResetAt, updated_at: nowIso })
    .eq('user_id', user.id).eq('status', 'active').eq('ai_quota_type', 'daily')
    .or('ai_reset_at.is.null,ai_reset_at.lte.' + nowIso);
  if (resetError) {
    console.error('DV AI quota daily reset failed:', resetError.message);
    return NextResponse.json({ ok: false, error: 'Не удалось обновить суточную квоту AI.' }, { status: 503, headers: noStore });
  }

  const [adminResult, entitlementsResult, profileResult] = await Promise.all([
    userClient.rpc('is_dv_admin'),
    admin.from('dv_user_entitlements')
      .select('user_id,plan_id,tier,status,starts_at,expires_at,max_profiles,used_profiles_count,ai_quota_type,ai_quota_limit,ai_used_count,ai_reset_at,profile_slots')
      .eq('user_id', user.id),
    profilePromise,
  ]);
  if (adminResult.error || entitlementsResult.error) {
    console.error('DV entitlement refresh failed:', adminResult.error?.message || entitlementsResult.error?.message);
    return NextResponse.json({ ok: false, error: 'Не удалось загрузить права доступа.' }, { status: 503, headers: noStore });
  }

  const isAdmin = adminResult.data === true;
  const active = getActiveEntitlements(entitlementsResult.data || []).filter((item) => item?.status === 'active');
  const current = active
    .map((item) => ({ ...item, planId: resolveEntitlementPlanId(item) }))
    .sort((a, b) => (getDvPlan(b.planId)?.purchaseRank || 0) - (getDvPlan(a.planId)?.purchaseRank || 0))[0] || null;

  const planId = current?.planId || 'free';
  const plan = getDvPlan(planId) || getDvPlan('free');
  const quotaConfig = isAdmin ? { planId: 'admin', quotaType: 'daily', quotaLimit: 20 } : getAiQuotaConfig(active);
  const snapshotResult = await admin.rpc('get_dv_plan_ai_quota_snapshot', {
    p_user_id: user.id,
    p_plan_id: quotaConfig.planId,
    p_quota_type: quotaConfig.quotaType,
    p_quota_limit: quotaConfig.quotaLimit,
    p_is_admin: isAdmin,
  });
  if (snapshotResult.error) {
    console.error('DV AI quota snapshot failed:', snapshotResult.error.message);
    return NextResponse.json({ ok: false, error: 'Не удалось загрузить остаток вопросов AI.' }, { status: 503, headers: noStore });
  }

  const quota = firstRow(snapshotResult.data) || {};
  const quotaDisplayLimit = quotaConfig.quotaType === 'lifetime_bonus' ? quotaConfig.quotaLimit + 2 : quotaConfig.quotaLimit;
  const aiRemaining = Math.max(0, Number(quota.remaining) || 0);
  let agencyCapacity = null;
  if (!isAdmin && planId === 'agency_pack_25') {
    const capacityResult = await admin.rpc('get_dv_agency_profile_capacity', { p_user_id: user.id });
    if (capacityResult.error) {
      console.error('DV Agency capacity snapshot failed:', capacityResult.error.message);
      return NextResponse.json({ ok: false, error: 'Не удалось загрузить клиентские места агентства.' }, { status: 503, headers: noStore });
    }
    agencyCapacity = firstRow(capacityResult.data);
  }
  const maxProfiles = isAdmin ? 25 : planId === 'agency_pack_25' && agencyCapacity
    ? Math.max(0, Number(agencyCapacity.max_profiles) || 25)
    : Math.max(0, Number(current?.max_profiles ?? plan.maxProfiles) || 0);
  const usedProfilesCount = Math.max(0, Number(
    planId === 'agency_pack_25' && agencyCapacity
      ? agencyCapacity.used_profiles_count
      : current?.used_profiles_count
  ) || 0);
  const clientEntitlements = active.map((item) => item.tier === current?.tier
    ? { ...item, max_profiles: maxProfiles, used_profiles_count: usedProfilesCount }
    : item);
  const unlockedGuides = getUnlockedGuideIds(planId, isAdmin);
  const canExportPhoto = isAdmin || planId !== 'free';

  const aiQuotaSnapshot = {
    remaining: aiRemaining,
    dailyLimit: quotaDisplayLimit,
    quotaLimit: quotaDisplayLimit,
    packageLimit: quotaConfig.quotaType === 'lifetime_bonus' ? quotaConfig.quotaLimit : null,
    packageRemaining: quota.package_remaining == null ? null : Math.max(0, Number(quota.package_remaining) || 0),
    quotaType: quota.quota_type || quotaConfig.quotaType,
    used: Math.max(0, Number(quota.used) || 0),
    resetsAt: quota.resets_at || null,
    checkedAt: nowIso,
    planId,
  };

  return NextResponse.json({
    ok: true,
    isAdmin,
    planId,
    plan_id: planId,
    planName: isAdmin ? 'Администратор' : plan.title,
    plan_name: isAdmin ? 'Администратор' : plan.title,
    expiresAt: current?.expires_at || null,
    expires_at: current?.expires_at || null,
    canExportPhoto,
    can_export_photo: canExportPhoto,
    maxProfiles,
    max_profiles: maxProfiles,
    usedProfilesCount,
    used_profiles_count: usedProfilesCount,
    aiRemaining,
    ai_remaining: aiRemaining,
    aiQuotaLimit: quotaConfig.quotaLimit,
    ai_quota_limit: quotaConfig.quotaLimit,
    aiQuotaDisplayLimit: quotaDisplayLimit,
    ai_quota_display_limit: quotaDisplayLimit,
    aiQuotaType: quotaConfig.quotaType,
    ai_quota_type: quotaConfig.quotaType,
    aiPackageRemaining: aiQuotaSnapshot.packageRemaining,
    ai_package_remaining: aiQuotaSnapshot.packageRemaining,
    aiResetAt: quota.resets_at || null,
    ai_reset_at: quota.resets_at || null,
    unlockedGuides,
    unlocked_guides: unlockedGuides,
    hasWinnerAccess: isAdmin || plan.winnerCenterAccess === true,
    has_winner_access: isAdmin || plan.winnerCenterAccess === true,
    agencyCapacity,
    aiQuotaSnapshot,
    entitlements: clientEntitlements,
    current: current ? { ...current, max_profiles: maxProfiles, used_profiles_count: usedProfilesCount, profile_slots: Array.isArray(current.profile_slots) ? current.profile_slots : [] } : null,
    telegramId: account.telegram_id,
    displayName: !profileResult.error ? profileResult.data?.display_name || '' : '',
    dvAlertsEnabled: !profileResult.error && profileResult.data?.dv_alerts_enabled === true,
    seasonEndAt: SEASON_END_DATE,
  }, { headers: noStore });
}
