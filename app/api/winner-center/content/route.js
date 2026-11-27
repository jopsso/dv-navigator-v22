import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../../lib/telegram-stars-server';
import { deriveDvAccess } from '../../../../lib/access-control.mjs';
import { WINNER_SECTIONS, WINNER_TASK_GROUPS, WINNER_STAGE_OPTIONS } from '../../../../lib/winner-center.mjs';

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
    console.error('Winner Center content configuration error:', error?.message || error);
    return NextResponse.json({ ok: false, error: 'Сервер Winner Center не настроен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return NextResponse.json({ ok: false, error: 'Сессия недействительна. Откройте Mini App заново.' }, { status: 401, headers: noStore });
  }

  const [adminResult, entitlementResult] = await Promise.all([
    admin.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle(),
    admin.from('dv_user_entitlements').select('tier,starts_at,expires_at').eq('user_id', userId).gt('expires_at', new Date().toISOString()),
  ]);

  if (adminResult.error || entitlementResult.error) {
    console.error('Winner Center access lookup failed:', adminResult.error?.message || entitlementResult.error?.message);
    return NextResponse.json({ ok: false, error: 'Не удалось проверить Winner Plus. Обновите страницу.' }, { status: 503, headers: noStore });
  }

  const access = deriveDvAccess(entitlementResult.data || [], Boolean(adminResult.data), Date.now());
  if (!access.winnerPlus) {
    return NextResponse.json({ ok: false, error: 'Полный Winner Center доступен только с активным Winner Plus.' }, { status: 403, headers: noStore });
  }

  // The full Winner Center content is delivered only after the server verifies access.
  return NextResponse.json({
    ok: true,
    sections: WINNER_SECTIONS,
    groups: WINNER_TASK_GROUPS,
    stageOptions: WINNER_STAGE_OPTIONS,
  }, { headers: noStore });
}
