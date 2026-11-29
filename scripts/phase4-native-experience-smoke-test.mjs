import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync('app/page.js', 'utf8');
const css = readFileSync('app/design-system.css', 'utf8');
const assistant = readFileSync('app/components/DvAssistantPanel.js', 'utf8');
const e2e = readFileSync('e2e/journey.spec.mjs', 'utf8');

const assistantStart = page.indexOf("{section === 'assistant'");
const preparationStart = page.indexOf("{section === 'preparation'", assistantStart);
const assistantBlock = page.slice(assistantStart, preparationStart);
const newsStart = page.indexOf("{section === 'news'");
const profileStart = page.indexOf("{section === 'profile'", newsStart);
const newsBlock = page.slice(newsStart, profileStart);

const checks = [
  ['AI Assistant is wrapped in the native assistant container', assistantBlock.includes('className="native-assistant-wrapper"') && assistantBlock.includes('<DvAssistantPanel')],
  ['AI Assistant preserves the existing session, selected cycle and quota callback', assistantBlock.includes('session={session}') && assistantBlock.includes('cycle={eligibilityForm.cycle || winnerProfile.cycle') && assistantBlock.includes('onQuotaUpdate={setAiQuotaSnapshot}')],
  ['AI Assistant component still posts to the existing API and retains chat state', assistant.includes("fetch('/api/ai-assistant'") && assistant.includes('setMessages(current =>') && assistant.includes('setBusy(true)')],
  ['AI Assistant quota response handling and daily limit remain intact', assistant.includes('payload.remaining') && assistant.includes('onQuotaUpdate?.({ remaining: payload.remaining') && assistant.includes('До 15 вопросов в сутки')],
  ['AI Assistant still enforces Telegram auth without the legacy privacy alert', assistant.includes('session?.access_token') && !assistant.includes('dv-assistant-privacy') && assistant.includes('dv-assistant-trust')],
  ['News uses a native filter and grouped official source links', newsBlock.includes('className="native-select"') && newsBlock.includes('phase4-official-links') && newsBlock.includes('Entrant Status Check') && newsBlock.includes('Visa Bulletin')],
  ['News cards retain publication date, summary and source verification data', newsBlock.includes('className="native-news-card"') && newsBlock.includes('item.published_at') && newsBlock.includes('item.summary') && newsBlock.includes('item.last_verified_at')],
  ['News retains the editorial body renderer and source link', newsBlock.includes('renderNewsBody(item.body)') && newsBlock.includes('item.source_url') && newsBlock.includes('item.source_name')],
  ['News cycle filtering still uses the existing filtered dataset', newsBlock.includes('filteredNews.map(item =>') && newsBlock.includes('onChange={event => setNewsCycleFilter(event.target.value)}')],
  ['AI native chat styles define blue user and grey assistant bubbles', css.includes('.native-assistant-wrapper .dv-assistant-message.is-user') && css.includes('background:var(--brand-blue) !important') && css.includes('.native-assistant-wrapper .dv-assistant-message.is-assistant') && css.includes('background:var(--bg) !important')],
  ['AI native composer keeps a 16px iOS-safe font size', css.includes('.native-assistant-wrapper .dv-assistant-form textarea') && css.includes('font-size:16px !important')],
  ['DV News native cards, official source list and responsive styles are present', css.includes('.native-news-card') && css.includes('.native-news-list') && css.includes('.native-source-item') && css.includes('@media (max-width:700px)')],
  ['The stale Gemini premium setter regression is absent', !page.includes('setTermsAccepted(') && page.includes('setPremiumTermsAccepted(')],
  ['Chromium E2E covers both Phase 4 sections and official links', e2e.includes('native-assistant-wrapper') && e2e.includes('native-news-card') && e2e.includes('Entrant Status Check') && e2e.includes('Visa Bulletin')],
  ['All previous primary sections and app routes remain present', ['home','tools','eligibility','photo','documents','assistant','preparation','winner','library','premium','news','profile'].every(route => page.includes("section === '" + route + "'"))],
];

for (const [name, passed] of checks) {
  assert.equal(passed, true, name);
  console.log('PASS ' + name);
}

let depth = 0;
for (const ch of css) {
  if (ch === '{') depth++;
  else if (ch === '}') depth--;
  assert.ok(depth >= 0, 'CSS braces remain correctly nested');
}
assert.equal(depth, 0, 'CSS braces balance');
console.log('All Phase 4 Native experience checks passed.');
