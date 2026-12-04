import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const libraryPage = read('app/library/page.js');
const readerPage = read('app/library/[guideId]/page.js');
const globalStyles = read('app/design-system.css');
const libraryStyles = read('app/library/library.css');
const designStyles = globalStyles + '\n' + libraryStyles;
const apiRoute = read('app/api/premium/library/route.js');
const content = await import('../lib/premium-library-content.mjs');

assert.equal(content.PREMIUM_GUIDES.length, 8, 'Library must contain eight guides');
assert.deepEqual(content.PREMIUM_GUIDES.map((guide) => guide.id), [
  'photo', 'eligibility', 'entry-rules', 'anti-scam',
  'documents', 'ds260', 'interview', 'medical',
]);
assert.equal(content.PREMIUM_GUIDES.filter((guide) => guide.stage === 'entry').length, 4);
assert.equal(content.PREMIUM_GUIDES.filter((guide) => guide.stage === 'selected').length, 4);
const entryRulesGuide = content.PREMIUM_GUIDES.find((guide) => guide.id === 'entry-rules');
const passportConversionAdvice = entryRulesGuide.sections.find((section) => section.note?.tone === 'info');
assert.ok(passportConversionAdvice, 'Guide #3 must contain a separate informational advice callout');
assert.match(passportConversionAdvice.note.title, /HEIC.*JPEG/);
assert.match(passportConversionAdvice.note.text, /iPhone[\s\S]*Quick Actions[\s\S]*JPEG/);
assert.match(passportConversionAdvice.note.text, /Android[\s\S]*High efficiency pictures|Android[\s\S]*Галерею/);
assert.match(passportConversionAdvice.note.text, /5 МБ/);
assert.match(passportConversionAdvice.note.text, /переименование/);
assert.ok(content.PREMIUM_GUIDES.every((guide) => !guide.steps), 'Independent per-guide checklists must be removed');
assert.ok(content.PREMIUM_GUIDES.every((guide) => guide.lastReviewed === '04.12.2026'));
assert.ok(content.PREMIUM_GUIDES.every((guide) => guide.sections?.length > 0 && guide.sources?.length > 0));
assert.ok(content.PREMIUM_GUIDES.every((guide) => guide.sections.some((section) => section.action) || guide.stage === 'entry'));

assert.match(libraryPage, /className="native-guide-row|className="library-guide-row/, 'Library cards must link to standalone guides');
assert.ok(libraryPage.includes('libraryStage') && libraryPage.includes('library-stage-filter'), 'Stage selector must expose the current selected stage and segmented filter');
assert.match(libraryPage, /Подача заявки/);
assert.match(libraryPage, /После отбора/);
assert.match(libraryPage, /Важное обновление по выдаче DV-виз/);
assert.match(libraryPage, /library-notice-scrim/);
assert.match(libraryPage, /Поиск по правилам и гайдам\.\.\./);
assert.match(libraryPage, /findLibrarySearchResults/);
assert.match(libraryPage, /result\.chapterIndex >= 0/);

assert.match(readerPage, /chapterParam/);
assert.match(readerPage, /scrollIntoView\(\{ behavior: 'auto', block: 'start' \}\)/);
assert.doesNotMatch(readerPage, /CHECKLIST_PREFIX|toggleChecklistStep|Мой чек-лист/);
assert.doesNotMatch(readerPage, /guide-reader-notice|Подробнее/);
assert.match(readerPage, /guide-reader-current-chapter/);
assert.match(readerPage, /guide-reader-icon-button/);
assert.match(readerPage, /\[15, 16, 18\]/);
assert.match(readerPage, /guide-reader-font-popover/);
assert.match(readerPage, /guide-reader-toc-sheet/);
assert.match(readerPage, /guide-reading-progress-top/);
assert.match(readerPage, /section\.action/);
assert.match(readerPage, /guide-chapter-action/);
assert.match(readerPage, /guide-reader-next-guide-card/);
assert.match(readerPage, /Следующее руководство/);
assert.match(readerPage, /Наверх ↑/);
assert.match(readerPage, /window\.print\(\)/);
assert.ok(readerPage.includes('Authorization: ' + String.fromCharCode(96) + 'Bearer ' + String.fromCharCode(36) + '{token}' + String.fromCharCode(96)));

