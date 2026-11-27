const FIELD_ALIASES = [
  { key: 'title', pattern: 'заголовок(?:\\s*\\(title\\))?|title' },
  { key: 'category', pattern: 'категория(?:\\s*\\(category\\))?|category' },
  { key: 'cycle', pattern: 'цикл\\s*dv(?:\\s*\\(cycle\\))?|цикл(?:\\s*\\(cycle\\))?|cycle' },
  { key: 'summary', pattern: 'краткое\\s+описание(?:\\s*\\(summary\\))?|summary' },
  { key: 'body', pattern: 'текст\\s+новости(?:\\s*\\(body\\))?|подробности(?:\\s*\\(body\\))?|body' },
  { key: 'source_name', pattern: 'источник(?:\\s*\\(source_name\\))?|source[_ ]name' },
  { key: 'source_url', pattern: 'ссылка\\s+на\\s+источник(?:\\s*\\(source_url\\))?|официальный\\s+первоисточник(?:\\s*\\(source_url\\))?|source[_ ]url' },
  { key: 'status', pattern: 'статус(?:\\s*\\(status\\))?|status' },
];

const FIELD_PATTERN = FIELD_ALIASES.map(item => item.pattern).join('|');

function cleanText(value) {
  return String(value ?? '')
    .replace(/^\\s*\\*+\\s*/, '')
    .replace(/\\s*\\*+\\s*$/, '')
    .replace(/\\r/g, '')
    .trim();
}

function cleanUrl(value) {
  const text = cleanText(value);
  const markdown = text.match(/\\[[^\\]]*\\]\\((https:\\/\\/[^)]+)\\)/i);
  const raw = markdown?.[1] || text.match(/https:\\/\\/[^\\s<>]+/i)?.[0] || '';
  return raw.replace(/[),.;\\]}>]+$/g, '');
}

function normalizeCycle(value) {
  const cycle = cleanText(value).replace(/^цикл\\s*dv\\s*[:—-]?\\s*/i, '').trim();
  if (!cycle || /^(все циклы|все циклы dv|общие обновления|не применимо|n\\/a)$/i.test(cycle)) return null;
  return cycle;
}

function recordFromObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const read = (...keys) => {
    for (const key of keys) {
      if (value[key] !== undefined && value[key] !== null && String(value[key]).trim()) return String(value[key]).trim();
    }
    return '';
  };
  return {
    title: read('title', 'Заголовок'),
    category: read('category', 'Категория') || 'Официальные изменения',
    cycle: normalizeCycle(read('cycle', 'Цикл DV', 'Цикл')),
    summary: read('summary', 'Краткое описание'),
    body: read('body', 'Текст новости', 'Подробности'),
    source_name: read('source_name', 'sourceName', 'Источник') || 'U.S. Department of State',
    source_url: cleanUrl(read('source_url', 'sourceUrl', 'Ссылка на источник', 'Официальный первоисточник')),
    status: 'draft',
  };
}

