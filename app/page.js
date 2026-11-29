'use client';

import { useEffect, useMemo, useState } from 'react';
import PersonalJourneyCard from './components/PersonalJourneyCard';
import { useChecklistProgress } from './hooks/use-checklist-progress';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { signInWithTelegram } from '../lib/telegram-auth';
import { COUNTRIES } from '../lib/countries.mjs';
import { evaluateDvEligibility } from '../lib/eligibility.mjs';
import { analyzePhotoPixels, buildPhotoAnalysisInsights, buildPhotoExportAudit, evaluatePhotoMetadata, evaluatePhotoVisual, getPhotoCropPlan, PHOTO_MAX_BYTES } from '../lib/photo-checker.mjs';
import { analyzePhotoSegmentation, detectPhotoFace } from '../lib/photo-vision.mjs';
import PhotoLiveGuide from './PhotoLiveGuide';
import DocumentReadinessChecker from './components/DocumentReadinessChecker';
import DvAssistantPanel from './components/DvAssistantPanel';
import { getWinnerProgress } from '../lib/winner-progress.mjs';
import { deriveDvAccess } from '../lib/access-control.mjs';
import { buildPreparationJourney, buildWinnerJourney } from '../lib/dv-journey.mjs';
import { SECTION_LABELS } from '../lib/section-navigation.mjs';
import { AccessGate, Icon, SectionHeader } from './components/AppUi';
import { useSectionNavigation } from './hooks/use-section-navigation';
import { findLibrarySearchResults } from '../lib/library-search.mjs';

const navItems = [
  { id: 'home', label: 'Главная', short: 'Главная', icon: 'home' },
  { id: 'tools', label: 'Инструменты', short: 'Инструменты', icon: 'check' },
  { id: 'preparation', label: 'Мой план', short: 'Мой план', icon: 'clipboard' },
  { id: 'library', label: 'Библиотека', short: 'Библиотека', icon: 'book' },
  { id: 'profile', label: 'Профиль', short: 'Профиль', icon: 'user' },
];

const NEWS_BODY_HEADINGS = new Set([
  'Что произошло', 'Что действует сейчас', 'Что означает решение', 'Важное разграничение',
  'Что это означает для заявителя', 'Что делать заявителю', 'Требование к паспорту',
  'Регистрационный сбор', 'Что подготовить заранее', 'Официальные источники', 'Редакционная отметка',
]);

function renderNewsText(value) {
  const parts = String(value || '').split(/(https:\/\/[^\s]+)/g);
  return parts.map((part, index) => {
    if (!part.startsWith('https://')) return part;
    const cleanUrl = part.replace(/[),.;]+$/, '');
    const trailing = part.slice(cleanUrl.length);
    let label = 'Официальный документ';
    try { label = new URL(cleanUrl).hostname; } catch {}
    return <span key={index}><a className="news-source-inline-link" href={cleanUrl} target="_blank" rel="noreferrer">{label} ↗</a>{trailing}</span>;
  });
}

function renderNewsBody(body) {
  const slash = String.fromCharCode(92);
  const normalized = String(body || '').replaceAll(slash + 'r' + slash + 'n', '\n').replaceAll(slash + 'n', '\n').replaceAll(slash + 'r', '\n').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return null;

  const blocks = normalized.split(/\n[\t ]*\n+/).map(block => block.trim()).filter(Boolean);
  return (
    <div className="news-body">
      {blocks.map((block, index) => {
        const lines = block.split('\n');
        const heading = lines[0]?.trim();
        if (NEWS_BODY_HEADINGS.has(heading) && lines.length > 1) {
          return (
            <section className="news-body-section" key={index}>
              <h3>{heading}</h3>
              <p>{renderNewsText(lines.slice(1).join('\n'))}</p>
            </section>
          );
        }
        return <p className="news-body-paragraph" key={index}>{renderNewsText(block)}</p>;
      })}
    </div>
  );
}

const EMPTY_ELIGIBILITY_FORM = {
  cycle: 'DV-2027', birthCountry: '', marriedAtEntry: 'no', spouseCountry: '', spouseWillEnterTogether: 'unknown',
  motherCountry: '', fatherCountry: '', parentBornOrResidentInBirthCountry: 'unknown', education: '',
  workTwoYearsLastFive: 'unknown', workJobZone45: 'unknown', workSvp7Plus: 'unknown', occupation: '',
};

const PHOTO_SELF_CHECKS = [
  { id: 'recent', title: 'Фотография сделана в течение последних 6 месяцев', detail: 'Она должна отражать вашу текущую внешность.' },
  { id: 'background', title: 'Фон белый или почти белый', detail: 'Фон однотонный; на лице и фоне нет заметных теней.' },
  { id: 'front', title: 'Лицо полностью обращено к камере', detail: 'Снимок анфас, лицо расположено по центру.' },
  { id: 'expression', title: 'Нейтральное выражение, оба глаза открыты', detail: 'Не используйте профиль, гримасы или прищур.' },
  { id: 'head-size', title: 'Высота головы занимает 50–69% высоты кадра', detail: 'Измеряется от макушки до нижней точки подбородка.' },
  { id: 'eye-line', title: 'Уровень глаз находится в диапазоне 56–69%', detail: 'Ориентируйтесь на официальный шаблон композиции.' },
  { id: 'glasses', title: 'Нет очков, наушников и предметов, закрывающих лицо', detail: 'Слуховые аппараты обычно допускаются; для медицинского исключения по очкам действуют особые условия.' },
  { id: 'attire', title: 'Обычная повседневная одежда', detail: 'Религиозный головной убор допускается, если носится ежедневно и не закрывает лицо.' },
  { id: 'unaltered', title: 'Внешность не изменена цифровой обработкой', detail: 'Не используйте ретушь и AI-редактирование, меняющее внешность.' },
];

const OFFICIAL_DV_INSTRUCTIONS = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html';
const OFFICIAL_DV_QUALIFICATIONS = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-confirm-your-qualifications.html';
const ONET_SEARCH = 'https://www.onetonline.org/find/';

const tasks = [
  { id: 'eligibility', title: 'Проверить предварительное соответствие', detail: 'Страна допуска, образование и условия выбранного цикла', tag: 'Старт' },
  { id: 'passport', title: 'Сверить паспортные требования', detail: 'Проверить правила и исключения для нужного цикла DV', tag: 'Документы' },
  { id: 'documents', title: 'Собрать и сверить supporting documents', detail: 'Документы заявителя и семьи, условные справки, переводы и требования страны', tag: 'Документы' },
  { id: 'photo', title: 'Подготовить фотографию', detail: 'Формат, разрешение, фон и кадрирование', tag: 'Фото' },
  { id: 'family', title: 'Подготовить сведения о семье', detail: 'Супруг или супруга и дети, если применимо', tag: 'Данные' },
  { id: 'official', title: 'Сверить официальные инструкции', detail: 'Проверить актуальные условия перед отправкой заявки', tag: 'Финальный шаг' },
];

const winnerSteps = [
  { n: '01', icon: 'search', title: 'Проверьте результат', description: 'Используйте только Entrant Status Check на официальном сайте.' },
  { n: '02', icon: 'file', title: 'Изучите инструкции своего цикла', description: 'Проверьте сроки, номер дела и инструкции именно для своего программного года.' },
  { n: '03', icon: 'form', title: 'Подготовьте DS-260', description: 'Сверьте сведения с документами и сохраните подтверждение отправки формы.' },
  { n: '04', icon: 'folder', title: 'Соберите документы', description: 'Перечень зависит от страны, истории проживания и семейной ситуации.' },
  { n: '05', icon: 'calendar', title: 'Подготовьтесь к медосмотру и интервью', description: 'Следуйте инструкциям назначенного консульства и авторизованной клиники.' },
];

function productTitle(products, productKey) {
  return products.find(product => product.product_key === productKey)?.title || (productKey === 'winner_plus_30d' ? 'Winner Plus' : 'DV Navigator Premium');
}


function triggerNativeSelectionHaptic() {
  if (typeof window === 'undefined') return;
  try {
    window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
  } catch {}
}

