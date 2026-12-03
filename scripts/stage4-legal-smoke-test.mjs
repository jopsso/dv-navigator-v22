import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

const privacy = read('app/privacy/page.js');
const terms = read('app/terms/page.js');
const support = read('app/paysupport/page.js');
const layout = read('app/layout.js');
const home = read('app/page.js');
const webhook = read('app/api/telegram/stars/webhook/route.js');
const pkg = JSON.parse(read('package.json'));

const checks = [
  ['Privacy Policy remains an explicit Next.js route', privacy.includes('export default function PrivacyPage')],
  ['Privacy discloses Telegram profile identifiers and names', privacy.includes('Telegram ID') && privacy.includes('username')],
  ['Privacy explains opt-in storage of eligibility answers', privacy.includes('сохраняются в облачной истории только когда пользователь сам включает сохранение')],
  ['Privacy discloses Winner Center profile data', privacy.includes('страна и город интервью') && privacy.includes('количество заявителей')],
  ['Privacy describes payment-order data and Telegram Stars', privacy.includes('платёжный идентификатор Telegram') && privacy.includes('Telegram Stars')],
  ['Privacy accurately describes local photo processing, external model delivery and the current Web SDK telemetry clarification', privacy.includes('не отправляются на серверы DV Navigator') && privacy.includes('Google Cloud Storage') && privacy.includes('текущая Web SDK не включает телеметрию') && privacy.includes('общее') && privacy.includes('модели загружаются браузером')],
  ['Privacy identifies the core hosting and data providers', privacy.includes('Supabase') && privacy.includes('Vercel') && privacy.includes('Telegram')],
  ['Privacy distinguishes local settings from server-side records', privacy.includes('хранилище браузера') && privacy.includes('не удаляет сохранённые серверные записи')],
  ['Privacy gives an honest conditional route for data requests', privacy.includes('SUPPORT_TELEGRAM_USERNAME') && privacy.includes('Прямой контакт оператора')],
  ['Terms state Stars payment and no automatic renewal', terms.includes('Telegram Stars (XTR)') && terms.includes('не продлеваются автоматически')],
  ['Terms require confirmed Telegram successful_payment for access', terms.includes('successful_payment')],
  ['Terms do not promise an automatic refund', terms.includes('не означает одобрения или завершения возврата')],
  ['Terms link to privacy and payment support', terms.includes('href="/privacy"') && terms.includes('href="/paysupport"')],
  ['Payment support checks both server and UI payment flags', support.includes('TELEGRAM_STARS_ENABLED') && support.includes('NEXT_PUBLIC_TELEGRAM_STARS_ENABLED')],
  ['Payment support renders a contact only after username validation', support.includes('SUPPORT_TELEGRAM_USERNAME') && support.includes('supportUrl ?')],
  ['Payment support asks only for a short order code', support.includes('8 символов после знака #')],
  ['Root layout wraps the application with GlobalProvider and NativeShell', layout.includes('<GlobalProvider>') && layout.includes('<NativeShell>')],
  ['Home no longer embeds purchase terms or footer controls from other sections', !home.includes('premium-terms-check') && !home.includes('footer-legal-links')],
  ['Privacy, terms and payment support route files remain present', ['app/privacy/page.js','app/terms/page.js','app/paysupport/page.js'].every((path) => existsSync(resolve(root, path)))],
  ['Telegram bot provides privacy, terms and payment-support commands', webhook.includes("command === '/privacy'") && webhook.includes("command === '/terms'") && webhook.includes("command === '/paysupport'")],
  ['Stage 4 legal tests run in the production build', pkg.scripts.build.includes('test:stage4-legal')],
];

for (const [name, pass] of checks) {
  assert.equal(pass, true, name);
  console.log('PASS ' + name);
}

console.log('All ' + checks.length + ' legal, privacy and support checks passed.');
