import fs from 'node:fs';
const page=fs.readFileSync('app/page.js','utf8');
const assistant=fs.readFileSync('app/components/DvAssistantPanel.js','utf8');
const api=fs.readFileSync('app/api/ai-assistant/route.js','utf8');
const css=fs.readFileSync('app/design-system.css','utf8');
const checks=[
 ['profile uses native list layout and grouped settings',page.includes('native-list-layout native-profile-page')&&page.includes('native-profile-name-group')],
 ['profile keeps Telegram account identity',page.includes('className="native-list-item profile-identity"')&&page.includes('telegramUser?.username')],
 ['profile keeps Telegram sign-in and save-name controls',page.includes('onClick={loginWithTelegram}')&&page.includes('onSubmit={saveProfile}')&&page.includes('Сохранить имя')],
 ['profile keeps sign-out for authenticated users',page.includes('onClick={signOut}')&&page.includes('Выйти из аккаунта')],
 ['profile shows active journey stage and cycle',page.includes('personalJourney.stageTitle')&&page.includes('eligibilityForm.cycle')],
 ['profile renders accessible journey progress',page.includes('aria-label="Прогресс маршрута"')&&page.includes('aria-valuenow={personalJourney.progress}')],
 ['admin and billing links are gated by verified admin check',page.includes('adminAccessChecked&&isAdmin&&<div className="native-list-group native-profile-admin"')&&page.includes('href="/admin/payments"')],
 ['profile provides privacy, terms and deletion support links',page.includes('href="/privacy"')&&page.includes('href="/terms"')&&page.includes('https://t.me/dvn_support')],
 ['profile keeps actual AI quota snapshot and daily limit label',page.includes('aiQuotaSnapshot?.remaining')&&page.includes('До 15 вопросов в сутки')],
 ['profile retains local reader size persistence and reset',page.includes('adjustReaderScale(-0.1)')&&page.includes('adjustReaderScale(0.1)')&&page.includes('dv-navigator-reader-scale')],
 ['AI assistant still reports actual remaining quota to Profile',assistant.includes('onQuotaUpdate?.(')&&assistant.includes('payload.remaining')],
 ['AI quota API still provides its reset timestamp',api.includes('resetsAt: quotaRow?.resets_at || null')],
 ['native profile styling has responsive mobile rules',css.includes('.native-profile-page')&&css.includes('@media(max-width:700px)')],
];
let failed=0;for(const [label,passed] of checks){console.log((passed?'PASS ':'FAIL ')+label);if(!passed)failed++;}
console.log((checks.length-failed)+'/'+checks.length+' native profile regression checks passed.');if(failed)process.exit(1);
