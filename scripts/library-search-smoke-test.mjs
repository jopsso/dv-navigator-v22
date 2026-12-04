import assert from 'node:assert/strict';
import {
  buildLibrarySearchGroups,
  findLibrarySearchResults,
  libraryTextMatchesGroups,
  makeLibrarySearchSnippet,
  normalizeLibrarySearchText,
} from '../lib/library-search.mjs';

let checks = 0;
function check(name, assertion) {
  assertion();
  checks += 1;
  console.log('PASS ' + name);
}

const guides = [
  {
    id: 'ds260', number: '06', title: 'DS-260: подготовка, заполнение и отправка',
    category: 'DS-260', summary: 'Практическое руководство по заполнению DS-260.',
    keywords: ['CEAC', 'адреса', 'форма DS-260'],
    sections: [{ heading: 'Личные сведения', paragraphs: ['Заполните форму DS-260 и проверьте даты.'], bullets: ['Сверьте сведения о семье.'] }],
  },
  {
    id: 'documents', number: '05', title: 'Полное руководство по документам DV',
    category: 'Документы', summary: 'Документы для консульского собеседования.',
    keywords: ['полицейская справка', 'свидетельство о рождении'],
    sections: [{ heading: 'Полицейская справка', paragraphs: ['Получите справку о несудимости.'], bullets: ['Проверьте срок действия справки.'] }],
  },
  {
    id: 'photo', number: '01', title: 'Требования к фото 600×600 и частые отказы',
    category: 'ФОТО', summary: 'JPEG для электронной заявки.',
    keywords: ['600x600', 'JPEG', '240 КБ', 'фон', 'фотография'],
    sections: [{ heading: 'Технический файл', paragraphs: ['Фото должно быть квадратным JPEG 600×600.'], bullets: ['Проверьте размер файла.'] }],
  },
  {
    id: 'eligibility', number: '02', title: 'Страна приписки, образование и стаж O*NET',
    category: 'ДОПУСК', summary: 'Chargeability и образование.',
    keywords: ['chargeability', 'O*NET', 'Job Zone', 'SVP'],
    sections: [{ heading: 'Страна приписки', paragraphs: ['Страна рождения обычно определяет chargeability.'], bullets: ['Сверьте цикл.'] }],
  },
  {
    id: 'anti-scam', number: '04', title: 'Защита от мошенников и фишинговых сайтов',
    category: 'БЕЗОПАСНОСТЬ', summary: 'Проверяйте домен и не платите посредникам.',
    keywords: ['фишинг', 'мошенники', 'поддельный сайт'],
    sections: [{ heading: 'Официальные сайты', paragraphs: ['Используйте только dvprogram.state.gov.'], bullets: ['Проверяйте домен.'] }],
  },
];

check('normalizes Cyrillic ё and punctuation', () => {
  assert.equal(normalizeLibrarySearchText('Ёжик — DS-260'), 'ежик ds 260');
});
check('returns no groups for empty searches', () => assert.deepEqual(buildLibrarySearchGroups('   '), []));
check('expands DS-260 into useful Russian aliases', () => {
  const groups = buildLibrarySearchGroups('DS-260');
  assert.equal(groups.length, 1);
  assert.ok(groups[0].includes('анкета'));
  assert.ok(groups[0].includes('ds 260'));
});
check('searches the new photo guide by exact file specification', () => {
  const results = findLibrarySearchResults(guides, '600x600 JPEG');
  assert.ok(results.some((result) => result.guideId === 'photo'));
});
check('searches chargeability and O*NET topics', () => {
  assert.ok(findLibrarySearchResults(guides, 'chargeability').some((result) => result.guideId === 'eligibility'));
  assert.ok(findLibrarySearchResults(guides, 'O*NET').some((result) => result.guideId === 'eligibility'));
});
check('searches fraud and phishing topics in Russian', () => {
  assert.ok(findLibrarySearchResults(guides, 'фишинг').some((result) => result.guideId === 'anti-scam'));
});
check('searches payment and passport topics', () => {
  const enriched = [{ ...guides[2], id: 'entry-rules', title: 'Правила подачи: паспорт, сбор $1 и состав семьи', keywords: ['паспорт', 'регистрационный сбор', '$1', 'семья'], sections: [{ heading: 'Паспорт и оплата', paragraphs: ['Данные паспорта и сбор'], bullets: [] }] }];
  assert.ok(findLibrarySearchResults(enriched, 'паспорт').some((result) => result.guideId === 'entry-rules'));
});
check('finds a chapter through a Russian synonym', () => {
  const results = findLibrarySearchResults(guides, 'полицейская справка');
  assert.ok(results.some((result) => result.guideId === 'documents' && result.chapterTitle === 'Полицейская справка'));
});
check('keeps overview and chapter destinations distinct', () => {
  const results = findLibrarySearchResults(guides, 'DS-260');
  assert.ok(results.some((result) => result.chapterIndex === -1));
  assert.ok(results.some((result) => result.chapterIndex >= 0));
});
check('returns no results for an unrelated phrase', () => assert.deepEqual(findLibrarySearchResults(guides, 'космический корабль'), []));
check('caps search results at twenty items', () => {
  const manyGuides = Array.from({ length: 30 }, (_, index) => ({ id: 'guide-' + index, title: 'Анкета DS-260 ' + index, summary: 'Заполнение DS-260.', keywords: [], category: 'Анкеты', sections: [] }));
  assert.equal(findLibrarySearchResults(manyGuides, 'DS-260').length, 20);
});
check('creates a readable short excerpt', () => {
  const snippet = makeLibrarySearchSnippet(['А'.repeat(240)], buildLibrarySearchGroups('DS-260'));
  assert.ok(snippet.length <= 210);
  assert.ok(snippet.endsWith('…'));
});
console.log('All ' + checks + ' Library search checks passed.');
