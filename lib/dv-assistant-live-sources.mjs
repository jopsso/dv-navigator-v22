const REQUEST_TIMEOUT_MS = 5500;
const MAX_SOURCE_CHARS = 4200;

const SOURCES = Object.freeze({
  dv2027Notice: {
    id: 'dos-dv2027-entry-notice',
    title: 'Госдепартамент: изменения сроков регистрации DV-2027',
    url: 'https://travel.state.gov/en/newsroom/visas/2025/changes-to-2027-dv-program-entry-period.html',
    category: 'dv2027-status',
  },
  dvProgram: {
    id: 'dos-diversity-visa-program',
    title: 'Госдепартамент: программа Diversity Visa',
    url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html',
    category: 'dv2027-status',
  },
  entrantStatus: {
    id: 'dv-entrant-status-check',
    title: 'Официальная система Entrant Status Check',
    url: 'https://dvprogram.state.gov/',
    category: 'dv2027-status',
  },
  issuance: {
    id: 'dos-dv-issuance-guidance',
    title: 'Госдепартамент: обновлённые правила выдачи DV-виз',
    url: 'https://travel.state.gov/en/newsroom/visas/2025/diversity-visa-issuance-updated-guidance.html',
    category: 'visa-issuance',
  },
  visaBulletin: {
    id: 'dos-visa-bulletin-live',
    title: 'Госдепартамент: актуальный Visa Bulletin',
    url: 'https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html',
    category: 'visa-bulletin',
  },
  supportingDocs: {
    id: 'dos-dv-supporting-documents-live',
    title: 'Госдепартамент: supporting documents для DV',
    url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-prepare-supporting-documents.html',
    category: 'documents',
  },
  interview: {
    id: 'dos-dv-interview-live',
    title: 'Госдепартамент: интервью по Diversity Visa',
    url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-interview/diversity-visa-applicant-interview.html',
    category: 'interview',
  },
});

function cleanOfficialHtml(value) {
  return String(value || '')
    .replace(/<!--[\\s\\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|header|footer|nav|form)[^>]*>[\\s\\S]*?<\\/\\1>/gi, ' ')
    .replace(/<(br|hr)\\b[^>]*>/gi, '\\n')
    .replace(/<\\/(p|div|li|h1|h2|h3|h4|tr|section|article)>/gi, '\\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/[\\t ]+/g, ' ')
    .replace(/ *\\n */g, '\\n')
    .replace(/\\n{2,}/g, '\\n')
    .trim()
    .slice(0, MAX_SOURCE_CHARS);
}

function sourceSelection(question, cycle) {
  const text = String(question || '').toLowerCase();
  const statusQuestion = /этап|статус|сейчас|открыт|регистрац|результат|лотер|selection|entry period|check my status/.test(text);
  const visaQuestion = /visa bulletin|cut.?off|категори|номер дела|case number|визов|выдач|issuance|интервью|appointment/.test(text);
  const documentQuestion = /документ|справк|свидетельств|перевод|паспорт|police certificate|supporting document/.test(text);
  const selected = [];

  if (statusQuestion || cycle === 'DV-2027') selected.push(SOURCES.dv2027Notice, SOURCES.dvProgram, SOURCES.entrantStatus);
  if (visaQuestion) selected.push(SOURCES.issuance, SOURCES.visaBulletin);
  if (documentQuestion) selected.push(SOURCES.supportingDocs);
  if (/интервью|appointment/.test(text)) selected.push(SOURCES.interview);

  if (!selected.length) selected.push(SOURCES.dvProgram, SOURCES.supportingDocs, SOURCES.interview);
  return [...new Map(selected.map(source => [source.id, source])).values()].slice(0, 3);
}

function allowedOfficialUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      !url.username && !url.password &&
      ['travel.state.gov', 'dvprogram.state.gov'].includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function fetchOne(source, fetchImpl, verifiedAt) {
  try {
    if (!allowedOfficialUrl(source.url)) return null;
    const response = await fetchImpl(source.url, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      headers: {
        Accept: 'text/html,application/xhtml+xml;q=0.9',
        'User-Agent': 'DVNavigator-Official-Assistant/1.0',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok || !allowedOfficialUrl(response.url || source.url)) return null;
    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType && !/text\\/html|application\\/xhtml\\+xml/i.test(contentType)) return null;

    const raw = await response.text();
    if (raw.length > 1_500_000) return null;
    const content = cleanOfficialHtml(raw);
    if (content.length < 180) return null;

    return {
      id: source.id,
      title: source.title,
      url: source.url,
      summary: 'Содержимое официальной страницы получено непосредственно с сайта Госдепартамента США во время ответа.',
      content,
      type: 'official-live-page',
      monitoring: 'live-fetch',
      publishedAt: null,
      lastVerifiedAt: verifiedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches a small, topic-specific set of official pages.
 * URLs are hard-coded and host-allowlisted; user input is never used as a URL.
 */
export async function fetchDvAssistantLiveSources({
  question = '',
  cycle = 'DV-2027',
  fetchImpl = fetch,
  now = new Date(),
} = {}) {
  const verifiedAt = now.toISOString();
  const selected = sourceSelection(question, cycle);
  const results = await Promise.all(selected.map(source => fetchOne(source, fetchImpl, verifiedAt)));
  return results.filter(Boolean);
}