assert.match(apiRoute, /deriveDvAccess/);
assert.match(apiRoute, /if \(!access\.premium\)/);
assert.match(apiRoute, /lastVerified: '2026-12-04'/);
assert.match(readerPage, /function getReaderScrollRoot\(\)/);
assert.ok(readerPage.includes("document.querySelector('.native-app-shell .content-wrap')"));
assert.match(readerPage, /getReaderScrollMetrics\(scrollRoot\)/);
assert.match(readerPage, /scrollEventTarget\.addEventListener\('scroll', savePosition/);
assert.match(readerPage, /scrollReaderTo\(savedPosition\.scrollY, 'auto'\)/);
assert.doesNotMatch(readerPage, /Math\.round\(\(window\.scrollY\s*\/\s*scrollableHeight/);
assert.match(readerPage, /scrollReaderTo\(0, 'smooth'\)/);

assert.match(designStyles, /guide-reader-toolbar--compact[\s\S]*?height: 44px/);
assert.match(designStyles, /guide-reading-progress-top[\s\S]*?height: 2px/);
assert.match(designStyles, /library-notice-sheet/);
assert.match(designStyles, /guide-reader-toc-sheet/);
assert.ok(libraryStyles.includes('Reader toolbar: one 44px row'));
assert.doesNotMatch(globalStyles, /Reader toolbar: one 44px row|DV NAVIGATOR LIBRARY HUB/);
assert.match(designStyles, /guide-reader-next-guide-card/);
assert.match(designStyles, /guide-chapter-action/);
assert.match(designStyles, /html\[data-dv-theme="dark"\] \.guide-reader-toc-sheet/);


assert.doesNotMatch(libraryPage, /library-guide-meta.*мин\. чтения/, 'Reading time must not be duplicated above the guide title');
assert.match(libraryPage, /ПОСЛЕ ОТБОРА/);
assert.match(libraryPage, /Math\.round\(readingProgress\) \+ '% ›'/);
assert.match(readerPage, /guide-reader-meta-line/);
assert.doesNotMatch(readerPage, /DV NAVIGATOR LIBRARY ·|Руководство \{Math\.max/);
assert.match(readerPage, /Глава \{index \+ 1\}/);
assert.match(readerPage, /renderHighlightedText/);
assert.match(readerPage, /Прогресс чтения сохраняется автоматически/);
assert.doesNotMatch(readerPage, /Сохранить место|toggleBookmark|guide-reader-bookmark-resume/);
assert.match(readerPage, /ОФИЦИАЛЬНЫЕ ИСТОЧНИКИ/);
assert.match(readerPage, /guide-reader-source-copy/);
assert.match(readerPage, /alert-triangle.*lightbulb|lightbulb/);
assert.match(designStyles, /text-overflow:ellipsis/);
assert.match(designStyles, /white-space:nowrap/);
assert.match(designStyles, /guide-reader-intro-divider/);
assert.match(designStyles, /rgba\(255,159,10,.10\)/);
assert.match(designStyles, /guide-reader-section-label/);
assert.match(designStyles, /grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);

assert.match(readerPage, /useState\(16\)/);
assert.ok(readerPage.includes('storedSize === 20') && readerPage.includes('setFontSize(18)'), 'Legacy 20px reader size migrates to 18px');
assert.match(readerPage, /'--guide-line-height': fontSize === 15 \? 1\.52 : fontSize === 18 \? 1\.58 : 1\.55/);
assert.match(designStyles, /content-wrap:has\(> \.guide-reader-page\)/);
assert.match(designStyles, /rgba\(18,18,20,\.94\)/);
assert.match(designStyles, /position: sticky !important;[\s\S]*?top: 0 !important;[\s\S]*?z-index: 120 !important;/);
assert.match(designStyles, /line-height: 1\.55/);
assert.match(designStyles, /border: 0 !important;[\s\S]*?background: transparent !important;[\s\S]*?box-shadow: none !important;/);

console.log('PASS: eight Premium guides and no duplicated article checklists');
console.log('PASS: grouped catalog, stage filters, search and urgent notice sheet');
console.log('PASS: compact reader toolbar, TOC sheet, font popover and progress line');
console.log('PASS: contextual app actions, next-guide card and preserved Premium gate');
console.log('All Premium Library Reader checks passed.');
