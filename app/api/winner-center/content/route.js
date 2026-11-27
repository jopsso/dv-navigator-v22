import { NextResponse } from 'next/server';
import { createSupabaseUserClient, readBearerToken } from '../../../../lib/telegram-stars-server';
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

  let userClient;
  try {
    userClient = createSupabaseUserClient(token);
  } catch (error) {
    console.error('Winner Center user client configuration error:', error?.message || error);
    return NextResponse.json({ ok: false, error: 'Сервер Winner Center не настроен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return NextResponse.json({ ok: false, error: 'Сессия недействительна. Откройте Mini App заново.' }, { status: 401, headers: noStore });
  }

  // RLS limits the entitlement query to this user. Admin membership is checked
  // with the established SECURITY DEFINER RPC instead of a direct table read.
  const now = new Date().toISOString();
  const [adminResult, entitlementResult] = await Promise.all([
    userClient.rpc('is_dv_admin'),
    userClient.from('dv_user_entitlements')
      .select('tier,starts_at,expires_at')
      .eq('user_id', userId)
      .gt('expires_at', now),
  ]);

  if (adminResult.error || entitlementResult.error) {
    console.error('Winner Center access lookup failed:', adminResult.error?.message || entitlementResult.error?.message);
    return NextResponse.json(
      { ok: false, error: 'Не удалось проверить Winner Plus. Проверьте миграцию PREMIUM_STARS.sql и функцию is_dv_admin.' },
      { status: 503, headers: noStore },
    );
  }

  const access = deriveDvAccess(entitlementResult.data || [], adminResult.data === true, Date.now());
  if (!access.winnerPlus) {
    return NextResponse.json({ ok: false, error: 'Полный Winner Center доступен только с активным Winner Plus.' }, { status: 403, headers: noStore });
  }

  // The full Winner Center content is delivered only after RLS-backed access verification.
  return NextResponse.json({
    ok: true,
    sections: WINNER_SECTIONS,
    groups: WINNER_TASK_GROUPS,
    stageOptions: WINNER_STAGE_OPTIONS,
  }, { headers: noStore });
}
