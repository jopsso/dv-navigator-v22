import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => fs.readFileSync(path, 'utf8');
const page = read('app/profile/page.js');
const css = read('app/design-system.css');
const shell = read('app/components/NativeShell.js');
const e2e = read('e2e/journey.spec.mjs');
const packageJson = JSON.parse(read('package.json'));

const checks = [
  ['Profile renders one integrated iOS large title',
    (page.match(/className="wizard-header-native fade-slide-up"/g) || []).length === 1 &&
    page.includes('<h2>Мой профиль</h2>') &&
    !page.includes('className="native-title"')],
  ['Profile uses semantic Settings sections and grouped list surfaces',
    page.includes('native-profile-section-label') &&
    page.includes('native-profile-identity-group') &&
    page.includes('ПОДПИСКИ И ЛИМИТЫ') &&
    page.includes('ПОДДЕРЖКА И ИНФОРМАЦИЯ') &&
    css.includes('.native-profile-page .native-list-group') &&
    css.includes('border-radius: 20px;') &&
    css.includes('box-shadow: none;')],
  ['Account identity keeps Telegram username and a borderless premium avatar',
    page.includes('telegramUser?.username') &&
    page.includes('profile-avatar-large') &&
    css.includes('.native-profile-page .profile-avatar-large') &&
    css.includes('background: linear-gradient(135deg, #0A84FF 0%, #0058DD 100%);') &&
    css.includes('box-shadow: none;')],
  ['Guest Telegram authentication remains available and disabled when unavailable',
    page.includes('onClick={loginWithTelegram}') &&
    page.includes('disabled={loading || !supabaseConfigured}') &&
    page.includes('signInWithTelegram(supabase)')],
  ['Display-name save flow keeps controlled input, length limit and Supabase update',
    page.includes('onSubmit={saveProfile}') &&
    page.includes('value={displayName}') &&
    page.includes('slice(0, 80)') &&
    page.includes("supabase.from('user_profiles').upsert")],
  ['Subscription level and entitlement expiry remain visible',
    page.includes('latestEntitlementExpiry') &&
    page.includes('hasWinnerPlusAccess') &&
    page.includes('hasPremiumAccess') &&
    page.includes('Действует до')],
  ['Personal route and accessible progress remain intact',
    page.includes('personalJourney.stageTitle') &&
    page.includes('aria-label="Прогресс маршрута"') &&
    page.includes('aria-valuenow={personalJourney.progress}')],
  ['AI quota still displays the returned snapshot and daily limit fallback',
    page.includes('aiQuotaSnapshot?.remaining') &&
    page.includes('До 15 вопросов в сутки')],
  ['Reader size control retains bounds, haptics and local persistence',
    page.includes('adjustReaderScale(-0.1)') &&
    page.includes('adjustReaderScale(0.1)') &&
    page.includes("window.localStorage.setItem('dv-navigator-reader-scale', '1')") &&
    page.includes('readerScale <= 0.9') &&
    page.includes('readerScale >= 1.25')],
  ['Admin links remain conditional on verified admin access',
    page.includes('!accessLoading && isAdmin') &&
    page.includes('href="/admin"') &&
    page.includes('href="/admin/payments"')],
  ['Privacy, terms and manual account deletion support links remain present',
    page.includes('href="/privacy"') &&
    page.includes('href="/terms"') &&
    page.includes('https://t.me/dvn_support')],
  ['Sign-out remains wired to the real Supabase sign-out action',
    page.includes('className="native-list-item native-profile-signout"') &&
    page.includes('onClick={signOut}') &&
    page.includes('supabase.auth.signOut()')],
  ['Sign-out uses a restrained red text row rather than a large destructive banner',
    css.includes('.native-profile-signout > strong') &&
    css.includes('color: var(--danger);') &&
    css.includes('background: transparent;') &&
    css.includes('min-height: 58px;')],
  ['Profile keeps its tab-dock-only route layout',
    (() => {
      const routeList = shell.split("className={'content-wrap ' + (")[1]?.split('].includes(currentRoute)')[0] || '';
      return Boolean(routeList && !routeList.includes("'profile'") && routeList.includes("'premium'"));
    })()],
  ['The Profile UI regression suite runs before the production build',
    packageJson.scripts.build.includes('npm run test:profile-ui') &&
    packageJson.scripts['test:profile-ui'] === 'node scripts/profile-page-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed += 1;
}
console.log((checks.length - failed) + '/15 Profile UI checks passed.');
if (failed) process.exit(1);
