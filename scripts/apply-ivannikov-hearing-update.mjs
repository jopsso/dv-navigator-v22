import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const rulesPath = resolve(root, 'src/lib/dv-rules.ts');
const i18nPath = resolve(root, 'src/lib/i18n.ts');
const sheetPath = resolve(root, 'src/components/BottomSheets.tsx');
const caseNumber = '2:26-cv-12783-AB-E';
const updatedDetail = 'C.D. Cal., судья Andre Birotte Jr. Слушание по ходатайству о предварительном запрете состоялось 11 декабря 2026 года. По сообщению адвоката Curtis Morrison после заседания, судья отнёсся к делу серьёзно; у истцов есть основания для осторожного оптимизма. Судья не вынес решение сразу и отметил, что подготовка письменного приказа может занять несколько недель. Это не решение об открытии регистрации: регистрация DV-2027 остаётся закрытой до отдельного судебного приказа или официального объявления Госдепартамента.';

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

function escapeQuoted(value, delimiter) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(new RegExp(delimiter, 'g'), '\\' + delimiter)
    .replace(/\r?\n/g, '\\n');
}

let rules = readFileSync(rulesPath, 'utf8');
const caseIndex = rules.indexOf(caseNumber);
if (caseIndex < 0) throw new Error('Ivannikov case was not found in src/lib/dv-rules.ts.');
const candidates = bracePairs(rules)
  .filter(({ start, end }) => start < caseIndex && end > caseIndex)
  .map(({ start, end }) => ({ start, end, text: rules.slice(start, end) }))
  .filter(({ text }) =>
    /\bstatus\s*:\s*['"]hearing(?:-completed)?['"]/.test(text) &&
    /\bdetail\s*:\s*['"]/.test(text)
  )
  .sort((a, b) => (a.end - a.start) - (b.end - b.start));
if (!candidates.length) throw new Error('Could not isolate the Ivannikov court-radar event.');

const event = candidates[0];
let updatedEvent = event.text.replace(
  /(\bstatus\s*:\s*['"])(?:hearing|hearing-completed)(['"])/,
  '$1hearing-completed$2'
);
const detailPattern = /(\bdetail\s*:\s*)(['"])([\s\S]*?)\2/;
const detailMatch = updatedEvent.match(detailPattern);
if (!detailMatch) throw new Error('Ivannikov event detail field was not found.');
const replacement = detailMatch[1] + detailMatch[2] + escapeQuoted(updatedDetail, detailMatch[2]) + detailMatch[2];
updatedEvent = updatedEvent.replace(detailPattern, replacement);
rules = rules.slice(0, event.start) + updatedEvent + rules.slice(event.end);
writeFileSync(rulesPath, rules, 'utf8');

let sheet = readFileSync(sheetPath, 'utf8');
for (const [before, after] of [
  ['Слушание · 11 дек', 'Слушание завершено'],
  ['Hearing · Dec 11', 'Hearing completed'],
]) {
  if (sheet.includes(before)) sheet = sheet.replace(before, after);
  else if (!sheet.includes(after)) throw new Error('Expected court-radar badge was not found: ' + before);
}
writeFileSync(sheetPath, sheet, 'utf8');

let i18n = readFileSync(i18nPath, 'utf8');
for (const [before, after] of [
  ['Судебный радар DV-2027 (10 дек 2026)', 'Судебный радар DV-2027 (11 дек 2026)'],
  ['DV-2027 US Court Radar (Dec 10, 2026)', 'DV-2027 US Court Radar (Dec 11, 2026)'],
]) {
  if (i18n.includes(before)) i18n = i18n.replace(before, after);
  else if (!i18n.includes(after)) throw new Error('Expected court-radar heading was not found: ' + before);
}
writeFileSync(i18nPath, i18n, 'utf8');
console.log('Updated the embedded Ivannikov court-radar detail, status and RU/EN labels.');
