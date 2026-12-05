import { NextResponse } from 'next/server';
import { callTelegram, createSupabaseAdmin, safeEqual } from '../../../../../lib/telegram-stars-server';
import { canPurchaseDvPlan, getDvPlan } from '../../../../../lib/dv-plans.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function reply(chatId, text, extra = {}) {
  if (!chatId) return;
  try { await callTelegram('sendMessage', { chat_id: chatId, text, ...extra }); }
  catch (error) { console.error('Telegram sendMessage error:', error?.message || error); }
}

async function processPreCheckout(admin, query) {
  const payload = query?.invoice_payload;
  const telegramId = query?.from?.id != null ? String(query.from.id) : '';
  let reason = '';
  if (!payload || !telegramId || query.currency !== 'XTR') {
    reason = 'Данные платежа неполные или неверные.';
  } else {
    try {
      const { data: order, error: orderError } = await admin
        .from('dv_payment_orders')
        .select('product_key')
        .eq('invoice_payload', payload)
        .maybeSingle();
      if (orderError || !order) {
        reason = 'Заказ не найден. Создайте новый счёт в DV Navigator.';
      } else {
        const validator = order.product_key === 'photo_export_149'
          ? 'validate_dv_photo_export_precheckout'
          : 'validate_dv_stars_precheckout';
        const { data, error } = await admin.rpc(validator, {
          p_invoice_payload: payload,
          p_telegram_id: telegramId,
          p_currency: query.currency,
          p_total_amount: Number(query.total_amount),
        }).abortSignal(AbortSignal.timeout(3000));
        if (error || !data?.ok) {
          const reasonMap = {
            order_not_found: 'Заказ не найден. Создайте новый счёт в DV Navigator.',
            order_not_pending: 'Этот заказ уже обработан или больше не активен.',
            telegram_user_mismatch: 'Этот счёт создан для другого Telegram-аккаунта.',
            currency_mismatch: 'Неверная валюта платежа.',
            amount_mismatch: 'Сумма счёта не совпадает. Создайте новый заказ.',
            another_invoice_in_checkout: 'У вас уже открыта оплата другого счёта. Завершите её или вернитесь позже.',
            plan_catalog_mismatch: 'Тариф обновился. Создайте новый счёт.',
            product_catalog_mismatch: 'Продукт обновился. Создайте новый счёт.',
            plan_conflict: 'Этот тариф нельзя приобрести поверх текущего доступа.',
            legacy_tier_conflict: 'Этот уровень доступа уже активен.',
            photo_credit_exists: 'У вас уже есть оплаченный экспорт. Завершите его без повторной оплаты.',
          };
          reason = error
            ? 'Не удалось быстро проверить заказ. Создайте новый счёт и попробуйте ещё раз.'
            : reasonMap[data?.reason] || 'Не удалось подтвердить этот заказ.';
        }
      }
    } catch (error) {
      console.error('Telegram pre-checkout validation failed:', error?.name || 'DatabaseError');
      reason = 'Не удалось быстро проверить заказ. Создайте новый счёт и попробуйте ещё раз.';
    }
  }

  try {
    await callTelegram('answerPreCheckoutQuery', reason
      ? { pre_checkout_query_id: query.id, ok: false, error_message: reason }
      : { pre_checkout_query_id: query.id, ok: true }, { timeoutMs: 2500 });
  } catch (error) {
    console.error('Could not answer Telegram pre-checkout query:', error?.name || 'TelegramApiError');
    throw error;
  }
}

