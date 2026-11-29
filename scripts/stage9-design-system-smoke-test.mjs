import fs from 'node:fs';
import assert from 'node:assert/strict';

const css = fs.readFileSync('app/design-system.css', 'utf8');
const assistant = fs.readFileSync('app/components/DvAssistantPanel.js', 'utf8');
const navigation = fs.readFileSync('app/hooks/use-section-navigation.js', 'utf8');
const page = fs.readFileSync('app/page.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const checks = [
  ['Stage 9 design token layer exists', css.includes('STAGE 9 — Quiet premium design system')],
  ['semantic status and focus tokens are defined', ['--success:', '--warning:', '--danger:', '--focus-ring:'].every(token => css.includes(token))],
  ['mobile Telegram safe areas remain respected', css.includes('env(safe-area-inset-bottom)') && css.includes('.mobile-nav')],
  ['reduced-motion preference is respected', css.includes('@media (prefers-reduced-motion: reduce)')],
  ['assistant retains official-source provenance badge', assistant.includes('dv-assistant-source-badge') && assistant.includes('ОФИЦИАЛЬНЫЕ ИСТОЧНИКИ')],
  ['assistant source links and freshness labels remain', assistant.includes('dv-assistant-sources') && assistant.includes('sourceFreshness(source)')],
  ['assistant per-account daily quota display remains', assistant.includes('До 15 вопросов в сутки') && assistant.includes('message.remaining')],
  ['legacy AI privacy banner is removed while the neutral trust notice remains', !assistant.includes('dv-assistant-privacy') && !assistant.includes('Текст вопроса не сохраняется DV Navigator') && assistant.includes('dv-assistant-trust')],
  ['Telegram haptics are optional and safely guarded', navigation.includes('HapticFeedback?.selectionChanged?.()') && navigation.includes('try {')],
  ['five main destinations remain in place', (page.match(/\{ id: '(?:home|tools|preparation|library|profile)'/g) || []).length === 5],
  ['eligibility wizard keeps three steps', page.includes('ШАГ \\u0024{eligibilityStep + 1} ИЗ 3') || page.includes('ШАГ ${eligibilityStep + 1} ИЗ 3') || page.includes('Шаг ${eligibilityStep + 1} из 3')],
  ['document checker remains wired to the tools hub', page.includes("navigateToSection('documents')")],
  ['news centre remains a first-class tools destination', page.includes("navigateToSection('news')")],
  ['new design regression test runs in production build', pkg.scripts.build.includes('npm run test:stage9-design')],

  ['visible Stage 9B visual overhaul is present', css.includes('STAGE 9B — Visible visual overhaul')],
  ['desktop navigation now uses the deep-forest rail', css.includes('background: linear-gradient(180deg, #102e27 0%, #0d2721 56%, #0a211c 100%)')],
  ['home quick-access grid has a featured two-column action', css.includes('grid-template-columns: repeat(3, minmax(0, 1fr))') && css.includes('.tool-card-featured {\n  grid-column: span 2;')],
  ['mobile quick-access cards become compact action rows', css.includes('grid-template-areas: "icon title" "icon description" "icon action"')],
  ['mobile and desktop layouts are both explicitly covered', css.includes('@media (max-width: 700px)') && css.includes('@media (max-width: 1180px)')],
  ['no new Tailwind or animation framework dependency added', !pkg.dependencies?.tailwindcss && !pkg.dependencies?.['framer-motion']],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} Stage 9 design checks passed.`);
if (failed) process.exit(1);
