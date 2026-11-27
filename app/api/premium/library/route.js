import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../../lib/telegram-stars-server';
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

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch (error) {
    console.error('Premium library configuration error:', error?.message || error);
    return NextResponse.json({ ok: false, error: 'Сервер доступа Premium не настроен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return NextResponse.json({ ok: false, error: 'Сессия недействительна. Откройте Mini App заново.' }, { status: 401, headers: noStore });
  }

  const now = new Date().toISOString();
  const [adminResult, entitlementResult] = await Promise.all([
    admin.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle(),
    admin.from('dv_user_entitlements').select('tier,starts_at,expires_at').eq('user_id', userId).gt('expires_at', now),
  ]);

  if (adminResult.error || entitlementResult.error) {
    console.error('Premium library access lookup failed:', adminResult.error?.message || entitlementResult.error?.message);
    return NextResponse.json({ ok: false, error: 'Не удалось проверить тариф. Попробуйте обновить страницу.' }, { status: 503, headers: noStore });
  }

  const access = deriveDvAccess(entitlementResult.data || [], Boolean(adminResult.data), Date.now());
  if (!access.premium) {
    return NextResponse.json({ ok: false, error: 'Материалы доступны с активным Premium или Winner Plus.' }, { status: 403, headers: noStore });
  }

  return NextResponse.json({
    ok: true,
    currentNotice: CURRENT_DV_NOTICE,
    lastVerified: '2026-11-27',
    guides: PREMIUM_GUIDES,
  }, { headers: noStore });
}
