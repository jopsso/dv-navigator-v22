import fs from 'node:fs';
import assert from 'node:assert/strict';

const page = fs.readFileSync('app/page.js', 'utf8');
const css = fs.readFileSync('app/design-system.css', 'utf8');
const navigation = fs.readFileSync('app/hooks/use-section-navigation.js', 'utf8');
const layout = fs.readFileSync('app/layout.js', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const checks = [
  ['scroll lock is applied and cleaned up on the app shell lifecycle', page.includes("html.classList.add('tma-scroll-locked')") && page.includes("body.classList.add('tma-scroll-locked')") && page.includes("html.classList.remove('tma-scroll-locked')") && page.includes("body.classList.remove('tma-scroll-locked')")],
  ['standalone reader, admin and legal routes are not globally locked', !layout.includes('tma-scroll-locked')],
  ['Telegram ready and expand run outside the Supabase auth effect', page.includes('telegramApp?.ready?.()') && page.includes('telegramApp?.expand?.()') && page.includes('window.visualViewport?.height')],
  ['dynamic viewport listens to VisualViewport and Telegram changes', page.includes("onEvent?.('viewportChanged', syncViewportHeight)") && page.includes("offEvent?.('viewportChanged', syncViewportHeight)") && page.includes('--dv-app-viewport-height')],
  ['app shell uses 100dvh and clips document overflow', css.includes('height: 100dvh;') && css.includes('height: var(--dv-app-viewport-height, 100dvh);') && css.includes('overscroll-behavior: none;')],
  ['inner content is the momentum scroll container', css.includes('overflow-y: auto;') && css.includes('-webkit-overflow-scrolling: touch;') && css.includes('overscroll-behavior-y: contain;')],
  ['document overscroll chain is disabled', css.includes('html.tma-scroll-locked,') && css.includes('overscroll-behavior-y: none;')],
  ['navigation scrolls the inner content and preserves browser fallback', navigation.includes("document.querySelector('.native-app-shell .content-wrap')") && navigation.includes("content.scrollTo({ top: 0, behavior: 'auto' })") && navigation.includes("window.scrollTo({ top: 0, behavior: 'auto' })")],
  ['Telegram haptics are optional and guarded', navigation.includes('HapticFeedback?.selectionChanged?.()') && page.includes('HapticFeedback?.selectionChanged?.()')],
  ['Winner tabs and checkbox interactions request haptics', page.includes('triggerNativeSelectionHaptic(); setWinnerTab(item.id);') && page.includes('triggerNativeSelectionHaptic();setPremiumTermsAccepted')],
  ['native spinner replaces protected access and loading text', page.includes('function NativeSpinner({ label })') && page.includes('<NativeSpinner label="Проверяем доступ…" />') && page.includes('<NativeSpinner label="Загружаем материалы…" />')],
  ['Library and Premium loading states use native spinner', page.includes('<NativeSpinner label="Проверяем доступ к библиотеке…" />') && page.includes('<NativeSpinner label="Загружаем тарифы и историю платежей…" />')],
  ['save and check actions show inline spinners', page.includes('native-spinner native-spinner-inline')],
  ['section content animates inside the wizard without transforming fixed-bar ancestors', page.includes('key={section} className={`content-wrap ${hasFixedActionBar ?') && page.includes('className="wizard-step-container fade-slide-up"') && css.includes('.native-app-shell .fullscreen-wizard {') && css.includes('animation: none !important;') && css.includes('.native-app-shell .fade-slide-up')],
  ['reduced motion preference is respected', css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('animation-duration: 1.8s;')],
  ['Phase 6 smoke checks are part of every production build', packageJson.scripts.build.includes('npm run test:phase6-native') && packageJson.scripts['test:phase6-native'] === 'node scripts/phase6-native-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} Phase 6 native checks passed.`);
if (failed) process.exit(1);
