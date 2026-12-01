'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { supabase } from '../../../lib/supabase';

const POSITION_PREFIX = 'dv-navigator-library-position-';
const BOOKMARKS_KEY = 'dv-navigator-library-bookmarks';
const READ_KEY = 'dv-navigator-library-read';
const FONT_KEY = 'dv-navigator-library-font-size';
const CHECKLIST_PREFIX = 'dv-navigator-guide-checklist-';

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
  const [notice, setNotice] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [fontSize, setFontSize] = useState(18);
  const [checkedSteps, setCheckedSteps] = useState([]);
  const [progress, setProgress] = useState(0);
  const [activeSection, setActiveSection] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [isRead, setIsRead] = useState(false);
  const [retry, setRetry] = useState(0);

  const sections = useMemo(() => guide?.sections || [], [guide]);
  const guideIndex = useMemo(() => guides.findIndex((item) => item.id === guideId), [guides, guideId]);
  const previousGuide = guideIndex > 0 ? guides[guideIndex - 1] : null;
  const nextGuide = guideIndex >= 0 && guideIndex < guides.length - 1 ? guides[guideIndex + 1] : null;

  useEffect(() => {
    try {
      const storedSize = Number(window.localStorage.getItem(FONT_KEY));
      if (Number.isFinite(storedSize) && storedSize >= 16 && storedSize <= 24) {
        setFontSize(storedSize);
      } else {
        const oldScale = Number(window.localStorage.getItem('dv-navigator-reader-scale'));
        if (Number.isFinite(oldScale) && oldScale >= 0.9 && oldScale <= 1.25) {
          setFontSize(Math.max(16, Math.min(24, Math.round(18 * oldScale))));
        }
      }
      const savedSteps = safeReadJson(`${CHECKLIST_PREFIX}${guideId}`, []);
      setCheckedSteps(Array.isArray(savedSteps) ? savedSteps.filter((value) => Number.isInteger(value) && value >= 0) : []);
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
        setNotice(payload.currentNotice || null);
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

  const changeFontSize = useCallback((delta) => {
    setFontSize((current) => {
      const next = Math.min(24, Math.max(16, current + delta));
      try {
        window.localStorage.setItem(FONT_KEY, String(next));
        const sharedScale = Math.min(1.25, Math.max(0.9, Number((next / 18).toFixed(2))));
        window.localStorage.setItem('dv-navigator-reader-scale', String(sharedScale));
      } catch { /* Keep setting for this page. */ }
      return next;
    });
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

  const toggleChecklistStep = useCallback((stepIndex) => {
    setCheckedSteps((current) => {
      const next = current.includes(stepIndex) ? current.filter((value) => value !== stepIndex) : [...current, stepIndex];
      try { window.localStorage.setItem(`${CHECKLIST_PREFIX}${guideId}`, JSON.stringify(next)); }
      catch { /* The checklist remains usable for this session. */ }
      return next;
    });
  }, [guideId]);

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
        <a className="guide-reader-back" href="/?section=library">← Вернуться в библиотеку</a>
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

  return <main id="top" className="guide-reader-page" style={{ '--guide-font-size': `${fontSize}px` }}>
    <div className="guide-reading-progress-top"><span style={{ width: `${progress}%` }}/></div>
    <header className="guide-reader-toolbar guide-reader-toolbar--compact">
      <a className="guide-reader-back" href="/?section=library"><span aria-hidden="true">←</span><span>Библиотека</span></a>
      <div className="guide-reader-toolbar-actions">
        <div className="guide-font-controls" aria-label="Размер текста">
          <button type="button" onClick={() => changeFontSize(-1)} disabled={fontSize <= 16} aria-label="Уменьшить текст">A−</button>
          <span>{fontSize}px</span>
          <button type="button" onClick={() => changeFontSize(1)} disabled={fontSize >= 24} aria-label="Увеличить текст">A+</button>
        </div>
      </div>
    </header>

    <article className="guide-reader-article">
      <div className="guide-reader-kicker">DV NAVIGATOR LIBRARY · {guide.number} · {guide.category}</div>
      <h1>{guide.title}</h1>
      <p className="guide-reader-summary">{guide.summary}</p>
      <div className="guide-reader-meta"><span>◷ {guide.readingMinutes || 8} мин. чтения</span><span>Проверено {guide.lastReviewed || '—'}</span><span>Руководство {Math.max(1, guideIndex + 1)} из {guides.length || 4}</span></div>

      {notice && <details className="guide-reader-notice"><summary className="guide-reader-notice-toggle"><strong>{notice.title}</strong><span>Подробнее ⌄</span></summary><div className="guide-reader-notice-content"><p>{notice.text}</p><small>{notice.date} · <a href={notice.sourceUrl} target="_blank" rel="noreferrer">Официальное уведомление ↗</a></small></div></details>}

      <div className="guide-reader-actions-row">
        <button type="button" className="guide-toc-trigger" onClick={() => setTocOpen((value) => !value)} aria-expanded={tocOpen}>☷ Оглавление <span>{activeSection + 1}/{sections.length}</span></button>
        {isBookmarked && <button type="button" className="guide-continue-button" onClick={restoreBookmark}>Перейти к закладке ↓</button>}
      </div>
      {tocOpen && <nav className="guide-reader-toc" aria-label="Оглавление">
        <strong>Содержание руководства</strong>
        {toc.map((item) => <button type="button" key={item.index} className={activeSection === item.index ? 'active' : ''} onClick={() => navigateToSection(item.index)}><span>{String(item.index + 1).padStart(2, '0')}</span>{item.title}</button>)}
      </nav>}

      {Array.isArray(guide.steps) && guide.steps.length > 0 && <section className="guide-checklist guide-checklist--modern">
        <div className="guide-checklist-heading"><div><span className="guide-reader-kicker">ПЕРСОНАЛЬНАЯ ПОДГОТОВКА</span><h2>Мой чек-лист</h2></div><strong>{checkedSteps.length}/{guide.steps.length}</strong></div>
        <div className="guide-checklist-track"><span style={{ width: `${Math.min(100, (checkedSteps.length / guide.steps.length) * 100)}%` }}/></div>
        <p className="guide-checklist-help">Отмечайте выполненные пункты. Список сохраняется на этом устройстве отдельно для каждого руководства.</p>
        <div className="guide-checklist-items">
          {guide.steps.map((step, index) => <label className={checkedSteps.includes(index) ? 'guide-checklist-item is-done' : 'guide-checklist-item'} key={`check-${index}`}>
            <input type="checkbox" checked={checkedSteps.includes(index)} onChange={() => toggleChecklistStep(index)}/>
            <span>{step}</span>
          </label>)}
        </div>
        {checkedSteps.length === guide.steps.length && <p className="guide-checklist-complete">Все пункты этого чек-листа отмечены. Перед дальнейшими действиями сверьтесь с актуальными официальными инструкциями.</p>}
      </section>}

      <div className="guide-reader-chapters">
        {sections.map((section, index) => <section className="guide-reader-chapter" id={`guide-chapter-${index}`} data-guide-section key={`${guide.id}-chapter-${index}`}>
          <div className="guide-chapter-number">ГЛАВА {String(index + 1).padStart(2, '0')}</div>
          <h2>{section.heading}</h2>
          {section.paragraphs?.map((paragraph, paragraphIndex) => <p key={`${index}-p-${paragraphIndex}`}>{paragraph}</p>)}
          {section.bullets?.length > 0 && <ul>{section.bullets.map((bullet, bulletIndex) => <li key={`${index}-b-${bulletIndex}`}>{bullet}</li>)}</ul>}
          {section.note && <aside className={`guide-reader-callout ${section.note.tone === 'warning' ? 'warning' : 'info'}`}><strong>{section.note.title}</strong><p>{section.note.text}</p></aside>}
          <button className="guide-chapter-top" type="button" onClick={() => scrollReaderTo(0, 'smooth')}>↑ К началу руководства</button>
        </section>)}
      </div>

      <section className="guide-reader-sources-panel">
        <span className="guide-reader-kicker">ПЕРВОИСТОЧНИКИ</span>
        <h2>Официальные материалы</h2>
        <p>Перед принятием решения сверяйте требования с актуальными инструкциями Госдепартамента и консульского поста.</p>
        {(guide.sources || []).map((source, index) => <a key={`source-${index}`} href={source.url} target="_blank" rel="noreferrer">{source.label} <span>↗</span></a>)}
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

      <nav className="guide-reader-next-prev" aria-label="Навигация по руководствам">
        {previousGuide ? <a href={`/library/${previousGuide.id}`}><small>← Предыдущее</small><strong>{previousGuide.title}</strong></a> : <span/>}
        {nextGuide ? <a href={`/library/${nextGuide.id}`}><small>Следующее →</small><strong>{nextGuide.title}</strong></a> : <a href="/?section=library"><small>Завершить</small><strong>Вернуться в библиотеку</strong></a>}
      </nav>
    </article>

    <a className="guide-reader-floating-top" href="#top" onClick={(event) => { event.preventDefault(); scrollReaderTo(0, 'smooth'); }} aria-label="Наверх">↑</a>
  </main>;
}

export default GuideReaderPage;
