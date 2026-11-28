import { NextResponse } from 'next/server';
import { createSupabaseAdmin, createSupabaseUserClient, readBearerToken } from '../../../lib/telegram-stars-server';
import { buildDvAssistantSystemPrompt, rankDvAssistantSources } from '../../../lib/dv-assistant-sources.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const noStore = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };
const DAILY_LIMIT = 15;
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

  const gatewayToken = process.env.AI_GATEWAY_API_KEY
    || request.headers.get('x-vercel-oidc-token')
    || process.env.VERCEL_OIDC_TOKEN;
  if (!gatewayToken) {
    console.error('DV assistant Gateway authentication is unavailable for this deployment.');
    return jsonError('AI-помощник ещё не подключён к AI Gateway в настройках Production.', 503);
  }

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch (error) {
    console.error('DV assistant database configuration error:', error?.message || error);
    return jsonError('Сервис источников временно недоступен.', 503);
  }

  const quota = await admin.rpc('consume_dv_ai_assistant_quota', {
    p_user_id: userId,
    p_daily_limit: DAILY_LIMIT,
  });
  if (quota.error) {
    console.error('DV assistant quota check failed:', quota.error.message);
    return jsonError('Не удалось проверить дневной лимит помощника. Попробуйте позже.', 503);
  }
  const quotaRow = Array.isArray(quota.data) ? quota.data[0] : quota.data;
  if (!quotaRow?.allowed) {
    return NextResponse.json({
      ok: false,
      error: 'Дневной лимит вопросов исчерпан. Попробуйте снова после обновления лимита по UTC.',
      resetsAt: quotaRow?.resets_at || null,
    }, { status: 429, headers: noStore });
  }

  const [articlesResult, eventsResult] = await Promise.all([
    admin.from('news_articles')
      .select('id,title,summary,body,source_url,status,editorial_status,published_at,last_verified_at')
      .eq('status', 'published')
      .eq('editorial_status', 'published')
      .order('published_at', { ascending: false })
      .limit(20),
    admin.from('dv_source_monitor_events')
      .select('id,source_key,title,summary,content_excerpt,detected_at')
      .eq('source_key', 'federal-register-dv')
      .order('detected_at', { ascending: false })
      .limit(5),
  ]);

  if (articlesResult.error || eventsResult.error) {
    console.error('DV assistant source lookup failed:', articlesResult.error?.message || eventsResult.error?.message);
    return jsonError('Не удалось загрузить проверенные официальные источники.', 503);
  }

  const sources = rankDvAssistantSources(question, {
    articles: articlesResult.data || [],
    events: eventsResult.data || [],
    limit: 6,
  });
  const systemPrompt = buildDvAssistantSystemPrompt({
    cycle,
    sources,
    currentDate: new Date().toISOString().slice(0, 10),
  });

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
        temperature: 0.2,
        max_tokens: 1100,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(24000),
    });
  } catch (error) {
    console.error('DV assistant Gateway request failed:', error?.name || 'NetworkError');
    return jsonError('AI-помощник временно не отвечает. Повторите попытку чуть позже.', 502);
  }

  if (!gatewayResponse.ok) {
    console.error('DV assistant Gateway returned HTTP', gatewayResponse.status);
    return jsonError('AI Gateway временно отклонил запрос. Попробуйте позже.', gatewayResponse.status === 429 ? 429 : 502);
  }

  const gatewayPayload = await gatewayResponse.json().catch(() => null);
  const answer = extractAssistantText(gatewayPayload);
  if (!answer) return jsonError('Помощник не смог сформировать ответ по доступным источникам.', 502);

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
    remaining: Math.max(0, DAILY_LIMIT - Number(quotaRow.used || 1)),
  }, { headers: noStore });
}
