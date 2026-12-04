import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => fs.readFileSync(path, 'utf8');
const provider = read('app/GlobalProvider.js');
const shell = read('app/components/NativeShell.js');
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
    provider.includes('    premiumTermsAccepted,')],
  ['Paywall context identity changes only when the paywall request changes',
    provider.includes('const paywallContextValue = useMemo(() => ({ paywallRequest }), [paywallRequest]);') &&
    provider.includes('<PaywallContext.Provider value={paywallContextValue}>')],
  ['NativeShell subscribes only to paywall state, not the full global context',
    shell.includes("import { triggerHaptic, usePaywall } from '../GlobalProvider';") &&
    shell.includes('const { paywallRequest } = usePaywall();') &&
    !shell.includes('useGlobal')],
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
