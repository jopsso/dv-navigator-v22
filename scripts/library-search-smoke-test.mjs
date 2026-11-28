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
    id: 'ds260',
    number: '01',
    title: 'Анкета DS-260',
    category: 'Иммиграционная форма',
    summary: 'Практическое руководство по заполнению DS-260.',
    steps: ['Подготовьте паспорт и адреса проживания.'],
    sections: [
      {
        heading: 'Личные сведения',
        paragraphs: ['Заполните форму DS-260 и проверьте написание имён и даты в соответствии с документами.'],
        bullets: ['Сверьте сведения о семье.'],
      },
    ],
  },
  {
    id: 'documents',
    number: '02',
    title: 'Документы для интервью',
    category: 'Документы',
    summary: 'Список документов для консульского собеседования.',
    steps: ['Соберите гражданские документы.'],
    sections: [
      {
        heading: 'Полицейская справка',
        paragraphs: ['Получите справку о несудимости для каждой страны, где это требуется.'],
        bullets: ['Проверьте срок действия справки.'],
      },
    ],
  },
];

check('normalizes Cyrillic ё and punctuation', () => {
  assert.equal(normalizeLibrarySearchText('Ёжик — DS-260'), 'ежик ds 260');
});

check('returns no groups for an empty search', () => {
  assert.deepEqual(buildLibrarySearchGroups('   '), []);
});

check('expands DS-260 to its synonym group', () => {
  const groups = buildLibrarySearchGroups('DS-260');
  assert.equal(groups.length, 1);
  assert.ok(groups[0].includes('анкета'));
  assert.ok(groups[0].includes('ds 260'));
});

check('groups different query concepts as required matches', () => {
  assert.equal(buildLibrarySearchGroups('DS-260 интервью').length, 2);
});

check('matches all query groups across searchable text', () => {
  const groups = buildLibrarySearchGroups('полицейская справка');
  assert.equal(libraryTextMatchesGroups('Получите документ: справка о несудимости.', groups), true);
  assert.equal(libraryTextMatchesGroups('Проверьте паспорт.', groups), false);
});

check('finds a guide by its title and DS-260 alias', () => {
  const results = findLibrarySearchResults(guides, 'DS-260');
  assert.ok(results.length > 0);
  assert.ok(results.every((result) => result.guideId === 'ds260'));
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

check('returns no results for an unrelated phrase', () => {
  assert.deepEqual(findLibrarySearchResults(guides, 'космический корабль'), []);
});

check('caps search results at twenty items', () => {
  const manyGuides = Array.from({ length: 30 }, (_, index) => ({
    id: 'guide-' + index,
    number: String(index + 1),
    title: 'Анкета DS-260 ' + index,
    summary: 'Заполнение анкеты DS-260.',
    category: 'Анкеты',
    steps: [],
    sections: [],
  }));
  assert.equal(findLibrarySearchResults(manyGuides, 'DS-260').length, 20);
});

check('creates a readable short excerpt from long content', () => {
  const snippet = makeLibrarySearchSnippet(['А'.repeat(240)], buildLibrarySearchGroups('DS-260'));
  assert.ok(snippet.length <= 210);
  assert.ok(snippet.endsWith('…'));
});

console.log('All ' + checks + ' library-search checks passed.');
