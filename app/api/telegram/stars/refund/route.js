import { NextResponse } from 'next/server';
import { callTelegram, createSupabaseAdmin, readBearerToken } from '../../../../../lib/telegram-stars-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  let admin;
  try { admin = createSupabaseAdmin(); }
  catch { return NextResponse.json({ ok: false, error: 'Сервер платежей не настроен.' }, { status: 503 }); }

  const token = readBearerToken(request);
  if (!token) return NextResponse.json({ ok: false, error: 'Требуется авторизация.' }, { status: 401 });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData?.user?.id) return NextResponse.json({ ok: false, error: 'Сессия недействительна.' }, { status: 401 });

  const { data: adminRow, error: adminError } = await admin.from('admin_users').select('user_id').eq('user_id', authData.user.id).maybeSingle();
  if (adminError || !adminRow) return NextResponse.json({ ok: false, error: 'Только администратор может оформлять возвраты.' }, { status: 403 });

  let body;
  try { body = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: 'Некорректный запрос.' }, { status: 400 }); }
  const orderId = typeof body?.orderId === 'string' ? body.orderId : '';
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return NextResponse.json({ ok: false, error: 'Неверный номер заказа.' }, { status: 400 });

  const { data: order, error: orderError } = await admin.from('dv_payment_orders')
    .select('id,telegram_id,status,telegram_payment_charge_id')
    .eq('id', orderId)
    .maybeSingle();
  if (orderError || !order) return NextResponse.json({ ok: false, error: 'Заказ не найден.' }, { status: 404 });
  if (order.status === 'refunded') return NextResponse.json({ ok: true, alreadyRefunded: true });
  if (order.status !== 'paid' || !order.telegram_payment_charge_id) return NextResponse.json({ ok: false, error: 'Возврат доступен только для подтверждённого платежа.' }, { status: 409 });

  const telegramUserId = Number(order.telegram_id);
  if (!Number.isSafeInteger(telegramUserId) || telegramUserId <= 0) return NextResponse.json({ ok: false, error: 'Невозможно проверить Telegram ID для возврата.' }, { status: 500 });

  try {
    await callTelegram('refundStarPayment', {
      user_id: telegramUserId,
      telegram_payment_charge_id: order.telegram_payment_charge_id,
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: `Telegram не выполнил возврат: ${String(error?.message || '').slice(0, 300)}` }, { status: 502 });
  }

  const { error: revokeError } = await admin.rpc('refund_dv_stars_order', { p_order_id: order.id });
  if (revokeError) {
    console.error('Telegram refund succeeded but RPC reconciliation failed; using direct service-role updates:', revokeError.message);
    const now = new Date().toISOString();
    const { error: orderUpdateError } = await admin.from('dv_payment_orders')
      .update({ status: 'refunded', refunded_at: now })
      .eq('id', order.id)
      .eq('status', 'paid');
    const { error: entitlementUpdateError } = await admin.from('dv_user_entitlements')
      .update({ expires_at: now, updated_at: now })
      .eq('last_order_id', order.id);
    if (orderUpdateError || entitlementUpdateError) {
      console.error('Direct refund reconciliation failed:', orderUpdateError?.message || entitlementUpdateError?.message);
      return NextResponse.json({ ok: false, refundedAtTelegram: true, error: 'Возврат в Telegram прошёл, но локальная синхронизация требует ручной проверки.' }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true, refunded: true });
}