async function processSuccessfulPayment(admin, message) {
  const payment = message?.successful_payment;
  const telegramId = message?.from?.id != null ? String(message.from.id) : '';
  if (!payment || !telegramId) throw new Error('Successful payment update is incomplete');

  const { data: order, error: orderError } = await admin.from('dv_payment_orders')
    .select('id,telegram_id,status,amount_stars,currency,plan_id,product_key')
    .eq('invoice_payload', payment.invoice_payload)
    .maybeSingle();
  if (orderError || !order) throw new Error('Payment order not found for successful_payment');
  if (order.telegram_id !== telegramId) throw new Error('Telegram account mismatch for successful_payment');
  if (payment.currency !== 'XTR' || order.currency !== 'XTR') throw new Error('Unexpected Stars currency');
  if (Number(payment.total_amount) !== Number(order.amount_stars)) throw new Error('Telegram payment amount mismatch');

  const completionRpc = order.product_key === 'photo_export_149'
    ? 'complete_dv_photo_export_order'
    : 'complete_dv_stars_order';
  const { data, error } = await admin.rpc(completionRpc, {
    p_invoice_payload: payment.invoice_payload,
    p_telegram_payment_charge_id: payment.telegram_payment_charge_id,
    p_telegram_id: telegramId,
    p_currency: payment.currency,
    p_total_amount: Number(payment.total_amount),
  });
  if (error || !data?.ok) throw new Error(error?.message || 'Could not complete Telegram Stars order');

  if (order.product_key === 'photo_export_149') {
    await reply(message.chat?.id, 'Оплата подтверждена. Вам доступен один экспорт фото для DV. Вернитесь в DV Navigator → Photo Check и сохраните готовый JPEG.');
  } else {
    await reply(message.chat?.id, 'Оплата подтверждена Telegram. Доступ DV Navigator активирован. Откройте Mini App → Premium, чтобы увидеть срок действия.');
  }
}

async function processTextCommand(message) {
  const text = String(message?.text || '').trim();
  const chatId = message?.chat?.id;
  const command = text.split(/\s+/, 1)[0].split('@')[0].toLowerCase();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://dv-navigator-v22.vercel.app';
  if (command === '/start') {
    await reply(chatId, 'Добро пожаловать в DV Navigator. Откройте приложение, чтобы проверить требования, подготовиться к DV и управлять доступом.\n\nКоманды: /privacy — конфиденциальность, /terms — условия цифрового доступа, /paysupport — помощь с оплатой.', {
      reply_markup: { inline_keyboard: [[{ text: 'Открыть DV Navigator', web_app: { url: appUrl } }]] },
    });
  } else if (command === '/privacy') {
    await reply(chatId, 'Политика конфиденциальности DV Navigator: ' + appUrl + '/privacy\n\nВ ней описаны данные Telegram-профиля, сохранённые ответы и чек-листы, сведения о заказах Stars и локальная обработка фотографий.');
  } else if (command === '/terms') {
    await reply(chatId, 'Условия цифрового доступа DV Navigator: ' + appUrl + '/terms\nПолитика конфиденциальности: ' + appUrl + '/privacy\n\nПокупки внутри Telegram оплачиваются Telegram Stars (XTR). Разовые пакеты не продлеваются автоматически. Доступ выдаётся только после подтверждённого successful_payment.');
  } else if (command === '/paysupport') {
    const support = String(process.env.SUPPORT_TELEGRAM_USERNAME || '').trim();
    const messageText = support
      ? 'Поддержка платежей DV Navigator: напишите ' + support + '. Укажите короткий номер заказа из Premium → История покупок и кратко опишите проблему. Не отправляйте паспортные данные, коды входа или confirmation number.\n\nИнструкция: ' + appUrl + '/paysupport'
      : 'Прямой контакт оператора поддержки ещё не опубликован. Не переводите Stars и не отправляйте данные неизвестным аккаунтам. Инструкция по заказам и сведения о канале поддержки: ' + appUrl + '/paysupport';
    await reply(chatId, messageText);
  }
}
export async function POST(request) {
  const configuredSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const receivedSecret = request.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!configuredSecret || !safeEqual(configuredSecret, receivedSecret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let update;
  try { update = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 }); }

  let admin;
  try { admin = createSupabaseAdmin(); }
  catch (error) {
    console.error('Telegram Stars webhook configuration error:', error?.message || error);
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  try {
    if (update?.pre_checkout_query) {
      await processPreCheckout(admin, update.pre_checkout_query);
    } else if (update?.message?.successful_payment) {
      await processSuccessfulPayment(admin, update.message);
    } else if (update?.message?.text) {
      await processTextCommand(update.message);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Telegram Stars webhook processing error:', error?.message || error);
    // Return 500 for payment processing errors so Telegram can retry delivery.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
