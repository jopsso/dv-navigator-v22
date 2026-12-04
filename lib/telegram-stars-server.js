import { createClient } from '@supabase/supabase-js';

export function createSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY');
  return createClient(url, secret, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

/**
 * Create a least-privilege Supabase client bound to the authenticated caller.
 * RLS and SECURITY DEFINER RPCs evaluate auth.uid() for this exact JWT.
 * Do not use this client for cross-user or administrative data access.
 */
export function createSupabaseUserClient(accessToken) {
  if (typeof accessToken !== 'string' || accessToken.length < 20) {
    throw new Error('A valid Supabase access token is required');
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  return createClient(url, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

export function getTelegramBotToken() {
  const testMode = process.env.TELEGRAM_STARS_TEST_MODE === 'true';
  const token = testMode ? process.env.TELEGRAM_TEST_BOT_TOKEN : process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error(testMode ? 'Missing TELEGRAM_TEST_BOT_TOKEN' : 'Missing TELEGRAM_BOT_TOKEN');
  return token;
}

export function telegramApiUrl(method) {
  const token = getTelegramBotToken();
  const testMode = process.env.TELEGRAM_STARS_TEST_MODE === 'true';
  return `https://api.telegram.org/bot${token}${testMode ? '/test' : ''}/${method}`;
}

export async function callTelegram(method, payload, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs)
    ? Math.max(500, Math.min(9000, options.timeoutMs))
    : 9000;
  const response = await fetch(telegramApiUrl(method), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) {
    const message = result?.description || `Telegram API ${method} failed with HTTP ${response.status}`;
    throw new Error(message);
  }
  return result.result;
}

export function readBearerToken(request) {
  const authorization = request.headers.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1] || null;
}

export function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  // Both values are server-generated/high-entropy secrets; compare without early byte exit.
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}
