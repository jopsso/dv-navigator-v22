import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const page = read('app/page.js');
const dashboard = read('app/components/ReadinessDashboard.jsx');
const splash = read('app/components/SplashOnboarding.jsx');
const layout = read('app/layout.js');
const tailwind = read('tailwind.config.js');
const tailwindCss = read('app/tailwind.css');
const postcss = read('postcss.config.cjs');
const packageJson = JSON.parse(read('package.json'));
const helper = read('lib/preparation-progress.mjs');
const engine = read('app/components/PhotoCheckEngine.jsx');
const photoSheet = read('app/components/PhotoCheckSheet.jsx');
const shell = read('app/components/NativeShell.js');
const shellCss = read('app/components/single-page-shell.css');

assert.match(page, /import ReadinessDashboard from '\.\/components\/ReadinessDashboard'/);
assert.match(page, /<ReadinessDashboard/);
assert.match(page, /homeStage === 'loading'/);
assert.match(page, /homeStage === 'onboarding'/);
assert.match(page, /from\('user_profiles'\)/);
assert.match(page, /onboarding_completed_at/);
assert.match(page, /derivePreparationProgress/);
assert.match(page, /PhotoCheckEngine onClose=/);
assert.match(page, /function openPhotoCheck\(\)/);
assert.match(page, /if \(path === '\/photo'\)/);
assert.doesNotMatch(page, /lg-home|lg-island|lg-hero-pass|lg-studio-stage|lg-bento-dock|lg-family-pass|lg-ticker-rail|home\.css/);
assert.doesNotMatch(page, /setActiveSheet|activeSheet/);

assert.match(dashboard, /from 'framer-motion'/);
assert.match(dashboard, /from 'lucide-react'/);
assert.match(dashboard, /progress\?\.progressPercent/);
assert.match(dashboard, /readinessSteps\.map/);
assert.match(dashboard, /openRoute\("\/photo"\)/);
assert.match(dashboard, /DV Navigator — независимый сервис/);
assert.doesNotMatch(dashboard, /30%|demo progress|PhotoCheckDemo/);
assert.match(dashboard, /from '\.\.\/\.\.\/lib\/countries\.mjs'/);

assert.match(splash, /from 'framer-motion'/);
assert.match(splash, /from 'lucide-react'/);
assert.match(splash, /from '\.\.\/\.\.\/lib\/countries\.mjs'/);
assert.match(splash, /COUNTRIES\.map/);
assert.match(splash, /from\('user_profiles'\)\.upsert/);
assert.match(splash, /country_of_birth:/);
assert.match(splash, /education_level:/);
assert.match(splash, /has_valid_passport:/);
assert.match(splash, /onboarding_completed_at:/);
assert.match(splash, /if \(saveError\) throw saveError/);
assert.doesNotMatch(splash, /passport_number|passport_scan|fileInput/);

assert.match(layout, /import '\.\/tailwind\.css'/);
assert.match(tailwind, /preflight:\s*false/);
assert.match(tailwindCss, /@tailwind utilities/);
assert.match(postcss, /tailwindcss/);
assert.ok(packageJson.dependencies['framer-motion']);
assert.ok(packageJson.dependencies['lucide-react']);
assert.ok(packageJson.devDependencies.tailwindcss);

assert.match(helper, /'eligibility', 'passport', 'family', 'photo', 'fee'/);
assert.match(engine, /PhotoCheckSheet/);
assert.match(engine, /inspectPhoto\(selectedFile, photoAdvancedAiEnabled, onProgress\)/);
assert.match(engine, /exportDvPhoto\(\{ purchaseConfirmed, skipProfileSlotClaim \}\)/);
assert.match(engine, /downloadDvPhoto\(\{ blobOverride: blob, purchaseConfirmed \}\)/);
assert.match(photoSheet, /onAnalyze/);
assert.match(photoSheet, /onExport/);
assert.match(shell, /LEGACY_SECTION_ROUTES/);
assert.match(shell, /single-page-shell/);
assert.doesNotMatch(shell, /PremiumNavIcon|navItems|mobile-nav|sidebar|topbar/);
assert.match(shell, /single-page-shell/);
assert.match(shellCss, /\.single-page-shell \.mobile-nav/);
assert.match(shellCss, /\.single-page-shell \.sidebar/);

console.log('Tailwind dashboard, persistent onboarding, live readiness progress and production Photo Check integration passed.');
