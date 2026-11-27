import assert from 'node:assert/strict';
import {
  parseDvReport,
  validateDvReportRecord,
  isDuplicateDvReportRecord,
} from '../lib/dv-report-import.mjs';

const markdownReport = [
  'Ежедневный отчёт DV Navigator.',
  '',
  '### Новость 1',
  '',
  '**Заголовок (title):** Госдепартамент обновил официальные инструкции DV',
  '**Категория (category):** Официальные изменения',
  '**Цикл DV (cycle):** DV-2028',
  '**Краткое описание (summary):** Госдепартамент опубликовал обновлённую редакцию инструкции по программе Diversity Visa.',
  '**Текст новости (body):**',
  'Изменение относится к официальной инструкции.',
  '- Проверьте требования применительно к своему циклу.',
  '- Используйте только текущую официальную редакцию.',
  '',
  '**Источник (source_name):** U.S. Department of State',
  '**Ссылка на источник (source_url):** https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html',
  '**Статус (status):** published',
].join('\n');

const markdownRecords = parseDvReport(markdownReport);
assert.equal(markdownRecords.length, 1);
assert.equal(markdownRecords[0].title, 'Госдепартамент обновил официальные инструкции DV');
assert.equal(markdownRecords[0].category, 'Официальные изменения');
assert.equal(markdownRecords[0].cycle, 'DV-2028');
assert.match(markdownRecords[0].body, /Проверьте требования/);
assert.equal(markdownRecords[0].source_name, 'U.S. Department of State');
assert.equal(markdownRecords[0].source_url, 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html');
assert.equal(markdownRecords[0].status, 'draft', 'import parser must never preserve a published status');
assert.deepEqual(validateDvReportRecord(markdownRecords[0]), []);

const multiReport = [
  '### Новость 1',
  '**Заголовок (title):** Первая официальная новость',
  '**Краткое описание (summary):** Первое описание.',
  '**Текст новости (body):** Полный первый текст.',
  '**Ссылка на источник (source_url):** https://travel.state.gov/first',
  '',
  '### Новость 2',
  '**Заголовок (title):** Вторая официальная новость',
  '**Краткое описание (summary):** Второе описание.',
  '**Текст новости (body):** Полный второй текст.',
  '**Ссылка на источник (source_url):** https://www.federalregister.gov/second',
].join('\n');
const multiple = parseDvReport(multiReport);
assert.equal(multiple.length, 2, 'multiple labelled news items must be split into separate drafts');
assert.equal(multiple[1].title, 'Вторая официальная новость');

const jsonRecords = parseDvReport(JSON.stringify({
  articles: [{
    title: 'Изменение в Visa Bulletin',
    category: 'Официальные изменения',
    cycle: 'DV-2027',
    summary: 'Опубликована новая таблица.',
    body: 'Проверьте cut-off number для соответствующего региона.',
    source_name: 'U.S. Department of State',
    source_url: 'https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html',
    status: 'published',
  }],
}));
assert.equal(jsonRecords.length, 1);
assert.equal(jsonRecords[0].status, 'draft');
assert.deepEqual(validateDvReportRecord(jsonRecords[0]), []);

assert.ok(validateDvReportRecord({
  title: 'Недостоверный материал',
  summary: 'Описание',
  body: 'Текст',
  source_url: 'https://example.com/news',
}).some(error => error.includes('.gov')));

assert.ok(validateDvReportRecord({
  title: 'Материал без официальной ссылки',
  summary: 'Описание',
  body: 'Текст',
  source_url: '',
}).some(error => error.includes('ссылки')));

const existing = [{
  title: 'Госдепартамент обновил официальные инструкции DV',
  cycle: 'DV-2028',
  source_url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html',
  status: 'draft',
}];
assert.equal(isDuplicateDvReportRecord(markdownRecords[0], existing), true);
assert.equal(isDuplicateDvReportRecord(markdownRecords[0], [{ ...existing[0], status: 'archived' }]), false);
assert.equal(isDuplicateDvReportRecord({ title: 'Совершенно новая новость', cycle: 'DV-2028', source_url: 'https://travel.state.gov/new' }, existing), false);

console.log('PASS: parse ChatGPT labelled Markdown report');
console.log('PASS: split multiple news records into separate drafts');
console.log('PASS: parse JSON report payload');
console.log('PASS: validate required fields and official .gov HTTPS sources');
console.log('PASS: detect existing news duplicates and ignore archived copies');
console.log('All DV report importer smoke tests passed.');
