import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pagePath = path.join(root, 'app', 'page.js');
const cssPath = path.join(root, 'app', 'globals.css');
const routePath = path.join(root, 'app', 'library', '[guideId]', 'page.js');
const stylesPath = path.join(root, 'scripts', 'library-reader.css');

for (const required of [pagePath, cssPath, routePath, stylesPath]) {
  if (!fs.existsSync(required)) {
    throw new Error(`Не найден файл: ${path.relative(root, required)}. Скопируйте файлы обновления в корень проекта и повторите.`);
  }
}

let page = fs.readFileSync(pagePath, 'utf8');
let css = fs.readFileSync(cssPath, 'utf8');
let pageChanged = false;
let cssChanged = false;

if (!page.includes("from 'react'" ) || !page.includes("section === 'library'")) {
  throw new Error('Версия app/page.js не совпадает с ожидаемой структурой DV Navigator. Файлы не изменены.');
}

// Store reading positions in the existing browser-local reading preferences.
if (!page.includes('const [libraryPositions, setLibraryPositions]')) {
  const stateAnchor = "  const [libraryReadIds, setLibraryReadIds] = useState([]);";
  if (!page.includes(stateAnchor)) throw new Error('Не найдено место для состояния прогресса библиотеки. Файлы не изменены.');
  page = page.replace(stateAnchor, `${stateAnchor}\n  const [libraryPositions, setLibraryPositions] = useState({});`);
  pageChanged = true;
}

if (!page.includes('setLibraryPositions(positions)')) {
  const readAnchor = "      if (Array.isArray(read)) setLibraryReadIds(read.filter(value => typeof value === 'string'));";
  if (!page.includes(readAnchor)) throw new Error('Не найдено место загрузки прогресса чтения. Файлы не изменены.');
  const positionLoad = `${readAnchor}\n      const positions = {};\n      ['documents', 'ds260', 'interview', 'medical'].forEach(id => {\n        const saved = JSON.parse(window.localStorage.getItem(\`dv-navigator-library-position-\${id}\`) || 'null');\n        if (saved && Number.isFinite(saved.progress) && saved.progress > 1) positions[id] = saved;\n      });\n      setLibraryPositions(positions);`;
  page = page.replace(readAnchor, positionLoad);
  pageChanged = true;
}

if (!page.includes("new URLSearchParams(window.location.search).get('section')")) {
  const functionAnchor = '  function markLibraryGuideRead(guideId) {';
  if (!page.includes(functionAnchor)) throw new Error('Не найдено место для deep-link перехода обратно в библиотеку. Файлы не изменены.');
  const deepLinkEffect = `  // Deep links from the standalone reader return users to the requested hub.\n  useEffect(() => {\n    try {\n      const requestedSection = new URLSearchParams(window.location.search).get('section');\n      if (['library', 'premium'].includes(requestedSection)) setSection(requestedSection);\n    } catch { /* Keep the default home section when URL parsing is unavailable. */ }\n  }, []);\n\n`;
  page = page.replace(functionAnchor, `${deepLinkEffect}${functionAnchor}`);
  pageChanged = true;
}

const hasReaderLink = page.includes('className="library-open-guide"') && page.includes('/library/${encodeURIComponent(guide.id)}');
if (!hasReaderLink) {
  const lines = page.split(/\r?\n/);
  const cardLine = lines.findIndex((line) => line.includes('return <article') && line.includes('library-guide-card') && line.includes('library-guide-details') && line.includes('</article>;'));
  if (cardLine < 0) throw new Error('Не удалось безопасно найти старую раскрывающуюся карточку руководства. Файлы не изменены.');
  const indent = lines[cardLine].match(/^\s*/)?.[0] || '';
  lines[cardLine] = `${indent}return <article className={\`library-guide-card \${isRead ? 'is-read' : ''}\`} key={guide.id}><div className="library-guide-number">{String(index + 1).padStart(2, '0')}</div><div className="library-guide-content"><div className="library-guide-meta"><span>{guide.number} · {guide.category}</span><span>{guide.readingMinutes || 8} мин. чтения</span><span>Проверено {guide.lastReviewed || '—'}</span></div><h2>{guide.title}</h2><p>{guide.summary}</p><div className="library-guide-card-footer"><span className={\`library-guide-status \${isRead ? 'is-read' : ''}\`}>{isRead ? 'Прочитано' : libraryPositions[guide.id]?.progress ? \`Прогресс \${libraryPositions[guide.id].progress}%\` : 'Доступно подписчикам'}</span><a className="library-open-guide" href={\`/library/\${encodeURIComponent(guide.id)}\`} aria-label={\`Открыть руководство: \${guide.title}\`}>{libraryPositions[guide.id]?.progress ? 'Продолжить чтение' : isRead ? 'Открыть снова' : 'Открыть руководство'} <Icon name="arrow" size={16}/></a></div></div></article>;`;
  page = lines.join('\n');
  pageChanged = true;
}

// Keep the profile's existing A-/A+ preference in sync with the guide reader.
if (!page.includes("dv-navigator-library-font-size', String(Math.round(18 * next))")) {
  const scaleSave = "window.localStorage.setItem('dv-navigator-reader-scale', String(next));";
  if (page.includes(scaleSave)) {
    page = page.replace(scaleSave, `${scaleSave} window.localStorage.setItem('dv-navigator-library-font-size', String(Math.round(18 * next)));`);
    pageChanged = true;
  }
}

if (!css.includes('DV_LIBRARY_READER_V1')) {
  css += `\n\n${fs.readFileSync(stylesPath, 'utf8')}\n`;
  cssChanged = true;
}

// Keep automatic backups before the first write.
if (pageChanged && !fs.existsSync(`${pagePath}.pre-library-reader.bak`)) {
  fs.copyFileSync(pagePath, `${pagePath}.pre-library-reader.bak`);
}
if (cssChanged && !fs.existsSync(`${cssPath}.pre-library-reader.bak`)) {
  fs.copyFileSync(cssPath, `${cssPath}.pre-library-reader.bak`);
}
if (pageChanged) fs.writeFileSync(pagePath, page, 'utf8');
if (cssChanged) fs.writeFileSync(cssPath, css, 'utf8');

console.log(`Reader route: ${path.relative(root, routePath)}`);
console.log(`Library index updated: ${pageChanged ? 'yes' : 'already up to date'}`);
console.log(`Reader styles added: ${cssChanged ? 'yes' : 'already up to date'}`);
console.log('Backups are saved as *.pre-library-reader.bak where needed.');
console.log('No SQL, Supabase keys, Telegram auth or payment settings were changed.');
