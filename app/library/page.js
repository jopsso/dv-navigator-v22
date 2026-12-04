'use client';

import './library.css';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { findLibrarySearchResults } from '../../lib/library-search.mjs';
import { Icon } from '../components/AppUi';

const READ_KEY = 'dv-navigator-library-read';
const POSITION_PREFIX = 'dv-navigator-library-position-';
const STAGE_OPTIONS = [
  { id: 'all', label: 'Все' },
  { id: 'entry', label: 'Подача заявки' },
  { id: 'selected', label: 'После отбора' },
];

function isGuideUnlockedByEntitlements(guide, unlockedGuideIds) {
  const guideSlug = guide?.slug || guide?.id;
  return Boolean(guideSlug && Array.isArray(unlockedGuideIds) && unlockedGuideIds.includes(guideSlug));
}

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
  const { session, hasPremiumAccess, accessLoading, openMainPaywall, isTelegramMiniApp, unlockedGuideIds } = useGlobal();

  const [premiumLibraryGuides, setPremiumLibraryGuides] = useState([]);
  const [premiumLibraryNotice, setPremiumLibraryNotice] = useState(null);
  const [premiumLibraryLoading, setPremiumLibraryLoading] = useState(false);
  const [premiumLibraryError, setPremiumLibraryError] = useState('');
  const [libraryReadIds, setLibraryReadIds] = useState([]);
  const [libraryPositions, setLibraryPositions] = useState({});
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryStage, setLibraryStage] = useState('all');
  const [noticeOpen, setNoticeOpen] = useState(false);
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
      // Reading progress is optional; catalog stays usable if storage is unavailable.
    }
    setLibraryPositions(positions);
  }, []);

  useEffect(() => {
    if (accessLoading) return undefined;
    if ((!isTelegramMiniApp && !hasPremiumAccess) || !session?.access_token) {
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
        const response = await fetch(isTelegramMiniApp ? '/api/library/guides' : '/api/premium/library', {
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
  }, [session?.access_token, hasPremiumAccess, accessLoading, libraryRetry, isTelegramMiniApp]);

  const normalizedLibrarySearch = librarySearch.trim();
  const librarySearchResults = useMemo(
    () => findLibrarySearchResults(premiumLibraryGuides, normalizedLibrarySearch),
    [premiumLibraryGuides, normalizedLibrarySearch],
  );
  const stageGuides = useMemo(
    () => libraryStage === 'all'
      ? premiumLibraryGuides
      : premiumLibraryGuides.filter((guide) => (guide.stage || 'selected') === libraryStage),
    [premiumLibraryGuides, libraryStage],
  );
  const searchResults = useMemo(() => {
    if (!normalizedLibrarySearch) return [];
    const allowedIds = new Set(stageGuides.map((guide) => guide.id));
    return librarySearchResults.filter((result) => allowedIds.has(result.guideId));
  }, [librarySearchResults, normalizedLibrarySearch, stageGuides]);
  const entryGuides = useMemo(
    () => stageGuides.filter((guide) => (guide.stage || 'selected') === 'entry'),
    [stageGuides],
  );
  const selectedGuides = useMemo(
    () => stageGuides.filter((guide) => (guide.stage || 'selected') === 'selected'),
    [stageGuides],
  );

  const handleNav = (id) => {
    triggerHaptic();
    router.push(id ? '/' + id : '/');
  };

  function guideProgressLabel(guide) {
    if (libraryReadIds.includes(guide.id)) return 'Прочитано ✓';
    const readingProgress = libraryPositions[guide.id]?.progress;
    if (Number.isFinite(readingProgress) && readingProgress > 1) {
      return Math.round(readingProgress) + '% ›';
    }
    return (guide.readingMinutes || 8) + ' мин. ›';
  }

  function renderGuideCard(guide) {
    const isRead = libraryReadIds.includes(guide.id);
    const isLocked = !isGuideUnlockedByEntitlements(guide, unlockedGuideIds);
    const readingProgress = libraryPositions[guide.id]?.progress;
    const hasProgress = Number.isFinite(readingProgress) && readingProgress > 1 && !isRead;
    const target = '/library/' + encodeURIComponent(guide.id);

    return (
      <Link className="library-guide-row" key={guide.id} href={target}>
        <span className={'guide-icon-wrap guide-icon-wrap--' + (guide.accent || 'blue') + (isRead ? ' is-read' : '')}>
          <Icon name={guide.icon || 'book'} size={22} />
        </span>
        <span className="library-guide-copy">
          <strong className="t-title-sm">{guide.title}</strong>
          <span className="library-guide-summary t-sub">{guide.summary}</span>
        </span>
        <span className={'library-guide-status t-badge t-num ' + (isLocked ? ' is-locked' : isRead ? ' is-read' : hasProgress ? ' is-progress' : '')}>
          {isLocked ? <Icon name="lock" size={13} /> : guideProgressLabel(guide)}
        </span>
      </Link>
    );
  }

  function renderGuideGroup(title, guides, stageLabel) {
    if (!guides.length) return null;
    return (
      <section className="library-guide-section" aria-label={title}>
        <div className="library-guide-section-heading">
          <div>
            <h3 className="t-title-sm">{title}</h3>
            <span className="t-caption t-num">{guides.length} {guides.length === 1 ? 'руководство' : 'руководства'}</span>
          </div>
          {stageLabel && <span className="library-guide-stage-label t-overline">{stageLabel}</span>}
        </div>
        <div className="library-guide-group">
          {guides.map(renderGuideCard)}
        </div>
      </section>
    );
  }

  function renderSearchRows() {
    return searchResults.map((result) => {
      const matchedGuide = premiumLibraryGuides.find((guide) => guide.id === result.guideId);
      if (!matchedGuide) return null;
      const isRead = libraryReadIds.includes(result.guideId);
      const isLocked = !isGuideUnlockedByEntitlements(matchedGuide, unlockedGuideIds);
      const target = result.chapterIndex >= 0
        ? '/library/' + encodeURIComponent(result.guideId) + '?chapter=' + result.chapterIndex
        : '/library/' + encodeURIComponent(result.guideId);

      return (
        <Link className="library-guide-row library-guide-search-row" key={result.key} href={target}>
          <span className={'guide-icon-wrap guide-icon-wrap--' + (matchedGuide.accent || 'blue') + (isRead ? ' is-read' : '')}>
            <Icon name={matchedGuide.icon || 'book-open'} size={22} />
          </span>
          <span className="library-guide-copy">
            <span className="library-guide-meta t-caption">{matchedGuide.category || 'Руководство'} · {result.chapterTitle}</span>
            <strong className="t-title-sm">{result.guideTitle}</strong>
            <span className="library-guide-summary">{result.excerpt}</span>
          </span>
          <span className={'library-guide-status' + (isLocked ? ' is-locked' : isRead ? ' is-read' : '')}>
            {isLocked ? <Icon name="lock" size={13} /> : isRead ? 'Прочитано ✓' : (matchedGuide.readingMinutes || 8) + ' мин. ›'}
          </span>
        </Link>
      );
    });
  }

  return (
    <div className="native-library-page library-hub">
      <div className="wizard-header-native fade-slide-up">
        <h2 className="t-display">Библиотека</h2>
        <p className="t-sub">Проверенные руководства и правила DV</p>
      </div>

      <div className="wizard-step-container native-library-content fade-slide-up" style={{ animationDelay: '0.05s' }}>
        {accessLoading ? (
          <NativeSpinner text="Проверяем доступ к библиотеке..." />
        ) : (!hasPremiumAccess && !isTelegramMiniApp) ? (
          <div className="native-list-group native-library-locked-panel">
            <div className="bento-icon"><Icon name="lock" size={28} /></div>
            <h3 className="t-h2">Библиотека Premium</h3>
            <p>Полная база знаний по подаче заявки, документам и этапам получения DV-визы. Доступно по подписке Premium или Winner Plus.</p>
            <button type="button" className="btn-primary t-title-lg" onClick={() => {
              if (!openMainPaywall({ trigger: 'library_lock' })) handleNav('premium');
            }}>
              Посмотреть тарифы
            </button>
          </div>
        ) : (
          <>
            {premiumLibraryNotice && (
              <button
                type="button"
                className="library-notice-banner"
                onClick={() => setNoticeOpen(true)}
                aria-haspopup="dialog"
              >
                <span className="library-notice-banner-icon"><Icon name="info" size={18} /></span>
                <span>{premiumLibraryNotice.title || 'Важное обновление по выдаче DV-виз'}</span>
                <span className="library-notice-banner-chevron">›</span>
              </button>
            )}

            <section className="native-info-box dv-cycle-faq" aria-labelledby="dv-cycle-faq-title">
              <Icon name="info" size={22} />
              <div>
                <strong id="dv-cycle-faq-title" className="t-title-sm">Почему сейчас DV-2027, а не DV-2028?</strong>
                <p className="t-callout">DV Navigator сейчас сосредоточен на DV-2027: Госдепартамент объявил, что отдельно сообщит дату начала регистрации этого цикла, но пока не опубликовал окно подачи. Судебное разбирательство продолжается; слушание 11 декабря — не дата регистрации. Нельзя гарантировать, что DV-2027 откроется следующим, или называть даты без официального объявления.</p>
                <a href="https://travel.state.gov/en/newsroom/visas/2025/changes-to-2027-dv-program-entry-period.html" target="_blank" rel="noreferrer noopener">Уведомление <span className="library-external-link-tail">Госдепартамента&nbsp;↗</span></a>
              </div>
            </section>

            <div className="native-search-bar native-library-search library-search-field">
              <Icon name="search" size={20} />
              <input
                type="search"
                aria-label="Поиск по библиотеке"
                value={librarySearch}
                onChange={(event) => setLibrarySearch(event.target.value)}
                placeholder="Поиск по правилам и гайдам..."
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

            <div className="library-stage-filter" role="group" aria-label="Этап DV">
              {STAGE_OPTIONS.map((option) => (
                <button
                  type="button"
                  key={option.id}
                  className={libraryStage === option.id ? 'is-active' : ''}
                  aria-pressed={libraryStage === option.id}
                  onClick={() => setLibraryStage(option.id)}
                >
                  {option.label}
                </button>
              ))}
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
                searchResults.length > 0 ? (
                  <div className="library-search-results">
                    <div className="library-guide-section-heading">
                      <div><h3 className="t-title-sm">Результаты поиска</h3><span className="t-caption t-num">{searchResults.length} совпадений</span></div>
                    </div>
                    <div className="library-guide-group">{renderSearchRows()}</div>
                  </div>
                ) : (
                  <div className="native-guide-empty" role="status">
                    <Icon name="search" size={30} />
                    <strong className="t-title-sm">Ничего не найдено</strong>
                    <p>Попробуйте другое слово или формулировку. Поиск учитывает тематические синонимы.</p>
                  </div>
                )
              ) : (
                <div className="library-guide-groups">
                  {renderGuideGroup('До подачи заявки', entryGuides, 'ПОДГОТОВКА')}
                  {renderGuideGroup('После отбора (DS-260 и виза)', selectedGuides, 'ПОСЛЕ ОТБОРА')}
                </div>
              )
            )}

            {!premiumLibraryLoading && !premiumLibraryError && premiumLibraryGuides.length === 0 && (
              <div className="native-guide-empty" role="status">
                <Icon name="book-open" size={30} />
                <strong className="t-title-sm">Материалы пока недоступны</strong>
                <p>Попробуйте обновить раздел немного позже.</p>
              </div>
            )}
          </>
        )}
      </div>

      {noticeOpen && premiumLibraryNotice && (
        <div className="library-notice-scrim" role="presentation" onClick={() => setNoticeOpen(false)}>
          <section className="library-notice-sheet" role="dialog" aria-modal="true" aria-labelledby="library-notice-title" onClick={(event) => event.stopPropagation()}>
            <div className="library-notice-grabber" />
            <div className="library-notice-sheet-heading">
              <span className="library-notice-sheet-icon"><Icon name="info" size={21} /></span>
              <button type="button" aria-label="Закрыть" onClick={() => setNoticeOpen(false)}>×</button>
            </div>
            <h3 id="library-notice-title" className="t-h1">{premiumLibraryNotice.title || 'Важное обновление по выдаче DV-виз'}</h3>
            <p className="t-callout">{premiumLibraryNotice.text}</p>
            <span className="library-notice-sheet-date t-caption t-num">{premiumLibraryNotice.date}</span>
            {premiumLibraryNotice.sourceUrl && (
              <a href={premiumLibraryNotice.sourceUrl} target="_blank" rel="noreferrer noopener">
                {premiumLibraryNotice.sourceLabel || 'Официальное уведомление Госдепартамента'} ↗
              </a>
            )}
            <button type="button" className="library-notice-sheet-close t-title-lg" onClick={() => setNoticeOpen(false)}>Понятно</button>
          </section>
        </div>
      )}
    </div>
  );
}
