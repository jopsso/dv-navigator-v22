import { NextResponse } from 'next/server';
import { createSupabaseUserClient, readBearerToken } from '../../../../lib/telegram-stars-server';
import { deriveDvAccess } from '../../../../lib/access-control.mjs';
import { PREMIUM_GUIDES, CURRENT_DV_NOTICE } from '../../../../lib/premium-library-content.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(request) {
  const token = readBearerToken(request);
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Требуется авторизация.' }, { status: 401, headers: noStore });
  }

  let userClient;
  try {
    userClient = createSupabaseUserClient(token);
  } catch (error) {
    console.error('Premium library user client configuration error:', error?.message || error);
    return NextResponse.json({ ok: false, error: 'Сервер доступа Premium не настроен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return NextResponse.json({ ok: false, error: 'Сессия недействительна. Откройте Mini App заново.' }, { status: 401, headers: noStore });
  }

  // Read the caller's own entitlements through RLS and check admin membership
  // through the existing SECURITY DEFINER RPC. Never query admin_users directly.
  const now = new Date().toISOString();
  const [adminResult, entitlementResult] = await Promise.all([
    userClient.rpc('is_dv_admin'),
    userClient.from('dv_user_entitlements')
      .select('tier,status,starts_at,expires_at')
      .eq('user_id', userId)
      .or('status.eq.active,status.is.null')
      .gt('expires_at', now),
  ]);

  if (adminResult.error || entitlementResult.error) {
    console.error('Premium library access lookup failed:', adminResult.error?.message || entitlementResult.error?.message);
    return NextResponse.json(
      { ok: false, error: 'Не удалось проверить тариф. Проверьте миграцию PREMIUM_STARS.sql и функцию is_dv_admin.' },
      { status: 503, headers: noStore },
    );
  }

  const access = deriveDvAccess(entitlementResult.data || [], adminResult.data === true, Date.now());
  if (!access.premium) {
    return NextResponse.json({ ok: false, error: 'Материалы доступны с активным Premium или Winner Plus.' }, { status: 403, headers: noStore });
  }

  return NextResponse.json({
    ok: true,
    currentNotice: CURRENT_DV_NOTICE,
    lastVerified: '2026-12-04',
    guides: PREMIUM_GUIDES,
  }, { headers: noStore });
}
