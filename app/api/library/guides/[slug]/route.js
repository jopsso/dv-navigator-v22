import { NextResponse } from 'next/server';
import { createSupabaseUserClient, readBearerToken } from '../../../../../lib/telegram-stars-server';
import { getActiveEntitlements, resolveEntitlementPlanId, getDvPlan } from '../../../../../lib/dv-plans.mjs';
import { getGuideForPlan } from '../../../../../lib/dv-library-access.mjs';
import { deriveDvAccess } from '../../../../../lib/access-control.mjs';
import { PREMIUM_GUIDES } from '../../../../../lib/premium-library-content.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };

export async function GET(request, context) {
  const token = readBearerToken(request);
  if (!token) return NextResponse.json({ ok: false, error: 'Требуется авторизация.' }, { status: 401, headers: noStore });

  const params = await context.params;
  const slug = typeof params?.slug === 'string' ? params.slug : '';
  const guide = PREMIUM_GUIDES.find(item => item.id === slug);
  if (!guide) return NextResponse.json({ ok: false, error: 'Руководство не найдено.' }, { status: 404, headers: noStore });

  let userClient;
  try { userClient = createSupabaseUserClient(token); }
  catch (error) {
    console.error('Library guide access configuration error:', error?.message || error);
    return NextResponse.json({ ok: false, error: 'Сервис доступа к Библиотеке временно недоступен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) return NextResponse.json({ ok: false, error: 'Сессия истекла. Откройте Mini App заново.' }, { status: 401, headers: noStore });

  const now = new Date().toISOString();
  const [adminResult, entitlementResult] = await Promise.all([
    userClient.rpc('is_dv_admin'),
    userClient.from('dv_user_entitlements')
      .select('plan_id,tier,status,starts_at,expires_at')
      .eq('user_id', userId)
      .eq('status', 'active')
      .lte('starts_at', now)
      .gt('expires_at', now),
  ]);
  if (adminResult.error || entitlementResult.error) {
    console.error('Library guide entitlement lookup failed:', adminResult.error?.message || entitlementResult.error?.message);
    return NextResponse.json({ ok: false, error: 'Не удалось проверить тариф.' }, { status: 503, headers: noStore });
  }

  const isAdmin = adminResult.data === true;
  const active = getActiveEntitlements(entitlementResult.data || []);
  if (request.headers.get('x-dv-client') !== 'telegram-mini-app') {
    const legacyAccess = deriveDvAccess(entitlementResult.data || [], isAdmin, Date.now());
    if (!legacyAccess.premium) return NextResponse.json({ ok: false, error: 'Материалы доступны с активным Premium или Winner Plus.' }, { status: 403, headers: noStore });
    return NextResponse.json({
      ok: true,
      planId: isAdmin ? 'admin' : 'legacy_premium',
      guide: { ...guide, preview: false, locked: false },
      preview: false,
      unlocked: true,
    }, { headers: noStore });
  }
  const current = active
    .map(item => ({ ...item, planId: resolveEntitlementPlanId(item) }))
    .sort((a,b) => (getDvPlan(b.planId)?.purchaseRank || 0) - (getDvPlan(a.planId)?.purchaseRank || 0))[0] || null;
  const planId = isAdmin ? 'admin' : current?.planId || 'free';
  const libraryPlanId = !isAdmin && current?.tier === 'photo_pass' && current?.plan_id == null
    ? 'legacy_photo_pass'
    : planId;
  const result = getGuideForPlan(guide, libraryPlanId, isAdmin);

  return NextResponse.json({
    ok: true,
    planId,
    guide: result,
    preview: result.preview === true,
    unlocked: result.locked !== true,
  }, { headers: noStore });
}
