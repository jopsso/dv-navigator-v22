import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const envPath = resolve(process.cwd(), '.env.local');
if (!existsSync(envPath)) {
  console.error('Не найден .env.local. Запустите команду из корневой папки проекта.');
  process.exit(1);
}

let contents = readFileSync(envPath, 'utf8');
const has = (key) => new RegExp(`^${key}=`, 'm').test(contents);
const additions = [];
if (!has('TELEGRAM_WEBHOOK_SECRET')) {
  additions.push(`TELEGRAM_WEBHOOK_SECRET=${randomBytes(32).toString('hex')}`);
}
if (!has('TELEGRAM_STARS_ENABLED')) additions.push('TELEGRAM_STARS_ENABLED=false');
if (!has('NEXT_PUBLIC_TELEGRAM_STARS_ENABLED')) additions.push('NEXT_PUBLIC_TELEGRAM_STARS_ENABLED=false');
if (!has('NEXT_PUBLIC_APP_URL')) additions.push('NEXT_PUBLIC_APP_URL=https://dv-navigator-v22.vercel.app');
if (!has('TELEGRAM_STARS_TEST_MODE')) additions.push('TELEGRAM_STARS_TEST_MODE=false');

if (additions.length) {
  contents = `${contents.replace(/\s*$/, '')}\n\n# DV Navigator Telegram Stars\n${additions.join('\n')}\n`;
  writeFileSync(envPath, contents, 'utf8');
  console.log('Добавлены настройки платежей в .env.local. TELEGRAM_STARS_ENABLED оставлен false — списания отключены.');
} else {
  console.log('Настройки Telegram Stars уже присутствуют в .env.local.');
}
console.log('Следующий шаг — добавить те же новые значения в Vercel. Не публикуйте .env.local в GitHub.');
