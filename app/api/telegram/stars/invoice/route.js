import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { callTelegram, createSupabaseAdmin, readBearerToken } from '../../../../../lib/telegram-stars-server';
import { getPurchaseConflictTiers } from '../../../../../lib/access-control.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function fail(message, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  if (process.env.TELEGRAM_STARS_ENABLED !== 'true') {
    return fail('Платежи пока выключены до завершения тестирования Telegram Stars.', 503);
  }

  let admin;
  try { admin = createSupabaseAdmin(); }
  catch { return fail('Сервер платежей не настроен. Проверьте переменные Supabase.', 503); }

  const accessToken = readBearerToken(request);
  if (!accessToken) return fail('Требуется авторизация Telegram.', 401);

  const { data: authData, error: authError } = await admin.auth.getUser(accessToken);
  const user = authData?.user;
  if (authError || !user?.id || user.user_metadata?.auth_provider !== 'telegram') {
    return fail('Не удалось подтвердить пользователя. Откройте Mini App заново через Telegram.', 401);
  }

  let body;
  try { body = await request.json(); }
  catch { return fail('Некорректный запрос.', 400); }
  const productKey = typeof body?.productKey === 'string' ? body.productKey.trim() : '';
  if (body?.termsAccepted !== true) return fail('Перед покупкой необходимо подтвердить согласие с условиями.', 400);
  if (!/^[a-z0-9_]{3,64}$/.test(productKey)) return fail('Неизвестный продукт.', 400);

  const { data: account, error: accountError } = await admin
    .from('telegram_accounts')
    .select('telegram_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (accountError || !account?.telegram_id) return fail('Telegram-профиль не найден. Повторно откройте приложение через бота.', 403);

  const { data: product, error: productError } = await admin
    .from('dv_products')
    .select('product_key,title,description,tier,price_stars,duration_days,active')
    .eq('product_key', productKey)
    .eq('active', true)
    .maybeSingle();
  if (productError || !product) return fail('Этот тариф сейчас недоступен.', 404);

  if (productKey === 'photo_export_149') {
    if (Number(product.price_stars) !== 149 || product.tier !== 'photo_pass') {
      return fail('Одноразовый экспорт временно недоступен. Обновите приложение позже.', 409);
    }
    const { data: existingCredit, error: creditError } = await admin
      .from('dv_photo_export_credits')
      .select('order_id,status')
      .eq('user_id', user.id)
      .in('status', ['available', 'reserved'])
      .limit(1)
      .maybeSingle();
    if (creditError) return fail('Не удалось проверить оплаченный экспорт. Попробуйте позже.', 500);
    if (existingCredit) return fail('У вас уже есть оплаченный экспорт. Завершите его без повторной оплаты.', 409);
  } else {
    const tiersToCheck = getPurchaseConflictTiers(product.tier);
    if (!tiersToCheck.length) return fail('Неизвестный уровень доступа продукта.', 409);
    const now = new Date().toISOString();
    const { data: existingEntitlements, error: entitlementError } = await admin
      .from('dv_user_entitlements')
      .select('tier,starts_at,expires_at')
      .eq('user_id', user.id)
      .in('tier', tiersToCheck)
      .lte('starts_at', now)
      .gt('expires_at', now);
    if (entitlementError) return fail('Не удалось проверить действующий доступ. Попробуйте позже.', 500);
    if (existingEntitlements?.length) return fail('Этот уровень доступа уже активен. Повторную покупку можно сделать после окончания срока.', 409);
  }

  // Limit repeated pending invoices for one account. A canceled invoice can be recreated after 15 minutes.
  const pendingSince = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count: pendingCount, error: pendingError } = await admin
    .from('dv_payment_orders')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('status', 'pending')
    .gte('created_at', pendingSince);
  if (pendingError) return fail('Не удалось проверить незавершённые заказы. Попробуйте позже.', 500);
  if ((pendingCount || 0) >= 3) return fail('У вас уже есть несколько незавершённых счетов. Подождите 15 минут и попробуйте снова.', 429);

  const invoicePayload = `dvnav:${randomUUID()}`;
  const { data: order, error: orderError } = await admin
    .from('dv_payment_orders')
    .insert({
      user_id: user.id,
      telegram_id: account.telegram_id,
      product_key: product.product_key,
      tier: product.tier,
      duration_days: product.duration_days,
      amount_stars: product.price_stars,
      currency: 'XTR',
      invoice_payload: invoicePayload,
      status: 'pending',
    })
    .select('id')
    .single();
  if (orderError || !order?.id) return fail('Не удалось создать заказ. Повторите попытку.', 500);

  try {
    const invoiceUrl = await callTelegram('createInvoiceLink', {
      title: String(product.title).slice(0, 32),
      description: String(product.description).slice(0, 255),
      payload: invoicePayload,
      currency: 'XTR',
      provider_token: '',
      prices: [{ label: String(product.title).slice(0, 32), amount: Number(product.price_stars) }],
      // Telegram requires an empty provider_token for digital goods paid in Stars.
    });
    return NextResponse.json({ ok: true, invoiceUrl, orderId: order.id }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    await admin.from('dv_payment_orders').update({ status: 'failed', failure_reason: String(error?.message || 'Telegram invoice error').slice(0, 500) }).eq('id', order.id);
    return fail('Telegram не смог создать счёт. Проверьте настройки бота и попробуйте позже.', 502);
  }
}