function NativeSpinner({ label }) {
  return (
    <div className="loading-view fade-scale-in" role="status" aria-live="polite">
      <span className="native-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export default function HomePage() {
  const { section, navigateToSection } = useSectionNavigation();
  const preparationChecklist = useChecklistProgress();
  const checkedTasks = preparationChecklist.checkedIds;
  const setCheckedTasks = preparationChecklist.replace;
  const savingTaskIds = preparationChecklist.savingIds;
  const winnerChecklistState = useChecklistProgress();
  const winnerChecklist = winnerChecklistState.checkedIds;
  const setWinnerChecklist = winnerChecklistState.replace;
  const winnerSavingTaskIds = winnerChecklistState.savingIds;
  const [readerScale, setReaderScale] = useState(1);
  const [session, setSession] = useState(null);
  const [telegramUser, setTelegramUser] = useState(null);
  const [telegramAuthStatus, setTelegramAuthStatus] = useState('checking');
  const [displayName, setDisplayName] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [aiQuotaSnapshot, setAiQuotaSnapshot] = useState(null);
  const [journeyMessage, setJourneyMessage] = useState('');
  const [news, setNews] = useState([]);
  const [newsCycleFilter, setNewsCycleFilter] = useState('all');
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [eligibilityForm, setEligibilityForm] = useState({ ...EMPTY_ELIGIBILITY_FORM });
  const [eligibilityStep, setEligibilityStep] = useState(0);
  const [eligibilityResult, setEligibilityResult] = useState(null);
  const [eligibilityError, setEligibilityError] = useState('');
  const [eligibilitySaving, setEligibilitySaving] = useState(false);
  const [saveEligibilityToProfile, setSaveEligibilityToProfile] = useState(false);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [eligibilityHistoryMessage, setEligibilityHistoryMessage] = useState('');
  const [photoResult, setPhotoResult] = useState(null);
  const [photoMeta, setPhotoMeta] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [photoVisualReport, setPhotoVisualReport] = useState(null);
  const [photoVisionMessage, setPhotoVisionMessage] = useState('');
  const [photoExportUrl, setPhotoExportUrl] = useState('');
  const [photoExportBlob, setPhotoExportBlob] = useState(null);
  const [photoDownloadMessage, setPhotoDownloadMessage] = useState('');
  const [photoExportMeta, setPhotoExportMeta] = useState(null);
  const [photoExportMessage, setPhotoExportMessage] = useState('');
  const [photoSelfChecks, setPhotoSelfChecks] = useState([]);
  const [photoInspectionBusy, setPhotoInspectionBusy] = useState(false);
  const [photoBatchResults, setPhotoBatchResults] = useState([]);
  const [photoBatchBusy, setPhotoBatchBusy] = useState(false);
  const [photoBatchTotal, setPhotoBatchTotal] = useState(0);
  const [photoBatchMessage, setPhotoBatchMessage] = useState('');
  const [winnerTab, setWinnerTab] = useState('overview');
  const [winnerProfile, setWinnerProfile] = useState({
    cycle: 'DV-2027', case_stage: 'selected', interview_country: '', interview_city: '', interview_date: '', applicants_count: 1,
  });
  const [winnerLoading, setWinnerLoading] = useState(false);
  const [winnerSaving, setWinnerSaving] = useState(false);
  const [winnerMessage, setWinnerMessage] = useState('');
  const [winnerContent, setWinnerContent] = useState(null);
  const [winnerContentLoading, setWinnerContentLoading] = useState(false);
  const [winnerContentError, setWinnerContentError] = useState('');
  const [winnerContentRetry, setWinnerContentRetry] = useState(0);
  const [premiumProducts, setPremiumProducts] = useState([]);
  const [premiumEntitlements, setPremiumEntitlements] = useState([]);
  const [premiumOrders, setPremiumOrders] = useState([]);
  const [premiumLoading, setPremiumLoading] = useState(false);
  const [premiumBusyKey, setPremiumBusyKey] = useState('');
  const [premiumMessage, setPremiumMessage] = useState('');
  const [premiumTermsAccepted, setPremiumTermsAccepted] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminAccessChecked, setAdminAccessChecked] = useState(false);
  const [accessClock, setAccessClock] = useState(Date.now());
  const [premiumLibraryGuides, setPremiumLibraryGuides] = useState([]);
  const [premiumLibraryNotice, setPremiumLibraryNotice] = useState(null);
  const [premiumLibraryLoading, setPremiumLibraryLoading] = useState(false);
  const [premiumLibraryError, setPremiumLibraryError] = useState('');
  const [libraryReadIds, setLibraryReadIds] = useState([]);
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryPositions, setLibraryPositions] = useState({});
  const paymentsUiEnabled = process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true';
  const derivedAccess = deriveDvAccess(premiumEntitlements, isAdmin, accessClock);
  const hasWinnerPlusAccess = derivedAccess.winnerPlus;
  const hasPremiumAccess = derivedAccess.premium;
  const accessLoading = Boolean(session?.user?.id) && (!adminAccessChecked || premiumLoading);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const telegramApp = window.Telegram?.WebApp;
    const hadHtmlLock = html.classList.contains('tma-scroll-locked');
    const hadBodyLock = body.classList.contains('tma-scroll-locked');
    const previousViewportHeight = html.style.getPropertyValue('--dv-app-viewport-height');
    const shell = document.querySelector('.native-app-shell');
    const initialViewportHeight = Math.max(Number(window.innerHeight) || 0, Number(telegramApp?.viewportHeight) || 0);
    let keyboardFocusActive = false;

    html.classList.add('tma-scroll-locked');
    body.classList.add('tma-scroll-locked');

    try {
      telegramApp?.ready?.();
      telegramApp?.expand?.();
    } catch {}

    const syncViewportHeight = () => {
      const visualHeight = Number(window.visualViewport?.height);
      const telegramHeight = Number(telegramApp?.viewportHeight);
      const fallbackHeight = Number(window.innerHeight);
      const height = Number.isFinite(visualHeight) && visualHeight > 0
        ? visualHeight
        : Number.isFinite(telegramHeight) && telegramHeight > 0
          ? telegramHeight
          : fallbackHeight;

      if (Number.isFinite(height) && height > 0) {
        html.style.setProperty('--dv-app-viewport-height', Math.round(height) + 'px');
      }

      const activeElement = document.activeElement;
      const textEntryFocused = activeElement instanceof HTMLElement && (
        activeElement.matches('textarea,[contenteditable="true"]') ||
        activeElement.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="range"]):not([type="hidden"])')
      );
      const viewportReduced = Number.isFinite(visualHeight) && visualHeight > 0
        && initialViewportHeight - visualHeight >= 120;

      if (textEntryFocused) keyboardFocusActive = true;
      if (!viewportReduced) keyboardFocusActive = false;
      if (keyboardFocusActive && viewportReduced) shell?.setAttribute('data-keyboard-open', 'true');
      else shell?.removeAttribute('data-keyboard-open');
    };

    syncViewportHeight();
    window.addEventListener('resize', syncViewportHeight, { passive: true });
    window.visualViewport?.addEventListener('resize', syncViewportHeight, { passive: true });
    document.addEventListener('focusin', syncViewportHeight, true);
    document.addEventListener('focusout', syncViewportHeight, true);
    try { telegramApp?.onEvent?.('viewportChanged', syncViewportHeight); } catch {}

    return () => {
      window.removeEventListener('resize', syncViewportHeight);
      window.visualViewport?.removeEventListener('resize', syncViewportHeight);
      document.removeEventListener('focusin', syncViewportHeight, true);
      document.removeEventListener('focusout', syncViewportHeight, true);
      shell?.removeAttribute('data-keyboard-open');
      try { telegramApp?.offEvent?.('viewportChanged', syncViewportHeight); } catch {}
      if (!hadHtmlLock) html.classList.remove('tma-scroll-locked');
      if (!hadBodyLock) body.classList.remove('tma-scroll-locked');
      if (previousViewportHeight) html.style.setProperty('--dv-app-viewport-height', previousViewportHeight);
      else html.style.removeProperty('--dv-app-viewport-height');
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setAccessClock(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem('dv-navigator-reader-scale'));
      if (Number.isFinite(stored) && stored >= 0.9 && stored <= 1.25) setReaderScale(stored);
      const read = JSON.parse(window.localStorage.getItem('dv-navigator-library-read') || '[]');
      if (Array.isArray(read)) setLibraryReadIds(read.filter(value => typeof value === 'string'));
      const positions = {};
      const prefix = 'dv-navigator-library-position-';
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (!key || !key.startsWith(prefix)) continue;
        try {
          const saved = JSON.parse(window.localStorage.getItem(key) || 'null');
          if (saved && Number.isFinite(saved.progress)) positions[key.slice(prefix.length)] = saved;
        } catch { }
      }
      setLibraryPositions(positions);
    } catch { }
  }, []);

  function adjustReaderScale(delta) {
    triggerNativeSelectionHaptic();
    const next = Math.min(1.25, Math.max(0.9, Number((readerScale + delta).toFixed(2))));
    setReaderScale(next);
    try { window.localStorage.setItem('dv-navigator-reader-scale', String(next)); } catch { }
  }

  useEffect(() => {
    if (!supabase || !session?.user?.id) { setIsAdmin(false); setAdminAccessChecked(true); return undefined; }
    let active = true; setAdminAccessChecked(false);
    supabase.rpc('is_dv_admin').then(({ data, error }) => {
      if (!active) return; setIsAdmin(!error && Boolean(data)); setAdminAccessChecked(true);
    }).catch(() => {
      if (!active) return; setIsAdmin(false); setAdminAccessChecked(true);
    });
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => { if (!photoPreviewUrl) return undefined; return () => URL.revokeObjectURL(photoPreviewUrl); }, [photoPreviewUrl]);
  useEffect(() => { if (!photoExportUrl) return undefined; return () => URL.revokeObjectURL(photoExportUrl); }, [photoExportUrl]);

  useEffect(() => {
    if (!supabase) { setTelegramAuthStatus('error'); setAuthMessage('Не настроено подключение к Supabase.'); return undefined; }
    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => { if (active) setSession(nextSession || null); });

    async function bootTelegramAuth() {
      const telegramApp = window.Telegram?.WebApp;
      const initData = telegramApp?.initData || '';

      if (!initData) {
        setTelegramAuthStatus('not_telegram'); setAuthMessage('Для входа откройте DV Navigator через кнопку меню в @DVNavigatorAppBot.');
        const { data } = await supabase.auth.getSession();
        if (active && data?.session && data.session.user?.user_metadata?.auth_provider !== 'telegram') await supabase.auth.signOut();
        return;
      }
      setTelegramAuthStatus('authenticating'); setAuthMessage('Проверяем подлинность аккаунта Telegram…');
      const result = await signInWithTelegram(supabase);
      if (!active) return;
      if (!result.ok) { setTelegramAuthStatus('error'); setAuthMessage(result.error || 'Не удалось войти через Telegram.'); return; }
      setTelegramUser(result.telegram); setSession(result.session); setTelegramAuthStatus('authenticated'); setAuthMessage('Вы вошли через Telegram.');
    }
    supabase.auth.getSession().then(({ data }) => { if (active && data?.session?.user?.user_metadata?.auth_provider === 'telegram') setSession(data.session); });
    bootTelegramAuth();
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  async function loginWithTelegram() {
    triggerNativeSelectionHaptic();
    if (!supabase) return setAuthMessage('Supabase не подключён.');
    setLoading(true); setTelegramAuthStatus('authenticating');
    const result = await signInWithTelegram(supabase);
    setLoading(false);
    if (!result.ok) { setTelegramAuthStatus(result.outsideTelegram ? 'not_telegram' : 'error'); setAuthMessage(result.error); return; }
    setTelegramUser(result.telegram); setSession(result.session); setTelegramAuthStatus('authenticated'); setAuthMessage('Вход через Telegram выполнен.');
  }

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;
    async function loadPublicData() {
      const [newsResult, programResult] = await Promise.all([
        supabase.from('news_articles').select('id,title,category,summary,body,cycle,source_name,source_url,published_at,last_verified_at').eq('status', 'published').order('published_at', { ascending: false }).limit(100),
        supabase.from('dv_programs').select('id,cycle,status,status_label,summary,official_url,last_verified_at').eq('is_published', true).order('cycle', { ascending: false }),
      ]);
      if (!active) return;
      if (!newsResult.error) setNews(newsResult.data || []);
      if (!programResult.error) setPrograms(programResult.data || []);
    }
    loadPublicData();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) { setCheckedTasks([]); return undefined; }
    let active = true;
    async function loadUserData() {
      const [profileResult, checklistResult] = await Promise.all([
        supabase.from('user_profiles').select('display_name').eq('id', session.user.id).maybeSingle(),
        supabase.from('user_checklist_items').select('task_key').eq('user_id', session.user.id).eq('cycle', 'current'),
      ]);
      if (!active) return;
      if (!profileResult.error && profileResult.data) setDisplayName(profileResult.data.display_name || '');
      if (!checklistResult.error) setCheckedTasks((checklistResult.data || []).map(item => item.task_key));
    }
    loadUserData();
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!supabase || !session?.user?.id) { setEligibilityHistory([]); return undefined; }
    let active = true;
    async function loadEligibilityHistory() {
      const { data, error } = await supabase.from('user_eligibility_checks').select('id,cycle,overall_status,result,created_at').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(5);
      if (!active) return;
      if (error) { setEligibilityHistoryMessage('История проверок пока недоступна.'); return; }
      setEligibilityHistoryMessage(''); setEligibilityHistory(data || []);
    }
    loadEligibilityHistory();
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!supabase || !session?.user?.id || !hasWinnerPlusAccess) {
      setWinnerProfile({ cycle: 'DV-2027', case_stage: 'selected', interview_country: '', interview_city: '', interview_date: '', applicants_count: 1 });
      setWinnerChecklist([]); setWinnerMessage(''); setWinnerLoading(false); return undefined;
    }
    let active = true;
    async function loadWinnerProfile() {
      setWinnerLoading(true);
      const { data, error } = await supabase.from('dv_winner_profiles').select('cycle,case_stage,interview_country,interview_city,interview_date,applicants_count').eq('user_id', session.user.id).maybeSingle();
      if (!active) return;
      if (error) setWinnerMessage('Установите миграцию WINNER_CENTER.sql');
      else if (data) {
        setWinnerProfile({ cycle: data.cycle || 'DV-2027', case_stage: data.case_stage || 'selected', interview_country: data.interview_country || '', interview_city: data.interview_city || '', interview_date: data.interview_date || '', applicants_count: data.applicants_count || 1 });
        setWinnerMessage('Ваш маршрут загружен.');
      } else setWinnerMessage('Настройте маршрут.');
      setWinnerLoading(false);
    }
    loadWinnerProfile();
    return () => { active = false; };
  }, [session?.user?.id, hasWinnerPlusAccess]);

  useEffect(() => {
    if (!supabase || !session?.user?.id || !hasWinnerPlusAccess) { setWinnerChecklist([]); return undefined; }
    let active = true;
    async function loadWinnerChecklist() {
      const { data, error } = await supabase.from('dv_winner_checklist_items').select('task_key').eq('user_id', session.user.id).eq('cycle', winnerProfile.cycle);
      if (!active) return;
      if (error) { setWinnerMessage('Не удалось загрузить чек-лист.'); return; }
      setWinnerChecklist((data || []).map(item => item.task_key));
    }
    loadWinnerChecklist();
    return () => { active = false; };
  }, [session?.user?.id, winnerProfile.cycle, hasWinnerPlusAccess]);

  async function refreshPremiumData(showErrors = false) {
    if (!supabase || !session?.user?.id) { setPremiumProducts([]); setPremiumEntitlements([]); setPremiumOrders([]); return; }
    setPremiumLoading(true);
    const nowIso = new Date().toISOString();
    const [productsResult, entitlementsResult, ordersResult] = await Promise.all([
      supabase.from('dv_products').select('product_key,title,description,tier,price_stars,duration_days,features,active,sort_order').eq('active', true).order('sort_order', { ascending: true }),
      supabase.from('dv_user_entitlements').select('tier,starts_at,expires_at').eq('user_id', session.user.id).gt('expires_at', nowIso),
      supabase.from('dv_payment_orders').select('id,product_key,amount_stars,status,created_at,paid_at').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(10),
    ]);
    if (!productsResult.error) setPremiumProducts(productsResult.data || []);
    if (!entitlementsResult.error) setPremiumEntitlements(entitlementsResult.data || []); else setPremiumEntitlements([]);
    if (!ordersResult.error) setPremiumOrders(ordersResult.data || []);
    if (showErrors && (productsResult.error || entitlementsResult.error || ordersResult.error)) setPremiumMessage('Проверьте миграцию PREMIUM_STARS.sql');
    setPremiumLoading(false);
  }

  useEffect(() => { if (!session?.user?.id) { setPremiumProducts([]); setPremiumEntitlements([]); setPremiumOrders([]); return undefined; } refreshPremiumData(true); return undefined; }, [session?.user?.id]);

  useEffect(() => {
    if (!hasWinnerPlusAccess || !session?.access_token) { setWinnerContent(null); setWinnerContentError(''); setWinnerContentLoading(false); return undefined; }
    let active = true;
    async function loadWinnerContent() {
      setWinnerContentLoading(true); setWinnerContentError('');
      try {
        const response = await fetch('/api/winner-center/content', { headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store' });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.ok || !payload?.groups || !payload?.sections || !payload?.stageOptions) throw new Error(payload?.error || 'Не удалось загрузить Winner Center.');
        if (active) setWinnerContent(payload);
      } catch (error) { if (active) { setWinnerContent(null); setWinnerContentError(error?.message); } } finally { if (active) setWinnerContentLoading(false); }
    }
    loadWinnerContent();
    return () => { active = false; };
  }, [session?.access_token, hasWinnerPlusAccess, winnerContentRetry]);

  useEffect(() => {
    if (!hasPremiumAccess || !session?.access_token) { setPremiumLibraryGuides([]); setPremiumLibraryNotice(null); setPremiumLibraryError(''); setPremiumLibraryLoading(false); return undefined; }
    let active = true;
    async function loadPremiumLibrary() {
      setPremiumLibraryLoading(true); setPremiumLibraryError('');
      try {
        const response = await fetch('/api/premium/library', { headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store' });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.ok || !Array.isArray(payload.guides)) throw new Error(payload?.error || 'Ошибка доступа к библиотеке.');
        if (active) { setPremiumLibraryGuides(payload.guides); setPremiumLibraryNotice(payload.currentNotice || null); }
      } catch (error) { if (active) { setPremiumLibraryGuides([]); setPremiumLibraryNotice(null); setPremiumLibraryError(error?.message); } } finally { if (active) setPremiumLibraryLoading(false); }
    }
    loadPremiumLibrary();
    return () => { active = false; };
  }, [session?.access_token, hasPremiumAccess]);

  const greeting = displayName.trim() || session?.user?.user_metadata?.name || telegramUser?.first_name || 'друг';
  const currentProgram = programs[0] || null;
  const newsCycles = useMemo(() => [...new Set(news.map(item => item.cycle).filter(Boolean))].sort().reverse(), [news]);
  const filteredNews = useMemo(() => newsCycleFilter === 'all' ? news : news.filter(item => item.cycle === newsCycleFilter), [news, newsCycleFilter]);
  const normalizedLibrarySearch = librarySearch.trim();
  const librarySearchResults = useMemo(() => findLibrarySearchResults(premiumLibraryGuides, normalizedLibrarySearch), [premiumLibraryGuides, normalizedLibrarySearch]);
  const winnerSections = winnerContent?.sections || [];
  const winnerTaskGroups = winnerContent?.groups || {};
  const winnerStageOptions = winnerContent?.stageOptions || [];
  const winnerAllTasks = Object.values(winnerTaskGroups).flatMap(group => group.items || []);
  const winnerProgress = getWinnerProgress(winnerChecklist, winnerAllTasks);
  const winnerCurrentGroup = winnerTaskGroups[winnerTab] || winnerTaskGroups.overview || { eyebrow: '', title: '', description: '', notice: '', sources: [], items: [] };
  const winnerGroupProgress = getWinnerProgress(winnerChecklist, winnerCurrentGroup.items);
  const preparationJourney = useMemo(() => buildPreparationJourney(tasks, checkedTasks, eligibilityHistory[0], eligibilityForm.cycle), [checkedTasks, eligibilityHistory, eligibilityForm.cycle]);
  const winnerJourney = useMemo(() => hasWinnerPlusAccess && winnerContent ? buildWinnerJourney({ stage: winnerProfile.case_stage, stageOptions: winnerStageOptions, groups: winnerTaskGroups, completedTaskIds: winnerChecklist }) : null, [hasWinnerPlusAccess, winnerContent, winnerProfile.case_stage, winnerStageOptions, winnerTaskGroups, winnerChecklist]);
  const personalJourney = winnerJourney || preparationJourney;

  function openJourney(journey) {
    if (!journey) return;
    if (journey.targetSection === 'winner') setWinnerTab(journey.targetTab || 'overview');
    navigateToSection(journey.targetSection);
  }
  function openPersonalJourney() { openJourney(personalJourney); }

  async function buyPremiumProduct(productKey) {
    triggerNativeSelectionHaptic();
    if (!session?.access_token) { setPremiumMessage('Войдите через Telegram.'); return; }
    if (!premiumTermsAccepted) { setPremiumMessage('Подтвердите условия доступа.'); return; }
    const telegramApp = window.Telegram?.WebApp;
    if (!telegramApp?.openInvoice) { setPremiumMessage('Оплата доступна только внутри Telegram Mini App.'); return; }
    setPremiumBusyKey(productKey); setPremiumMessage('Создаём счёт Telegram Stars…');
    try {
      const response = await fetch('/api/telegram/stars/invoice', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, cache: 'no-store', body: JSON.stringify({ productKey, termsAccepted: true }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok || !payload?.invoiceUrl) { setPremiumMessage(payload?.error || 'Не удалось создать счёт.'); setPremiumBusyKey(''); return; }
      setPremiumMessage('Завершите оплату в окне Telegram.');
      telegramApp.openInvoice(payload.invoiceUrl, (status) => {
        if (status === 'paid') {
          setPremiumMessage('Проверяем подтверждение и активируем доступ…');
          window.setTimeout(() => refreshPremiumData(true), 1200); window.setTimeout(() => refreshPremiumData(true), 4000);
        } else if (status === 'cancelled') setPremiumMessage('Оплата отменена.');
        else if (status === 'failed') setPremiumMessage('Telegram не завершил платёж.');
        else setPremiumMessage('Статус заказа можно проверить в истории.');
        setPremiumBusyKey('');
      });
    } catch { setPremiumMessage('Ошибка сети.'); setPremiumBusyKey(''); }
  }

  async function saveWinnerProfile(event) {
    triggerNativeSelectionHaptic();
    event.preventDefault();
    if (!hasWinnerPlusAccess) { setWinnerMessage('Нужен Winner Plus.'); navigateToSection('premium'); return; }
    if (!supabase || !session?.user?.id) return;
    if (!/^DV-\d{4}$/.test(winnerProfile.cycle.trim())) { setWinnerMessage('Укажите год в формате DV-2027.'); return; }
    const count = Number(winnerProfile.applicants_count);
    if (!Number.isInteger(count) || count < 1 || count > 20) { setWinnerMessage('Заявителей от 1 до 20.'); return; }
    setWinnerSaving(true);
    const payload = { user_id: session.user.id, cycle: winnerProfile.cycle.trim().toUpperCase(), case_stage: winnerProfile.case_stage, interview_country: winnerProfile.interview_country.trim(), interview_city: winnerProfile.interview_city.trim(), interview_date: winnerProfile.interview_date || null, applicants_count: count, updated_at: new Date().toISOString() };
    const { error } = await supabase.from('dv_winner_profiles').upsert(payload, { onConflict: 'user_id' });
    setWinnerSaving(false); setWinnerMessage(error ? `Ошибка: ${error.message}` : 'Сохранён в облаке.');
  }

  async function toggleWinnerTask(taskKey) {
    triggerNativeSelectionHaptic();
    if (!hasWinnerPlusAccess) { setWinnerMessage('Нужен Winner Plus.'); navigateToSection('premium'); return; }
    if (!supabase || !session?.user?.id) return;
    try {
      await winnerChecklistState.toggle(taskKey, async (isChecked) => {
        const query = supabase.from('dv_winner_checklist_items');
        const result = isChecked ? await query.upsert({ user_id: session.user.id, cycle: winnerProfile.cycle, task_key: taskKey, is_done: true, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'user_id,cycle,task_key' }) : await query.delete().eq('user_id', session.user.id).eq('cycle', winnerProfile.cycle).eq('task_key', taskKey);
        if (result.error) throw result.error;
      });
      setWinnerMessage('Прогресс сохранён.');
    } catch (error) { setWinnerMessage(`Ошибка: ${error?.message}`); }
  }

  async function saveProfile(event) {
    triggerNativeSelectionHaptic();
    event.preventDefault();
    if (!supabase || !session?.user?.id) return;
    setLoading(true);
    const { error } = await supabase.from('user_profiles').upsert({ id: session.user.id, display_name: displayName.trim(), updated_at: new Date().toISOString() });
    setLoading(false); setAuthMessage(error ? `Ошибка: ${error.message}` : 'Имя сохранено.');
  }

  async function toggleTask(taskId) {
    triggerNativeSelectionHaptic();
    const persist = supabase && session?.user?.id ? async (isChecked) => {
      const query = supabase.from('user_checklist_items');
      const result = isChecked ? await query.upsert({ user_id: session.user.id, cycle: 'current', task_key: taskId, is_done: true, updated_at: new Date().toISOString() }, { onConflict: 'user_id,cycle,task_key' }) : await query.delete().eq('user_id', session.user.id).eq('cycle', 'current').eq('task_key', taskId);
      if (result.error) throw result.error;
    } : undefined;
    try {
      const result = await preparationChecklist.toggle(taskId, persist);
      if (result.persisted) setJourneyMessage('Прогресс сохранён.');
    } catch (error) { setJourneyMessage(`Ошибка: ${error?.message}`); }
  }

  async function signOut() {
    triggerNativeSelectionHaptic();
    if (supabase) await supabase.auth.signOut();
    setTelegramUser(null); setTelegramAuthStatus('signed_out'); setAuthMessage('Вы вышли из аккаунта.');
  }

  async function inspectPhoto(file) {
    setPhotoResult(null); setPhotoMeta(null); setPhotoVisualReport(null); setPhotoVisionMessage('');
    setPhotoExportUrl(''); setPhotoExportBlob(null); setPhotoDownloadMessage(''); setPhotoExportMeta(null);
    setPhotoExportMessage(''); setPhotoSelfChecks([]); setPhotoPreviewUrl('');
    if (!file) return;

    setPhotoInspectionBusy(true);
    const nameLooksJpeg = /\.(jpe?g)$/i.test(file.name || '');
    let jpegSignature = false;
    let dimensions = { width: null, height: null, readable: false };
    let previewUrl = ''; let loadedImage = null;

    try {
      const header = new Uint8Array(await file.slice(0, 3).arrayBuffer());
      jpegSignature = header.length === 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
      if (jpegSignature && nameLooksJpeg && file.size <= 25 * 1024 * 1024) {
        previewUrl = URL.createObjectURL(file);
        const imageInfo = await new Promise(resolve => {
          const image = new Image();
          image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight, readable: true, image });
          image.onerror = () => resolve({ width: null, height: null, readable: false, image: null });
          image.src = previewUrl;
        });
        dimensions = imageInfo; loadedImage = imageInfo.image;
        if (dimensions.readable) setPhotoPreviewUrl(previewUrl);
        else { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
      }

      const evaluation = evaluatePhotoMetadata({ jpegSignature: jpegSignature && nameLooksJpeg, sizeBytes: file.size, width: dimensions.width, height: dimensions.height, readable: dimensions.readable });
      setPhotoMeta({ name: file.name, size: file.size, type: file.type || 'не определён', width: dimensions.width, height: dimensions.height, readable: dimensions.readable });
      setPhotoResult(evaluation);

      if (loadedImage) {
        let pixelMetrics = null; let faceDetection = { available: false, faceCount: 0, landmarks: null, blendshapes: [] };
        try {
          faceDetection = await detectPhotoFace(loadedImage);
          if (faceDetection.faceCount === 1) setPhotoVisionMessage('Найдено одно лицо.');
          else if (faceDetection.faceCount > 1) setPhotoVisionMessage('Обнаружено несколько лиц.');
          else setPhotoVisionMessage('Лицо не распознано.');
        } catch { setPhotoVisionMessage('AI-модель не загрузилась.'); }

        try { pixelMetrics = analyzePhotoPixels(loadedImage, faceDetection.landmarks); } catch (e) { setPhotoVisionMessage(c => (c ? c + ' ' : '') + 'Ошибка анализа света: ' + (e?.message || 'ошибка') + '.'); }

        let segmentation = { available: false };
        try {
          segmentation = await analyzePhotoSegmentation(loadedImage, faceDetection.landmarks);
          if (segmentation.available) setPhotoVisionMessage(c => c + ' Проверены контур волос и фон.');
        } catch {}
        setPhotoVisualReport(evaluatePhotoVisual({ faceDetectionAvailable: faceDetection.available, faceCount: faceDetection.faceCount, landmarks: faceDetection.landmarks, blendshapes: faceDetection.blendshapes, pixelMetrics, segmentation }));
      }
    } catch (error) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPhotoMeta({ name: file.name, size: file.size, type: file.type || 'не определён' });
      setPhotoResult({ technicalStatus: 'fail', passedCount: 0, checks: [{ id: 'read', label: 'Чтение файла', passed: false, detail: 'Не удалось прочитать файл.' }] });
    } finally { setPhotoInspectionBusy(false); }
  }

  async function inspectPhotoBatch(files) {
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;
    const limitedFiles = selectedFiles.slice(0, 8);
    setPhotoBatchResults([]); setPhotoBatchTotal(limitedFiles.length);
    setPhotoBatchMessage(selectedFiles.length > limitedFiles.length ? 'Выбраны первые 8 файлов.' : 'Проверяем файлы локально.');
    setPhotoBatchBusy(true);
    let faceModelAvailable = true; let segmentationModelAvailable = true; const results = [];

    for (let index = 0; index < limitedFiles.length; index += 1) {
      const file = limitedFiles[index]; let objectUrl = '';
      try {
        const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
        const hasJpegSignature = signature.length === 3 && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
        const hasJpegName = /\.(jpe?g)$/i.test(file.name || '');
        let image = null; let width = null; let height = null;
        if (hasJpegSignature && hasJpegName && file.size <= 25 * 1024 * 1024) {
          objectUrl = URL.createObjectURL(file);
          const loaded = await new Promise(resolve => { const candidate = new Image(); candidate.onload = () => resolve(candidate); candidate.onerror = () => resolve(null); candidate.src = objectUrl; });
          image = loaded; width = loaded?.naturalWidth || null; height = loaded?.naturalHeight || null;
        }

        const technical = evaluatePhotoMetadata({ jpegSignature: hasJpegSignature && hasJpegName, sizeBytes: file.size, width, height, readable: Boolean(image) });
        let visual = null; let pixelMetrics = null; let vision = { available: false, faceCount: 0, landmarks: null, blendshapes: [] };
        if (image) {
          if (faceModelAvailable) { try { vision = await detectPhotoFace(image); } catch { faceModelAvailable = false; } }
          try { pixelMetrics = analyzePhotoPixels(image, vision.landmarks); } catch {}
          let segmentation = { available: false };
          if (segmentationModelAvailable) { try { segmentation = await analyzePhotoSegmentation(image, vision.landmarks); } catch { segmentationModelAvailable = false; } }
          visual = evaluatePhotoVisual({ faceDetectionAvailable: vision.available, faceCount: vision.faceCount, landmarks: vision.landmarks, blendshapes: vision.blendshapes, pixelMetrics, segmentation });
        }
        results.push({
          id: file.name + '-' + index, name: file.name || ('Фото ' + (index + 1)), size: file.size, width, height, technicalStatus: technical.technicalStatus, technicalPassed: technical.passedCount, technicalTotal: technical.checks.length,
          visualStatus: visual?.visualStatus || 'unknown', visualPassed: visual?.passedCount || 0, visualWarnings: visual?.warningCount || 0, visualUnknown: visual?.unknownCount || 0, checks: visual?.checks || [],
          note: image ? (vision.available ? (vision.faceCount === 1 ? 'Одно лицо.' : vision.faceCount > 1 ? 'Несколько лиц.' : 'Лицо не распознано.') : 'AI недоступен.') : 'Не прочитан как JPEG.', technicalIssues: technical.checks.filter(c => !c.passed).map(c => c.detail),
        });
      } catch {
        results.push({ id: file.name + '-' + index, name: file.name || ('Фото ' + (index + 1)), size: file.size, technicalStatus: 'fail', technicalPassed: 0, technicalTotal: 3, technicalIssues: ['Ошибка чтения.'], visualStatus: 'unknown', visualPassed: 0, visualWarnings: 0, visualUnknown: 0, checks: [], note: 'Ошибка браузера.' });
      } finally { if (objectUrl) URL.revokeObjectURL(objectUrl); }
      setPhotoBatchResults([...results]);
    }
    setPhotoBatchBusy(false); setPhotoBatchMessage('Проверка завершена: ' + results.length + ' фото.');
  }

  async function downloadDvPhoto() {
    const blob = photoExportBlob;
    if (!blob) { setPhotoDownloadMessage('Сначала сформируйте фотографию.'); return; }
    const file = new File([blob], 'dv-photo-600x600.jpg', { type: 'image/jpeg', lastModified: Date.now() });
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        let canShareFiles = true;
        if (typeof navigator.canShare === 'function') canShareFiles = navigator.canShare({ files: [file] });
        if (canShareFiles) { await navigator.share({ files: [file], title: 'DV photo', text: 'Готовая фотография' }); setPhotoDownloadMessage('Открылось системное меню.'); return; }
      }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = objectUrl; link.download = 'dv-photo-600x600.jpg'; link.style.display = 'none'; document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      setPhotoDownloadMessage('Файл сохранён.');
    } catch (error) { setPhotoDownloadMessage(error?.name === 'AbortError' ? 'Сохранение отменено.' : 'Не удалось открыть меню.'); }
  }

  async function exportDvPhoto() {
    setPhotoExportMessage(''); setPhotoExportUrl(''); setPhotoExportMeta(null);
    if (!photoPreviewUrl || !photoMeta?.readable || !photoVisualReport?.landmarks) { setPhotoExportMessage('Нужно распознать одно лицо.'); return; }
    if (photoMeta.width < 600 || photoMeta.height < 600) { setPhotoExportMessage('Исходник меньше 600 px.'); return; }

    try {
      const image = await new Promise((resolve, reject) => { const loaded = new Image(); loaded.onload = () => resolve(loaded); loaded.onerror = () => reject(new Error('Не удалось переоткрыть фото.')); loaded.src = photoPreviewUrl; });
      const crop = getPhotoCropPlan(photoVisualReport.landmarks, image.naturalWidth, image.naturalHeight, photoVisualReport.segmentation);
      if (!crop) { setPhotoExportMessage('Не хватает фона вокруг головы.'); return; }

      const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 600;
      const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
      if (!context) throw new Error('Браузер не поддерживает JPEG.');
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, 600, 600);
      context.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, 600, 600);

      let outputBlob = null; let outputQuality = 0.94;
      for (const quality of [0.94, 0.9, 0.86, 0.82, 0.78, 0.74, 0.7]) {
        outputBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        outputQuality = quality;
        if (outputBlob && outputBlob.size <= PHOTO_MAX_BYTES) break;
      }
      if (!outputBlob || outputBlob.size > PHOTO_MAX_BYTES) { setPhotoExportMessage('Не удалось сжать до 240 kB.'); return; }

      const header = new Uint8Array(await outputBlob.slice(0, 3).arrayBuffer());
      const jpegSignature = header.length === 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
      const technicalReport = evaluatePhotoMetadata({ jpegSignature, sizeBytes: outputBlob.size, width: 600, height: 600, readable: true });
      if (technicalReport.technicalStatus !== 'pass') { setPhotoExportMessage('Файл не прошёл финальную автопроверку.'); return; }

      const auditUrl = URL.createObjectURL(outputBlob);
      let exportedImage;
      try { exportedImage = await new Promise((resolve, reject) => { const loaded = new Image(); loaded.onload = () => resolve(loaded); loaded.onerror = () => reject(new Error('Ошибка аудита.')); loaded.src = auditUrl; }); } finally { URL.revokeObjectURL(auditUrl); }

      let outputVision = { available: false, faceCount: 0, landmarks: null, blendshapes: [] };
      try { outputVision = await detectPhotoFace(exportedImage); } catch {}
      let outputPixelMetrics = null;
      try { outputPixelMetrics = analyzePhotoPixels(exportedImage, outputVision.landmarks); } catch {}
      let outputSegmentation = { available: false };
      try { outputSegmentation = await analyzePhotoSegmentation(exportedImage, outputVision.landmarks); } catch {}
      
      const outputVisualReport = evaluatePhotoVisual({ faceDetectionAvailable: outputVision.available, faceCount: outputVision.faceCount, landmarks: outputVision.landmarks, blendshapes: outputVision.blendshapes, pixelMetrics: outputPixelMetrics, segmentation: outputSegmentation });
      const compressionRatio = (600 * 600 * 3) / outputBlob.size;
      const audit = buildPhotoExportAudit({ technicalReport, visualReport: outputVisualReport, compressionRatio });
      const downloadAllowed = audit.technicalStatus === 'pass' && compressionRatio <= 20;

      setPhotoExportBlob(downloadAllowed ? outputBlob : null); setPhotoDownloadMessage(''); setPhotoExportUrl(URL.createObjectURL(outputBlob));
      setPhotoExportMeta({ size: outputBlob.size, quality: outputQuality, width: 600, height: 600, compressionRatio, downloadAllowed, ...audit });
      if (!downloadAllowed) setPhotoExportMessage('Файл сформирован, но содержит предупреждения (см. ниже).');
    } catch (error) { setPhotoExportMessage(error?.message || 'Ошибка обработки.'); }
  }

  function togglePhotoSelfCheck(checkId) { triggerNativeSelectionHaptic(); setPhotoSelfChecks(current => current.includes(checkId) ? current.filter(item => item !== checkId) : [...current, checkId]); }
  function resetPhotoCheck() { triggerNativeSelectionHaptic(); setPhotoResult(null); setPhotoMeta(null); setPhotoPreviewUrl(''); setPhotoVisualReport(null); setPhotoVisionMessage(''); setPhotoExportUrl(''); setPhotoExportMeta(null); setPhotoExportMessage(''); setPhotoSelfChecks([]); }
  function updateEligibilityField(field, value) { setEligibilityForm(current => ({ ...current, [field]: value })); setEligibilityResult(null); setEligibilityError(''); }

  async function runEligibilityCheck() {
    triggerNativeSelectionHaptic();
    if (!eligibilityForm.birthCountry) { setEligibilityError('Выберите страну рождения.'); setEligibilityStep(0); return; }
    if (!eligibilityForm.education) { setEligibilityError('Укажите образование.'); setEligibilityStep(2); return; }
    setEligibilitySaving(true); setEligibilityError('');
    let cycleConfig = null; let configError = '';
    if (supabase) {
      const { data, error } = await supabase.from('dv_cycle_country_lists').select('cycle,is_verified,excluded_country_codes,source_url,last_verified_at,notes').eq('cycle', eligibilityForm.cycle).maybeSingle();
      cycleConfig = data || null; if (error) configError = error.message;
    } else configError = 'Supabase не подключён.';

    const assessment = evaluateDvEligibility(eligibilityForm, cycleConfig, configError);
    const overallStatus = assessment.overallStatus;
    const result = { ...assessment, cycleListLastVerifiedAt: cycleConfig?.last_verified_at || null, cycleListSource: cycleConfig?.source_url || OFFICIAL_DV_INSTRUCTIONS, checkedAt: new Date().toISOString() };
    setEligibilityResult(result);

    if (saveEligibilityToProfile && session?.user?.id && supabase) {
      const { error } = await supabase.from('user_eligibility_checks').insert({ user_id: session.user.id, cycle: eligibilityForm.cycle, answers: eligibilityForm, overall_status: overallStatus, country_status: assessment.country.status, qualification_status: assessment.qualification.status, result });
      if (error) setEligibilityError(`Результат не сохранён: ${error.message}`);
      else { const { data } = await supabase.from('user_eligibility_checks').select('id,cycle,overall_status,result,created_at').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(5); setEligibilityHistory(data || []); }
    } else if (saveEligibilityToProfile && !session?.user?.id) setEligibilityError('Войдите через Telegram, чтобы сохранить.');
    setEligibilitySaving(false);
  }

  function resetEligibilityCheck() { triggerNativeSelectionHaptic(); setEligibilityForm({ ...EMPTY_ELIGIBILITY_FORM }); setEligibilityStep(0); setEligibilityResult(null); setEligibilityError(''); }

  const statusTone = currentProgram?.status === 'visa_issuance_paused' ? 'warning' : currentProgram?.status === 'registration_open' ? 'positive' : 'neutral';
  const photoLandmarks = photoVisualReport?.landmarks;
  const photoAnalysisInsights = photoVisualReport ? buildPhotoAnalysisInsights(photoVisualReport) : null;
  const activeNavId = ['eligibility', 'photo', 'news', 'documents', 'assistant'].includes(section) ? 'tools' : section === 'winner' ? 'preparation' : section === 'premium' ? 'library' : section;
  const latestEntitlementExpiry = premiumEntitlements.filter(item => item.expires_at && new Date(item.expires_at).getTime() > accessClock).sort((a, b) => new Date(b.expires_at) - new Date(a.expires_at))[0]?.expires_at;
  const hasFixedActionBar = ['eligibility', 'photo', 'assistant', 'library', 'premium', 'news'].includes(section);

  return (
    <div className="app-shell native-app-shell" style={{ '--reader-scale': readerScale }}>
      <aside className="sidebar">
        <a className="brand-lockup" href="#home" onClick={(event) => { event.preventDefault(); navigateToSection('home'); }}>
          <span className="brand-mark">DV<span>.</span></span>
          <span className="brand-copy"><strong>DV Navigator</strong><small>GREEN CARD COMPANION</small></span>
        </a>
        <div className="sidebar-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="side-nav" aria-label="Основная навигация">
          {navItems.map(item => (
            <button type="button" key={item.id} className={`nav-item ${activeNavId === item.id ? 'active' : ''}`} onClick={() => navigateToSection(item.id)}>
              <Icon name={item.icon} size={19}/><span>{item.label}</span>{activeNavId === item.id && <span className="nav-active-indicator"/>}
            </button>
          ))}
        </nav>
        {adminAccessChecked && isAdmin && <a className="admin-link" href="/admin">Администрирование <span>↗</span></a>}
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-context"><span className="topbar-context-label">DV NAVIGATOR</span><span className="topbar-context-divider">/</span><span>{SECTION_LABELS[section] || 'DV Navigator'}</span></div>
          <div className="topbar-spacer"/>
          <div className="topbar-status"><span className={`status-dot ${supabaseConfigured ? 'online' : ''}`}/>{supabaseConfigured ? 'Синхронизация включена' : 'Предварительный просмотр'}</div>
          <button className="profile-chip" onClick={() => navigateToSection('profile')}><span className="avatar">{greeting.slice(0, 1).toUpperCase()}</span><span>{session ? greeting : 'Мой профиль'}</span><span className="profile-chevron">⌄</span></button>
        </header>

        <div key={section} className={`content-wrap ${hasFixedActionBar ? 'has-fixed-action-bar' : 'has-mobile-nav-only'}`}>

          {/* ==================== HOME (PHASE 1) ==================== */}
          {section === 'home' && <div className={"home-dashboard bento-layout fade-slide-up " + (personalJourney.type === 'winner' ? 'is-winner' : 'is-preparation')}>
            <header className="bento-header">
              <h1 className="bento-title">Обзор</h1>
              <p className="bento-subtitle">{session ? `Здравствуйте, ${greeting}` : 'Ваш персональный DV консьерж'}</p>
            </header>

            <a className="bento-status-card" href={currentProgram?.official_url || OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer">
              <div className="bento-icon"><Icon name="globe" size={22}/></div>
              <div className="bento-status-copy">
                <strong>{currentProgram?.cycle || 'Diversity Visa Program'}</strong>
                <p>{currentProgram?.status_label || 'Статус не опубликован'}</p>
                <small>{currentProgram?.last_verified_at ? 'Проверено ' + new Date(currentProgram.last_verified_at).toLocaleDateString('ru-RU') : 'Дата последней проверки не указана'}</small>
              </div>
              <span className={'status-dot ' + statusTone} aria-hidden="true"/>
            </a>

            <section className="bento-featured-tools" aria-label="Основные инструменты">
              <div role="button" tabIndex={0} className="bento-item bento-featured-tool" onClick={() => navigateToSection('eligibility')} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigateToSection('eligibility'); } }}>
                <div className="bento-icon"><Icon name="check" size={23}/></div>
                <div className="bento-featured-copy"><strong>Допуск</strong><p>Предварительная оценка страны и квалификации</p></div>
                <Icon name="arrow" size={17}/>
              </div>
              <div role="button" tabIndex={0} className="bento-item bento-featured-tool" onClick={() => navigateToSection('photo')} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigateToSection('photo'); } }}>
                <div className="bento-icon"><Icon name="camera" size={23}/></div>
                <div className="bento-featured-copy"><strong>Фотография</strong><p>Техническая проверка и анализ композиции</p></div>
                <Icon name="arrow" size={17}/>
              </div>
            </section>

            <section className="bento-carousel-section" aria-label="Дополнительные разделы">
              <div className="bento-carousel-heading"><h2>Другие инструменты</h2><span>ЛИСТАЙТЕ</span></div>
              <div className="bento-carousel-wrapper" tabIndex={0} aria-label="Горизонтальная карусель инструментов">
                <div className="bento-carousel-track">
                  <div role="button" tabIndex={0} className="bento-item bento-carousel-card" onClick={() => navigateToSection('documents')} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigateToSection('documents'); } }}>
                    <div className="bento-icon"><Icon name="folder" size={21}/></div>
                    <strong>Документы</strong><p className="bento-desc">Список supporting documents и проверка готовности</p>
                  </div>
                  <div role="button" tabIndex={0} className="bento-item bento-carousel-card" onClick={() => navigateToSection('assistant')} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigateToSection('assistant'); } }}>
                    <div className="bento-icon"><Icon name="spark" size={21}/></div>
                    <strong>Помощник</strong><p className="bento-desc">Ответы на базе официальных инструкций DV</p>
                  </div>
                  <div role="button" tabIndex={0} className="bento-item bento-carousel-card bento-news" onClick={() => navigateToSection('news')} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigateToSection('news'); } }}>
                    <div className="bento-news-header"><strong>Последние обновления</strong><Icon name="arrow" size={16}/></div>
                    {filteredNews.length ? (
                      <div className="bento-news-list">
                        {filteredNews.slice(0, 3).map(item => (
                          <div key={item.id} className="bento-news-row">
                            <span className="news-cat">{item.category}{item.cycle ? ' · ' + item.cycle : ''}</span>
                            <span className="news-title">{item.title}</span>
                            <small className="bento-news-meta">{item.source_name || 'Источник не указан'}{item.last_verified_at ? ' · проверено ' + new Date(item.last_verified_at).toLocaleDateString('ru-RU') : item.published_at ? ' · опубликовано ' + new Date(item.published_at).toLocaleDateString('ru-RU') : ''}</small>
                          </div>
                        ))}
                      </div>
                    ) : <p className="bento-desc">Новые публикации появятся здесь.</p>}
                  </div>
                  <section className="bento-item bento-carousel-card bento-journey" aria-label="Персональный план">
                    <div className="bento-journey-header"><span className="bento-tag">ПЛАН</span><Icon name="arrow" size={16}/></div>
                    <h3>{personalJourney.type === 'winner' ? 'Ваш маршрут после отбора' : 'Подготовка к DV'}</h3>
                    <PersonalJourneyCard journey={personalJourney} onOpen={openPersonalJourney}/>
                  </section>
                </div>
              </div>
            </section>


          {          </div>}

          /* ==================== ELIGIBILITY (PHASE 2) ==================== */}
          {section === 'eligibility' && <div className="fullscreen-wizard">
            <div className="wizard-header-native">
              <h2>{eligibilityResult ? 'Результат проверки' : 'Допуск к DV'}</h2>
              <p>{eligibilityResult ? 'Персональная оценка шансов на участие' : `Шаг ${eligibilityStep + 1} из 3 · оценка страны рождения и квалификации`}</p>
            </div>

            {!eligibilityResult && <div className="native-progress-bar"><span style={{ width: `${((eligibilityStep + 1) / 3) * 100}%` }} /></div>}

            <div key={eligibilityResult ? "result" : "step-" + eligibilityStep} className="wizard-step-container fade-slide-up">
              {!eligibilityResult && eligibilityStep === 0 && <>
                <div className="native-info-box">
                  <Icon name="info" size={24}/>
                  <p>Для участия в программе DV страна допуска обычно определяется местом рождения, а не текущим гражданством или страной проживания.</p>
                </div>
                
                <label className="native-field">
                  <span>Программный цикл DV</span>
                  <select className="native-select" value={eligibilityForm.cycle} onChange={e => updateEligibilityField('cycle', e.target.value)}>
                    <option value="DV-2027">DV-2027</option><option value="DV-2028">DV-2028</option>
                  </select>
                </label>
                
                <label className="native-field">
                  <span>В какой стране вы родились?</span>
                  <select className="native-select" value={eligibilityForm.birthCountry} onChange={e => updateEligibilityField('birthCountry', e.target.value)}>
                    <option value="">Выберите страну рождения</option>
                    {COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}{item.territory ? ' · нужна сверка' : ''}</option>)}
                  </select>
                </label>

                <div className="native-list-group" style={{ marginTop: '24px' }}>
                  <a className="native-list-item" href={OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer">
                    <div className="list-icon"><Icon name="book" size={18}/></div>
                    <div className="list-body"><strong>Официальные инструкции</strong><span>Проверить список стран Госдепартамента</span></div>
                    <Icon name="arrow" size={16} className="chevron" />
                  </a>
                  <a className="native-list-item" href={OFFICIAL_DV_QUALIFICATIONS} target="_blank" rel="noreferrer">
                    <div className="list-icon"><Icon name="book" size={18}/></div><div className="list-body"><strong>Квалификационные требования</strong><span>Образование и опыт работы</span></div><Icon name="arrow" size={16} className="chevron" />
                  </a>
                </div>
              </>}

              {!eligibilityResult && eligibilityStep === 1 && <>
                <div className="native-info-box">
                  <Icon name="info" size={24}/>
                  <p>Если ваша страна рождения исключена, в некоторых случаях можно использовать страну рождения супруга или одного из родителей (chargeability).</p>
                </div>
                
                <div className="native-sub-fields">
                  <h3>Через супруга / супругу</h3>
                  <label className="native-field">
                    <span>Состоите ли вы в законном браке?</span>
                    <select className="native-select" value={eligibilityForm.marriedAtEntry} onChange={e => updateEligibilityField('marriedAtEntry', e.target.value)}>
                      <option value="no">Нет</option><option value="yes">Да</option><option value="unknown">Не уверен(а)</option>
                    </select>
                  </label>

                  {eligibilityForm.marriedAtEntry === 'yes' && <>
                    <label className="native-field">
                      <span>Страна рождения супруга(и)</span>
                      <select className="native-select" value={eligibilityForm.spouseCountry} onChange={e => updateEligibilityField('spouseCountry', e.target.value)}>
                        <option value="">Выберите страну</option>{COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
                      </select>
                    </label>
                    <label className="native-field">
                      <span>Будет ли супруг / супруга указан(а) в той же заявке, и готовы ли вы въехать в США вместе, если обоим выдадут визы?</span>
                      <select className="native-select" value={eligibilityForm.spouseWillEnterTogether} onChange={e => updateEligibilityField('spouseWillEnterTogether', e.target.value)}>
                        <option value="unknown">Не уверен(а)</option><option value="yes">Да</option><option value="no">Нет</option>
                      </select>
                      <small>Оба супруга должны быть признаны имеющими право на визы и въехать вместе.</small>
                    </label>
                  </>}
                </div>

                <div className="native-sub-fields">
                  <h3>Через родителей</h3>
                  <label className="native-field">
                    <span>Был ли хотя бы один из родителей рожден или проживал в стране вашего рождения на момент вашего рождения?</span>
                    <select className="native-select" value={eligibilityForm.parentBornOrResidentInBirthCountry} onChange={e => updateEligibilityField('parentBornOrResidentInBirthCountry', e.target.value)}>
                      <option value="unknown">Не знаю</option><option value="yes">Да</option><option value="no">Нет, ни один</option>
                    </select>
                  </label>

                  {eligibilityForm.parentBornOrResidentInBirthCountry === 'no' && <>
                    <label className="native-field">
                      <span>Страна рождения матери</span>
                      <select className="native-select" value={eligibilityForm.motherCountry} onChange={e => updateEligibilityField('motherCountry', e.target.value)}><option value="">Не указывать</option>{COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}</select>
                    </label>
                    <label className="native-field">
                      <span>Страна рождения отца</span>
                      <select className="native-select" value={eligibilityForm.fatherCountry} onChange={e => updateEligibilityField('fatherCountry', e.target.value)}><option value="">Не указывать</option>{COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}</select>
                    </label>
                  </>}
                </div>
              </>}

              {!eligibilityResult && eligibilityStep === 2 && <>
                <div className="native-info-box">
                  <Icon name="info" size={24}/>
                  <p>Эта проверка квалификации рассчитана на основного заявителя. Супругу и детям не нужно отдельно выполнять это требование.</p>
                </div>
                
                <label className="native-field">
                  <span>Завершили ли вы формальный курс образования (12 лет)?</span>
                  <select className="native-select" value={eligibilityForm.education} onChange={e => updateEligibilityField('education', e.target.value)}>
                    <option value="">Выберите ответ</option>
                    <option value="completed">Да, завершил(а) полный курс</option>
                    <option value="not_completed">Нет, не завершил(а)</option>
                    <option value="ged_only">Только GED / сертификат эквивалентности</option>
                    <option value="correspondence_only">Только заочное / correspondence обучение</option>
                    <option value="unsure">Не уверен(а), требуется оценка</option>
                  </select>
                </label>

                {eligibilityForm.education !== 'completed' && <div className="native-sub-fields">
                  <h3>Альтернатива: трудовой опыт</h3>
                  <label className="native-field">
                    <span>Есть ли у вас не менее двух лет опыта за последние пять лет?</span>
                    <select className="native-select" value={eligibilityForm.workTwoYearsLastFive} onChange={e => updateEligibilityField('workTwoYearsLastFive', e.target.value)}><option value="unknown">Не уверен(а)</option><option value="yes">Да</option><option value="no">Нет</option></select>
                  </label>
                  <label className="native-field">
                    <span>Профессия относится к Job Zone 4 или 5 в O*NET?</span>
                    <select className="native-select" value={eligibilityForm.workJobZone45} onChange={e => updateEligibilityField('workJobZone45', e.target.value)}><option value="unknown">Не проверял(а)</option><option value="yes">Да</option><option value="no">Нет</option></select>
                  </label>
                  <label className="native-field">
                    <span>SVP rating профессии составляет 7.0 или выше?</span>
                    <select className="native-select" value={eligibilityForm.workSvp7Plus} onChange={e => updateEligibilityField('workSvp7Plus', e.target.value)}><option value="unknown">Не проверял(а)</option><option value="yes">Да</option><option value="no">Нет</option></select>
                  </label>
                  <label className="native-field">
                    <span>Название вашей профессии (необязательно)</span>
                    <input className="native-input" value={eligibilityForm.occupation} onChange={e => updateEligibilityField('occupation', e.target.value)} placeholder="Например: инженер-механик" />
                  </label>
                  <div className="native-list-group" style={{ margin: 0 }}>
                    <div className="native-list-item" onClick={() => window.open(ONET_SEARCH, '_blank')}>
                      <div className="list-icon"><Icon name="search" size={18}/></div>
                      <div className="list-body"><strong>Проверить O*NET</strong><span>База профессий США</span></div>
                      <Icon name="arrow" size={16} className="chevron" />
                    </div>
                  </div>
                </div>}

                <div style={{ marginTop: '24px' }}>
                  <label className="native-checkbox-label">
                    <input type="checkbox" checked={saveEligibilityToProfile} onChange={e => setSaveEligibilityToProfile(e.target.checked)} />
                    <span><b>Сохранить результат</b><small>Сохранится в истории вашего Telegram-профиля.</small></span>
                  </label>
                </div>
              </>}

              {eligibilityResult && <>
                <div className={`result-banner ${eligibilityResult.overallStatus === 'pass' ? 'success' : eligibilityResult.overallStatus === 'fail' ? 'error' : 'warning'}`}>
                  <div className="result-icon"><Icon name={eligibilityResult.overallStatus === 'pass' ? 'check' : eligibilityResult.overallStatus === 'fail' ? 'info' : 'shield'} size={24}/></div>
                  <div className="result-content"><h3>{eligibilityResult.overallLabel}</h3><p>{eligibilityResult.summary}</p></div>
                </div>

                <div className="native-list-group">
                  <div className="native-list-item">
                    <div className="list-body">
                      <strong>Страна допуска</strong>
                      <span style={{ color: eligibilityResult.country.status === 'pass' ? 'var(--success)' : 'var(--warning)', marginTop: '4px' }}>{eligibilityResult.country.message}</span>
                      {eligibilityResult.country.route && <span style={{ fontSize: '11px', marginTop: '4px' }}>Путь: {eligibilityResult.country.route}</span>}
                    </div>
                  </div>
                  <div className="native-list-item">
                    <div className="list-body">
                      <strong>Образование / Работа</strong>
                      <span style={{ color: eligibilityResult.qualification.status === 'pass' ? 'var(--success)' : 'var(--warning)', marginTop: '4px' }}>{eligibilityResult.qualification.message}</span>
                    </div>
                  </div>
                </div>
                
                <div className="native-info-box warning">
                  <Icon name="shield" size={24}/>
                  <p>Это информационная оценка. Окончательное решение принимает Госдепартамент США.</p>
                </div>

                <p style={{ padding: '0 16px', fontSize: '13px', color: 'var(--muted)', textAlign: 'center', marginBottom: '24px' }}>
                  {eligibilityResult.cycleListVerified ? `Список проверен редактором: ${new Date(eligibilityResult.cycleListLastVerifiedAt).toLocaleDateString('ru-RU')}. ` : `Список стран для ${eligibilityForm.cycle} пока не подтвержден в DV Navigator. `}
                  <a href={eligibilityResult.cycleListSource || OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer" style={{ color: 'var(--brand-blue)' }}>Источник ↗</a>
                </p>

                {eligibilityHistoryMessage && <p className="native-inline-message" role="status">{eligibilityHistoryMessage}</p>}
                {eligibilityHistory.length > 0 && <div style={{ marginTop: '32px' }}>
                  <h3 style={{ fontSize: '20px', color: 'var(--ink)', marginBottom: '16px' }}>Последние проверки</h3>
                  {eligibilityHistory.map(item => (
                    <div className="history-card-native" key={item.id}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                         <span>{item.cycle}</span>
                         <strong style={{ fontSize: '14px', color: item.overall_status === 'pass' ? 'var(--success)' : item.overall_status === 'fail' ? 'var(--danger)' : 'var(--warning)' }}>
                           {item.overall_status === 'pass' ? 'Предварительно соответствует' : item.overall_status === 'fail' ? 'Не подтверждено' : 'Нужна проверка'}
                         </strong>
                      </div>
                      <small>{new Date(item.created_at).toLocaleDateString('ru-RU')}</small>
                    </div>
                  ))}
                </div>}
              </>}
              {eligibilityError && <div className="native-info-box error native-inline-error" role="alert"><Icon name="info" size={18}/><p>{eligibilityError}</p></div>}
            </div>

            <div className="bottom-action-bar">
              {!eligibilityResult ? (
                <>
                  {eligibilityStep > 0 && <button className="btn-secondary" onClick={() => { setEligibilityError(''); setEligibilityStep(s => s - 1); }}>Назад</button>}
                  {eligibilityStep < 2 ? <button className="btn-primary" onClick={() => { if (eligibilityStep === 0 && !eligibilityForm.birthCountry) { setEligibilityError('Выберите страну рождения'); return; } setEligibilityError(''); setEligibilityStep(s => s + 1); }}>Продолжить</button> : <button className="btn-primary" onClick={runEligibilityCheck} disabled={eligibilitySaving}>{eligibilitySaving && <span className="native-spinner native-spinner-inline" aria-hidden="true"/>}{eligibilitySaving ? 'Проверяем...' : 'Проверить соответствие'}</button>}
                </>
              ) : (
                <>
                  <button className="btn-secondary" onClick={() => { setEligibilityResult(null); setEligibilityStep(2); }}>Изменить</button>
                  <button className="btn-primary" onClick={resetEligibilityCheck}>Новая проверка</button>                </>
              )}
            </div>
          </div>}


          {/* ==================== PHOTO CHECKER (PHASE 2) ==================== */}
          {section === 'photo' && <div className="fullscreen-wizard">
            <div className="wizard-header-native">
              <h2>Photo Checker</h2>
              <p>Техническая и визуальная оценка фото</p>
            </div>
            
            <PhotoLiveGuide onCapture={inspectPhoto}/>
            <div className="native-source-links" aria-label="Официальные требования к фотографии">
              <a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html" target="_blank" rel="noreferrer">Официальные требования к фото <Icon name="arrow" size={14}/></a>
              <a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html" target="_blank" rel="noreferrer">Шаблон композиции и размера головы <Icon name="arrow" size={14}/></a>
            </div>
            <div key={photoMeta ? "photo-review" : "photo-upload"} className="wizard-step-container fade-slide-up">
              {!photoMeta ? (
                <>
                  <label className="photo-dropzone">
                    <div className="photo-dropzone-icon"><Icon name="camera" size={28}/></div>
                    <strong>Загрузить фотографию</strong>
                    <p>JPEG, минимум 600x600 px, до 240 Кб</p>
                    <input type="file" accept=".jpg,.jpeg,image/jpeg" onChange={e => inspectPhoto(e.target.files?.[0])}/>
                  </label>
                  
                  <div className="native-list-group">
                     <label className="native-list-item">
                        <div className="list-icon"><Icon name="user" size={18}/></div>
                        <div className="list-body"><strong>Семейный режим</strong><span>Проверить до 8 фотографий одновременно</span></div>
                        <input type="file" accept=".jpg,.jpeg,image/jpeg" multiple style={{ display: 'none' }} onChange={e => { inspectPhotoBatch(e.target.files); e.target.value = ''; }}/>
                     </label>
                     <div className="native-list-item" onClick={() => window.open('https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html', '_blank')}>
                        <div className="list-icon"><Icon name="book" size={18}/></div>
                        <div className="list-body"><strong>Официальные требования</strong><span>Шаблон композиции Госдепартамента</span></div>
                        <Icon name="arrow" size={16} className="chevron" />
                     </div>
                  </div>

                  {photoBatchBusy && <NativeSpinner label={`Проверяем семейные фотографии… ${photoBatchResults.length} из ${photoBatchTotal}`} />}
                  {photoBatchMessage && <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--muted)' }}>{photoBatchMessage}</p>}
                  
                  {photoBatchResults.length > 0 && <div style={{ marginTop: '24px' }}>
                    <h3 style={{ fontSize: '20px', margin: '0 0 16px', color: 'var(--ink)' }}>Результаты семьи</h3>
                    {photoBatchResults.map((item, index) => (
                      <div className="batch-item-native" key={item.id}>
                        <div className="batch-item-head">
                          <div><span style={{ fontSize: '11px', color: 'var(--brand-blue)', fontWeight: '700' }}>ЗАЯВИТЕЛЬ {index + 1}</span><strong>{item.name}</strong></div>
                          <span className={`batch-status-badge ${item.technicalStatus === 'pass' && item.visualStatus === 'pass' ? 'pass' : 'review'}`}>{item.technicalStatus === 'pass' && item.visualStatus === 'pass' ? 'Без замечаний' : 'Проверить'}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '12px', fontSize: '12px', marginBottom: '8px' }}>
                          <span>Техника: <b>{item.technicalPassed}/{item.technicalTotal}</b></span><span>AI: <b>{item.visualPassed} ok</b></span>
                        </div>
                        <p style={{ fontSize: '13px', color: 'var(--muted)', margin: '0 0 8px' }}>{item.note}</p>
                        {item.technicalIssues.map((detail, idx) => <p style={{ margin: '2px 0', fontSize: '12px', color: 'var(--danger)' }} key={'tech-' + idx}>Техника: {detail}</p>)}
                        {item.checks.map(check => <p className={`batch-check-line status-${check.status}`} key={check.id}><b>{check.status === 'pass' ? 'Без замечаний' : check.status === 'warning' ? 'Предупреждение' : 'Нужна ручная проверка'}</b> · {check.label}: {check.detail}</p>)}
                      </div>
                    ))}
                  </div>}
                </>
              ) : (
                <>
                  <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                    {photoPreviewUrl ? (
                      <div className="photo-preview-wrap">
                        <img src={photoPreviewUrl} alt="Preview" style={{ width: '220px', height: '220px', borderRadius: '16px', objectFit: 'cover', boxShadow: 'var(--shadow-sm)' }} />
                        {photoLandmarks?.length >= 455 && photoMeta?.width && photoMeta?.height && (
                          <svg className="photo-landmark-overlay" viewBox={`0 0 ${photoMeta.width} ${photoMeta.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                            <line x1={photoLandmarks[33].x * photoMeta.width} y1={photoLandmarks[33].y * photoMeta.height} x2={photoLandmarks[263].x * photoMeta.width} y2={photoLandmarks[263].y * photoMeta.height}/>
                            <line x1={photoLandmarks[10].x * photoMeta.width} y1={photoLandmarks[10].y * photoMeta.height} x2={photoLandmarks[152].x * photoMeta.width} y2={photoLandmarks[152].y * photoMeta.height}/>
                            {Number.isFinite(photoVisualReport?.segmentation?.hairTopY) && <line className="photo-hair-top-line" x1={(photoVisualReport.segmentation.hairBandLeft ?? 0.2) * photoMeta.width} y1={photoVisualReport.segmentation.hairTopY * photoMeta.height} x2={(photoVisualReport.segmentation.hairBandRight ?? 0.8) * photoMeta.width} y2={photoVisualReport.segmentation.hairTopY * photoMeta.height}/>}
                            {[10, 152, 33, 263, 1].map(idx => <circle key={idx} cx={photoLandmarks[idx].x * photoMeta.width} cy={photoLandmarks[idx].y * photoMeta.height} r={Math.max(photoMeta.width * 0.009, 3)}/>)}
                          </svg>
                        )}
                      </div>
                    ) : (
                      <div style={{ width: 220, height: 220, background: 'var(--line)', borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' }}>
                         <Icon name="info" size={32} />
                      </div>
                    )}
                    <div style={{ marginTop: '12px' }}>
                       <strong style={{ display: 'block', fontSize: '16px' }}>{photoMeta.name}</strong>
                       <span style={{ fontSize: '13px', color: 'var(--muted)' }}>{(photoMeta.size / 1000).toFixed(1)} Кб • {photoMeta.width || '?'}x{photoMeta.height || '?'}</span>
                    </div>
                  </div>

                  {photoInspectionBusy && <p style={{ textAlign: 'center', fontWeight: '600', color: 'var(--brand-blue)' }}>Анализ изображения...</p>}

                  {photoResult && <>
                    <h3 style={{ fontSize: '20px', margin: '0 0 12px 16px', color: 'var(--ink)' }}>Технические требования</h3>
                    <div className="native-list-group">
                      {photoResult.checks.map(item => (
                        <div className="native-list-item" key={item.id}>
                          <div className="list-icon" style={{ background: item.passed ? 'rgba(52, 199, 89, 0.15)' : 'rgba(255, 59, 48, 0.15)', color: item.passed ? 'var(--success)' : 'var(--danger)' }}><Icon name={item.passed ? 'check' : 'info'} size={18}/></div>
                          <div className="list-body"><strong>{item.label}</strong><span>{item.detail}</span></div>
                        </div>
                      ))}
                    </div>
                  </>}

                  {photoVisualReport && <>
                    <h3 style={{ fontSize: '20px', margin: '32px 0 12px 16px', color: 'var(--ink)' }}>AI Анализ композиции</h3>
                    <div className={`result-banner ${photoVisualReport.visualStatus === 'pass' ? 'success' : 'warning'}`}>
                      <div className="result-icon"><Icon name={photoVisualReport.visualStatus === 'pass' ? 'check' : 'info'} size={24}/></div>
                      <div className="result-content"><h3>{photoVisualReport.visualStatus === 'pass' ? 'Композиция в норме' : 'Требуется внимание'}</h3><p>{photoVisionMessage || 'Проверьте предупреждения ниже'}</p></div>
                    </div>
                    {photoAnalysisInsights && <div className="native-info-box" style={{ flexDirection: 'column' }}><strong style={{ fontSize: '15px' }}>{photoAnalysisInsights.headline}</strong><p>{photoAnalysisInsights.summary}</p></div>}

                    <div className="native-list-group">
                      {photoVisualReport.checks.map(item => (
                        <div className="native-list-item" key={item.id}>
                          <div className="list-body"><strong style={{ color: item.status === 'pass' ? 'var(--ink)' : 'var(--warning)' }}>{item.label}</strong><span>{item.detail}</span></div>
                        </div>
                      ))}
                    </div>
                  </>}

                  <div className="photo-manual-review" style={{ marginTop: '32px' }}>
                    <h3 style={{ fontSize: '20px', margin: '0 0 16px 16px', color: 'var(--ink)' }}>Ручная сверка (9 пунктов)</h3>
                    <p style={{ padding: '0 16px', fontSize: '13px', color: 'var(--muted)', marginBottom: '16px' }}>Требования, которые алгоритм подтвердить не может (давность, цвет фона, одежду, отсутствие ретуши).</p>
                    {PHOTO_SELF_CHECKS.map(item => (
                      <label className="native-checkbox-label" key={item.id}>
                        <input type="checkbox" checked={photoSelfChecks.includes(item.id)} onChange={() => togglePhotoSelfCheck(item.id)} />
                        <span><b>{item.title}</b><small>{item.detail}</small></span>
                      </label>
                    ))}
                  </div>

                  {photoExportUrl && photoExportMeta && <>
                     <div style={{ marginTop: '32px', padding: '24px', background: 'var(--surface)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--success)', textAlign: 'center' }}>
                        <h3 style={{ margin: '0 0 20px', color: 'var(--success)' }}>Файл DV подготовлен (600x600)</h3>
                        <div className="photo-before-after-grid">
                          <figure><img src={photoPreviewUrl} alt="Исходник"/><figcaption>Оригинал</figcaption></figure>
                          <figure><img src={photoExportUrl} alt="Кадрировано"/><figcaption>DV Формат (600x600)</figcaption></figure>
                        </div>
                        <p style={{ fontSize: '14px', color: 'var(--ink-soft)', marginTop: '20px' }}>{(photoExportMeta.size / 1000).toFixed(1)} Кб • JPEG • Качество {Math.round(photoExportMeta.quality * 100)}%</p>
                        
                        {photoExportMeta.downloadAllowed ? (
                           <button className="btn-primary" style={{ width: '100%', marginTop: '20px', minHeight: '52px', borderRadius: '14px', background: 'var(--brand-blue)', color: '#fff', border: 'none', fontWeight: '600' }} onClick={downloadDvPhoto}>Сохранить фото</button>
                        ) : <p style={{ fontSize: '13px', color: 'var(--danger)', marginTop: '16px' }}>Сохранение заблокировано: проверьте технические предупреждения в аудите.</p>}
                        {photoDownloadMessage && <p style={{ fontSize: '13px', color: 'var(--success)', marginTop: '12px' }}>{photoDownloadMessage}</p>}
                     </div>

                     <div className="photo-export-audit" style={{ marginTop: '24px' }}>
                       <div className="photo-export-audit-heading"><h3>Повторный аудит готового JPEG</h3><strong className={`audit-status status-${photoExportMeta.finalStatus}`}>{photoExportMeta.finalStatus === 'pass' ? 'Автопроверка без замечаний' : photoExportMeta.finalStatus === 'warning' ? 'Есть предупреждения' : 'Нужна ручная проверка'}</strong></div>
                       <div className="photo-audit-summary"><span><b>{photoExportMeta.passedCount}</b> без замечаний</span><span><b>{photoExportMeta.warningCount}</b> предупреждений</span><span><b>{photoExportMeta.unknownCount}</b> не определено</span><span><b>{photoExportMeta.compressionRatio?.toFixed(1) || '—'}:1</b> сжатие JPEG</span></div>
                       <div className="native-list-group">{photoExportMeta.checks.map(item => <div className="native-list-item" key={item.id}><div className={`list-icon audit-icon status-${item.status}`}><Icon name={item.status === 'pass' ? 'check' : item.status === 'warning' ? 'info' : 'clock'} size={16}/></div><div className="list-body"><strong>{item.label}</strong><span>{item.detail}</span></div></div>)}</div>
                       <p className="photo-audit-note">Автоматическая проверка не определяет дату съёмки и отсутствие цифровой ретуши. Перед отправкой сравните файл с официальным шаблоном.</p>
                     </div>
                  </>}
                  {photoExportMessage && !photoExportUrl && <div className="native-info-box error native-inline-error" role="alert"><Icon name="info" size={18}/><p>{photoExportMessage}</p></div>}
                </>
              )}
            </div>

            <div className="bottom-action-bar">
              {photoMeta ? (
                <>
                  <button className="btn-secondary" onClick={resetPhotoCheck}>Заменить</button>
                  <button className="btn-primary" onClick={exportDvPhoto} disabled={!photoVisualReport?.landmarks || photoMeta.width < 600 || photoMeta.height < 600 || photoExportUrl}>
                     {photoExportUrl ? 'Готово' : 'Кадрировать для DV'}
                  </button>
                </>
              ) : (
                <button className="btn-secondary" onClick={() => navigateToSection('home')}>Вернуться на главную</button>
              )}
            </div>
          </div>}

          {/* ==================== ПРОЧИЕ РАЗДЕЛЫ (ФАЗЫ 3-5) ==================== */}
          {section === 'tools' && <section className="page-panel tools-hub-page fade-slide-up">
            <SectionHeader eyebrow="ИНСТРУМЕНТЫ DV" title="Выберите нужную проверку" description="Основные инструменты собраны в одном месте."/>
            <div className="native-list-group native-tools-list" aria-label="Инструменты DV">
              <button type="button" className="native-list-item native-tools-list-item" onClick={() => navigateToSection('eligibility')}>
                <span className="list-icon"><Icon name="check" size={19}/></span>
                <span className="list-body"><strong>Eligibility Checker</strong><span>Оценка страны допуска.</span></span>
                <span className="chevron" aria-hidden="true"><Icon name="arrow" size={15}/></span>
              </button>
              <button type="button" className="native-list-item native-tools-list-item" onClick={() => navigateToSection('photo')}>
                <span className="list-icon"><Icon name="camera" size={19}/></span>
                <span className="list-body"><strong>Photo Checker</strong><span>Проверка файла и размеров.</span></span>
                <span className="chevron" aria-hidden="true"><Icon name="arrow" size={15}/></span>
              </button>
              <button type="button" className="native-list-item native-tools-list-item" onClick={() => navigateToSection('documents')}>
                <span className="list-icon"><Icon name="folder" size={19}/></span>
                <span className="list-body"><strong>Проверка документов</strong><span>Список supporting documents.</span></span>
                <span className="chevron" aria-hidden="true"><Icon name="arrow" size={15}/></span>
              </button>
              <button type="button" className="native-list-item native-tools-list-item" onClick={() => navigateToSection('assistant')}>
                <span className="list-icon"><Icon name="spark" size={19}/></span>
                <span className="list-body"><strong>AI-помощник DV</strong><span>Ответы с опорой на источники.</span></span>
                <span className="chevron" aria-hidden="true"><Icon name="arrow" size={15}/></span>
              </button>
              <button type="button" className="native-list-item native-tools-list-item" onClick={() => navigateToSection('news')}>
                <span className="list-icon"><Icon name="news" size={19}/></span>
                <span className="list-body"><strong>Новости DV</strong><span>Публикации с датами.</span></span>
                <span className="chevron" aria-hidden="true"><Icon name="arrow" size={15}/></span>
              </button>
              <button type="button" className="native-list-item native-tools-list-item" onClick={() => navigateToSection('preparation')}>
                <span className="list-icon"><Icon name="clipboard" size={19}/></span>
                <span className="list-body"><strong>План подготовки</strong><span>Базовые шаги подготовки.</span></span>
                <span className="chevron" aria-hidden="true"><Icon name="arrow" size={15}/></span>
              </button>
            </div>
            <div className="native-info-box tools-hub-note">
              <p>Проверки носят информационный характер. Сверяйте результат с официальными инструкциями.</p>
            </div>
          </section>}

          {section === 'documents' && <section className="page-panel">
            <SectionHeader eyebrow="DOCUMENT READINESS" title="Проверка и подготовка документов" description="Ведите личный список документов." aside={<button type="button" className="library-plan-link" onClick={() => navigateToSection('assistant')}>Спросить AI-помощника <Icon name="arrow" size={14}/></button>}/>
            <div className="native-document-wrapper">
              <DocumentReadinessChecker cycle={winnerProfile.cycle || eligibilityForm.cycle || 'DV-2027'} userId={session?.user?.id || ''}/>
            </div>
          </section>}

          {section === 'assistant' && <div className="fullscreen-wizard">
            <div className="wizard-header-native">
              <h2>AI-помощник</h2>
              <p>Ответы на базе официальных инструкций DV</p>
            </div>
            <div className="native-assistant-wrapper">
              <DvAssistantPanel
                session={session}
                cycle={eligibilityForm.cycle || winnerProfile.cycle || 'DV-2027'}
                onQuotaUpdate={setAiQuotaSnapshot}
              />
            </div>
            <div className="bottom-action-bar">
              <button className="btn-secondary" onClick={() => navigateToSection('home')}>На главную</button>
              <button className="btn-primary" onClick={() => navigateToSection('tools')}>Все инструменты</button>
            </div>
          </div>}

          {section === 'preparation' && <section className="page-panel">
            <SectionHeader eyebrow="ПЛАН ДЕЙСТВИЙ" title="Подготовка к заявке" description="Отмечайте завершённые шаги." aside={<span className="heading-status"><Icon name="lock" size={15}/> Личный чек-лист</span>}/>
            <div className="checklist-layout native-preparation-layout fade-slide-up">
              <div className="checklist-card native-preparation-card">
                <PersonalJourneyCard journey={preparationJourney} onOpen={() => openJourney(preparationJourney)} className="plan-journey-card"/>
                <div className="native-checklist-heading">
                  <div><span className="section-label">ПЛАН ПОДГОТОВКИ</span><h2>Основные шаги</h2><p>Отмечайте каждый пункт по мере выполнения.</p></div>
                  <strong>{checkedTasks.length}/{tasks.length}</strong>
                </div>
                <div className="native-checklist-progress" role="progressbar" aria-label="Прогресс подготовки" aria-valuenow={Math.round((checkedTasks.length / tasks.length) * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <span style={{ width: (checkedTasks.length / tasks.length * 100) + '%' }}/>
                </div>
                <div className="native-checklist-group" aria-label="Этапы подготовки">
                  {tasks.map(task => <label className={`check-row native-check-row ${checkedTasks.includes(task.id) ? 'checked' : ''}`} key={task.id}>
                    <input type="checkbox" checked={checkedTasks.includes(task.id)} onChange={() => toggleTask(task.id)} disabled={savingTaskIds.includes(task.id)}/>
                    <span className="native-checkmark" aria-hidden="true"><Icon name="check" size={14}/></span>
                    <span className="check-copy native-check-copy"><strong>{task.title}</strong><small>{task.detail}</small></span>
                    <span className="task-tag native-task-tag">{task.tag}</span>
                  </label>)}
                </div>
                {journeyMessage && <div className={`native-info-box ${journeyMessage.startsWith('Ошибка:') ? 'warning' : 'success'} native-sync-feedback`} role="status"><Icon name={journeyMessage.startsWith('Ошибка:') ? 'info' : 'check'} size={17}/><p>{journeyMessage}</p></div>}
                {!session
                  ? <div className="native-info-box warning native-sync-box"><Icon name="info" size={18}/><p>Без входа отметки действуют только в этой сессии. Откройте Mini App через Telegram, чтобы синхронизировать прогресс с облачным профилем.</p></div>
                  : <div className="native-info-box native-sync-box"><Icon name="cloud" size={18}/><p>Отметки автоматически сохраняются в облачном профиле после каждого изменения.</p></div>}
              </div>
              <div className="native-list-group native-preparation-reminder" aria-label="Важно помнить">
                <div className="native-list-item native-preparation-reminder-item">
                  <span className="list-icon"><Icon name="calendar" size={18}/></span>
                  <span className="list-body">
                    <span className="section-label native-preparation-reminder-kicker">ВАЖНО ПОМНИТЬ</span>
                    <strong>Не отправляйте анкету наспех</strong>
                    <span className="native-preparation-reminder-copy">Перед подачей проверьте spelling имён, состав семьи, фотографии и соответствие данных документам.</span>
                    <a className="native-preparation-reminder-link" href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer">Официальный портал подачи <Icon name="arrow" size={14}/></a>
                  </span>
                </div>
              </div>
            </div>
            <div className="plan-winner-callout"><span className="plan-winner-mark"><Icon name="award" size={22}/></span><div><strong>Уже получили уведомление об отборе?</strong><p>Откройте отдельный маршрут для DS-260.</p></div><button type="button" className="button-primary" onClick={() => navigateToSection('winner')}>Открыть Winner Center <Icon name="arrow" size={15}/></button></div>
          </section>}

          {section === 'winner' && <section className="page-panel winner-center-panel fade-slide-up">
            {accessLoading ? <NativeSpinner label="Проверяем доступ…" /> : !hasWinnerPlusAccess ? <AccessGate tierLabel="WINNER PLUS" title="Winner Center доступен по тарифу Winner Plus" description="Оформите Winner Plus, чтобы открыть маршрут." onUpgrade={() => navigateToSection('premium')}/> : winnerContentLoading || !winnerContent && !winnerContentError ? <NativeSpinner label="Загружаем материалы…" /> : winnerContentError ? <div className="dv-access-error"><strong>Ошибка</strong><p>{winnerContentError}</p><button type="button" className="button-primary" onClick={() => setWinnerContentRetry(value => value + 1)}>Повторить</button></div> : <>
            <SectionHeader eyebrow="WINNER CENTER · ЛИЧНЫЙ МАРШРУТ" title="После отбора" description="Персональный маршрут от подтверждения результата до интервью." aside={<span className="winner-secure-label"><Icon name="shield" size={15}/> Личный чек-лист</span>}/>
            <div className="winner-overview-hero"><div className="winner-overview-copy"><span className="section-label">ВАШ ПРОГРЕСС</span><h2>{winnerProgress.completed} из {winnerProgress.total} шагов выполнено</h2><div className="winner-progress-track"><span style={{ width: `${winnerProgress.percent}%` }}/></div></div><div className="winner-progress-ring"><strong>{winnerProgress.percent}%</strong></div></div>
            <div className="winner-tabs native-segmented-control" role="tablist" aria-label="Разделы Winner Center">
              {winnerSections.map(item => <button type="button" key={item.id} id={`winner-tab-${item.id}`} role="tab" aria-controls={`winner-panel-${item.id}`} aria-selected={winnerTab === item.id} tabIndex={winnerTab === item.id ? 0 : -1} className={winnerTab === item.id ? 'active' : ''} onClick={() => { triggerNativeSelectionHaptic(); setWinnerTab(item.id); }}><span>{item.label}</span></button>)}
            </div>
            {winnerTab === 'overview' && <div className="winner-overview-grid" id="winner-panel-overview" role="tabpanel" aria-labelledby="winner-tab-overview" tabIndex={0}><div className="winner-profile-card"><div className="winner-card-heading"><div><span className="section-label">МОЁ ДЕЛО</span><h2>Настройте маршрут</h2></div></div>
              <form className="winner-profile-form" onSubmit={saveWinnerProfile}>
                <label>Программный год<select value={winnerProfile.cycle} onChange={event => setWinnerProfile(current => ({ ...current, cycle: event.target.value }))}>{!['DV-2026', 'DV-2027', 'DV-2028'].includes(winnerProfile.cycle) && <option value={winnerProfile.cycle}>{winnerProfile.cycle}</option>}<option value="DV-2026">DV-2026</option><option value="DV-2027">DV-2027</option><option value="DV-2028">DV-2028</option></select></label>
                <label>Количество заявителей<select value={winnerProfile.applicants_count} onChange={event => setWinnerProfile(current => ({ ...current, applicants_count: event.target.value }))}>{Array.from({ length: 20 }, (_, index) => index + 1).map(count => <option key={count} value={count}>{count}</option>)}</select></label>
                <button className="button-primary" type="submit" disabled={winnerSaving || winnerLoading || !session}>{winnerSaving && <span className="native-spinner native-spinner-inline" aria-hidden="true"/>}{winnerSaving ? 'Сохраняем…' : 'Сохранить маршрут'}</button>
              </form>{winnerMessage && <p className="winner-message">{winnerMessage}</p>}
            </div></div>}
            {winnerTab !== 'overview' && <div className="winner-workspace" id={`winner-panel-${winnerTab}`} role="tabpanel" aria-labelledby={`winner-tab-${winnerTab}`} tabIndex={0}><div className="winner-section-heading winner-workspace-heading"><div><span className="section-label">{winnerCurrentGroup.eyebrow}</span><h2>{winnerCurrentGroup.title}</h2><p>{winnerCurrentGroup.description}</p></div></div>
              <div className="winner-task-list">{(winnerCurrentGroup.items || []).map(task => <label className={`winner-task ${winnerChecklist.includes(task.id) ? 'is-done' : ''}`} key={task.id}><input type="checkbox" checked={winnerChecklist.includes(task.id)} onChange={() => toggleWinnerTask(task.id)} disabled={!session || winnerSavingTaskIds.includes(task.id)}/><span className="winner-task-check"><Icon name="check" size={14}/></span><span className="winner-task-copy"><strong>{task.title}</strong><small>{task.detail}</small></span></label>)}</div>
              {winnerMessage && <p className="winner-message">{winnerMessage}</p>}
              <div className="winner-workspace-footer"><button type="button" className="button-ghost-light" onClick={() => setWinnerTab('overview')}>← К обзору</button></div>
            </div>}
            </>}
          </section>}

          {section === 'library' && <div className="fullscreen-wizard native-library-page">
            <div className="wizard-header-native"><h2>Библиотека</h2><p>Официальные инструкции и практические руководства</p></div>
            {accessLoading ? <NativeSpinner label="Проверяем доступ к библиотеке…" /> : !hasPremiumAccess ? (
              <div className="native-list-group native-library-locked-panel">
                <div className="bento-icon"><Icon name="lock" size={28}/></div><h3>Библиотека Premium</h3>
                <p>Полная база знаний, разбор документов и этапов после отбора. Доступно по подписке Premium или Winner Plus.</p>
                <button type="button" className="btn-primary" onClick={() => navigateToSection('premium')}>Посмотреть тарифы</button>
              </div>
            ) : <>
              {premiumLibraryNotice && <details className="native-list-group native-library-notice details-box fade-slide-up">
                <summary className="native-library-notice-summary">
                  <Icon name="shield" size={22}/>
                  <span className="native-library-notice-title">{premiumLibraryNotice.title || 'Важное обновление'}</span>
                  <Icon name="arrow" size={16} className="native-library-notice-chevron" />
                </summary>
                <div className="native-library-notice-body">
                  <p>{premiumLibraryNotice.text}</p>
                  {premiumLibraryNotice.sourceUrl && <a href={premiumLibraryNotice.sourceUrl} target="_blank" rel="noreferrer">Официальный источник ↗</a>}
                </div>
              </details>}
              <div className="native-search-bar"><Icon name="search" size={20}/><input type="search" aria-label="Поиск по библиотеке" value={librarySearch} onChange={event => setLibrarySearch(event.target.value)} placeholder="Поиск по библиотеке..."/>{normalizedLibrarySearch && <button type="button" className="native-search-clear" aria-label="Очистить поиск" onClick={() => setLibrarySearch('')}>×</button>}</div>
              {premiumLibraryLoading && <NativeSpinner label="Загружаем материалы…" />}
              {premiumLibraryError && <div className="native-info-box warning" role="alert"><Icon name="info" size={22}/><p>{premiumLibraryError}</p></div>}
              {!premiumLibraryLoading && !premiumLibraryError && premiumLibraryGuides.length > 0 && (normalizedLibrarySearch ? (
                librarySearchResults.length > 0 ? <div className="native-guide-list">
                  {librarySearchResults.map(result => {
                    const matchedGuide=premiumLibraryGuides.find(guide=>guide.id===result.guideId);
                    const isRead=libraryReadIds.includes(result.guideId);
                    const target=result.chapterIndex>=0?'/library/'+encodeURIComponent(result.guideId)+'?chapter='+result.chapterIndex:'/library/'+encodeURIComponent(result.guideId);
                    return <a className="native-guide-card" key={result.key} href={target}>
                      <span className={'guide-icon-wrap'+(isRead?' is-read':'')}><Icon name={isRead?'check':'book'} size={24}/></span>
                      <span className="guide-content-wrap"><span className="guide-meta-native">{result.guideNumber||'DV'} · {matchedGuide?.category||'Руководство'} · {result.chapterTitle}</span><strong className="native-guide-title">{result.guideTitle}</strong><span className="native-guide-summary">{result.excerpt}</span></span>
                      <Icon name="arrow" size={17} className="native-guide-chevron"/>
                    </a>;
                  })}
                </div> : <div className="native-guide-empty" role="status"><Icon name="search" size={30}/><strong>Ничего не найдено</strong><p>Попробуйте другое слово или формулировку. Поиск учитывает тематические синонимы.</p></div>
              ) : <div className="native-guide-list">
                {premiumLibraryGuides.map(guide=>{
                  const isRead=libraryReadIds.includes(guide.id),readingProgress=libraryPositions[guide.id]?.progress;
                  return <a className="native-guide-card" key={guide.id} href={'/library/'+encodeURIComponent(guide.id)}>
                    <span className={'guide-icon-wrap'+(isRead?' is-read':'')}><Icon name={isRead?'check':'book'} size={24}/></span>
                    <span className="guide-content-wrap"><span className="guide-meta-native">{guide.category||'Руководство'} · {guide.readingMinutes||8} мин.{Number.isFinite(readingProgress)&&readingProgress>0?' · Продолжить '+Math.round(readingProgress)+'%':''}</span><strong className="native-guide-title">{guide.title}</strong><span className="native-guide-summary">{guide.summary}</span></span>
                    <Icon name="arrow" size={17} className="native-guide-chevron"/>
                  </a>;
                })}
              </div>)}
              {!premiumLibraryLoading&&!premiumLibraryError&&premiumLibraryGuides.length===0&&<div className="native-guide-empty" role="status"><Icon name="book" size={30}/><strong>Материалы пока недоступны</strong><p>Попробуйте обновить раздел немного позже.</p></div>}
            </>}
            <div className="bottom-action-bar"><button className="btn-secondary" onClick={()=>navigateToSection('home')}>На главную</button></div>
          </div>}

          {section === 'premium' && <div className="fullscreen-wizard native-premium-center">
            <div className="wizard-header-native"><h2>Управление доступом</h2><p>Тарифы, подписки и история платежей</p></div>
            {hasPremiumAccess&&<div className="result-banner success native-subscription-banner"><div className="result-icon"><Icon name="check" size={20}/></div><div className="result-content"><h3>Подписка активна</h3><p>{hasWinnerPlusAccess?'Winner Plus':'DV Premium'}{latestEntitlementExpiry?' · действует до '+new Date(latestEntitlementExpiry).toLocaleDateString('ru-RU'):''}</p></div></div>}
            {accessLoading&&<NativeSpinner label="Проверяем ваш доступ…" />}
            {!session&&<div className="native-info-box warning native-premium-login"><Icon name="user" size={22}/><p>Войдите через Telegram, чтобы загрузить доступные тарифы, статус подписки и историю платежей.</p></div>}
            {premiumLoading&&<NativeSpinner label="Загружаем тарифы и историю платежей…" />}
            {!premiumLoading&&premiumProducts.length>0&&<div className="native-product-list fade-slide-up">
              {premiumProducts.map((product,index)=>{
                const entitled=product.tier==='winner_plus'?hasWinnerPlusAccess:hasPremiumAccess;
                const label=entitled?'Доступ активен':!session?'Войдите через Telegram':!paymentsUiEnabled?'Покупки временно отключены':premiumBusyKey===product.product_key?'Создаём счёт…':'Купить за Stars';
                return <article className={'native-product-card'+(index===1?' featured':'')} key={product.product_key}>
                  <div className="native-product-header"><div><h3 className="native-product-title">{product.title}</h3><p className="native-product-duration">{product.duration_days} дней доступа</p></div><span className={'list-icon'+(product.tier==='winner_plus'?' premium-icon':'')}><Icon name={product.tier==='winner_plus'?'award':'spark'} size={21}/></span></div>
                  <p className="native-product-desc">{product.description}</p>
                  <div className="native-product-price"><strong>{product.price_stars}</strong><span>Telegram Stars</span></div>
                  <ul className="native-feature-list">{(Array.isArray(product.features)?product.features:[]).map((feature,index)=> <li key={index}><Icon name="check" size={16}/><span>{feature}</span></li>)}</ul>
                  <button type="button" className="btn-primary native-product-action" disabled={!session||!paymentsUiEnabled||entitled||premiumBusyKey===product.product_key} onClick={()=>buyPremiumProduct(product.product_key)}>{label}</button>
                </article>;
              })}
            </div>}
            {!premiumLoading&&premiumProducts.length===0&&session&&<div className="native-guide-empty" role="status"><Icon name="award" size={30}/><strong>Активных тарифов пока нет</strong><p>Информация о доступе обновится после загрузки каталога.</p></div>}
            {session&&premiumProducts.length>0&&!paymentsUiEnabled&&<div className="native-info-box warning native-payments-notice"><Icon name="info" size={22}/><p>Покупки через Telegram Stars сейчас отключены. Цены показаны справочно; оформить новый заказ пока нельзя.</p></div>}
            <label className="native-checkbox-label native-premium-terms premium-terms-check"><input type="checkbox" checked={premiumTermsAccepted} onChange={event=>{triggerNativeSelectionHaptic();setPremiumTermsAccepted(event.target.checked)}}/><span><b>Условия использования</b><small>Я ознакомился(ась) с условиями цифрового доступа: <a href="/terms" target="_blank" rel="noreferrer">Условия</a> · <a href="/privacy" target="_blank" rel="noreferrer">Конфиденциальность</a>.</small></span></label>
            {premiumMessage&&<p className="native-premium-message" role="status">{premiumMessage}</p>}
            <div className="native-transactions-section"><div className="native-transactions-heading"><h3>История платежей</h3><span>Последние 10 операций</span></div>
              {premiumOrders.length>0?<div className="native-list-group native-transactions-list">{premiumOrders.map(order=>{
                const status=order.status==='paid'?{label:'Оплачен',className:'paid'}:order.status==='pending'?{label:'Ожидание',className:'pending'}:order.status==='refunded'?{label:'Возврат',className:'refunded'}:{label:'Ошибка',className:'failed'};
                return <div className="transaction-list-item" key={order.id}><div className="transaction-details"><strong>{productTitle(premiumProducts,order.product_key)}</strong><span>{new Date(order.created_at).toLocaleDateString('ru-RU')} · Заказ #{String(order.id).slice(0,8)}</span></div><div className="transaction-amount"><strong>{order.amount_stars} ⭐</strong><span className={'tx-badge '+status.className}>{status.label}</span></div></div>;
              })}</div>:<div className="native-transactions-empty"><Icon name="file" size={22}/><span>{session?'Платежей пока нет.':'История появится после входа через Telegram.'}</span></div>}
            </div>
            <div className="bottom-action-bar"><button className="btn-secondary" onClick={()=>navigateToSection('home')}>На главную</button></div>
          </div>}

          {section === 'news' && <div className="fullscreen-wizard">
            <div className="wizard-header-native">
              <h2>Новости DV</h2>
              <p>Хронология подтверждённых публикаций</p>
            </div>

            <div className="native-list-group phase4-official-links fade-slide-up" style={{ marginBottom: '24px' }}>
              <a className="native-list-item native-source-item" href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer">
                <span className="list-icon"><Icon name="globe" size={18}/></span>
                <span className="list-body"><strong>Entrant Status Check</strong><span>Проверить статус заявки</span></span>
                <Icon name="arrow" size={16} className="chevron"/>
              </a>
              <a className="native-list-item native-source-item" href="https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html" target="_blank" rel="noreferrer">
                <span className="list-icon"><Icon name="file" size={18}/></span>
                <span className="list-body"><strong>Visa Bulletin</strong><span>Очередь выдачи виз</span></span>
                <Icon name="arrow" size={16} className="chevron"/>
              </a>
            </div>

            <label className="native-field phase4-news-filter">
              <span>Фильтр по циклам</span>
              <select className="native-select" value={newsCycleFilter} onChange={event => setNewsCycleFilter(event.target.value)}>
                <option value="all">Все циклы ({news.length})</option>
                {newsCycles.map(cycle => <option key={cycle} value={cycle}>{cycle}</option>)}
              </select>
            </label>

            {filteredNews.length ? (
              <div className="native-news-list fade-slide-up">
                {filteredNews.map(item => (
                  <article className="native-news-card" key={item.id}>
                    <div className="news-card-header">
                      <span className="news-category-tag">{item.category}{item.cycle ? ' · ' + item.cycle : ''}</span>
                      <span className="news-date">{item.published_at ? new Date(item.published_at).toLocaleDateString('ru-RU') : ''}</span>
                    </div>
                    <h3 className="news-title">{item.title}</h3>
                    <p className="news-summary">{item.summary}</p>
                    <details className="news-details-native">
                      <summary>Читать подробнее <Icon name="arrow" size={14}/></summary>
                      {renderNewsBody(item.body)}
                    </details>
                    <div className="news-verification-footer">
                      <Icon name={item.last_verified_at ? 'check' : 'clock'} size={14}/>
                      <span>{item.last_verified_at ? 'Источник проверен · ' + new Date(item.last_verified_at).toLocaleDateString('ru-RU') : 'Дата проверки не указана'}</span>
                      {item.source_url && <a href={item.source_url} target="_blank" rel="noreferrer">{item.source_name || 'Официальный источник'} ↗</a>}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="native-news-empty" role="status">
                <Icon name="news" size={42}/>
                <h3>Пока нет публикаций</h3>
                <p>Новые подтверждённые материалы появятся здесь.</p>
              </div>
            )}

            <div className="bottom-action-bar">
              <button className="btn-secondary" onClick={() => navigateToSection('home')}>На главную</button>
            </div>
          </div>}

          {/* ==================== PROFILE — PREMIUM CONTROL CENTER ==================== */}
          {section === 'profile' && <div className="profile-dashboard native-list-layout native-profile-page fade-slide-up">
            <h1 className="native-title">Профиль</h1>
            <div className="native-list-group">
              {session?<div className="native-list-item profile-identity"><div className="profile-avatar-large">{greeting.slice(0,1).toUpperCase()}</div><div className="profile-info"><strong>{displayName||greeting}</strong><span>{telegramUser?.username?'@'+telegramUser.username:'Аккаунт Telegram подключён'}</span></div></div>:<button type="button" className="native-list-item native-profile-login" onClick={loginWithTelegram} disabled={loading||!supabaseConfigured}><span className="list-icon"><Icon name="user" size={18}/></span><span className="list-body"><strong>Войти через Telegram</strong><span>Синхронизация прогресса и личных данных</span></span><Icon name="arrow" size={16} className="chevron"/></button>}
            </div>
            {session&&<div className="native-list-group native-profile-name-group" aria-label="Настройки отображаемого имени"><form className="native-profile-name-form" onSubmit={saveProfile}><label className="native-field" htmlFor="profile-display-name-native"><span>Отображаемое имя</span><input id="profile-display-name-native" className="native-input" value={displayName} onChange={event=>setDisplayName(event.target.value)} maxLength={80}/></label><button type="submit" className="btn-primary" disabled={loading}>{loading&&<span className="native-spinner native-spinner-inline" aria-hidden="true"/>}{loading?'Сохраняем…':'Сохранить имя'}</button></form>{authMessage&&<p className="native-profile-message" role="status">{authMessage}</p>}</div>}
            {!session&&authMessage&&<p className="native-profile-message" role="status">{authMessage}</p>}
            <div className="native-list-group">
              <button type="button" className="native-list-item" onClick={()=>navigateToSection('premium')}><span className="list-icon premium-icon"><Icon name="award" size={18}/></span><span className="list-body"><strong>Уровень доступа</strong><span>{isAdmin?'ADMIN':hasWinnerPlusAccess?'WINNER PLUS':hasPremiumAccess?'PREMIUM':'FREE'}</span>{latestEntitlementExpiry&&<span>Действует до {new Date(latestEntitlementExpiry).toLocaleDateString('ru-RU')}</span>}</span><Icon name="arrow" size={16} className="chevron"/></button>
              <button type="button" className="native-list-item native-profile-journey" onClick={openPersonalJourney}><span className="list-icon"><Icon name="clipboard" size={18}/></span><span className="list-body"><strong>{personalJourney.title||'Персональный маршрут'}</strong><span>{personalJourney.stageTitle||'Подготовка'} · {personalJourney.completed} из {personalJourney.total} шагов</span><span className="native-profile-progress" role="progressbar" aria-label="Прогресс маршрута" aria-valuemin={0} aria-valuemax={100} aria-valuenow={personalJourney.progress}><span style={{width:personalJourney.progress+'%'}}/></span></span><Icon name="arrow" size={16} className="chevron"/></button>
            </div>
            <div className="native-list-group">
              <button type="button" className="native-list-item" onClick={()=>navigateToSection('assistant')}><span className="list-icon"><Icon name="spark" size={18}/></span><span className="list-body"><strong>Квота AI-помощника</strong><span>{session&&Number.isFinite(aiQuotaSnapshot?.remaining)?aiQuotaSnapshot.remaining+' вопросов осталось по последнему ответу':'До 15 вопросов в сутки'}</span></span><Icon name="arrow" size={16} className="chevron"/></button>
              <div className="native-list-item native-profile-reader-row"><span className="list-icon"><Icon name="book" size={18}/></span><span className="list-body"><strong>Размер текста в библиотеке</strong><span>Настройка сохраняется на этом устройстве</span><span className="reader-setting-controls compact"><button type="button" onClick={()=>adjustReaderScale(-0.1)} disabled={readerScale<=0.9} aria-label="Уменьшить размер текста">A−</button><span>{Math.round(readerScale*100)}%</span><button type="button" onClick={()=>adjustReaderScale(0.1)} disabled={readerScale>=1.25} aria-label="Увеличить размер текста">A+</button><button type="button" className="reader-reset" onClick={()=>{setReaderScale(1);try{window.localStorage.setItem('dv-navigator-reader-scale','1')}catch{}}}>Сбросить</button></span></span></div>
            </div>
            {adminAccessChecked&&isAdmin&&<div className="native-list-group native-profile-admin"><a className="native-list-item" href="/admin"><span className="list-icon"><Icon name="settings" size={18}/></span><span className="list-body"><strong>Администрирование</strong><span>Редакция, программа DV и управление доступом</span></span><Icon name="arrow" size={16} className="chevron"/></a><a className="native-list-item" href="/admin/payments"><span className="list-icon premium-icon"><Icon name="file" size={18}/></span><span className="list-body"><strong>Управление платежами</strong><span>Административная панель заказов</span></span><Icon name="arrow" size={16} className="chevron"/></a></div>}
            <div className="native-list-group"><a className="native-list-item" href="/privacy" target="_blank" rel="noreferrer"><span className="list-icon"><Icon name="shield" size={18}/></span><span className="list-body"><strong>Политика конфиденциальности</strong><span>Как обрабатываются данные</span></span><Icon name="arrow" size={16} className="chevron"/></a><a className="native-list-item" href="/terms" target="_blank" rel="noreferrer"><span className="list-icon"><Icon name="file" size={18}/></span><span className="list-body"><strong>Условия использования</strong><span>Правила работы с сервисом</span></span><Icon name="arrow" size={16} className="chevron"/></a><a className="native-list-item" href="https://t.me/dvn_support" target="_blank" rel="noreferrer"><span className="list-icon"><Icon name="user" size={18}/></span><span className="list-body"><strong>Запрос на удаление аккаунта</strong><span>Обратитесь в поддержку для ручной обработки</span></span><Icon name="arrow" size={16} className="chevron"/></a></div>
            {session&&<div className="native-list-group"><button type="button" className="native-list-item destructive" onClick={signOut}><strong>Выйти из аккаунта</strong></button></div>}
            <p className="native-profile-disclaimer">DV Navigator — независимый информационный сервис, не являющийся государственным ресурсом.</p>
          </div>}
        </div>
        <footer className="footer native-footer"><span>© {new Date().getFullYear()} DV Navigator</span><span>Независимый информационный сервис · Не аффилирован с Госдепартаментом США</span><nav className="footer-legal-links"><a href="/privacy">Конфиденциальность</a><a href="/terms">Условия</a><a href="/paysupport">Поддержка платежей</a><a href="https://t.me/dvn_support" target="_blank" rel="noreferrer">Поддержка</a></nav><a href={OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer">Официальный источник <Icon name="arrow" size={12}/></a></footer>
      </main>

      <nav className="mobile-nav" aria-label="Основная навигация">
        {navItems.map(item => <button type="button" key={item.id} className={activeNavId === item.id ? 'active' : ''} aria-current={activeNavId === item.id ? 'page' : undefined} onClick={() => navigateToSection(item.id)}><Icon name={item.icon} size={19}/><small>{item.short}</small></button>)}
      </nav>
    </div>
  );
}