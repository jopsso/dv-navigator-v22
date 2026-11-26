import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const envPath = resolve(process.cwd(), '.env.local');
if (!existsSync(envPath)) {
  console.error('Не найден .env.local. Запустите команду из корня проекта.');
  process.exit(1);
}
const env = {};
for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) continue;
  const index = line.indexOf('=');
  if (index < 1) continue;
  const key = line.slice(0, index).trim();
  let value = line.slice(index + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  env[key] = value;
}

const testMode = env.TELEGRAM_STARS_TEST_MODE === 'true';
const token = testMode ? env.TELEGRAM_TEST_BOT_TOKEN : env.TELEGRAM_BOT_TOKEN;
const secret = env.TELEGRAM_WEBHOOK_SECRET;
const appUrl = (env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '');
if (!token || !secret || !appUrl.startsWith('https://')) {
  console.error('Нужны TELEGRAM_BOT_TOKEN (или TELEGRAM_TEST_BOT_TOKEN), TELEGRAM_WEBHOOK_SECRET и HTTPS NEXT_PUBLIC_APP_URL.');
  process.exit(1);
}
const apiUrl = `https://api.telegram.org/bot${token}${testMode ? '/test' : ''}/setWebhook`;
const response = await fetch(apiUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    url: `${appUrl}/api/telegram/stars/webhook`,
    secret_token: secret,
    allowed_updates: ['message', 'pre_checkout_query'],
  }),
});
const result = await response.json().catch(() => null);
if (!response.ok || !result?.ok) {
  console.error(`Telegram не принял webhook: ${result?.description || response.status}`);
  process.exit(1);
}
console.log(`Webhook зарегистрирован: ${appUrl}/api/telegram/stars/webhook`);
console.log(`Окружение: ${testMode ? 'TEST' : 'PRODUCTION'}`);
console.log('Убедитесь, что такой же TELEGRAM_WEBHOOK_SECRET добавлен в Vercel и выполнен Redeploy.');
