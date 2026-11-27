import fs from 'node:fs';
import assert from 'node:assert/strict';

const page = fs.readFileSync('app/page.js', 'utf8');
const css = fs.readFileSync('app/globals.css', 'utf8');

const checks = [
  ['five primary destinations', /const navItems = \[([\s\S]*?)\];/.exec(page)?.[1]?.match(/\{ id:/g)?.length === 5],
  ['personal DV journey helper is integrated', page.includes('buildPreparationJourney') && page.includes('buildWinnerJourney') && page.includes('openPersonalJourney')],
  ['home dashboard uses the dynamic personal journey', page.includes('Ваш персональный маршрут DV') && page.includes('home-next-step-progress')],
  ['hero progress ring and mobile bar share the journey progress', page.includes('aria-valuenow={journeyProgress}') && page.includes('${journeyProgress * 3.6}deg')],
  ['latest eligibility result only advances the same DV cycle', page.includes('eligibilityForm.cycle),') && page.includes('eligibilityHistory[0]')],
  ['mobile journey label follows the selected journey', page.includes('hero-mobile-progress-foot"><strong>{personalJourney.stageTitle}')],
  ['winner journey remains protected by Winner Plus', page.includes('hasWinnerPlusAccess && winnerContent') && page.includes("setSection('premium')")],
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
  ['official update centre has current State Department links', page.includes('ЦЕНТР ОФИЦИАЛЬНЫХ ОБНОВЛЕНИЙ') && page.includes('travel.state.gov') && page.includes('dvprogram.state.gov')],
  ['source monitor admin panel is integrated', page.includes('DvSourceMonitorPanel')],
  ['daily monitor endpoint and manual admin endpoint exist', fs.existsSync('app/api/cron/dv-source-monitor/route.js') && fs.existsSync('app/api/admin/dv-source-monitor/route.js')],
  ['monitor migration exists', fs.existsSync('supabase/DV_SOURCE_MONITOR.sql')],
  ['Visa Bulletin is linked from update centre', page.includes('visa-law0/visa-bulletin.html')],
  ['public update history is cycle-filterable', page.includes('newsCycleFilter') && page.includes('newsCycles.map') && page.includes('.limit(100)')],
  ['public news exposes verification date', page.includes('Источник проверен') && page.includes('Дата проверки не указана')],
  ['mobile navigation labels are readable', css.includes('font-size:clamp(8px,2.35vw,10px)') && css.includes('grid-template-columns:repeat(5,minmax(0,1fr)) !important')],
  ['mobile controls meet 46px minimum', css.includes('min-height:46px') && css.includes('.admin-form input')],
  ['mobile update filters stack vertically', css.includes('.updates-filter-row label') && css.includes('flex-direction:column')],

  ['mobile nav has five columns for five primary destinations', css.includes('DV_MOBILE_AUDIT_V2') && /\.mobile-nav\s*\{[^}]*grid-template-columns:\s*repeat\(5,/.test(css.slice(css.indexOf('DV_MOBILE_AUDIT_V2')))],
  ['mobile body copy increased to 15px+', /\.hero-copy > p\s*\{[^}]*font-size:\s*calc\(15px/.test(css)],
  ['guide reading text increased to 15px+', /\.library-guide-content > p\s*\{[^}]*font-size:\s*calc\(15px/.test(css)],
  ['accessible 48px mobile buttons', /\.button-primary, \.button-ghost, \.primary-button, \.primary-link\s*\{[^}]*min-height:\s*48px/.test(css)],
];


const admin = fs.readFileSync('app/admin/page.js', 'utf8');
const updateChecks = [
  ['news publishing requires an official HTTPS government source', admin.includes('isOfficialGovernmentSource') && admin.includes("url.protocol === 'https:'") && admin.includes("endsWith('.gov')")],
  ['news publishing requires explicit manual source verification', admin.includes('articleForm.sourceVerified') && admin.includes('лично сверил(а) текст')],
  ['previous news revision is archived before update', admin.includes("status: 'archived'") && admin.includes('revisionError')],
  ['program status requires explicit source verification', admin.includes('programForm.sourceVerified') && admin.includes('ручную сверку статуса')],
  ['verified program changes are added to the public update feed', admin.includes('Обновление добавлено в официальную ленту') && admin.includes("category: 'Официальный статус программы'")],
];

checks.push(...updateChecks);

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} UX checks passed.`);
if (failed) process.exit(1);
