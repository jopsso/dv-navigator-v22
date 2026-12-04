import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../../lib/telegram-stars-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };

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
  if (authError || !user?.id) return fail('Сессия истекла. Откройте Mini App заново.', 401);

  let body;
  try { body = await request.json(); }
  catch { return fail('Некорректный запрос.', 400); }

  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
    return fail('Неверный номер заказа.', 400);
  }

  const { data: account, error: accountError } = await admin
    .from('telegram_accounts')
    .select('telegram_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (accountError || !account) return fail('Telegram-профиль не найден.', 403);

  const { data: order, error: orderError } = await admin
    .from('dv_payment_orders')
    .select('id,status,telegram_id')
    .eq('id', orderId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (orderError || !order) return fail('Заказ не найден.', 404);
  if (order.telegram_id !== account.telegram_id) return fail('Заказ не относится к этому Telegram-аккаунту.', 403);

  if (order.status !== 'pending') {
    return NextResponse.json({ ok: true, status: order.status, alreadyProcessed: true }, { headers: noStore });
  }

  const { data: updated, error: updateError } = await admin
    .from('dv_payment_orders')
    .update({
      status: 'failed',
      failure_reason: 'Telegram invoice was cancelled or failed before successful_payment.',
    })
    .eq('id', orderId)
    .eq('user_id', user.id)
    .eq('status', 'pending')
    .select('id,status')
    .maybeSingle();

  if (updateError) {
    console.error('Could not close pending Stars order:', updateError.message);
    return fail('Не удалось закрыть незавершённый счёт.', 500);
  }

  if (updated) return NextResponse.json({ ok: true, status: 'failed' }, { headers: noStore });

  const { data: latest, error: latestError } = await admin
    .from('dv_payment_orders')
    .select('status')
    .eq('id', orderId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (latestError || !latest) return fail('Не удалось проверить состояние заказа.', 500);
  return NextResponse.json({ ok: true, status: latest.status, alreadyProcessed: true }, { headers: noStore });
}
