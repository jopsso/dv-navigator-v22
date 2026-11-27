import { signInWithTelegram } from './telegram-auth';

const REFRESH_MARGIN_SECONDS = 90;

export async function getFreshTelegramSession(supabase) {
  if (!supabase) return { session: null, error: 'Supabase не настроен.' };

  const { data, error } = await supabase.auth.getSession();
  let session = data?.session || null;
  if (error) console.warn('Could not read local Supabase session:', error.message);

  const expiresAt = Number(session?.expires_at || 0);
  const needsRefresh = !session?.access_token || !expiresAt || expiresAt <= Math.floor(Date.now() / 1000) + REFRESH_MARGIN_SECONDS;

  if (session?.refresh_token && needsRefresh) {
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.data?.session?.access_token) {
      return { session: refreshed.data.session, error: null, refreshed: true };
    }
    console.warn('Supabase session refresh failed; attempting Telegram re-auth:', refreshed.error?.message || 'no session');
  } else if (session?.access_token && !needsRefresh) {
    return { session, error: null, refreshed: false };
  }

  const initData = typeof window !== 'undefined' ? window.Telegram?.WebApp?.initData : '';
  if (initData) {
    const result = await signInWithTelegram(supabase);
    if (result.ok && result.session?.access_token) {
      return { session: result.session, error: null, refreshed: true };
    }
    return { session: null, error: result.error || 'Не удалось повторно подтвердить вход через Telegram.' };
  }

  return { session: null, error: 'Откройте приложение через кнопку меню Telegram и повторите вход.' };
}

export async function fetchAdminWithSession(supabase, url, options = {}) {
  let auth = await getFreshTelegramSession(supabase);
  if (!auth.session?.access_token) return { response: null, session: null, authError: auth.error };

  const send = token => fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  let response = await send(auth.session.access_token);
  if (response.status === 401 && typeof window !== 'undefined' && window.Telegram?.WebApp?.initData) {
    const relogin = await signInWithTelegram(supabase);
    if (relogin.ok && relogin.session?.access_token) {
      auth = { ...auth, session: relogin.session };
      response = await send(relogin.session.access_token);
    }
  }

  return { response, session: auth.session, authError: null };
}
