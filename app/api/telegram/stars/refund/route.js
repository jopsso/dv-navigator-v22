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
    .select('id,user_id,telegram_id,tier,plan_id,status,telegram_payment_charge_id')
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

  // Agency add-on packs can only be refunded before the first client slot is used.
  // Check before asking Telegram to refund the Stars so a used pack is never
  // partially refunded and left active in the application.
  if (order.plan_id === 'agency_pack_25') {
    const { data: addOnPack, error: addOnLookupError } = await admin
      .from('dv_agency_profile_packs')
      .select('profiles_used_count,status')
      .eq('order_id', order.id)
      .maybeSingle();
    if (addOnLookupError) {
      console.error('Agency add-on refund preflight failed:', addOnLookupError.message);
      return NextResponse.json({ ok: false, error: 'Не удалось проверить использование мест пакета. Возврат не отправлен.' }, { status: 503, headers: noStore });
    }
    if (addOnPack && (addOnPack.status !== 'active' || Number(addOnPack.profiles_used_count || 0) > 0)) {
      return NextResponse.json({ ok: false, error: 'Дополнительный пакет нельзя вернуть после использования хотя бы одного места.' }, { status: 409, headers: noStore });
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
  if (revokeError) {
    console.error('Telegram refund succeeded but RPC reconciliation failed; using direct service-role updates:', revokeError.message);
    const now = new Date().toISOString();
    const { error: orderUpdateError } = await admin.from('dv_payment_orders')
      .update({ status: 'refunded', refunded_at: now })
      .eq('id', order.id)
      .eq('status', 'paid');
    const { error: entitlementUpdateError } = await admin.from('dv_user_entitlements')
      .update({ expires_at: now, status: 'expired', updated_at: now })
      .eq('last_order_id', order.id);
    const { error: agencyPackUpdateError } = order.plan_id === 'agency_pack_25'
      ? await admin.from('dv_agency_profile_packs')
        .update({ status: 'refunded', updated_at: now })
        .eq('order_id', order.id)
        .eq('status', 'active')
      : { error: null };
    if (orderUpdateError || entitlementUpdateError || agencyPackUpdateError) {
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