function tryJsonRecords(text) {
  const candidates = [];
  const fence = text.match(/\\`\\`\\`\\s*(?:json)?\\s*([\\s\\S]*?)\\`\\`\\`/i);
  if (fence) candidates.push(fence[1].trim());
  candidates.push(text.trim());

  for (const candidate of candidates) {
    if (!candidate || !/^[\\[{]/.test(candidate)) continue;
    try {
      const parsed = JSON.parse(candidate);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.articles)
          ? parsed.articles
          : Array.isArray(parsed.news)
            ? parsed.news
            : [parsed];
      const records = list.map(recordFromObject).filter(Boolean);
      if (records.length && records.some(record => record.title || record.body || record.source_url)) return records;
    } catch {
      // A report may contain a JSON example rather than a standalone payload; fall back to labelled fields.
    }
  }
  return null;
}

function findFieldMarkers(text) {
  const expression = new RegExp(
    '^[\\t ]*(?:[-*][\\t ]+)?(?:>[\\t ]*)?(?:\\*\\*)?(' + FIELD_PATTERN + ')[\\t ]*:[\\t ]*(?:\\*\\*)?[\\t ]*(.*)$',
    'gim'
  );
  const markers = [];
  let match;
  while ((match = expression.exec(text)) !== null) {
    const rawLabel = match[1].toLowerCase().replace(/\\s+/g, ' ').trim();
    const alias = FIELD_ALIASES.find(item => new RegExp('^(?:' + item.pattern + ')$', 'i').test(rawLabel));
    if (!alias) continue;
    const lineEnd = text.indexOf('\\n', match.index);
    markers.push({
      key: alias.key,
      index: match.index,
      value: match[2] || '',
      remainderStart: lineEnd < 0 ? text.length : lineEnd + 1,
    });
  }
  return markers;
}

function parseLabelledChunk(chunk) {
  const markers = findFieldMarkers(chunk);
  const values = {};
  for (let index = 0; index < markers.length; index += 1) {
    const marker = markers[index];
    const next = markers[index + 1];
    const end = next ? next.index : chunk.length;
    const continuation = chunk.slice(marker.remainderStart, end).trim();
    const value = [marker.value.trim(), continuation].filter(Boolean).join('\\n\\n').trim();
    if (value && !values[marker.key]) values[marker.key] = value;
  }

  return {
    title: cleanText(values.title),
    category: cleanText(values.category) || 'Официальные изменения',
    cycle: normalizeCycle(values.cycle),
    summary: cleanText(values.summary),
    body: cleanText(values.body),
    source_name: cleanText(values.source_name) || 'U.S. Department of State',
    source_url: cleanUrl(values.source_url),
    status: 'draft',
  };
}

/**
 * Parses ChatGPT daily-monitor reports into news article drafts.
 * Supports JSON payloads and Russian/English labelled Markdown fields.
 */
export function parseDvReport(input) {
  const text = String(input ?? '').replace(/\\r/g, '').trim();
  if (!text) return [];

  const jsonRecords = tryJsonRecords(text);
  if (jsonRecords) return jsonRecords;

  const titleMarkers = findFieldMarkers(text).filter(marker => marker.key === 'title');
  if (!titleMarkers.length) return [];

  const records = titleMarkers.map((marker, index) => {
    const end = titleMarkers[index + 1]?.index ?? text.length;
    return parseLabelledChunk(text.slice(marker.index, end));
  });

  return records.filter(record => Object.values(record).some(Boolean));
}

export function validateDvReportRecord(record) {
  const errors = [];
  if (!record?.title) errors.push('Нет заголовка.');
  else if (record.title.length > 180) errors.push('Заголовок длиннее 180 символов.');
  if (!record?.summary) errors.push('Нет краткого описания.');
  if (!record?.body) errors.push('Нет текста новости.');

  if (!record?.source_url) {
    errors.push('Нет прямой ссылки на официальный источник.');
  } else {
    try {
      const url = new URL(record.source_url);
      if (url.protocol !== 'https:' || !(url.hostname === 'gov' || url.hostname.endsWith('.gov'))) {
        errors.push('Источник должен быть прямой HTTPS-ссылкой на официальный домен .gov.');
      }
    } catch {
      errors.push('Ссылка на источник некорректна.');
    }
  }

  return errors;
}

export function isDuplicateDvReportRecord(record, existingArticles = []) {
  const normalize = value => String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('ru-RU')
    .replace(/[^\\p{L}\\p{N}]+/gu, ' ')
    .trim();
  const title = normalize(record?.title);
  const url = normalize(record?.source_url);
  const cycle = normalize(record?.cycle);

  if (!title && !url) return false;
  return existingArticles.some(article => {
    if (!article || article.status === 'archived') return false;
    const sameCycle = !cycle || !normalize(article.cycle) || normalize(article.cycle) === cycle;
    const sameTitle = title && normalize(article.title) === title;
    const sameSource = url && normalize(article.source_url) === url;
    return sameCycle && (sameTitle || sameSource);
  });
}
