import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const rulesPath = resolve(root, 'src/lib/dv-rules.ts');
const i18nPath = resolve(root, 'src/lib/i18n.ts');
const sheetPath = resolve(root, 'src/components/BottomSheets.tsx');
const caseNumber = '2:26-cv-12783-AB-E';
const updateRu = '11 декабря 2026 года слушание по ходатайству о предварительном запрете состоялось. По сообщению адвоката Curtis Morrison после заседания, судья отнёсся к делу серьёзно; у истцов есть основания для осторожного оптимизма. Однако решения в зале суда не последовало: судья отметил, что на подготовку письменного приказа могут потребоваться несколько недель. Пока приказ не опубликован, регистрация DV-2027 остаётся закрытой.';
const updateEn = 'The December 11, 2026 preliminary-injunction hearing has concluded. According to attorney Curtis Morrison’s post-hearing update, the judge took the case seriously and the plaintiffs have reason for cautious optimism. No ruling was issued from the bench; the judge indicated that a written order may take several weeks. Until an order is issued or the State Department announces otherwise, DV-2027 registration remains closed.';

function bracePairs(source) {
  const stack = [];
  const pairs = [];
  let quote = null, escaped = false, lineComment = false, blockComment = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i], next = source[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i += 1; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') stack.push(i);
    else if (ch === '}' && stack.length) pairs.push({ start: stack.pop(), end: i + 1 });
  }
  return pairs;
}
function findMatchingBrace(source, openIndex) {
  return bracePairs(source).find((pair) => pair.start === openIndex)?.end ?? -1;
}
function quoteAppend(match, addition) {
  const q = match[1], current = match[2];
  const escapedAddition = addition.replace(/\\/g, '\\\\').replace(new RegExp(q, 'g'), '\\' + q).replace(/\r?\n/g, '\\n');
  return q + current + '\\n\\n' + escapedAddition + q;
}
function appendToLocalizedValue(objectText) {
  const pattern = /(\b(?:ru|en|ru-RU|en-US)\s*:\s*)(['"])([\s\S]*?)\2/g;
  const matches = [...objectText.matchAll(pattern)];
  if (!matches.length) return null;
  let output = objectText;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const m = matches[i];
    const lang = m[1].match(/\b(ru|en|ru-RU|en-US)\b/)?.[1] || 'ru';
    const valueStart = m.index + m[1].length;
    const replacement = quoteAppend([m[2], m[3]], lang.toLowerCase().startsWith('en') ? updateEn : updateRu);
    output = output.slice(0, valueStart) + replacement + output.slice(valueStart + m[2].length + m[3].length + m[2].length);
  }
  return output;
}
function appendToTextField(eventText) {
  const fields = /\b(?:description|summary|details|body|note)\s*:\s*/g;
  for (const m of eventText.matchAll(fields)) {
    const start = m.index + m[0].length, first = eventText[start];
    if (first === '{') {
      const end = findMatchingBrace(eventText, start);
      if (end < 0) continue;
      const updated = appendToLocalizedValue(eventText.slice(start, end));
      if (updated) return eventText.slice(0, start) + updated + eventText.slice(end);
    } else if (first === "'" || first === '"') {
      const literal = eventText.slice(start).match(/^(['"])([\s\S]*?)\1/);
      if (literal) return eventText.slice(0, start) + quoteAppend(literal, updateRu + ' / ' + updateEn) + eventText.slice(start + literal[0].length);
    }
  }
  return null;
}

let rules = readFileSync(rulesPath, 'utf8');
if (!rules.includes(caseNumber)) throw new Error('Ivannikov case was not found in src/lib/dv-rules.ts.');
const caseIndex = rules.indexOf(caseNumber);
const candidates = bracePairs(rules)
  .filter(({ start, end }) => start < caseIndex && end > caseIndex)
  .map(({ start, end }) => ({ start, end, text: rules.slice(start, end) }))
  .filter(({ text }) => /\bstatus\s*:\s*['"]hearing['"]/.test(text))
  .sort((a, b) => (a.end - a.start) - (b.end - b.start));
if (!candidates.length) throw new Error('Could not isolate the Ivannikov hearing event for a safe update.');
const event = candidates[0];
let updatedEvent = event.text.replace(/(\bstatus\s*:\s*['"])hearing(['"])/, '$1hearing-completed$2');
if (!/\bhearing-completed\b/.test(updatedEvent)) throw new Error('Ivannikov hearing status update did not apply.');
const enrichedEvent = appendToTextField(updatedEvent);
if (!enrichedEvent) { console.error('IVANNIKOV_EVENT_DEBUG_BEGIN\\n' + updatedEvent + '\\nIVANNIKOV_EVENT_DEBUG_END'); throw new Error('Could not find a localized description/summary field on the Ivannikov event.'); }
rules = rules.slice(0, event.start) + enrichedEvent + rules.slice(event.end);
writeFileSync(rulesPath, rules, 'utf8');

let sheet = readFileSync(sheetPath, 'utf8');
for (const [before, after] of [
  ['Слушание · 11 дек', 'Слушание завершено'],
  ['Hearing · Dec 11', 'Hearing completed'],
]) {
  if (!sheet.includes(before)) throw new Error('Expected court-radar badge was not found: ' + before);
  sheet = sheet.replace(before, after);
}
writeFileSync(sheetPath, sheet, 'utf8');

let i18n = readFileSync(i18nPath, 'utf8');
for (const [before, after] of [
  ['Судебный радар DV-2027 (10 дек 2026)', 'Судебный радар DV-2027 (11 дек 2026)'],
  ['DV-2027 US Court Radar (Dec 10, 2026)', 'DV-2027 US Court Radar (Dec 11, 2026)'],
]) {
  if (!i18n.includes(before)) throw new Error('Expected court-radar heading was not found: ' + before);
  i18n = i18n.replace(before, after);
}
writeFileSync(i18nPath, i18n, 'utf8');
console.log('Updated the embedded Ivannikov court-radar event and RU/EN labels.');
