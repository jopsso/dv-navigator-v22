// Canonical URL mapping for the section-based Mini App shell.
export const SECTION_IDS = Object.freeze([
  'home',
  'tools',
  'preparation',
  'library',
  'profile',
  'eligibility',
  'photo',
  'documents',
  'assistant',
  'winner',
  'premium',
  'news',
]);

export const SECTION_LABELS = Object.freeze({
  home: 'Главная',
  tools: 'Инструменты',
  eligibility: 'Проверка участия',
  photo: 'Проверка фото',
  documents: 'Документы',
  assistant: 'AI-помощник',
  preparation: 'Мой план',
  winner: 'Winner Center',
  library: 'Библиотека',
  premium: 'Тарифы и доступ',
  news: 'Новости DV',
  profile: 'Мой профиль',
});

const validSections = new Set(SECTION_IDS);

export function resolveSectionFromUrl(href) {
  const url = new URL(String(href || '/'), 'https://dv-navigator.invalid');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const pathParts = path.split('/').filter(Boolean);
  const pathSection = pathParts.length === 1 ? pathParts[0].toLowerCase() : '';
  const querySection = (url.searchParams.get('section') || '').toLowerCase();
  const hashSection = url.hash.replace(/^#/, '').toLowerCase();

  // Real section paths win; query/hash forms remain supported for old shared links.
  if (validSections.has(pathSection)) return pathSection;
  if (validSections.has(querySection)) return querySection;
  if (validSections.has(hashSection)) return hashSection;
  return 'home';
}

export function buildSectionHref(section, currentHref) {
  const target = validSections.has(section) ? section : 'home';
  const url = new URL(String(currentHref || '/'), 'https://dv-navigator.invalid');

  url.pathname = target === 'home' ? '/' : `/${target}`;
  url.searchParams.delete('section');
  url.hash = '';

  return `${url.pathname}${url.search}`;
}
