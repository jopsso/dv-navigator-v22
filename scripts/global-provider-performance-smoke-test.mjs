import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => fs.readFileSync(path, 'utf8');
const provider = read('app/GlobalProvider.js');
const entitlementsApi = read('app/api/me/entitlements/route.js');
const shell = read('app/components/NativeShell.js');
const paywallHost = read('app/components/PaywallSheetHost.js');
const home = read('app/page.js');
const profilePage = read('app/profile/page.js');
const assistantPage = read('app/assistant/page.js');
const assistantPanel = read('app/components/DvAssistantPanel.js');
const workflow = read('.github/workflows/e2e.yml');
const packageJson = JSON.parse(read('package.json'));

const checks = [
  ['Global state and paywall state use separate contexts',
    provider.includes('const GlobalContext = createContext({});') &&
    provider.includes('const PaywallContext = createContext({ paywallRequest: null });') &&
    provider.includes('export const usePaywall = () => useContext(PaywallContext);')],
  ['Global context value is memoized against the values it exposes',
    provider.includes('const globalContextValue = useMemo(() => ({') &&
    provider.includes('derivedAccess.photoPass') &&
    provider.includes('derivedAccess.premium') &&
    provider.includes('derivedAccess.winnerPlus') &&
    provider.includes('}), [\n    session,') &&
    provider.includes('    premiumTermsAccepted,') &&
    !provider.slice(provider.indexOf('const globalContextValue = useMemo'), provider.indexOf('const paywallContextValue = useMemo')).includes('    paywallRequest,')],
  ['Paywall context identity changes only when the paywall request changes',
    provider.includes('const paywallContextValue = useMemo(() => ({ paywallRequest }), [paywallRequest]);') &&
    provider.includes('<PaywallContext.Provider value={paywallContextValue}>')],
  ['NativeShell subscribes only to paywall state, not the full global context',
    shell.includes("import { triggerHaptic, usePaywall } from '../GlobalProvider';") &&
    shell.includes('const { paywallRequest } = usePaywall();') &&
    !shell.includes('useGlobal') &&
    paywallHost.includes('usePaywall') &&
    paywallHost.includes('const { paywallRequest } = usePaywall();')],
  ['Telegram link state reuses the existing entitlement response without a second client query',
    provider.includes('setHasLinkedTelegramAccount(Boolean(accessResponse.payload.telegramId));') &&
    !provider.includes("supabase.from('telegram_accounts')") &&
    entitlementsApi.includes('telegramId: account.telegram_id,')],
  ['Profile name and alert preference are included in the entitlement response',
    provider.includes("setDisplayName(accessResponse.payload.displayName || '');") &&
    provider.includes('setDvAlertsEnabled(accessResponse.payload.dvAlertsEnabled === true);') &&
    provider.includes("const profileFallback = await supabase.from('user_profiles')") &&
    entitlementsApi.includes("const profilePromise = admin.from('user_profiles')") &&
    entitlementsApi.includes("displayName: !profileResult.error ? profileResult.data?.display_name || '' : ''") &&
    entitlementsApi.includes('dvAlertsEnabled: !profileResult.error && profileResult.data?.dv_alerts_enabled === true,')],
  ['Profile and quota state are isolated from the shared global context',
    provider.includes('const ProfileContext = createContext({});') &&
    provider.includes('const QuotaContext = createContext({});') &&
    provider.includes('export const useProfile = () => useContext(ProfileContext);') &&
    provider.includes('export const useQuota = () => useContext(QuotaContext);') &&
    provider.includes('const profileContextValue = useMemo(() => ({') &&
    provider.includes('const quotaContextValue = useMemo(() => ({') &&
    provider.includes('<ProfileContext.Provider value={profileContextValue}>') &&
    provider.includes('<QuotaContext.Provider value={quotaContextValue}>') &&
    !['displayName', 'dvAlertsEnabled', 'hasLinkedTelegramAccount', 'aiQuotaSnapshot', 'updateAiQuotaSnapshot'].some((field) =>
      provider.slice(provider.indexOf('const globalContextValue = useMemo'), provider.indexOf('const paywallContextValue = useMemo')).includes(field)
    )],
  ['Pages and assistant components subscribe only to the profile/quota domains they use',
    home.includes('useProfile') && home.includes('useQuota') &&
    profilePage.includes('useProfile') && profilePage.includes('useQuota') &&
    assistantPage.includes('useQuota') && assistantPanel.includes('useQuota')],
  ['The focused render-isolation guard is registered in CI',
    packageJson.scripts['test:global-provider-performance'] === 'node scripts/global-provider-performance-smoke-test.mjs' &&
    workflow.includes('npm run test:global-provider-performance')],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed += 1;
}
console.log((checks.length - failed) + '/' + checks.length + ' GlobalProvider performance checks passed.');
if (failed) process.exit(1);
