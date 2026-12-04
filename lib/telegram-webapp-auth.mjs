import { createHmac, timingSafeEqual } from 'node:crypto';

export const MAX_TELEGRAM_INIT_DATA_AGE_SECONDS = 6 * 60 * 60;

export function validateTelegramWebAppInitData(initData, botToken, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof initData !== 'string' || !initData || initData.length > 20000) {
    return { ok: false, error: 'Telegram не передал данные авторизации. Закройте Mini App и откройте его снова через меню бота.' };
  }
  if (typeof botToken !== 'string' || !botToken) {
    return { ok: false, error: 'Серверная проверка Telegram временно недоступна.' };
  }

  const params = new URLSearchParams(initData);
  const entries = [...params.entries()];
  const seen = new Set();
  for (const [key] of entries) {
    if (seen.has(key)) return { ok: false, error: 'В данных Telegram обнаружены повторяющиеся параметры.' };
    seen.add(key);
  }

  const receivedHash = params.get('hash');
  const authDate = Number(params.get('auth_date'));
  const userValue = params.get('user');
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isSafeInteger(authDate) || !userValue) {
    return { ok: false, error: 'Данные Telegram неполные или имеют неверный формат.' };
  }

  if (authDate > nowSeconds + 60 || nowSeconds - authDate > MAX_TELEGRAM_INIT_DATA_AGE_SECONDS) {
    return { ok: false, error: 'Данные Telegram устарели. Закройте Mini App и откройте его заново.' };
  }

  const dataCheckString = entries
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => key + '=' + value)
    .join('\n');

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expectedHash = createHmac('sha256', secret).update(dataCheckString).digest();
  const suppliedHash = Buffer.from(receivedHash, 'hex');
  if (suppliedHash.length !== expectedHash.length || !timingSafeEqual(suppliedHash, expectedHash)) {
    return { ok: false, error: 'Подпись Telegram не прошла проверку. Откройте приложение через официальную кнопку бота.' };
  }

  try {
    const user = JSON.parse(userValue);
    if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.first_name !== 'string' || !user.first_name.trim()) {
      return { ok: false, error: 'Профиль Telegram имеет неверный формат.' };
    }
    return { ok: true, user };
  } catch {
    return { ok: false, error: 'Не удалось прочитать профиль Telegram.' };
  }
}
