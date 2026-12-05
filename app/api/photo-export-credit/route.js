import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../lib/telegram-stars-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(message, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status, headers: noStore });
}

export async function POST(request) {
  const token = readBearerToken(request);
  if (!token) return fail('Требуется авторизация Telegram.', 401);

  let admin;
  try { admin = createSupabaseAdmin(); }
  catch { return fail('Сервер платежей не настроен.', 503); }

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user?.id || user.user_metadata?.auth_provider !== 'telegram') {
    return fail('Откройте DV Navigator через Telegram.', 401);
  }

  let body;
  try { body = await request.json(); }
  catch { return fail('Некорректный запрос.', 400); }

  const action = typeof body?.action === 'string' ? body.action : '';
  if (!['status', 'reserve', 'release', 'consume'].includes(action)) return fail('Неизвестная операция.', 400);

  const { data: account, error: accountError } = await admin
    .from('telegram_accounts')
    .select('telegram_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (accountError || !account?.telegram_id) return fail('Telegram-профиль не найден.', 403);

  if (action === 'status') {
    const { data: credit, error } = await admin
      .from('dv_photo_export_credits')
      .select('order_id,status,reserved_until,created_at')
      .eq('user_id', user.id)
      .in('status', ['available', 'reserved'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return fail('Не удалось проверить оплаченный экспорт.', 500);
    return NextResponse.json({
      ok: true,
      credit: credit ? {
        orderId: credit.order_id,
        status: credit.status,
        reservedUntil: credit.reserved_until,
      } : null,
    }, { headers: noStore });
  }

  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (orderId && !uuidPattern.test(orderId)) return fail('Неверный номер заказа.', 400);
  if (['release', 'consume'].includes(action) && !orderId) return fail('Не указан оплаченный заказ.', 400);

  const rpcName = action === 'reserve'
    ? 'reserve_dv_photo_export_credit'
    : action === 'release'
      ? 'release_dv_photo_export_credit'
      : 'consume_dv_photo_export_credit';

  const { data, error } = await admin.rpc(rpcName, {
    p_user_id: user.id,
    p_order_id: orderId || null,
    p_telegram_id: account.telegram_id,
  });
  if (error || !data?.ok) {
    const message = data?.reason === 'credit_not_found'
      ? 'Оплаченный экспорт не найден или уже использован.'
      : data?.reason === 'credit_expired'
        ? 'Время резерва истекло. Проверьте оплаченный экспорт ещё раз.'
        : 'Не удалось обновить состояние оплаченного экспорта.';
    return fail(message, 409);
  }

  return NextResponse.json({
    ok: true,
    credit: {
      orderId: data.order_id || orderId,
      status: data.status || (action === 'consume' ? 'consumed' : action === 'release' ? 'available' : 'reserved'),
    },
  }, { headers: noStore });
}
