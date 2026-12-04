import { NextResponse } from 'next/server';
import { createSupabaseAdmin, createSupabaseUserClient, readBearerToken } from '../../../lib/telegram-stars-server';
import { deriveDvAccess } from '../../../lib/access-control.mjs';
import { getAiQuotaConfig, resolveEntitlementPlanId } from '../../../lib/dv-plans.mjs';
import {
  buildDvAssistantSystemPrompt,
  rankDvAssistantSources,
  DV_ASSISTANT_REFERENCE_SOURCES,
  DV_2027_STATUS_SOURCE_KEYS,
  DV_2027_STATUS_VERIFIED_AT,
  buildDv2027StatusAnswer,
  isDv2027StatusQuestion,
  hasDv2027ScheduleAnnouncement,
} from '../../../lib/dv-assistant-sources.mjs';
import { fetchDvAssistantLiveSources } from '../../../lib/dv-assistant-live-sources.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };
const MODEL = 'openai/gpt-6.2-sol-fast';
const VALID_CYCLES = new Set(['DV-2026', 'DV-2027', 'DV-2028']);

function jsonError(error, status) {
  return NextResponse.json({ ok: false, error }, { status, headers: noStore });
}

function extractAssistantText(payload) {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content.map(part => typeof part?.text === 'string' ? part.text : '').join('\n').trim();
  }
  return '';
}

async function safeRows(queryPromise, sourceName) {
  try {
    const result = await queryPromise;
    if (result?.error) {
      console.error('DV assistant database source unavailable:', sourceName);
      return [];
    }
    return Array.isArray(result?.data) ? result.data : [];
  } catch {
    console.error('DV assistant database source request failed:', sourceName);
    return [];
  }
}

function buildStatusSourceList(liveSources = []) {
  const byKey = new Map(DV_ASSISTANT_REFERENCE_SOURCES.map(source => [source.key, source]));
  const liveByUrl = new Map((Array.isArray(liveSources) ? liveSources : [])
    .filter(source => source?.type === 'official-live-page' && source?.url)
    .map(source => [source.url, source]));
  const officialReferences = DV_2027_STATUS_SOURCE_KEYS.map((key, index) => {
    const source = byKey.get(key);
    if (!source) return null;
    const liveSource = liveByUrl.get(source.url);
    return {
      citation: index + 1,
      title: source.title,
      url: source.url,
      monitoring: liveSource?.monitoring || source.monitoring,
      publishedAt: null,
      lastVerifiedAt: liveSource?.lastVerifiedAt
        || (key === 'dv-entrant-status-check' ? null : DV_2027_STATUS_VERIFIED_AT),
    };
  }).filter(Boolean);

  const usedUrls = new Set(officialReferences.map(source => source.url));
  const liveReferences = (Array.isArray(liveSources) ? liveSources : [])
    .filter(source => source?.type === 'official-live-page' && source?.url && !usedUrls.has(source.url))
    .map((source, index) => ({
      citation: officialReferences.length + index + 1,
      title: source.title,
      url: source.url,
      monitoring: source.monitoring,
      publishedAt: null,
      lastVerifiedAt: source.lastVerifiedAt || null,
    }));
  return [...officialReferences, ...liveReferences];
}

