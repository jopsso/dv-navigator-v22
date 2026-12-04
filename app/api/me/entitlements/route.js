import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../../lib/telegram-stars-server';
import { createSupabaseUserClient } from '../../../../lib/telegram-stars-server';
import { getActiveEntitlements, resolveEntitlementPlanId, getDvPlan, SEASON_END_DATE } from '../../../../lib/dv-plans.mjs';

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

  const [adminResult, entitlementsResult] = await Promise.all([
    userClient.rpc('is_dv_admin'),
    userClient.from('dv_user_entitlements')
      .select('plan_id,tier,status,starts_at,expires_at,max_profiles,used_profiles_count,ai_quota_type,ai_quota_limit,ai_used_count,ai_reset_at')
      .eq('user_id', user.id),
  ]);

  if (adminResult.error || entitlementsResult.error) {
    console.error('DV entitlement refresh failed:', adminResult.error?.message || entitlementsResult.error?.message);
    return NextResponse.json({ ok: false, error: 'Не удалось загрузить права доступа.' }, { status: 503, headers: noStore });
  }

  const active = getActiveEntitlements(entitlementsResult.data || []);
  const current = active
    .map((item) => ({ ...item, planId: resolveEntitlementPlanId(item) }))
    .sort((a, b) => (getDvPlan(b.planId)?.purchaseRank || 0) - (getDvPlan(a.planId)?.purchaseRank || 0))[0] || null;

  return NextResponse.json({
    ok: true,
    isAdmin: adminResult.data === true,
    planId: current?.planId || 'free',
    entitlements: active,
    current,
    telegramId: account.telegram_id,
    seasonEndAt: SEASON_END_DATE,
  }, { headers: noStore });
}
