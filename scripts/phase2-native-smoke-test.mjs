import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const p=readFileSync('app/page.js','utf8'),c=readFileSync('app/design-system.css','utf8');
const checks=[
['Premium setter',p.includes('setPremiumTermsAccepted(event.target.checked)')&&!p.includes('setTermsAccepted(')],
['three-step eligibility heading',p.includes('Шаг ${eligibilityStep + 1} из 3')],
['chargeability inputs', ['spouseCountry','spouseWillEnterTogether','motherCountry','fatherCountry','parentBornOrResidentInBirthCountry'].every(x=>p.includes('eligibilityForm.'+x))],
['education and work options', ['completed','not_completed','ged_only','correspondence_only','workTwoYearsLastFive','workJobZone45','workSvp7Plus'].every(x=>p.includes(x))],
['official qualification and O*NET links',p.includes('OFFICIAL_DV_QUALIFICATIONS')&&p.includes('ONET_SEARCH')],
['eligibility history message',p.includes('eligibilityHistoryMessage')],
['photo guide and template',p.includes('PhotoLiveGuide')&&p.includes('photo-composition-template.html')],
['manual checks and family batch details',p.includes('PHOTO_SELF_CHECKS.map(')&&p.includes('item.checks.map(check =>')],
['photo audit counts/status/all checks',['passedCount','warningCount','unknownCount','finalStatus'].every(x=>p.includes('photoExportMeta.'+x))&&p.includes('photoExportMeta.checks.map')],
['manual photo checks persist after export',p.includes('photo-manual-review')],
['profile editing and auth', ['onSubmit={saveProfile}','onClick={loginWithTelegram}','onClick={signOut}'].every(x=>p.includes(x))],
['profile journey and progress',p.includes('personalJourney.progress')&&p.includes('onClick={openPersonalJourney}')],
['server-verified admin link remains gated in the native profile group',p.includes('adminAccessChecked&&isAdmin')&&p.includes('native-profile-admin')],
['AI quota and reader controls',p.includes('aiQuotaSnapshot')&&p.includes('adjustReaderScale(-0.1)')&&p.includes('adjustReaderScale(0.1)')],
['privacy and account deletion support',p.includes('/privacy')&&p.includes('/terms')&&p.includes('https://t.me/dvn_support')],
['legal and payment-support footer',p.includes('native-footer')&&p.includes('/paysupport')],
['all app sections remain', ['home','tools','eligibility','photo','documents','assistant','preparation','winner','library','premium','news','profile'].every(x=>p.includes("section === '"+x+"'"))],
['design tokens', ['--accent:','--accent-soft:','--brand-blue:'].every(x=>c.includes(x))],
['mobile bar safe area',c.includes('calc(61px + env(safe-area-inset-bottom))')]
];
for(const [name,ok] of checks){assert.equal(ok,true,name);console.log('PASS '+name)}
let n=0;for(const ch of c){if(ch==='{')n++;else if(ch==='}')n--;assert.ok(n>=0)}assert.equal(n,0);
console.log('Phase 2 Native smoke tests passed.');
