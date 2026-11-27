import fs from 'node:fs';
import assert from 'node:assert/strict';

const page = fs.readFileSync('app/page.js', 'utf8');
const css = fs.readFileSync('app/globals.css', 'utf8');

const checks = [
  ['five primary destinations', /const navItems = \[([\s\S]*?)\];/.exec(page)?.[1]?.match(/\{ id:/g)?.length === 5],
  ['tools hub route exists', page.includes("section === 'tools'")],
  ['library route is independent from checkout', page.includes("section === 'library'") && page.includes("section === 'premium'")],
  ['premium page links to library', page.includes("setSection('library')")],
  ['library paywall routes to plans', page.includes('Материалы доступны с Premium') && page.includes("setSection('premium')")],
  ['news remains accessible from tools hub', page.includes("setSection('news')")],
  ['Winner Center remains accessible from plan', page.includes("setSection('winner')")],
  ['reading scale has device persistence', page.includes("dv-navigator-reader-scale")],
  ['reader scale has 90–125% bounds', page.includes('Math.min(1.25, Math.max(0.9')],
  ['global A− and A+ controls exist', page.includes('Уменьшить текст') && page.includes('Увеличить текст')],
  ['profile shows subscription status', page.includes('МОЙ ДОСТУП') && page.includes("'WINNER PLUS'") && page.includes("'PREMIUM'")],
  ['Telegram sign-in flow preserved', page.includes('signInWithTelegram(supabase)')],
  ['tier entitlement evaluation preserved', page.includes('deriveDvAccess(premiumEntitlements, isAdmin, accessClock)')],
  ['Telegram Stars checkout flow preserved', page.includes('buyPremiumProduct(product.product_key)') && page.includes('successful_payment')],
  ['admin profile entry preserved', page.includes('Администрирование') && page.includes('profile-admin-entry')],
  ['mobile nav reduced to five columns', /\.mobile-nav\s*\{[^}]*grid-template-columns:\s*repeat\(5,/.test(css)],
  ['mobile body copy increased to 15px+', /\.hero-copy > p\s*\{[^}]*font-size:\s*calc\(15px/.test(css)],
  ['guide reading text increased to 15px+', /\.library-guide-content > p\s*\{[^}]*font-size:\s*calc\(15px/.test(css)],
  ['accessible 48px mobile buttons', /\.button-primary, \.button-ghost, \.primary-button, \.primary-link\s*\{[^}]*min-height:\s*48px/.test(css)],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} UX checks passed.`);
if (failed) process.exit(1);
