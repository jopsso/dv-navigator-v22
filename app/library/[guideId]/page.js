'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import { Icon } from '../../components/AppUi';

const POSITION_PREFIX = 'dv-navigator-library-position-';
const BOOKMARKS_KEY = 'dv-navigator-library-bookmarks';
const READ_KEY = 'dv-navigator-library-read';
const FONT_KEY = 'dv-navigator-library-font-size';

function safeReadJson(key, fallback) {
  try {
    const value = window.localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function getReaderScrollRoot() {
  return document.querySelector('.native-app-shell .content-wrap')
    || document.scrollingElement
    || document.documentElement;
}

function isWindowScrollRoot(root) {
  return root === document.scrollingElement
    || root === document.documentElement
    || root === document.body;
}

function getReaderScrollMetrics(root = getReaderScrollRoot()) {
  const windowRoot = isWindowScrollRoot(root);
  const scrollTop = windowRoot ? window.scrollY : root.scrollTop;
  const scrollHeight = windowRoot ? document.documentElement.scrollHeight : root.scrollHeight;
  const clientHeight = windowRoot ? window.innerHeight : root.clientHeight;
  const viewportTop = windowRoot ? 0 : root.getBoundingClientRect().top;
  return { scrollTop, scrollHeight, clientHeight, viewportTop };
}

function scrollReaderTo(top, behavior = 'smooth') {
  const root = getReaderScrollRoot();
  if (!isWindowScrollRoot(root) && typeof root.scrollTo === 'function') {
    root.scrollTo({ top, behavior });
  } else {
    window.scrollTo({ top, behavior });
  }
}

function GuideReaderPage() {
  const params = useParams();
  const guideId = typeof params?.guideId === 'string' ? params.guideId : '';
  const [guide, setGuide] = useState(null);
  const [guides, setGuides] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [fontSize, setFontSize] = useState(18);
  const [progress, setProgress] = useState(0);
  const [activeSection, setActiveSection] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [fontPopoverOpen, setFontPopoverOpen] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [isRead, setIsRead] = useState(false);
  const [retry, setRetry] = useState(0);

  const sections = useMemo(() => guide?.sections || [], [guide]);
  const guideIndex = useMemo(() => guides.findIndex((item) => item.id === guideId), [guides, guideId]);
  const nextGuide = guideIndex >= 0 && guideIndex < guides.length - 1 ? guides[guideIndex + 1] : null;

  useEffect(() => {
    try {
      const storedSize = Number(window.localStorage.getItem(FONT_KEY));
      if (Number.isFinite(storedSize) && storedSize >= 16 && storedSize <= 24) {
        const normalizedSize = [16, 18, 20].reduce((closest, size) => Math.abs(size - storedSize) < Math.abs(closest - storedSize) ? size : closest, 18);
        setFontSize(normalizedSize);
        if (normalizedSize !== storedSize) window.localStorage.setItem(FONT_KEY, String(normalizedSize));
      } else {
        const oldScale = Number(window.localStorage.getItem('dv-navigator-reader-scale'));
        if (Number.isFinite(oldScale) && oldScale >= 0.9 && oldScale <= 1.25) {
          const scaled = Math.round(18 * oldScale);
        setFontSize([16, 18, 20].reduce((closest, size) => Math.abs(size - scaled) < Math.abs(closest - scaled) ? size : closest, 18));
        }
      }
      const readIds = safeReadJson(READ_KEY, []);
      setIsRead(Array.isArray(readIds) && readIds.includes(guideId));
      const bookmarks = safeReadJson(BOOKMARKS_KEY, {});
      setIsBookmarked(Boolean(bookmarks && bookmarks[guideId]));
    } catch {
      // The reader remains usable when browser storage is unavailable.
    }
  }, [guideId]);

  useEffect(() => {
    if (!guideId) return undefined;
    let active = true;
    const controller = new AbortController();

    async function loadGuide() {
      setStatus('loading');
      setError('');
      if (!supabase) {
        setStatus('auth');
        setError('Подключение к аккаунту не найдено. Откройте Mini App через Telegram и перейдите в библиотеку ещё раз.');
        return;
      }

      try {
        const { data: sessionData } = await supabase.auth.getSession();
        let session = sessionData?.session || null;
        if (!session?.access_token) {
          const refreshed = await supabase.auth.refreshSession();
          session = refreshed?.data?.session || null;
        }
        if (!session?.access_token) {
          if (active) {
            setStatus('auth');
            setError('Сессия не найдена. Откройте DV Navigator через @DVNavigatorAppBot, войдите в аккаунт и снова выберите руководство.');
          }
          return;
        }

        const requestGuide = (token) => fetch('/api/premium/library', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: controller.signal,
        });

        let response = await requestGuide(session.access_token);
        if (response.status === 401) {
          const refreshed = await supabase.auth.refreshSession();
          const newToken = refreshed?.data?.session?.access_token;
          if (newToken) response = await requestGuide(newToken);
        }

        const payload = await response.json().catch(() => ({}));
        if (!active) return;
        if (response.status === 403) {
          setStatus('locked');
          setError(payload?.error || 'Для чтения этого руководства необходим активный Premium или Winner Plus.');
          return;
        }
        if (response.status === 401) {
          setStatus('auth');
          setError(payload?.error || 'Не удалось подтвердить сессию. Откройте Mini App заново через Telegram.');
          return;
        }
        if (!response.ok || !payload?.ok || !Array.isArray(payload.guides)) {
          throw new Error(payload?.error || 'Не удалось загрузить руководство. Попробуйте ещё раз.');
        }
        const matchedGuide = payload.guides.find((item) => item.id === guideId);
        if (!matchedGuide) {
          setStatus('not-found');
          return;
        }
        setGuide(matchedGuide);
        setGuides(payload.guides);
        setStatus('ready');
      } catch (loadError) {
        if (loadError?.name === 'AbortError') return;
        if (active) {
          setStatus('error');
          setError(loadError?.message || 'Не удалось загрузить руководство.');
        }
      }
    }

    loadGuide();
    return () => {
      active = false;
      controller.abort();
    };
  }, [guideId, retry]);

  useEffect(() => {
    if (status !== 'ready' || !guideId) return undefined;
    const chapterParam = new URLSearchParams(window.location.search).get('chapter');
    const requestedChapter = chapterParam === null ? -1 : Number(chapterParam);
    if (Number.isInteger(requestedChapter) && requestedChapter >= 0 && requestedChapter < sections.length) {
      setActiveSection(requestedChapter);
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        document.getElementById(`guide-chapter-${requestedChapter}`)?.scrollIntoView({ behavior: 'auto', block: 'start' });
      }));
    } else {
      const savedPosition = safeReadJson(`${POSITION_PREFIX}${guideId}`, null);
      if (savedPosition && Number.isFinite(savedPosition.scrollY) && savedPosition.scrollY > 0) {
        window.requestAnimationFrame(() => scrollReaderTo(savedPosition.scrollY, 'auto'));
        if (Number.isInteger(savedPosition.sectionIndex)) setActiveSection(savedPosition.sectionIndex);
      }
    }

    const scrollRoot = getReaderScrollRoot();
    const scrollEventTarget = isWindowScrollRoot(scrollRoot) ? window : scrollRoot;
    let timer = null;
    const savePosition = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const metrics = getReaderScrollMetrics(scrollRoot);
        const scrollableHeight = Math.max(1, metrics.scrollHeight - metrics.clientHeight);
        const currentProgress = Math.max(0, Math.min(100, Math.round((metrics.scrollTop / scrollableHeight) * 100)));
        setProgress(currentProgress);
        const chapterNodes = Array.from(document.querySelectorAll('[data-guide-section]'));
        const activeChapterLine = metrics.viewportTop + metrics.clientHeight * 0.42;
        let currentChapter = 0;
        chapterNodes.forEach((node, index) => {
          if (node.getBoundingClientRect().top < activeChapterLine) currentChapter = index;
        });
        setActiveSection(currentChapter);
        try {
          window.localStorage.setItem(POSITION_PREFIX + guideId, JSON.stringify({
            scrollY: metrics.scrollTop,
            sectionIndex: currentChapter,
            progress: currentProgress,
            updatedAt: new Date().toISOString(),
          }));
        } catch {
          // Progress indicator remains available for the current session.
        }
      }, 130);
    };

    savePosition();
    scrollEventTarget.addEventListener('scroll', savePosition, { passive: true });
    window.addEventListener('resize', savePosition);
    return () => {
      window.clearTimeout(timer);
      scrollEventTarget.removeEventListener('scroll', savePosition);
      window.removeEventListener('resize', savePosition);
    };
  }, [status, guideId]);

  const changeFontSize = useCallback((size) => {
    const next = [16, 18, 20].includes(size) ? size : 18;
    setFontSize(next);
    try {
      window.localStorage.setItem(FONT_KEY, String(next));
      window.localStorage.setItem('dv-navigator-reader-scale', String(Number((next / 18).toFixed(2))));
    } catch { /* Keep setting for this page. */ }
    setFontPopoverOpen(false);
  }, []);

  const toggleBookmark = useCallback(() => {
    const bookmarks = safeReadJson(BOOKMARKS_KEY, {});
    const next = { ...(bookmarks && typeof bookmarks === 'object' ? bookmarks : {}) };
    if (next[guideId]) {
      delete next[guideId];
      setIsBookmarked(false);
    } else {
      next[guideId] = {
        sectionIndex: activeSection,
        scrollY: getReaderScrollMetrics().scrollTop,
        title: guide?.title || '',
        savedAt: new Date().toISOString(),
      };
      setIsBookmarked(true);
    }
    try { window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next)); } catch { /* Bookmark remains active in this session. */ }
  }, [activeSection, guide?.title, guideId]);

  const markAsRead = useCallback(() => {
    const current = safeReadJson(READ_KEY, []);
    const next = Array.isArray(current) ? current.filter((id) => id !== guideId) : [];
    next.push(guideId);
    try { window.localStorage.setItem(READ_KEY, JSON.stringify(next)); } catch { /* Read state remains active in this session. */ }
    setIsRead(true);
  }, [guideId]);

  const navigateToSection = (index) => {
    const node = document.getElementById(`guide-chapter-${index}`);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveSection(index);
      setTocOpen(false);
    }
  };

  const restoreBookmark = () => {
    const bookmarks = safeReadJson(BOOKMARKS_KEY, {});
    const saved = bookmarks?.[guideId];
    if (!saved) return;
    if (Number.isInteger(saved.sectionIndex)) navigateToSection(saved.sectionIndex);
    else if (Number.isFinite(saved.scrollY)) scrollReaderTo(saved.scrollY, 'smooth');
  };

  if (status !== 'ready') {
    const title = status === 'loading' ? 'Открываем руководство' : status === 'locked' ? 'Доступ по подписке' : status === 'not-found' ? 'Руководство не найдено' : status === 'auth' ? 'Нужен вход через Telegram' : 'Не удалось открыть руководство';
    return <main className="guide-reader-page guide-reader-state">
      <div className="guide-reader-state-card">
        <a className="guide-reader-back" href="/?section=library">‹ Библиотека</a>
        <span className="guide-reader-state-icon">{status === 'loading' ? '…' : status === 'locked' ? '🔒' : '📖'}</span>
        <h1>{title}</h1>
        <p>{error || (status === 'loading' ? 'Проверяем подписку и загружаем материал.' : 'Проверьте доступ и попробуйте ещё раз.')}</p>
        {status === 'locked' && <a className="guide-reader-primary" href="/?section=premium">Посмотреть тарифы</a>}
        {status === 'error' && <button className="guide-reader-primary" type="button" onClick={() => setRetry((value) => value + 1)}>Повторить загрузку</button>}
        {status === 'auth' && <a className="guide-reader-primary" href="https://t.me/DVNavigatorAppBot">Открыть DV Navigator в Telegram</a>}
      </div>
    </main>;
  }

  const toc = sections.map((section, index) => ({ title: section.heading, index }));
  const activeChapterTitle = sections[activeSection]?.heading || guide.title;
  const formattedChapterTitle = activeChapterTitle;

  return <main id="top" className="guide-reader-page" style={{ '--guide-font-size': `${fontSize}px` }}>
    <header className="guide-reader-toolbar guide-reader-toolbar--compact">
      <a className="guide-reader-back" href="/?section=library"><span aria-hidden="true">‹</span><span>Библиотека</span></a>
      <div className="guide-reader-current-chapter" title={formattedChapterTitle}>{formattedChapterTitle}</div>
      <div className="guide-reader-toolbar-actions">
        <button type="button" className="guide-reader-icon-button" aria-label="Оглавление" aria-expanded={tocOpen} onClick={() => { setTocOpen(true); setFontPopoverOpen(false); }}>
          <Icon name="clipboard" size={19} />
        </button>
        <div className="guide-reader-font-anchor">
          <button type="button" className="guide-reader-icon-button guide-reader-aa-button" aria-label="Размер текста" aria-expanded={fontPopoverOpen} onClick={() => { setFontPopoverOpen((value) => !value); setTocOpen(false); }}>Аа</button>
          {fontPopoverOpen && (
            <div className="guide-reader-font-popover" role="group" aria-label="Размер текста">
              {[16, 18, 20].map((size) => (
                <button type="button" key={size} className={fontSize === size ? 'is-active' : ''} aria-pressed={fontSize === size} onClick={() => changeFontSize(size)}>{size}px</button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="guide-reading-progress-top" aria-label={`Прочитано ${progress}%`}><span style={{ width: `${progress}%` }}/></div>
    </header>

    <article className="guide-reader-article">
      <div className="guide-reader-kicker">DV NAVIGATOR LIBRARY · {guide.number} · {guide.category}</div>
      <h1>{guide.title}</h1>
      <p className="guide-reader-summary">{guide.summary}</p>
      <div className="guide-reader-meta"><span><Icon name="clock" size={14} /> {guide.readingMinutes || 8} мин. чтения</span><span>Проверено {guide.lastReviewed || '—'}</span><span>Руководство {Math.max(1, guideIndex + 1)} из {guides.length || 8}</span></div>
      {isBookmarked && <button type="button" className="guide-reader-bookmark-resume" onClick={restoreBookmark}>Вернуться к закладке <span>›</span></button>}

      <div className="guide-reader-chapters">
        {sections.map((section, index) => <section className="guide-reader-chapter" id={`guide-chapter-${index}`} data-guide-section key={`${guide.id}-chapter-${index}`}>
          <div className="guide-chapter-number">ГЛАВА {String(index + 1).padStart(2, '0')}</div>
          <h2>{section.heading}</h2>
          {section.paragraphs?.map((paragraph, paragraphIndex) => <p key={`${index}-p-${paragraphIndex}`}>{paragraph}</p>)}
          {section.bullets?.length > 0 && <ul>{section.bullets.map((bullet, bulletIndex) => <li key={`${index}-b-${bulletIndex}`}>{bullet}</li>)}</ul>}
          {section.note && <aside className={`guide-reader-callout ${section.note.tone === 'warning' ? 'warning' : 'info'}`}><strong>{section.note.title}</strong><p>{section.note.text}</p></aside>}
          {section.action && (
            <a
              className="guide-chapter-action"
              href={section.action.href}
              target={section.action.href.startsWith('http') ? '_blank' : undefined}
              rel={section.action.href.startsWith('http') ? 'noreferrer noopener' : undefined}
            >
              <span>{section.action.label}</span><span aria-hidden="true">›</span>
            </a>
          )}
        </section>)}
      </div>

      <section className="guide-reader-sources-panel">
        <span className="guide-reader-kicker">ПЕРВОИСТОЧНИКИ</span>
        <h2>Официальные материалы</h2>
        <p>Перед принятием решения сверяйте требования с актуальными инструкциями Госдепартамента и консульского поста.</p>
        {(guide.sources || []).map((source, index) => <a key={`source-${index}`} href={source.url} target="_blank" rel="noreferrer noopener">{source.label} <span>↗</span></a>)}
      </section>

      <aside className="guide-reader-disclaimer">Это информационный материал, а не юридическая консультация и не гарантия соответствия требованиям или выдачи визы. Требования могут отличаться по программному году, стране и консульскому посту. Перед расходами проверяйте официальные источники.</aside>

      <div className="guide-reader-finish">
        <span className="guide-reader-kicker">ВАШ ПРОГРЕСС</span>
        <h2>{isRead ? 'Руководство отмечено как прочитанное' : 'Закончили чтение?'}</h2>
        <p>Отметка сохраняется на этом устройстве. Закладка и последнее место чтения помогут вернуться позже.</p>
        <div className="guide-reader-finish-actions">
          <button className={"guide-bookmark-button" + (isBookmarked ? " is-saved" : "")} type="button" onClick={toggleBookmark} aria-pressed={isBookmarked}>{isBookmarked ? "Закладка сохранена" : "Сохранить место"}</button>
          <button className="guide-print-button" type="button" onClick={() => window.print()}>Сохранить PDF</button>
        </div>
        <button type="button" className={`guide-reader-primary ${isRead ? 'is-complete' : ''}`} onClick={markAsRead}>{isRead ? '✓ Прочитано' : 'Отметить как прочитанное'}</button>
      </div>

      <section className="guide-reader-next-guide-card" aria-label="Следующее руководство">
        {nextGuide ? (
          <>
            <span className="guide-reader-kicker">СЛЕДУЮЩЕЕ РУКОВОДСТВО</span>
            <a href={`/library/${nextGuide.id}`}>
              <span><strong>{nextGuide.title}</strong><small>{nextGuide.readingMinutes || 8} мин. чтения</small></span>
              <span aria-hidden="true">›</span>
            </a>
          </>
        ) : (
          <>
            <span className="guide-reader-kicker">ВЫ ПРОШЛИ ВСЕ РУКОВОДСТВА</span>
            <a href="/?section=library"><span><strong>Вернуться в библиотеку</strong><small>Выбрать другую тему</small></span><span aria-hidden="true">›</span></a>
          </>
        )}
        <button type="button" className="guide-reader-back-to-top" onClick={() => scrollReaderTo(0, 'smooth')}>Наверх ↑</button>
      </section>
    </article>

    {tocOpen && (
      <div className="guide-reader-sheet-scrim" role="presentation" onClick={() => setTocOpen(false)}>
        <section className="guide-reader-toc-sheet" role="dialog" aria-modal="true" aria-labelledby="guide-reader-toc-title" onClick={(event) => event.stopPropagation()}>
          <div className="guide-reader-sheet-grabber" />
          <div className="guide-reader-toc-sheet-heading">
            <div><span className="guide-reader-kicker">РУКОВОДСТВО</span><h2 id="guide-reader-toc-title">Оглавление</h2></div>
            <button type="button" aria-label="Закрыть оглавление" onClick={() => setTocOpen(false)}>×</button>
          </div>
          <nav className="guide-reader-toc" aria-label="Быстрый переход к главе">
            {toc.map((item) => <button type="button" key={item.index} className={activeSection === item.index ? 'active' : ''} onClick={() => navigateToSection(item.index)}><span>{String(item.index + 1).padStart(2, '0')}</span>{item.title}<Icon name="chevron-right" size={16}/></button>)}
          </nav>
        </section>
      </div>
    )}
  </main>;
}

export default GuideReaderPage;
