'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { findLibrarySearchResults } from '../../lib/library-search.mjs';
import { Icon } from '../components/AppUi';

const READ_KEY = 'dv-navigator-library-read';
const POSITION_PREFIX = 'dv-navigator-library-position-';

function readLocalJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function NativeSpinner({ text }) {
  return (
    <div className="loading-view fade-scale-in">
      <div className="native-spinner" />
      {text && <span>{text}</span>}
    </div>
  );
}

export default function LibraryPage() {
  const router = useRouter();
  const { session, hasPremiumAccess, accessLoading } = useGlobal();

  const [premiumLibraryGuides, setPremiumLibraryGuides] = useState([]);
  const [premiumLibraryNotice, setPremiumLibraryNotice] = useState(null);
  const [premiumLibraryLoading, setPremiumLibraryLoading] = useState(false);
  const [premiumLibraryError, setPremiumLibraryError] = useState('');
  const [libraryReadIds, setLibraryReadIds] = useState([]);
  const [libraryPositions, setLibraryPositions] = useState({});
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryRetry, setLibraryRetry] = useState(0);

  useEffect(() => {
    const readIds = readLocalJson(READ_KEY, []);
    setLibraryReadIds(Array.isArray(readIds) ? readIds.filter((value) => typeof value === 'string') : []);

    const positions = {};
    try {
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (!key || !key.startsWith(POSITION_PREFIX)) continue;
        const guideId = key.slice(POSITION_PREFIX.length);
        const saved = readLocalJson(key, null);
        if (guideId && saved && typeof saved === 'object') positions[guideId] = saved;
      }
    } catch {
      // Reading progress is a convenience; the guide list remains available.
    }
    setLibraryPositions(positions);
  }, []);

  useEffect(() => {
    if (accessLoading) return undefined;
    if (!hasPremiumAccess || !session?.access_token) {
      setPremiumLibraryGuides([]);
      setPremiumLibraryNotice(null);
      setPremiumLibraryError('');
      setPremiumLibraryLoading(false);
      return undefined;
    }

    let active = true;
    const controller = new AbortController();

    async function loadPremiumLibrary() {
      setPremiumLibraryLoading(true);
      setPremiumLibraryError('');
      try {
        const response = await fetch('/api/premium/library', {
          headers: { Authorization: 'Bearer ' + session.access_token },
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.ok || !Array.isArray(payload.guides)) {
          throw new Error(payload?.error || 'Ошибка доступа к библиотеке.');
        }
        if (active) {
          setPremiumLibraryGuides(payload.guides);
          setPremiumLibraryNotice(payload.currentNotice || null);
        }
      } catch (error) {
        if (active && error?.name !== 'AbortError') {
          setPremiumLibraryGuides([]);
          setPremiumLibraryNotice(null);
          setPremiumLibraryError(error?.message || 'Не удалось загрузить материалы.');
        }
      } finally {
        if (active) setPremiumLibraryLoading(false);
      }
    }

    loadPremiumLibrary();
    return () => {
      active = false;
      controller.abort();
    };
  }, [session?.access_token, hasPremiumAccess, accessLoading, libraryRetry]);

  const normalizedLibrarySearch = librarySearch.trim();
  const librarySearchResults = useMemo(
    () => findLibrarySearchResults(premiumLibraryGuides, normalizedLibrarySearch),
    [premiumLibraryGuides, normalizedLibrarySearch],
  );

  const handleNav = (id) => {
    triggerHaptic();
    router.push(id ? '/' + id : '/');
  };

  function renderSearchResults() {
    return librarySearchResults.map((result) => {
      const matchedGuide = premiumLibraryGuides.find((guide) => guide.id === result.guideId);
      const isRead = libraryReadIds.includes(result.guideId);
      const target = result.chapterIndex >= 0
        ? '/library/' + encodeURIComponent(result.guideId) + '?chapter=' + result.chapterIndex
        : '/library/' + encodeURIComponent(result.guideId);

      return (
        <Link className="native-guide-card" key={result.key} href={target}>
          <span className={'guide-icon-wrap' + (isRead ? ' is-read' : '')}>
            <Icon name={isRead ? 'check' : 'book'} size={24} />
          </span>
          <span className="guide-content-wrap">
            <span className="guide-meta-native">
              {matchedGuide?.category || 'Руководство'} • {matchedGuide?.readingMinutes || 8} мин. · {result.chapterTitle}
            </span>
            <strong className="native-guide-title">{result.guideTitle}</strong>
            <span className="native-guide-summary">{result.excerpt}</span>
          </span>
          <Icon name="arrow" size={17} className="native-guide-chevron" />
        </Link>
      );
    });
  }

  function renderGuides() {
    return premiumLibraryGuides.map((guide) => {
      const isRead = libraryReadIds.includes(guide.id);
      const readingProgress = libraryPositions[guide.id]?.progress;
      const target = '/library/' + encodeURIComponent(guide.id);

      return (
        <Link className="native-guide-card" key={guide.id} href={target}>
          <span className={'guide-icon-wrap' + (isRead ? ' is-read' : '')}>
            <Icon name={isRead ? 'check' : 'book'} size={24} />
          </span>
          <span className="guide-content-wrap">
            <span className="guide-meta-native">
              {guide.category || 'Руководство'} • {guide.readingMinutes || 8} мин.
              {Number.isFinite(readingProgress) && readingProgress > 0 ? ' · Продолжить ' + Math.round(readingProgress) + '%' : ''}
            </span>
            <strong className="native-guide-title">{guide.title}</strong>
            <span className="native-guide-summary">{guide.summary}</span>
          </span>
          <Icon name="arrow" size={17} className="native-guide-chevron" />
        </Link>
      );
    });
  }

  return (
    <div className="native-library-page">
      <div className="wizard-header-native fade-slide-up">
        <h2>Библиотека</h2>
        <p>Официальные инструкции и руководства</p>
      </div>

      <div className="wizard-step-container native-library-content fade-slide-up" style={{ animationDelay: '0.05s' }}>
        {accessLoading ? (
          <NativeSpinner text="Проверяем доступ к библиотеке..." />
        ) : !hasPremiumAccess ? (
          <div className="native-list-group native-library-locked-panel">
            <div className="bento-icon"><Icon name="lock" size={28} /></div>
            <h3>Библиотека Premium</h3>
            <p>Полная база знаний, разбор документов и этапов после отбора. Доступно по подписке Premium или Winner Plus.</p>
            <button type="button" className="btn-primary" onClick={() => handleNav('premium')}>
              Посмотреть тарифы
            </button>
          </div>
        ) : (
          <>
            {premiumLibraryNotice && (
              <details className="native-library-notice details-box fade-slide-up">
                <summary className="native-library-notice-summary">
                  <Icon name="info" size={22} />
                  <span className="native-library-notice-title">{premiumLibraryNotice.title || 'Важное обновление'}</span>
                  <Icon name="arrow" size={16} className="native-library-notice-chevron" />
                </summary>
                <div className="native-library-notice-body">
                  <p>{premiumLibraryNotice.text}</p>
                  {premiumLibraryNotice.sourceUrl && (
                    <a href={premiumLibraryNotice.sourceUrl} target="_blank" rel="noreferrer">
                      {premiumLibraryNotice.sourceLabel || 'Официальный источник'} ↗
                    </a>
                  )}
                </div>
              </details>
            )}

            <div className="native-search-bar native-library-search">
              <Icon name="search" size={20} />
              <input
                type="search"
                aria-label="Поиск по библиотеке"
                value={librarySearch}
                onChange={(event) => setLibrarySearch(event.target.value)}
                placeholder="Поиск по библиотеке..."
              />
              {normalizedLibrarySearch && (
                <button
                  type="button"
                  className="native-search-clear"
                  aria-label="Очистить поиск"
                  onClick={() => setLibrarySearch('')}
                >
                  ×
                </button>
              )}
            </div>

            {premiumLibraryLoading && <NativeSpinner text="Загружаем материалы..." />}
            {premiumLibraryError && (
              <div className="native-info-box warning" role="alert">
                <Icon name="info" size={22} />
                <div>
                  <p>{premiumLibraryError}</p>
                  <button type="button" className="btn-secondary" onClick={() => setLibraryRetry((value) => value + 1)}>
                    Повторить
                  </button>
                </div>
              </div>
            )}

            {!premiumLibraryLoading && !premiumLibraryError && premiumLibraryGuides.length > 0 && (
              normalizedLibrarySearch ? (
                librarySearchResults.length > 0 ? (
                  <div className="native-guide-list">{renderSearchResults()}</div>
                ) : (
                  <div className="native-guide-empty" role="status">
                    <Icon name="search" size={30} />
                    <strong>Ничего не найдено</strong>
                    <p>Попробуйте другое слово или формулировку. Поиск учитывает тематические синонимы.</p>
                  </div>
                )
              ) : (
                <div className="native-guide-list">{renderGuides()}</div>
              )
            )}

            {!premiumLibraryLoading && !premiumLibraryError && premiumLibraryGuides.length === 0 && (
              <div className="native-guide-empty" role="status">
                <Icon name="book" size={30} />
                <strong>Материалы пока недоступны</strong>
                <p>Попробуйте обновить раздел немного позже.</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