export async function POST(request) {
  const token = readBearerToken(request);
  if (!token) return jsonError('Для работы с помощником войдите через Telegram.', 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError('Не удалось прочитать запрос.', 400);
  }

  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  const cycle = VALID_CYCLES.has(body?.cycle) ? body.cycle : 'DV-2027';
  if (!question || question.length > 1800) {
    return jsonError('Введите вопрос длиной до 1 800 символов.', 400);
  }

  let userClient;
  try {
    userClient = createSupabaseUserClient(token);
  } catch (error) {
    console.error('DV assistant auth configuration error:', error?.message || error);
    return jsonError('Авторизация помощника временно недоступна.', 503);
  }

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) return jsonError('Сессия истекла. Откройте Mini App через Telegram заново.', 401);

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch (error) {
    console.error('DV assistant database configuration error:', error?.message || error);
    return jsonError('Сервис дневного лимита временно недоступен.', 503);
  }

  // Resolve entitlements from the server-side ledger and admin status from the
  // caller-bound RPC; never trust editable user_metadata for paid access.
  const [entitlementsResult, adminResult] = await Promise.all([
    admin.from('dv_user_entitlements')
      .select('plan_id,tier,starts_at,expires_at')
      .eq('user_id', userId)
      .eq('status', 'active')
      .lte('starts_at', new Date().toISOString())
      .gt('expires_at', new Date().toISOString()),
    userClient.rpc('is_dv_admin'),
  ]);
  if (entitlementsResult.error || adminResult.error) {
    console.error('DV assistant access check failed:', entitlementsResult.error?.message || adminResult.error?.message || 'Unknown error');
    return jsonError('Не удалось проверить уровень доступа. Попробуйте позже.', 503);
  }

  const access = deriveDvAccess(entitlementsResult.data || [], adminResult.data === true);
  const quotaConfig = adminResult.data === true
    ? { planId: 'admin', quotaType: 'daily', quotaLimit: 20, entitlement: null }
    : getAiQuotaConfig(entitlementsResult.data || []);
  // RPC quota buckets can be legacy_*; the client-facing plan stays normalized
  // to the current plan ID so the real 20/day historical allowance is displayed.
  const entitlementUiPlanId = adminResult.data === true
    ? 'admin'
    : quotaConfig.entitlement
      ? resolveEntitlementPlanId(quotaConfig.entitlement)
      : quotaConfig.planId;
  const quotaLimit = quotaConfig.quotaLimit;
  const dailyLimit = quotaConfig.quotaType === 'lifetime_bonus' ? quotaLimit + 2 : quotaLimit;
  const accessTier = access.winnerPlus ? 'winner_plus'
    : access.premium ? 'premium'
      : access.photoPass ? 'photo_pass' : 'free';

  // Reserve atomically before calling the model. The usage counter is committed
  // only after a complete answer has been generated and validated.
  const quota = await admin.rpc('reserve_dv_plan_ai_quota', {
    p_user_id: userId,
    p_plan_id: quotaConfig.planId,
    p_quota_type: quotaConfig.quotaType,
    p_quota_limit: quotaConfig.quotaLimit,
    p_is_admin: adminResult.data === true,
  });
  if (quota.error) {
    console.error('DV assistant quota reservation failed:', quota.error.message);
    return jsonError('Не удалось проверить лимит AI-помощника. Попробуйте позже.', 503);
  }
  const quotaRow = Array.isArray(quota.data) ? quota.data[0] : quota.data;
  const reservationId = quotaRow?.reservation_id || null;
  const remaining = Number.isFinite(Number(quotaRow?.remaining))
    ? Math.max(0, Number(quotaRow.remaining))
    : Math.max(0, dailyLimit - Number(quotaRow?.used || 0));

  async function releaseReservation() {
    if (!reservationId) return;
    try {
      await admin.rpc('release_dv_plan_ai_quota', { p_user_id: userId, p_reservation_id: reservationId });
    } catch {}
  }

  async function commitReservation() {
    if (!reservationId) return false;
    const result = await admin.rpc('commit_dv_plan_ai_quota', { p_user_id: userId, p_reservation_id: reservationId });
    if (result.error) {
      console.error('DV assistant quota commit failed:', result.error.message);
      return false;
    }
    const row = Array.isArray(result.data) ? result.data[0] : result.data;
    return row?.ok === true;
  }

  async function getCommittedQuotaSnapshot() {
    const result = await admin.rpc('get_dv_plan_ai_quota_snapshot', {
      p_user_id: userId,
      p_plan_id: quotaConfig.planId,
      p_quota_type: quotaConfig.quotaType,
      p_quota_limit: quotaConfig.quotaLimit,
      p_is_admin: adminResult.data === true,
    });
    if (result.error) {
      console.error('DV assistant quota snapshot refresh failed:', result.error.message);
      return {
        remaining,
        dailyLimit,
        packageRemaining: null,
        freeRemaining: 0,
        resetsAt: quotaRow?.resets_at || null,
      };
    }
    const row = Array.isArray(result.data) ? result.data[0] : result.data;
    const packageRemaining = row?.package_remaining == null ? null : Math.max(0, Number(row.package_remaining));
    return {
      remaining: Math.max(0, Number(row?.remaining ?? remaining)),
      dailyLimit,
      packageRemaining,
      freeRemaining: quotaType === 'lifetime_bonus'
        ? Math.max(0, Number(row?.remaining ?? 0) - Number(packageRemaining || 0))
        : quotaType === 'lifetime' ? Math.max(0, Number(row?.remaining ?? 0)) : 0,
      resetsAt: row?.resets_at || quotaRow?.resets_at || null,
    };
  }
  const quotaType = quotaConfig.quotaType;
  const quotaLabel = quotaType === 'daily'
    ? dailyLimit + ' вопросов в сутки'
    : quotaType === 'lifetime_bonus'
      ? dailyLimit + ' вопросов всего: 2 бесплатных + 5 дополнительных'
      : dailyLimit + ' бесплатных вопросов на весь аккаунт';

  if (!quotaRow?.allowed) {
    const quotaMessage = quotaType === 'daily'
      ? 'Лимит AI-помощника на сегодня исчерпан. Он обновится через 24 часа после последнего сброса.'
      : quotaType === 'lifetime_bonus'
        ? 'Вы использовали все 7 вопросов: 2 бесплатных и 5 дополнительных по тарифу «1 Заявитель».'
        : 'Вы использовали 2 бесплатных вопроса на весь аккаунт. Выберите платный тариф, чтобы продолжить.';
    return NextResponse.json({
      ok: false,
      code: 'AI_QUOTA_EXCEEDED',
      error: quotaMessage,
      dailyLimit,
      remaining: 0,
      quotaType,
      quotaLabel,
      planId: entitlementUiPlanId,
      accessTier,
      upgradeRequired: quotaConfig.planId === 'free' || quotaConfig.planId === 'solo_season',
      packageRemaining: 0,
      freeRemaining: 0,
      resetsAt: quotaRow?.resets_at || null,
    }, { status: 402, headers: noStore });
  }

  const currentDate = new Date().toISOString().slice(0, 10);
  const liveSources = await fetchDvAssistantLiveSources({ question, cycle }).catch(() => []);
  const statusQuestion = isDv2027StatusQuestion(question, cycle);
  const newerScheduleFound = statusQuestion && hasDv2027ScheduleAnnouncement(liveSources);
  if (statusQuestion && !newerScheduleFound) {
    const status = buildDv2027StatusAnswer(currentDate);
    const committed = await commitReservation();
    if (!committed) {
      await releaseReservation();
      return jsonError('Не удалось подтвердить списание вопроса. Попробуйте ещё раз.', 503);
    }
    const snapshot = await getCommittedQuotaSnapshot();
    return NextResponse.json({
      ok: true,
      answer: status.answer,
      sources: buildStatusSourceList(liveSources),
      remaining: snapshot.remaining,
      dailyLimit: snapshot.dailyLimit,
      packageRemaining: snapshot.packageRemaining,
      freeRemaining: snapshot.freeRemaining,
      quotaType,
      quotaLabel,
      planId: entitlementUiPlanId,
      accessTier,
      resetsAt: snapshot.resetsAt,
    }, { headers: noStore });
  }

  const articleQuery = admin.from('news_articles')
    .select('id,title,summary,body,source_url,status,editorial_status,published_at,last_verified_at')
    .eq('status', 'published')
    .eq('editorial_status', 'published')
    .order('published_at', { ascending: false })
    .limit(20);
  const eventQuery = admin.from('dv_source_monitor_events')
    .select('id,source_key,title,summary,content_excerpt,detected_at')
    .eq('source_key', 'federal-register-dv')
    .order('detected_at', { ascending: false })
    .limit(5);

  const [articles, events] = await Promise.all([
    safeRows(articleQuery, 'published-news'),
    safeRows(eventQuery, 'federal-register-events'),
  ]);

  const sources = rankDvAssistantSources(question, {
    articles,
    events,
    liveSources,
    limit: 10,
  });
  const systemPrompt = buildDvAssistantSystemPrompt({
    cycle,
    sources,
    currentDate,
  });

  const gatewayToken = process.env.AI_GATEWAY_API_KEY
    || request.headers.get('x-vercel-oidc-token')
    || process.env.VERCEL_OIDC_TOKEN;
  if (!gatewayToken) {
    await releaseReservation();
    console.error('DV assistant Gateway authentication is unavailable for this deployment.');
    return jsonError('AI-помощник временно не подключён к AI Gateway. Попробуйте позже.', 503);
  }

  let gatewayResponse;
  try {
    gatewayResponse = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + gatewayToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: 'Вопрос по ' + cycle + ': ' + question },
        ],
        max_tokens: 1100,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(24000),
    });
  } catch (error) {
    await releaseReservation();
    console.error('DV assistant Gateway request failed:', error?.name || 'NetworkError');
    return jsonError('AI-помощник временно не отвечает. Повторите попытку чуть позже.', 502);
  }

  if (!gatewayResponse.ok) {
    await releaseReservation();
    console.error('DV assistant Gateway returned HTTP', gatewayResponse.status);
    return jsonError('AI Gateway временно отклонил запрос. Попробуйте позже.', 502);
  }

  const gatewayPayload = await gatewayResponse.json().catch(() => null);
  const answer = extractAssistantText(gatewayPayload);
  if (!answer) {
    await releaseReservation();
    return jsonError('Помощник не смог сформировать ответ по доступным источникам. Попробуйте задать вопрос иначе.', 502);
  }

  const committed = await commitReservation();
  if (!committed) {
    await releaseReservation();
    return jsonError('Не удалось подтвердить использование вопроса. Попробуйте ещё раз.', 503);
  }

  const snapshot = await getCommittedQuotaSnapshot();
  const safeSources = sources.map(source => ({
    citation: source.citation,
    title: source.title,
    url: source.url,
    monitoring: source.monitoring,
    publishedAt: source.publishedAt,
    lastVerifiedAt: source.lastVerifiedAt,
  }));

  return NextResponse.json({
    ok: true,
    answer,
    sources: safeSources,
    remaining: snapshot.remaining,
    dailyLimit: snapshot.dailyLimit,
    packageRemaining: snapshot.packageRemaining,
    freeRemaining: snapshot.freeRemaining,
    quotaType,
    quotaLabel,
    planId: entitlementUiPlanId,
    accessTier,
    resetsAt: snapshot.resetsAt,
  }, { headers: noStore });
}
