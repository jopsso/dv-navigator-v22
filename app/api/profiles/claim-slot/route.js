import { NextResponse } from 'next/server';
import {
  createSupabaseAdmin,
  createSupabaseUserClient,
  readBearerToken,
} from '../../../../lib/telegram-stars-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };

export async function POST(request) {
  const token = readBearerToken(request);
  if (!token) return NextResponse.json({ ok: false, code: 'AUTH_REQUIRED', error: 'Требуется авторизация.' }, { status: 401, headers: noStore });

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, code: 'INVALID_BODY', error: 'Не удалось прочитать запрос.' }, { status: 400, headers: noStore });
  }

  const profileSlotId = typeof body?.profile_slot_id === 'string' ? body.profile_slot_id.trim() : '';
  const displayName = typeof body?.display_name === 'string' ? body.display_name.trim().slice(0, 120) : '';
  const role = typeof body?.role === 'string' ? body.role.trim().toLowerCase() : 'applicant';
  if (!profileSlotId || profileSlotId.length > 128 || !['applicant', 'spouse', 'child', 'client'].includes(role)) {
    return NextResponse.json({ ok: false, code: 'INVALID_PROFILE_SLOT', error: 'Проверьте идентификатор и роль участника.' }, { status: 400, headers: noStore });
  }

  let userClient;
  let admin;
  try {
    userClient = createSupabaseUserClient(token);
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ ok: false, code: 'SERVICE_UNAVAILABLE', error: 'Сервис профилей временно недоступен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return NextResponse.json({ ok: false, code: 'SESSION_EXPIRED', error: 'Сессия истекла. Откройте Mini App через Telegram заново.' }, { status: 401, headers: noStore });
  }

  const { data: account, error: accountError } = await admin
    .from('telegram_accounts').select('telegram_id').eq('user_id', userId).maybeSingle();
  if (accountError || !account) {
    return NextResponse.json({ ok: false, code: 'TELEGRAM_ACCOUNT_REQUIRED', error: 'Операция доступна в Telegram Mini App.' }, { status: 403, headers: noStore });
  }

  const { data: isAdmin, error: adminError } = await userClient.rpc('is_dv_admin');
  if (adminError) {
    console.error('DV profile admin verification failed:', adminError.message);
    return NextResponse.json({ ok: false, code: 'ADMIN_VERIFICATION_FAILED', error: 'Не удалось подтвердить права аккаунта.' }, { status: 503, headers: noStore });
  }
  if (isAdmin === true) {
    return NextResponse.json({
      ok: true,
      admin_bypass: true,
      plan_id: 'admin',
      max_profiles: 25,
      used_profiles_count: 0,
      profile_slot_id: profileSlotId,
    }, { headers: noStore });
  }

  const result = await admin.rpc('claim_dv_profile_slot', {
    p_user_id: userId,
    p_profile_slot_id: profileSlotId,
    p_display_name: displayName,
    p_role: role,
  });
  if (result.error) {
    console.error('DV profile slot claim failed:', result.error.message);
    return NextResponse.json({ ok: false, code: 'PROFILE_SLOT_SERVICE_ERROR', error: 'Не удалось проверить доступное место. Повторите попытку.' }, { status: 503, headers: noStore });
  }

  const claim = result.data && typeof result.data === 'object' ? result.data : {};
  if (claim.ok !== true) {
    const code = claim.code || 'SLOTS_LIMIT_REACHED';
    const status = code === 'PHOTO_EXPORT_NOT_ALLOWED' ? 403 : 409;
    const message = code === 'PHOTO_EXPORT_NOT_ALLOWED'
      ? 'Экспорт JPEG доступен в платном тарифе.'
      : code === 'INVALID_PROFILE_ROLE'
        ? 'Эта роль недоступна в текущем тарифе.'
        : 'Свободные места в тарифе закончились. Выберите подходящий тариф.';
    return NextResponse.json({ ok: false, code, error: message, ...claim }, { status, headers: noStore });
  }

  return NextResponse.json({ ok: true, ...claim }, { headers: noStore });
}
