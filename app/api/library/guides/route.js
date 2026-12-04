import { NextResponse } from 'next/server';
import { createSupabaseAdmin, createSupabaseUserClient, readBearerToken } from '../../../../lib/telegram-stars-server';
import { getActiveEntitlements, resolveEntitlementPlanId, getDvPlan } from '../../../../lib/dv-plans.mjs';
import { getGuideCatalogForPlan, getUnlockedGuideIds } from '../../../../lib/dv-library-access.mjs';
import { PREMIUM_GUIDES, CURRENT_DV_NOTICE } from '../../../../lib/premium-library-content.mjs';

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
    return NextResponse.json({ ok: false, error: 'Сервис библиотеки временно недоступен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) return NextResponse.json({ ok: false, error: 'Сессия истекла. Откройте Mini App заново.' }, { status: 401, headers: noStore });

  const [adminResult, entitlementsResult] = await Promise.all([
    userClient.rpc('is_dv_admin'),
    admin.from('dv_user_entitlements')
      .select('plan_id,tier,status,starts_at,expires_at')
      .eq('user_id', userId)
      .or('status.eq.active,status.is.null'),
  ]);
  if (adminResult.error || entitlementsResult.error) {
    console.error('DV Library catalog access lookup failed:', adminResult.error?.message || entitlementsResult.error?.message);
    return NextResponse.json({ ok: false, error: 'Не удалось проверить доступ к библиотеке.' }, { status: 503, headers: noStore });
  }

  const active = getActiveEntitlements(entitlementsResult.data || []).filter((item) => item?.status === 'active');
  const planId = active.length
    ? resolveEntitlementPlanId(active.slice().sort((a, b) =>
        (getDvPlan(resolveEntitlementPlanId(b))?.purchaseRank || 0)
        - (getDvPlan(resolveEntitlementPlanId(a))?.purchaseRank || 0)
      )[0])
    : 'free';
  const isAdmin = adminResult.data === true;
  return NextResponse.json({
    ok: true,
    planId,
    unlockedGuides: getUnlockedGuideIds(planId, isAdmin),
    currentNotice: CURRENT_DV_NOTICE,
    lastVerified: '2026-12-04',
    guides: getGuideCatalogForPlan(PREMIUM_GUIDES, planId, isAdmin),
  }, { headers: noStore });
}
