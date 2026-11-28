import fs from 'node:fs';
const page = fs.readFileSync('app/page.js', 'utf8');
const assistant = fs.readFileSync('app/components/DvAssistantPanel.js', 'utf8');
const api = fs.readFileSync('app/api/ai-assistant/route.js', 'utf8');
const css = fs.readFileSync('app/design-system.css', 'utf8');
const checks = [
  ['profile has a dedicated premium identity header', page.includes('className="profile-hero"') && page.includes('profile-hero-avatar')],
  ['profile shows the selected DV cycle and current stage', page.includes('ПРОГРАММНЫЙ ЦИКЛ') && page.includes('ТЕКУЩИЙ ЭТАП')],
  ['profile renders personal journey progress', page.includes('personalJourney.progress') && page.includes('profile-progress-track') && page.includes('aria-valuenow={personalJourney.progress}')],
  ['profile links the next action to the existing journey handler', page.includes('onClick={openPersonalJourney}')],
  ['profile keeps real Telegram sign-in, save-name and sign-out handlers', page.includes('onSubmit={saveProfile}') && page.includes('onClick={signOut}') && page.includes('onClick={loginWithTelegram}')],
  ['profile only exposes admin navigation to admins', page.includes('{isAdmin && <a className="profile-admin-entry"')],
  ['profile provides privacy links and a support path for deletion requests', page.includes('href="https://t.me/dvn_support"') && page.includes('/privacy') && page.includes('/terms')],
  ['profile uses a real reader-size preference', page.includes('adjustReaderScale(-0.1)') && page.includes('adjustReaderScale(0.1)')],
  ['AI assistant reports actual remaining quota to the profile', assistant.includes('onQuotaUpdate?.(') && assistant.includes('payload.remaining')],
  ['AI quota response includes its reset timestamp', api.includes('resetsAt: quotaRow?.resets_at || null')],
  ['profile distinguishes last known quota from the daily maximum', page.includes('из 15 осталось по последнему ответу') && page.includes('до 15 вопросов в сутки')],
  ['profile has responsive styles for small screens', css.includes('Stage 10 — Profile as a personal DV control center') && css.includes('@media (max-width: 700px)')],
];
let failed = 0;
for (const [label, passed] of checks) { console.log((passed ? 'PASS ' : 'FAIL ') + label); if (!passed) failed += 1; }
console.log((checks.length - failed) + '/' + checks.length + ' Stage 10 profile checks passed.');
if (failed) process.exit(1);