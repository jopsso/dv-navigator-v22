export async function signInWithTelegram(supabase) {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Авторизация доступна только в браузере.' };
  }
  if (!supabase) {
    return { ok: false, error: 'Не настроено подключение к Supabase.' };
  }

  const webApp = window.Telegram?.WebApp;
  webApp?.ready?.();
  webApp?.expand?.();
  const initData = webApp?.initData || '';

  if (!initData) {
    return {
      ok: false,
      outsideTelegram: true,
      error: 'Откройте DV Navigator через кнопку меню в @DVNavigatorAppBot.',
    };
  }

  let response;
  let payload;
  try {
    response = await fetch('/api/auth/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ initData }),
    });
    payload = await response.json();
  } catch {
    return { ok: false, error: 'Не удалось связаться с сервером. Проверьте интернет и повторите попытку.' };
  }

  if (!response.ok || !payload?.ok || !payload?.session?.access_token || !payload?.session?.refresh_token) {
    return {
      ok: false,
      error: payload?.error || 'Не удалось подтвердить вход через Telegram.',
    };
  }

  const { data, error } = await supabase.auth.setSession({
    access_token: payload.session.access_token,
    refresh_token: payload.session.refresh_token,
  });

  if (error || !data?.session) {
    return { ok: false, error: `Не удалось сохранить сессию: ${error?.message || 'неизвестная ошибка'}` };
  }

  return { ok: true, session: data.session, telegram: payload.telegram };
}
