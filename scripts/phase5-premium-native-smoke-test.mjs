import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const page=readFileSync('app/page.js','utf8');
const css=readFileSync('app/design-system.css','utf8');
const assistant=readFileSync('app/components/DvAssistantPanel.js','utf8');
const reader=readFileSync('app/library/[guideId]/page.js','utf8');
const e2e=readFileSync('e2e/journey.spec.mjs','utf8');
const pkg=JSON.parse(readFileSync('package.json','utf8'));
const ls=page.indexOf("{section === 'library'");
const ps=page.indexOf("{section === 'premium'",ls);
const library=page.slice(ls,ps);
const pe=page.indexOf("{section === 'news'",ps);
const premium=page.slice(ps,pe);
const fs=page.indexOf("{section === 'profile'");
const fe=page.indexOf('className="footer native-footer"',fs);
const profile=page.slice(fs,fe);
const checks=[
 ['library uses native search bar and guide cards',library.includes('native-search-bar')&&library.includes('native-guide-card')&&library.includes('guide-icon-wrap')],
 ['library renders synonym-aware search results',library.includes('librarySearchResults.map(result =>')&&page.includes('findLibrarySearchResults(premiumLibraryGuides, normalizedLibrarySearch)')],
 ['search result cards deep-link to the matching reader chapter',library.includes('?chapter=')&&reader.includes("get('chapter')")&&reader.includes('setActiveSection(requestedChapter)')],
 ['search has overview/chapter branches and empty-result feedback',library.includes('result.chapterIndex>=0')&&library.includes('Ничего не найдено')],
 ['library access gate and loading/error states remain',library.includes('!hasPremiumAccess')&&library.includes('accessLoading')&&library.includes('premiumLibraryLoading')&&library.includes('premiumLibraryError')],
 ['library keeps read markers and saved reading positions',library.includes('libraryReadIds.includes(guide.id)')&&library.includes('libraryPositions[guide.id]?.progress')&&page.includes('dv-navigator-library-position-')],
 ['Premium Center uses native product cards and Telegram Stars pricing',premium.includes('native-product-card')&&premium.includes('native-product-price')&&premium.includes('Telegram Stars')],
 ['Premium purchases respect session, Stars flag and accepted terms',premium.includes('disabled={!session||!paymentsUiEnabled')&&premium.includes('premiumTermsAccepted')&&page.includes('NEXT_PUBLIC_TELEGRAM_STARS_ENABLED')],
 ['Premium feature lists render existing product features',premium.includes('product.features')&&premium.includes('native-feature-list')],
 ['transaction history keeps order IDs, dates, amounts and statuses',premium.includes('premiumOrders.map(order=>')&&premium.includes('order.created_at')&&premium.includes('order.amount_stars')&&premium.includes('status.label')&&premium.includes('String(order.id).slice(0,8)')],
 ['transaction descriptions use the existing product title helper',premium.includes('productTitle(premiumProducts,order.product_key)')&&page.includes('function productTitle(')],
 ['Profile uses native grouped lists and retains account handlers',profile.includes('native-profile-page')&&profile.includes('saveProfile')&&profile.includes('loginWithTelegram')&&profile.includes('signOut')],
 ['Profile retains admin gating, legal links and account deletion support',profile.includes('adminAccessChecked&&isAdmin')&&profile.includes('href="/privacy"')&&profile.includes('href="/terms"')&&profile.includes('https://t.me/dvn_support')],
 ['Profile retains journey progress, AI quota and local reader size',profile.includes('personalJourney.progress')&&profile.includes('aiQuotaSnapshot?.remaining')&&profile.includes('adjustReaderScale(-0.1)')&&profile.includes('dv-navigator-reader-scale')],
 ['AI Assistant React logic remains unchanged',assistant.includes("fetch('/api/ai-assistant'")&&assistant.includes('setMessages(current =>')&&assistant.includes('onQuotaUpdate?.(')],
 ['E2E covers native profile, Premium and Library guest access',e2e.includes('native-profile-page')&&e2e.includes('native-premium-center')&&e2e.includes('native-library-locked-panel')],
 ['Phase 5 CSS selectors and responsive rules are present', ['.native-search-bar','.native-guide-card','.native-product-card','.transaction-list-item','.native-profile-page'].every(v=>css.includes(v))&&css.includes('@media(max-width:700px)')],
 ['Production build includes the Phase 5 regression smoke gate',pkg.scripts.build.includes('npm run test:phase5-native')&&pkg.scripts['test:phase5-native']==='node scripts/phase5-premium-native-smoke-test.mjs')],
];
for(const [name,passed] of checks){assert.equal(passed,true,name);console.log('PASS '+name);}
let depth=0;for(const ch of css){if(ch==='{')depth++;else if(ch==='}')depth--;assert.ok(depth>=0,'CSS braces scanned');}
assert.equal(depth,0,'CSS braces balance');
console.log('All Phase 5 Native experience checks passed.');
