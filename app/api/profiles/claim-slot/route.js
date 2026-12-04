import { NextResponse } from 'next/server';
import { createSupabaseAdmin, createSupabaseUserClient, readBearerToken } from '../../../../lib/telegram-stars-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };

export async function POST(request) {
  const token = readBearerToken(request);
  if (!token) {
    return NextResponse.json({ ok: false, code: 'AUTH_REQUIRED', error: 'Требуется авторизация через Telegram.' }, { status: 401, headers: noStore });
  }

  let body;
  try { body = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: 'Не удалось прочитать запрос.' }, { status: 400, headers: noStore }); }

  const profileSlotId = typeof body?.profile_slot_id === 'string' ? body.profile_slot_id.trim() : '';
  const displayName = typeof body?.display_name === 'string' ? body.display_name.trim().slice(0, 120) : '';
  const role = typeof body?.role === 'string' ? body.role.trim().toLowerCase() : 'applicant';
  if (!profileSlotId || profileSlotId.length > 128) {
    return NextResponse.json({ ok: false, code: 'INVALID_PROFILE_SLOT', error: 'Не удалось определить профиль участника.' }, { status: 400, headers: noStore });
  }

  let userClient;
  let admin;
  try {
    userClient = createSupabaseUserClient(token);
    admin = createSupabaseAdmin();
  } catch (error) {
    console.error('DV profile slot configuration error:', error?.message || error);
    return NextResponse.json({ ok: false, error: 'Сервис проверки доступа временно недоступен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return NextResponse.json({ ok: false, code: 'SESSION_EXPIRED', error: 'Сессия истекла. Откройте Mini App через Telegram заново.' }, { status: 401, headers: noStore });
  }

  const [account, adminResult] = await Promise.all([
    admin.from('telegram_accounts').select('telegram_id').eq('user_id', userId).maybeSingle(),
    userClient.rpc('is_dv_admin'),
  ]);
  if (account.error || !account.data || adminResult.error) {
    return NextResponse.json({ ok: false, error: 'Не удалось подтвердить Telegram-профиль.' }, { status: 403, headers: noStore });
  }

  if (adminResult.data === true) {
    return NextResponse.json({
      ok: true,
      plan_id: 'admin',
      profile_slot_id: profileSlotId,
      max_profiles: 25,
      used_profiles_count: 0,
      can_export_photo: true,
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
    return NextResponse.json({ ok: false, error: 'Не удалось зарезервировать место для участника.' }, { status: 503, headers: noStore });
  }

  const payload = result.data || {};
  if (payload.ok !== true) {
    const isLimit = payload.code === 'SLOTS_LIMIT_REACHED';
    const isNoExport = payload.code === 'PHOTO_EXPORT_NOT_ALLOWED';
    return NextResponse.json({
      ok: false,
      code: payload.code || 'PROFILE_SLOT_REJECTED',
      error: isNoExport
        ? 'Экспорт JPEG доступен начиная с тарифа «1 Заявитель».'
        : isLimit
          ? 'Лимит участников текущего тарифа исчерпан.'
          : 'Не удалось добавить профиль участника.',
      plan_id: payload.plan_id || 'free',
      max_profiles: Number(payload.max_profiles) || 0,
      used_profiles_count: Number(payload.used_profiles_count) || 0,
    }, { status: isNoExport ? 403 : isLimit ? 409 : 400, headers: noStore });
  }

  return NextResponse.json({
    ok: true,
    already_claimed: payload.already_claimed === true,
    plan_id: payload.plan_id,
    profile_slot_id: payload.profile_slot_id,
    max_profiles: Number(payload.max_profiles) || 0,
    used_profiles_count: Number(payload.used_profiles_count) || 0,
    can_export_photo: true,
  }, { headers: noStore });
}
