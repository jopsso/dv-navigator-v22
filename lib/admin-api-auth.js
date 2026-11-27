import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from './telegram-stars-server';

const noStore = { 'Cache-Control': 'no-store, max-age=0' };

function jsonError(message, status) {
  return { error: NextResponse.json({ ok: false, error: message }, { status, headers: noStore }) };
}

/**
 * Validates the caller's Supabase access token with the public client and checks
 * membership through the same SECURITY DEFINER RPC used by /admin.
 * Privileged database work is returned separately via the server-only secret client.
 */
export async function requireAdminRequest(request) {
  const token = readBearerToken(request);
  if (!token) return jsonError('Требуется вход через Telegram.', 401);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    console.error('Admin API auth configuration missing: public Supabase URL/key.');
    return jsonError('Серверная проверка авторизации не настроена.', 503);
  }

  const userClient = createClient(url, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user?.id) {
    console.warn('Admin API rejected caller session:', authError?.message || 'no authenticated user');
    return jsonError('Сессия Supabase недействительна или истекла. Повторно откройте Mini App через Telegram.', 401);
  }

  // Keep this identical to the check already used by the working Admin Panel.
  const { data: isAdmin, error: roleError } = await userClient.rpc('is_dv_admin');
  if (roleError) {
    console.error('Admin role RPC failed:', roleError.message);
    return jsonError('Не удалось проверить права администратора. Проверьте функцию is_dv_admin в Supabase.', 503);
  }
  if (isAdmin !== true) {
    return jsonError('Эта функция доступна только администратору. Проверьте права текущего Telegram-аккаунта.', 403);
  }

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch (error) {
    console.error('Admin service client configuration error:', error?.message || error);
    return jsonError('Серверная база данных администратора не настроена.', 503);
  }

  return { admin, actorUserId: user.id, user, token };
}

export { noStore };
