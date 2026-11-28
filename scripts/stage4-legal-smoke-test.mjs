import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

const privacy = read('app/privacy/page.js');
const terms = read('app/terms/page.js');
const support = read('app/paysupport/page.js');
const page = read('app/page.js');
const webhook = read('app/api/telegram/stars/webhook/route.js');
const pkg = JSON.parse(read('package.json'));

const checks = [
  ['Privacy Policy is an explicit Next.js route', privacy.includes('export default function PrivacyPage')],
  ['Privacy discloses Telegram profile identifiers and names', /Telegram ID/.test(privacy) && /username/.test(privacy)],
  ['Privacy explains opt-in storage of eligibility answers', /сохраняются в облачной истории только когда пользователь сам включает сохранение/.test(privacy)],
  ['Privacy discloses Winner Center profile data', /страна и город интервью/.test(privacy) && /количество заявителей/.test(privacy)],
  ['Privacy describes payment-order data and Telegram Stars', /платёжный идентификатор Telegram/.test(privacy) && /Telegram Stars/.test(privacy)],
  ['Privacy accurately describes local photo processing and external model delivery', /не загружается на сервер DV Navigator/.test(privacy) && /Google Cloud Storage/.test(privacy)],
  ['Privacy identifies the core hosting and data providers', /Supabase/.test(privacy) && /Vercel/.test(privacy) && /Telegram/.test(privacy)],
  ['Privacy distinguishes local settings from server-side records', /хранилище браузера/.test(privacy) && /не удаляет сохранённые серверные записи/.test(privacy)],
  ['Privacy gives an honest conditional route for data requests', /SUPPORT_TELEGRAM_USERNAME/.test(privacy) === false && /Прямой контакт оператора/.test(privacy)],
  ['Terms state Stars payment and no automatic renewal', /Telegram Stars \(XTR\)/.test(terms) && /не продлеваются автоматически/.test(terms)],
  ['Terms require confirmed Telegram successful_payment for access', /successful_payment/.test(terms)],
  ['Terms do not promise an automatic refund', /не означает одобрения или завершения возврата/.test(terms)],
  ['Terms link to the privacy policy and support page', /href="\/privacy"/.test(terms) && /href="\/paysupport"/.test(terms)],
  ['Payment support checks both server and UI payment flags', /TELEGRAM_STARS_ENABLED/.test(support) && /NEXT_PUBLIC_TELEGRAM_STARS_ENABLED/.test(support)],
  ['Payment support renders a contact only after username validation', /SUPPORT_TELEGRAM_USERNAME/.test(support) && /\\{supportUrl \\?/.test(support)],
  ['Payment support asks only for a short order code', /8 символов после знака #/.test(support)],
  ['Premium links the terms and privacy notice before purchase', /href="\/terms"/.test(page) && /href="\/privacy"/.test(page) && /premium-terms-check/.test(page)],
  ['App footer includes privacy, terms and payment support links', /footer-legal-links/.test(page) && /href="\/paysupport"/.test(page)],
  ['Telegram bot provides privacy, terms and payment-support commands', /command === '\\/privacy'/.test(webhook) && /command === '\\/terms'/.test(webhook) && /command === '\\/paysupport'/.test(webhook)],
  ['Stage 4 legal tests run in the production build', /test:stage4-legal/.test(pkg.scripts.build)],
];

for (const [name, pass] of checks) {
  assert.equal(pass, true, name);
  console.log('PASS ' + name);
}

console.log('All ' + checks.length + ' Stage 4 legal and support checks passed.');
