import { NextResponse } from 'next/server';
import { callTelegram } from '../../../../../lib/telegram-stars-server';
import { requireAdminRequest, noStore } from '../../../../../lib/admin-api-auth';
import { canRefundStarsOrder } from '../../../../../lib/refund-center.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  const auth = await requireAdminRequest(request);
  if (auth.error) return auth.error;
  const { admin, actorUserId } = auth;

  let body;
  try { body = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: 'Некорректный запрос.' }, { status: 400, headers: noStore }); }
  const orderId = typeof body?.orderId === 'string' ? body.orderId : '';
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : 'Возврат через Admin Refund Center';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
    return NextResponse.json({ ok: false, error: 'Неверный номер заказа.' }, { status: 400, headers: noStore });
  }
  if (reason.length < 5 || reason.length > 500) return NextResponse.json({ ok: false, error: 'Причина возврата должна содержать от 5 до 500 символов.' }, { status: 400, headers: noStore });

  const { data: order, error: orderError } = await admin.from('dv_payment_orders')
    .select('id,user_id,telegram_id,tier,status,telegram_payment_charge_id,product_key')
    .eq('id', orderId)
    .maybeSingle();
  if (orderError || !order) return NextResponse.json({ ok: false, error: 'Заказ не найден.' }, { status: 404, headers: noStore });
  if (order.status === 'refunded') return NextResponse.json({ ok: true, alreadyRefunded: true }, { headers: noStore });
  if (order.status !== 'paid') {
    return NextResponse.json({ ok: false, error: 'Возврат доступен только для подтверждённого платежа.' }, { status: 409, headers: noStore });
  }
  if (!canRefundStarsOrder(order)) {
    return NextResponse.json({ ok: false, error: 'Невозможно проверить Telegram ID или идентификатор платежа для возврата.' }, { status: 409, headers: noStore });
  }

  if (order.product_key === 'photo_export_149') {
    const { data: credit, error: creditError } = await admin.from('dv_photo_export_credits')
      .select('status')
      .eq('order_id', order.id)
      .maybeSingle();
    if (creditError) return NextResponse.json({ ok: false, error: 'Не удалось проверить статус разового экспорта.' }, { status: 500, headers: noStore });
    if (!credit || credit.status === 'consumed' || credit.status === 'revoked') {
      return NextResponse.json({ ok: false, error: 'Разовый экспорт уже использован или отозван. Автоматический возврат недоступен.' }, { status: 409, headers: noStore });
    }
  }

  const telegramUserId = Number(order.telegram_id);

  const { data: entitlementBefore } = await admin.from('dv_user_entitlements')
    .select('expires_at').eq('user_id', order.user_id).eq('tier', order.tier).maybeSingle();

  try {
    await callTelegram('refundStarPayment', {
      user_id: telegramUserId,
      telegram_payment_charge_id: order.telegram_payment_charge_id,
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: `Telegram не выполнил возврат: ${String(error?.message || '').slice(0, 300)}` }, { status: 502, headers: noStore });
  }

  const { error: revokeError } = await admin.rpc('refund_dv_stars_order', { p_order_id: order.id });
  if (revokeError && order.product_key === 'photo_export_149') {
    console.error('Telegram photo export refund succeeded but the one-time credit was not revoked:', revokeError.message);
    return NextResponse.json({ ok: false, refundedAtTelegram: true, error: 'Telegram выполнил возврат, но локальный статус экспорта требует ручной сверки. Обратитесь в поддержку.' }, { status: 500, headers: noStore });
  }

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
      return NextResponse.json({ ok: false, refundedAtTelegram: true, error: 'Возврат в Telegram прошёл, но локальная синхронизация требует ручной проверки.' }, { status: 500, headers: noStore });
    }
  }

  const { data: entitlementAfter } = await admin.from('dv_user_entitlements')
    .select('expires_at').eq('user_id', order.user_id).eq('tier', order.tier).maybeSingle();
  const { error: auditError } = await admin.from('dv_admin_subscription_actions').insert({
    actor_user_id: actorUserId,
    target_user_id: order.user_id,
    tier: order.tier,
    action: 'refund',
    days_added: 0,
    reason,
    order_id: order.id,
    old_expires_at: entitlementBefore?.expires_at || null,
    new_expires_at: entitlementAfter?.expires_at || null,
  });
  if (auditError) console.error('Refund succeeded but admin audit insert failed:', auditError.message);

  return NextResponse.json({ ok: true, refunded: true, auditRecorded: !auditError }, { headers: noStore });
}
