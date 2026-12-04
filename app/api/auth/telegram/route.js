import { createHmac } from 'node:crypto';
import { validateTelegramWebAppInitData } from '../../../../lib/telegram-webapp-auth.mjs';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';


function fail(message, status = 400) {
  return NextResponse.json(
    { ok: false, error: message },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}


async function findUserBySyntheticEmail(admin, email) {
  // The mapping is normally found in telegram_accounts. This fallback repairs
  // an interrupted first login where Auth user creation succeeded but mapping did not.
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) return { user: null, error };
  const user = (data?.users || []).find((item) => item.email?.toLowerCase() === email.toLowerCase()) || null;
  return { user, error: null };
}

export async function POST(request) {
  const telegramTestMode = process.env.TELEGRAM_STARS_TEST_MODE === 'true';
  const botToken = telegramTestMode ? process.env.TELEGRAM_TEST_BOT_TOKEN : process.env.TELEGRAM_BOT_TOKEN;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!botToken || !supabaseUrl || !publishableKey || !secretKey) {
    return fail('Сервер не настроен. Проверьте TELEGRAM_BOT_TOKEN и SUPABASE_SECRET_KEY в переменных окружения Vercel.', 503);
  }

  let body;
  try { body = await request.json(); }
  catch { return fail('Некорректный запрос.', 400); }

  const validation = validateTelegramWebAppInitData(body?.initData, botToken);
  if (!validation.ok) return fail(validation.error, 401);

  const tg = validation.user;
  const telegramId = String(tg.id);
  const firstName = tg.first_name.trim().slice(0, 128);
  const lastName = typeof tg.last_name === 'string' ? tg.last_name.trim().slice(0, 128) : '';
  const username = typeof tg.username === 'string' ? tg.username.trim().slice(0, 64) : null;
  const fullName = `${firstName}${lastName ? ` ${lastName}` : ''}`.slice(0, 256);
  const syntheticEmail = `telegram-${telegramId}@users.dv-navigator.invalid`;

  // The stable password is derived only on the server from the bot token and
  // Telegram ID. It is never sent to the browser or stored in source control.
  const syntheticPassword = `${createHmac('sha256', botToken)
    .update(`dv-navigator:supabase-user:v1:${telegramId}`)
    .digest('base64url')}Aa9!`;

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  let { data: mapping, error: mappingError } = await admin
    .from('telegram_accounts')
    .select('user_id')
    .eq('telegram_id', telegramId)
    .maybeSingle();

  if (mappingError) {
    return fail('Не найдена таблица telegram_accounts. Выполните TELEGRAM_PRIMARY_AUTH.sql в Supabase SQL Editor.', 500);
  }

  let authUser = null;
  if (mapping?.user_id) {
    const { data, error } = await admin.auth.admin.getUserById(mapping.user_id);
    if (!error) authUser = data?.user || null;
  }

  if (!authUser) {
    const found = await findUserBySyntheticEmail(admin, syntheticEmail);
    if (found.error) return fail('Не удалось проверить пользователя Supabase. Проверьте SUPABASE_SECRET_KEY.', 500);
    authUser = found.user;

    if (!authUser) {
      const { data, error } = await admin.auth.admin.createUser({
        email: syntheticEmail,
        password: syntheticPassword,
        email_confirm: true,
        user_metadata: {
          auth_provider: 'telegram',
          provider: 'telegram',
          telegram_id: telegramId,
          telegram_username: username,
          telegram_first_name: firstName,
          telegram_last_name: lastName,
          name: fullName,
        },
      });
      if (error) {
        // Handle simultaneous first launches by recovering the just-created user.
        const retry = await findUserBySyntheticEmail(admin, syntheticEmail);
        if (retry.error || !retry.user) return fail('Не удалось создать профиль Telegram в Supabase. Проверьте настройки Auth и секретный ключ.', 500);
        authUser = retry.user;
      } else {
        authUser = data.user;
      }
    }
  }

  if (!authUser?.id) return fail('Не удалось определить профиль пользователя Telegram.', 500);

  const metadata = {
    auth_provider: 'telegram',
    provider: 'telegram',
    telegram_id: telegramId,
    telegram_username: username,
    telegram_first_name: firstName,
    telegram_last_name: lastName,
    name: fullName,
  };

  const { error: updateError } = await admin.auth.admin.updateUserById(authUser.id, {
    password: syntheticPassword,
    user_metadata: metadata,
  });
  if (updateError) return fail('Не удалось обновить профиль Telegram в Supabase. Проверьте права секретного ключа.', 500);

  const { error: upsertError } = await admin.from('telegram_accounts').upsert({
    user_id: authUser.id,
    telegram_id: telegramId,
    username,
    first_name: firstName,
    last_name: lastName || null,
    language_code: typeof tg.language_code === 'string' ? tg.language_code.slice(0, 32) : null,
    linked_at: new Date().toISOString(),
  }, { onConflict: 'telegram_id' });

  if (upsertError) return fail('Не удалось сохранить Telegram-профиль. Проверьте схему telegram_accounts.', 500);

  // Ensure profile exists even if the Auth trigger was not installed correctly.
  const { data: profileRow } = await admin.from('user_profiles').select('id,display_name').eq('id', authUser.id).maybeSingle();
  if (!profileRow) {
    await admin.from('user_profiles').upsert({ id: authUser.id, display_name: fullName, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  }

  const loginClient = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: loginData, error: loginError } = await loginClient.auth.signInWithPassword({
    email: syntheticEmail,
    password: syntheticPassword,
  });

  if (loginError || !loginData?.session) {
    return fail('Telegram проверен, но Supabase не выдал сессию. Убедитесь, что Email provider включён в Authentication → Providers. Письмо и SMTP не нужны.', 500);
  }

  return NextResponse.json({
    ok: true,
    session: {
      access_token: loginData.session.access_token,
      refresh_token: loginData.session.refresh_token,
    },
    telegram: {
      id: telegramId,
      first_name: firstName,
      last_name: lastName,
      username,
      photo_url: typeof tg.photo_url === 'string' ? tg.photo_url : null,
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}
