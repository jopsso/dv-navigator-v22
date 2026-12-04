export const LIBRARY_SEARCH_SYNONYMS = [
  ['ds 260', 'ds260', 'анкета', 'форма ds 260'],
  ['медосмотр', 'медосмотра', 'медицинское обследование', 'медицинский осмотр', 'врач', 'medical exam'],
  ['интервью', 'собеседование', 'консульство', 'посольство'],
  ['свидетельство о рождении', 'свидетельство', 'рождение', 'birth certificate'],
  ['полицейская справка', 'справка о несудимости', 'несудимость', 'police certificate'],
  ['перевод', 'переводы', 'переводчик', 'translation'],
  ['брак', 'супруг', 'супруга', 'свидетельство о браке', 'marriage certificate'],
  ['военная служба', 'армия', 'военный билет', 'military service'],
  ['фото', 'фотография', 'фотографии', '600x600', '600 x 600', 'jpeg', '240 kb', '240 кб', 'фото на визу'],
  ['страна приписки', 'chargeability', 'страна рождения', 'допуск', 'приписка'],
  ['образование', 'аттестат', 'ged', 'школьное образование'],
  ['стаж', 'опыт работы', 'onet', 'o*net', 'job zone', 'svр', 'sv p'],
  ['паспорт', 'скан паспорта', 'биографическая страница', 'подписная страница'],
  ['регистрационный сбор', 'сбор $1', '1 доллар', 'платеж за заявку'],
  ['состав семьи', 'дети', 'супруг', 'пасынок', 'усыновление'],
  ['мошенники', 'мошенничество', 'фишинг', 'поддельный сайт', 'обман', 'скам'],
];

export function normalizeLibrarySearchText(value) {
  return String(value || '').toLocaleLowerCase('ru').replace(/ё/g, 'е').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function buildLibrarySearchGroups(query) {
  const normalized = normalizeLibrarySearchText(query);
  if (!normalized) return [];
  const matchedAliases = LIBRARY_SEARCH_SYNONYMS.filter((group) => group.some((alias) => normalized.includes(normalizeLibrarySearchText(alias))));
  const coveredWords = new Set(matchedAliases.flatMap((group) => group.flatMap((alias) => normalizeLibrarySearchText(alias).split(' '))));
  const leftoverWords = normalized.split(' ').filter((word) => word && !coveredWords.has(word));
  return [...matchedAliases.map((group) => group.map(normalizeLibrarySearchText)), ...leftoverWords.map((word) => [word])];
}

export function libraryTextMatchesGroups(value, groups) {
  const normalized = normalizeLibrarySearchText(value);
  return groups.every((group) => group.some((term) => normalized.includes(term)));
}

export function makeLibrarySearchSnippet(candidates, groups) {
  const clean = candidates.map((value) => String(value || '').trim()).filter(Boolean);
  const ranked = clean.map((text) => ({
    text,
    score: groups.reduce((total, group) => total + (group.some((term) => normalizeLibrarySearchText(text).includes(term)) ? 1 : 0), 0),
  })).sort((a, b) => b.score - a.score);
  const snippet = (ranked[0]?.text || clean[0] || '').replace(/\s+/g, ' ').trim();
  return snippet.length <= 210 ? snippet : snippet.slice(0, 207).trimEnd() + '…';
}

export function findLibrarySearchResults(guides, query) {
  const groups = buildLibrarySearchGroups(query);
  if (!groups.length) return [];
  const results = [];
  guides.forEach((guide) => {
    const overviewFields = [guide.title, guide.category, guide.summary, ...(guide.keywords || []), ...(guide.steps || [])];
    if (libraryTextMatchesGroups(overviewFields.join(' '), groups)) {
      results.push({
        key: guide.id + ':overview', guideId: guide.id, guideNumber: guide.number, guideTitle: guide.title,
        chapterIndex: -1, chapterTitle: 'Обзор руководства',
        excerpt: makeLibrarySearchSnippet(overviewFields, groups) || guide.summary,
        score: 100 + (libraryTextMatchesGroups(guide.title, groups) ? 20 : 0),
      });
    }
    (guide.sections || []).forEach((part, chapterIndex) => {
      const candidates = [part.heading, ...(part.paragraphs || []), ...(part.bullets || []), part.note?.title, part.note?.text].filter(Boolean);
      if (!libraryTextMatchesGroups(candidates.join(' '), groups)) return;
      results.push({
        key: guide.id + ':' + chapterIndex, guideId: guide.id, guideNumber: guide.number, guideTitle: guide.title,
        chapterIndex, chapterTitle: part.heading, excerpt: makeLibrarySearchSnippet(candidates, groups),
        score: 80 + (libraryTextMatchesGroups(part.heading, groups) ? 20 : 0),
      });
    });
  });
  return results.sort((a, b) => b.score - a.score).slice(0, 20);
}
