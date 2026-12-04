import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import {
  callTelegram,
  createSupabaseAdmin,
  getTelegramBotToken,
  readBearerToken,
} from '../../../../lib/telegram-stars-server';
import { validateTelegramWebAppInitData } from '../../../../lib/telegram-webapp-auth.mjs';
import { canPurchaseDvPlan, getActiveEntitlements, resolveEntitlementPlanId, getDvPlan, SEASON_END_DATE } from '../../../../lib/dv-plans.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };

function fail(message, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status, headers: noStore });
}

export async function POST(request) {
  if (process.env.TELEGRAM_STARS_ENABLED !== 'true') {
    return fail('Покупки через Telegram Stars пока выключены.', 503);
  }

  let body;
  try { body = await request.json(); }
  catch { return fail('Некорректный запрос.', 400); }

  const planId = typeof body?.plan_id === 'string' ? body.plan_id.trim() : '';
  const staticPlan = getDvPlan(planId);
  if (!staticPlan || planId === 'free' || !staticPlan.active) return fail('Неизвестный тариф.', 404);
  if (body?.termsAccepted !== true) return fail('Перед покупкой необходимо подтвердить согласие с условиями.', 400);

  let admin;
  try { admin = createSupabaseAdmin(); }
  catch { return fail('Сервер платежей не настроен.', 503); }

  const accessToken = readBearerToken(request);
  if (!accessToken) return fail('Требуется авторизация Telegram.', 401);

  const { data: authData, error: authError } = await admin.auth.getUser(accessToken);
  const authUser = authData?.user;
  if (authError || !authUser?.id) return fail('Сессия истекла. Откройте Mini App заново через Telegram.', 401);

  let telegramValidation;
  try {
    telegramValidation = validateTelegramWebAppInitData(body?.initData, getTelegramBotToken());
  } catch {
    return fail('Серверная проверка Telegram временно недоступна.', 503);
  }
  if (!telegramValidation.ok) return fail(telegramValidation.error, 401);
  const telegramId = String(telegramValidation.user.id);

  const { data: account, error: accountError } = await admin
    .from('telegram_accounts')
    .select('user_id,telegram_id')
    .eq('telegram_id', telegramId)
    .maybeSingle();

  if (accountError || !account || account.user_id !== authUser.id) {
    return fail('Telegram-профиль не совпадает с текущей сессией. Откройте приложение заново через бота.', 403);
  }

  const { error: seasonSyncError } = await admin.rpc('sync_dv_seasonal_entitlements', {
    p_season_end_at: SEASON_END_DATE,
  });
  if (seasonSyncError) {
    console.error('DV season config sync failed:', seasonSyncError.message);
    return fail('Не удалось проверить срок сезонного доступа. Попробуйте позже.', 503);
  }

  const { data: catalogPlan, error: catalogError } = await admin
    .from('dv_plan_catalog')
    .select('plan_id,title,description,price_stars,duration_type,duration_days,season_end_at,max_profiles,ai_quota_type,ai_quota_limit,access_tier,active')
    .eq('plan_id', planId)
    .eq('active', true)
    .maybeSingle();

  if (catalogError || !catalogPlan) return fail('Этот тариф сейчас недоступен.', 404);

  const catalogMatchesConfig = Number(catalogPlan.price_stars) === staticPlan.priceStars
    && catalogPlan.duration_type === staticPlan.durationType
    && Number(catalogPlan.max_profiles) === staticPlan.maxProfiles
    && catalogPlan.ai_quota_type === staticPlan.aiQuotaType
    && Number(catalogPlan.ai_quota_limit) === staticPlan.aiQuotaLimit
    && catalogPlan.access_tier === staticPlan.accessTier;
  if (!catalogMatchesConfig) {
    console.error('DV plan catalog/config mismatch:', planId);
    return fail('Конфигурация тарифа обновляется. Попробуйте через несколько минут.', 503);
  }

  const now = Date.now();
  const seasonEndMs = staticPlan.durationType === 'season' ? Date.parse(SEASON_END_DATE) : NaN;
  if (staticPlan.durationType === 'season' && (!Number.isFinite(seasonEndMs) || seasonEndMs <= now)) {
    return fail('Окно доступа DV-2027 завершено. Покупка сезонного тарифа закрыта.', 409);
  }
  if (staticPlan.durationType === 'season'
    && Date.parse(catalogPlan.season_end_at || '') !== seasonEndMs) {
    return fail('Срок сезонного тарифа синхронизируется. Попробуйте позже.', 503);
  }

  const { data: currentEntitlements, error: entitlementError } = await admin
    .from('dv_user_entitlements')
    .select('plan_id,tier,starts_at,expires_at,max_profiles,used_profiles_count')
    .eq('user_id', authUser.id)
    .lte('starts_at', new Date(now).toISOString())
    .gt('expires_at', new Date(now).toISOString());

  if (entitlementError) return fail('Не удалось проверить действующий доступ. Попробуйте позже.', 500);
  const activeEntitlements = getActiveEntitlements(currentEntitlements || [], now);
  const currentHighest = activeEntitlements
    .map(item => ({ ...item, resolvedPlanId: resolveEntitlementPlanId(item) }))
    .sort((a,b) => (getDvPlan(b.resolvedPlanId)?.purchaseRank || 0) - (getDvPlan(a.resolvedPlanId)?.purchaseRank || 0))[0] || null;

  let agencyTopUpAllowed = false;
  if (planId === 'agency_pack_25' && currentHighest?.resolvedPlanId === 'agency_pack_25') {
    const agencyPacks = await admin.from('dv_agency_profile_packs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', authUser.id)
      .eq('status', 'active')
      .eq('expires_at', currentHighest.expires_at)
      .gt('expires_at', new Date(now).toISOString());
    if (agencyPacks.error) return fail('Не удалось проверить остаток агентских мест. Попробуйте позже.', 500);
    const currentCapacity = Number(currentHighest.max_profiles || 25) + Number(agencyPacks.count || 0) * 25;
    agencyTopUpAllowed = Number(currentHighest.used_profiles_count || 0) >= currentCapacity;
  }

  if (!canPurchaseDvPlan(planId, currentEntitlements || [], now) && !agencyTopUpAllowed) {
    return fail('Этот тариф нельзя приобрести поверх текущего доступа. Для следующего пакета Агентство 25 сначала используйте все активные места.', 409);
  }

  const pendingSince = new Date(now - 15 * 60 * 1000).toISOString();
  const { count: pendingCount, error: pendingError } = await admin
    .from('dv_payment_orders')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', authUser.id)
    .eq('status', 'pending')
    .gte('created_at', pendingSince);
  if (pendingError) return fail('Не удалось проверить незавершённые заказы. Попробуйте позже.', 500);
  if ((pendingCount || 0) >= 3) return fail('У вас уже есть несколько незавершённых счетов. Подождите 15 минут и попробуйте снова.', 429);

  const durationDays = staticPlan.durationType === 'days'
    ? staticPlan.durationDays
    : Math.max(1, Math.min(365, Math.ceil((seasonEndMs - now) / 86400000)));

  const invoicePayload = 'dv27:' + planId + ':' + randomUUID();
  const { data: order, error: orderError } = await admin
    .from('dv_payment_orders')
    .insert({
      user_id: authUser.id,
      telegram_id: telegramId,
      product_key: planId,
      plan_id: planId,
      tier: staticPlan.accessTier,
      duration_days: durationDays,
      amount_stars: Number(catalogPlan.price_stars),
      currency: 'XTR',
      invoice_payload: invoicePayload,
      status: 'pending',
    })
    .select('id')
    .single();

  if (orderError || !order?.id) {
    console.error('Could not create DV plan Stars order:', orderError?.message || 'unknown database error');
    return fail('Не удалось создать заказ. Повторите попытку.', 500);
  }

  try {
    const invoiceUrl = await callTelegram('createInvoiceLink', {
      title: String(catalogPlan.title).slice(0, 32),
      description: String(catalogPlan.description).slice(0, 255),
      payload: invoicePayload,
      currency: 'XTR',
      provider_token: '',
      prices: [{ label: String(catalogPlan.title).slice(0, 32), amount: Number(catalogPlan.price_stars) }],
    });
    return NextResponse.json({ ok: true, invoiceUrl, orderId: order.id, planId }, { headers: noStore });
  } catch (error) {
    await admin.from('dv_payment_orders')
      .update({ status: 'failed', failure_reason: String(error?.message || 'Telegram invoice error').slice(0, 500) })
      .eq('id', order.id);
    return fail('Telegram не смог создать счёт. Попробуйте позже.', 502);
  }
}
