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

// Five simple primary destinations. Specialist tools and commerce live inside
// their own hubs so the mobile navigation stays readable in Telegram.
const navItems = [
  { id: 'home', label: 'Главная', short: 'Главная', icon: 'home' },
  { id: 'tools', label: 'Инструменты', short: 'Инструменты', icon: 'check' },
  { id: 'preparation', label: 'Мой план', short: 'Мой план', icon: 'clipboard' },
  { id: 'library', label: 'Библиотека', short: 'Библиотека', icon: 'book' },
  { id: 'profile', label: 'Профиль', short: 'Профиль', icon: 'user' },
];

const NEWS_BODY_HEADINGS = new Set([
  'Что произошло',
  'Что действует сейчас',
  'Что означает решение',
  'Важное разграничение',
  'Что это означает для заявителя',
  'Что делать заявителю',
  'Требование к паспорту',
  'Регистрационный сбор',
  'Что подготовить заранее',
  'Официальные источники',
  'Редакционная отметка',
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
  const normalized = String(body || '')
    .replaceAll(slash + 'r' + slash + 'n', '\n')
    .replaceAll(slash + 'n', '\n')
    .replaceAll(slash + 'r', '\n')
    .replace(/\r\n?/g, '\n')
    .trim();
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
  cycle: 'DV-2027',
  birthCountry: '',
  marriedAtEntry: 'no',
  spouseCountry: '',
  spouseWillEnterTogether: 'unknown',
  motherCountry: '',
  fatherCountry: '',
  parentBornOrResidentInBirthCountry: 'unknown',
  education: '',
  workTwoYearsLastFive: 'unknown',
  workJobZone45: 'unknown',
  workSvp7Plus: 'unknown',
  occupation: '',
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
  { n: '01', icon: 'search', title: 'Проверьте результат', description: 'Используйте только Entrant Status Check на официальном сайте. Сообщение или письмо о выигрыше само по себе не является подтверждением.' },
  { n: '02', icon: 'file', title: 'Изучите инструкции своего цикла', description: 'Проверьте сроки, номер дела и инструкции именно для своего программного года.' },
  { n: '03', icon: 'form', title: 'Подготовьте DS-260', description: 'Сверьте сведения с документами и сохраните подтверждение отправки формы.' },
  { n: '04', icon: 'folder', title: 'Соберите документы', description: 'Перечень зависит от страны, истории проживания и семейной ситуации.' },
  { n: '05', icon: 'calendar', title: 'Подготовьтесь к медосмотру и интервью', description: 'Следуйте инструкциям назначенного консульства и авторизованной клиники.' },
];


function productTitle(products, productKey) {
  return products.find(product => product.product_key === productKey)?.title || (productKey === 'winner_plus_30d' ? 'Winner Plus' : 'DV Navigator Premium');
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
    cycle: 'DV-2027',
    case_stage: 'selected',
    interview_country: '',
    interview_city: '',
    interview_date: '',
    applicants_count: 1,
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
        } catch { /* Ignore malformed positions and keep the remaining library usable. */ }
      }
      setLibraryPositions(positions);
    } catch { /* Private browsing may disable local storage; defaults remain readable. */ }
  }, []);

  function adjustReaderScale(delta) {
    const next = Math.min(1.25, Math.max(0.9, Number((readerScale + delta).toFixed(2))));
    setReaderScale(next);
    try { window.localStorage.setItem('dv-navigator-reader-scale', String(next)); } catch { /* Keep the setting for this session. */ }
  }

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setIsAdmin(false);
      setAdminAccessChecked(true);
      return undefined;
    }
    let active = true;
    setAdminAccessChecked(false);
    supabase.rpc('is_dv_admin').then(({ data, error }) => {
      if (!active) return;
      setIsAdmin(!error && Boolean(data));
      setAdminAccessChecked(true);
    }).catch(() => {
      if (!active) return;
      setIsAdmin(false);
      setAdminAccessChecked(true);
    });
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!photoPreviewUrl) return undefined;
    return () => URL.revokeObjectURL(photoPreviewUrl);
  }, [photoPreviewUrl]);

  useEffect(() => {
    if (!photoExportUrl) return undefined;
    return () => URL.revokeObjectURL(photoExportUrl);
  }, [photoExportUrl]);

  useEffect(() => {
    if (!supabase) {
      setTelegramAuthStatus('error');
      setAuthMessage('Не настроено подключение к Supabase.');
      return undefined;
    }

    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) setSession(nextSession || null);
    });

    async function bootTelegramAuth() {
      const telegramApp = window.Telegram?.WebApp;
      telegramApp?.ready?.();
      telegramApp?.expand?.();
      const initData = telegramApp?.initData || '';

      if (!initData) {
        setTelegramAuthStatus('not_telegram');
        setAuthMessage('Для входа откройте DV Navigator через кнопку меню в @DVNavigatorAppBot.');
        const { data } = await supabase.auth.getSession();
        if (active && data?.session && data.session.user?.user_metadata?.auth_provider !== 'telegram') {
          await supabase.auth.signOut();
        }
        return;
      }

      setTelegramAuthStatus('authenticating');
      setAuthMessage('Проверяем подлинность аккаунта Telegram…');
      const result = await signInWithTelegram(supabase);
      if (!active) return;
      if (!result.ok) {
        setTelegramAuthStatus('error');
        setAuthMessage(result.error || 'Не удалось войти через Telegram.');
        return;
      }
      setTelegramUser(result.telegram);
      setSession(result.session);
      setTelegramAuthStatus('authenticated');
      setAuthMessage('Вы вошли через Telegram.');
    }

    supabase.auth.getSession().then(({ data }) => {
      if (active && data?.session?.user?.user_metadata?.auth_provider === 'telegram') setSession(data.session);
    });
    bootTelegramAuth();

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function loginWithTelegram() {
    if (!supabase) return setAuthMessage('Supabase не подключён.');
    setLoading(true);
    setTelegramAuthStatus('authenticating');
    const result = await signInWithTelegram(supabase);
    setLoading(false);
    if (!result.ok) {
      setTelegramAuthStatus(result.outsideTelegram ? 'not_telegram' : 'error');
      setAuthMessage(result.error);
      return;
    }
    setTelegramUser(result.telegram);
    setSession(result.session);
    setTelegramAuthStatus('authenticated');
    setAuthMessage('Вход через Telegram выполнен.');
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
    if (!supabase || !session?.user?.id) {
      setCheckedTasks([]);
      return undefined;
    }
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
    if (!supabase || !session?.user?.id) {
      setEligibilityHistory([]);
      return undefined;
    }
    let active = true;
    async function loadEligibilityHistory() {
      const { data, error } = await supabase
        .from('user_eligibility_checks')
        .select('id,cycle,overall_status,result,created_at')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(5);
      if (!active) return;
      if (error) {
        setEligibilityHistoryMessage('История проверок пока недоступна. Проверьте, что установлена миграция Eligibility Checker.');
        return;
      }
      setEligibilityHistoryMessage('');
      setEligibilityHistory(data || []);
    }
    loadEligibilityHistory();
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!supabase || !session?.user?.id || !hasWinnerPlusAccess) {
      setWinnerProfile({ cycle: 'DV-2027', case_stage: 'selected', interview_country: '', interview_city: '', interview_date: '', applicants_count: 1 });
      setWinnerChecklist([]);
      setWinnerMessage('');
      setWinnerLoading(false);
      return undefined;
    }

    let active = true;
    async function loadWinnerProfile() {
      setWinnerLoading(true);
      const { data, error } = await supabase
        .from('dv_winner_profiles')
        .select('cycle,case_stage,interview_country,interview_city,interview_date,applicants_count')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (!active) return;
      if (error) {
        setWinnerMessage('Чтобы сохранять маршрут в облаке, установите миграцию WINNER_CENTER.sql в Supabase.');
      } else if (data) {
        setWinnerProfile({
          cycle: data.cycle || 'DV-2027',
          case_stage: data.case_stage || 'selected',
          interview_country: data.interview_country || '',
          interview_city: data.interview_city || '',
          interview_date: data.interview_date || '',
          applicants_count: data.applicants_count || 1,
        });
        setWinnerMessage('Ваш маршрут загружен из облачного профиля.');
      } else {
        setWinnerMessage('Настройте маршрут после отбора и сохраните его в профиле.');
      }
      setWinnerLoading(false);
    }
    loadWinnerProfile();
    return () => { active = false; };
  }, [session?.user?.id, hasWinnerPlusAccess]);

  useEffect(() => {
    if (!supabase || !session?.user?.id || !hasWinnerPlusAccess) {
      setWinnerChecklist([]);
      return undefined;
    }
    let active = true;
    async function loadWinnerChecklist() {
      const { data, error } = await supabase
        .from('dv_winner_checklist_items')
        .select('task_key')
        .eq('user_id', session.user.id)
        .eq('cycle', winnerProfile.cycle);
      if (!active) return;
      if (error) {
        setWinnerMessage('Не удалось загрузить чек-лист. Проверьте миграцию WINNER_CENTER.sql и права доступа.');
        return;
      }
      setWinnerChecklist((data || []).map(item => item.task_key));
    }
    loadWinnerChecklist();
    return () => { active = false; };
  }, [session?.user?.id, winnerProfile.cycle, hasWinnerPlusAccess]);

  async function refreshPremiumData(showErrors = false) {
    if (!supabase || !session?.user?.id) {
      setPremiumProducts([]);
      setPremiumEntitlements([]);
      setPremiumOrders([]);
      return;
    }
    setPremiumLoading(true);
    const nowIso = new Date().toISOString();
    const [productsResult, entitlementsResult, ordersResult] = await Promise.all([
      supabase.from('dv_products').select('product_key,title,description,tier,price_stars,duration_days,features,active,sort_order').eq('active', true).order('sort_order', { ascending: true }),
      supabase.from('dv_user_entitlements').select('tier,starts_at,expires_at').eq('user_id', session.user.id).gt('expires_at', nowIso),
      supabase.from('dv_payment_orders').select('id,product_key,amount_stars,status,created_at,paid_at').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(10),
    ]);
    if (!productsResult.error) setPremiumProducts(productsResult.data || []);
    if (!entitlementsResult.error) setPremiumEntitlements(entitlementsResult.data || []);
    else setPremiumEntitlements([]);
    if (!ordersResult.error) setPremiumOrders(ordersResult.data || []);
    const migrationError = productsResult.error || entitlementsResult.error || ordersResult.error;
    if (showErrors && migrationError) {
      setPremiumMessage('Не удалось загрузить тарифы или историю. Проверьте, что миграция PREMIUM_STARS.sql выполнена в Supabase.');
    }
    setPremiumLoading(false);
  }

  useEffect(() => {
    if (!session?.user?.id) {
      setPremiumProducts([]);
      setPremiumEntitlements([]);
      setPremiumOrders([]);
      return undefined;
    }
    refreshPremiumData(true);
    return undefined;
  }, [session?.user?.id]);

  useEffect(() => {
    if (!hasWinnerPlusAccess || !session?.access_token) {
      setWinnerContent(null);
      setWinnerContentError('');
      setWinnerContentLoading(false);
      return undefined;
    }
    let active = true;
    async function loadWinnerContent() {
      setWinnerContentLoading(true);
      setWinnerContentError('');
      try {
        const response = await fetch('/api/winner-center/content', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.ok || !payload?.groups || !payload?.sections || !payload?.stageOptions) {
          throw new Error(payload?.error || 'Не удалось подтвердить доступ к Winner Center.');
        }
        if (active) setWinnerContent(payload);
      } catch (error) {
        if (active) {
          setWinnerContent(null);
          setWinnerContentError(error?.message || 'Не удалось загрузить Winner Center.');
        }
      } finally {
        if (active) setWinnerContentLoading(false);
      }
    }
    loadWinnerContent();
    return () => { active = false; };
  }, [session?.access_token, hasWinnerPlusAccess, winnerContentRetry]);

  useEffect(() => {
    if (!hasPremiumAccess || !session?.access_token) {
      setPremiumLibraryGuides([]);
      setPremiumLibraryNotice(null);
      setPremiumLibraryError('');
      setPremiumLibraryLoading(false);
      return undefined;
    }
    let active = true;
    async function loadPremiumLibrary() {
      setPremiumLibraryLoading(true);
      setPremiumLibraryError('');
      try {
        const response = await fetch('/api/premium/library', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.ok || !Array.isArray(payload.guides)) {
          throw new Error(payload?.error || 'Не удалось подтвердить платный доступ.');
        }
        if (active) {
          setPremiumLibraryGuides(payload.guides);
          setPremiumLibraryNotice(payload.currentNotice || null);
        }
      } catch (error) {
        if (active) {
          setPremiumLibraryGuides([]);
          setPremiumLibraryNotice(null);
          setPremiumLibraryError(error?.message || 'Не удалось загрузить материалы.');
        }
      } finally {
        if (active) setPremiumLibraryLoading(false);
      }
    }
    loadPremiumLibrary();
    return () => { active = false; };
  }, [session?.access_token, hasPremiumAccess]);

  const greeting = displayName.trim() || session?.user?.user_metadata?.name || telegramUser?.first_name || 'друг';
  const currentProgram = programs[0] || null;
  const newsCycles = useMemo(() => [...new Set(news.map(item => item.cycle).filter(Boolean))].sort().reverse(), [news]);
  const filteredNews = useMemo(
    () => newsCycleFilter === 'all' ? news : news.filter(item => item.cycle === newsCycleFilter),
    [news, newsCycleFilter]
  );
  const normalizedLibrarySearch = librarySearch.trim();
  const librarySearchResults = useMemo(() => findLibrarySearchResults(premiumLibraryGuides, normalizedLibrarySearch), [premiumLibraryGuides, normalizedLibrarySearch]);
  const winnerSections = winnerContent?.sections || [];
  const winnerTaskGroups = winnerContent?.groups || {};
  const winnerStageOptions = winnerContent?.stageOptions || [];
  const winnerAllTasks = Object.values(winnerTaskGroups).flatMap(group => group.items || []);
  const winnerProgress = getWinnerProgress(winnerChecklist, winnerAllTasks);
  const winnerCurrentGroup = winnerTaskGroups[winnerTab] || winnerTaskGroups.overview || { eyebrow: '', title: '', description: '', notice: '', sources: [], items: [] };
  const winnerGroupProgress = getWinnerProgress(winnerChecklist, winnerCurrentGroup.items);
  const preparationJourney = useMemo(
    () => buildPreparationJourney(tasks, checkedTasks, eligibilityHistory[0], eligibilityForm.cycle),
    [checkedTasks, eligibilityHistory, eligibilityForm.cycle]
  );
  const winnerJourney = useMemo(
    () => hasWinnerPlusAccess && winnerContent
      ? buildWinnerJourney({
          stage: winnerProfile.case_stage,
          stageOptions: winnerStageOptions,
          groups: winnerTaskGroups,
          completedTaskIds: winnerChecklist,
        })
      : null,
    [hasWinnerPlusAccess, winnerContent, winnerProfile.case_stage, winnerStageOptions, winnerTaskGroups, winnerChecklist]
  );
  const personalJourney = winnerJourney || preparationJourney;

  function openJourney(journey) {
    if (!journey) return;
    if (journey.targetSection === 'winner') {
      setWinnerTab(journey.targetTab || 'overview');
    }
    navigateToSection(journey.targetSection);
  }

  function openPersonalJourney() {
    openJourney(personalJourney);
  }

  async function buyPremiumProduct(productKey) {
    if (!session?.access_token) {
      setPremiumMessage('Сначала откройте Mini App через Telegram и войдите в свой профиль.');
      return;
    }
    if (!premiumTermsAccepted) {
      setPremiumMessage('Перед покупкой подтвердите, что прочитали условия предоставления цифрового доступа.');
      return;
    }
    const telegramApp = window.Telegram?.WebApp;
    if (!telegramApp?.openInvoice) {
      setPremiumMessage('Оплата доступна только внутри Telegram Mini App. Откройте @DVNavigatorAppBot и запустите приложение через кнопку меню.');
      return;
    }
    setPremiumBusyKey(productKey);
    setPremiumMessage('Создаём защищённый счёт Telegram Stars…');
    try {
      const response = await fetch('/api/telegram/stars/invoice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        cache: 'no-store',
        body: JSON.stringify({ productKey, termsAccepted: true }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok || !payload?.invoiceUrl) {
        setPremiumMessage(payload?.error || 'Не удалось создать счёт. Попробуйте позже.');
        setPremiumBusyKey('');
        return;
      }
      setPremiumMessage('Счёт создан. Завершите оплату в окне Telegram.');
      telegramApp.openInvoice(payload.invoiceUrl, (status) => {
        if (status === 'paid') {
          setPremiumMessage('Telegram сообщил об оплате. Проверяем подтверждение и активируем доступ…');
          window.setTimeout(() => refreshPremiumData(true), 1200);
          window.setTimeout(() => refreshPremiumData(true), 4000);
        } else if (status === 'cancelled') {
          setPremiumMessage('Оплата отменена. Никаких списаний не произведено.');
        } else if (status === 'failed') {
          setPremiumMessage('Telegram не завершил платёж. Попробуйте ещё раз или обратитесь в поддержку.');
        } else {
          setPremiumMessage('Окно оплаты закрыто. Статус заказа можно проверить в истории покупок.');
        }
        setPremiumBusyKey('');
      });
    } catch {
      setPremiumMessage('Не удалось связаться с сервером платежей. Проверьте интернет и повторите попытку.');
      setPremiumBusyKey('');
    }
  }

  async function saveWinnerProfile(event) {
    event.preventDefault();
    if (!hasWinnerPlusAccess) {
      setWinnerMessage('Для персонального маршрута нужен активный Winner Plus.');
      navigateToSection('premium');
      return;
    }
    if (!supabase || !session?.user?.id) {
      setWinnerMessage('Откройте приложение через Telegram, чтобы сохранить личный маршрут.');
      return;
    }
    if (!/^DV-\d{4}$/.test(winnerProfile.cycle.trim())) {
      setWinnerMessage('Укажите программный год в формате DV-2027.');
      return;
    }
    const count = Number(winnerProfile.applicants_count);
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      setWinnerMessage('Количество заявителей должно быть от 1 до 20.');
      return;
    }
    setWinnerSaving(true);
    const payload = {
      user_id: session.user.id,
      cycle: winnerProfile.cycle.trim().toUpperCase(),
      case_stage: winnerProfile.case_stage,
      interview_country: winnerProfile.interview_country.trim(),
      interview_city: winnerProfile.interview_city.trim(),
      interview_date: winnerProfile.interview_date || null,
      applicants_count: count,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('dv_winner_profiles').upsert(payload, { onConflict: 'user_id' });
    setWinnerSaving(false);
    setWinnerMessage(error ? `Не удалось сохранить маршрут: ${error.message}` : 'Маршрут победителя сохранён в облаке.');
  }

  async function toggleWinnerTask(taskKey) {
    if (!hasWinnerPlusAccess) {
      setWinnerMessage('Для сохранения чек-листа нужен активный Winner Plus.');
      navigateToSection('premium');
      return;
    }
    if (!supabase || !session?.user?.id) {
      setWinnerMessage('Войдите через Telegram, чтобы сохранять выполнение пунктов.');
      return;
    }

    try {
      await winnerChecklistState.toggle(taskKey, async (isChecked) => {
        const query = supabase.from('dv_winner_checklist_items');
        const result = isChecked
          ? await query.upsert({
              user_id: session.user.id,
              cycle: winnerProfile.cycle,
              task_key: taskKey,
              is_done: true,
              completed_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }, { onConflict: 'user_id,cycle,task_key' })
          : await query.delete()
              .eq('user_id', session.user.id)
              .eq('cycle', winnerProfile.cycle)
              .eq('task_key', taskKey);
        if (result.error) throw result.error;
      });
      setWinnerMessage('Прогресс чек-листа сохранён.');
    } catch (error) {
      setWinnerMessage(`Не удалось сохранить пункт: ${error?.message || 'ошибка сети'}. Отметка восстановлена.`);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!supabase || !session?.user?.id) return;
    setLoading(true);
    const { error } = await supabase.from('user_profiles').upsert({ id: session.user.id, display_name: displayName.trim(), updated_at: new Date().toISOString() });
    setLoading(false);
    setAuthMessage(error ? `Не удалось сохранить профиль: ${error.message}` : 'Имя сохранено в облаке.');
  }

  async function toggleTask(taskId) {
    const persist = supabase && session?.user?.id
      ? async (isChecked) => {
          const query = supabase.from('user_checklist_items');
          const result = isChecked
            ? await query.upsert({
                user_id: session.user.id,
                cycle: 'current',
                task_key: taskId,
                is_done: true,
                updated_at: new Date().toISOString(),
              }, { onConflict: 'user_id,cycle,task_key' })
            : await query.delete()
                .eq('user_id', session.user.id)
                .eq('cycle', 'current')
                .eq('task_key', taskId);
          if (result.error) throw result.error;
        }
      : undefined;

    try {
      const result = await preparationChecklist.toggle(taskId, persist);
      if (result.persisted) setJourneyMessage('Прогресс сохранён в вашем профиле.');
    } catch (error) {
      setJourneyMessage(`Не удалось сохранить прогресс: ${error?.message || 'ошибка сети'}. Отметка восстановлена.`);
    }
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setTelegramUser(null);
    setTelegramAuthStatus('signed_out');
    setAuthMessage('Вы вышли из аккаунта Telegram. Чтобы войти снова, откройте приложение через бота.');
  }

  async function inspectPhoto(file) {
    setPhotoResult(null);
    setPhotoMeta(null);
    setPhotoVisualReport(null);
    setPhotoVisionMessage('');
    setPhotoExportUrl('');
    setPhotoExportBlob(null);
    setPhotoDownloadMessage('');
    setPhotoExportMeta(null);
    setPhotoExportMessage('');
    setPhotoSelfChecks([]);
    setPhotoPreviewUrl('');
    if (!file) return;

    setPhotoInspectionBusy(true);
    const nameLooksJpeg = /\.(jpe?g)$/i.test(file.name || '');
    let jpegSignature = false;
    let dimensions = { width: null, height: null, readable: false };
    let previewUrl = '';
    let loadedImage = null;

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
        dimensions = imageInfo;
        loadedImage = imageInfo.image;
        if (dimensions.readable) setPhotoPreviewUrl(previewUrl);
        else {
          URL.revokeObjectURL(previewUrl);
          previewUrl = '';
        }
      }

      const evaluation = evaluatePhotoMetadata({
        jpegSignature: jpegSignature && nameLooksJpeg,
        sizeBytes: file.size,
        width: dimensions.width,
        height: dimensions.height,
        readable: dimensions.readable,
      });

      setPhotoMeta({
        name: file.name,
        size: file.size,
        type: file.type || 'не определён браузером',
        width: dimensions.width,
        height: dimensions.height,
        readable: dimensions.readable,
      });
      setPhotoResult(evaluation);

      if (loadedImage) {
        let pixelMetrics = null;
        let faceDetection = { available: false, faceCount: 0, landmarks: null, blendshapes: [] };
        try {
          faceDetection = await detectPhotoFace(loadedImage);
          if (faceDetection.faceCount === 1) {
            setPhotoVisionMessage('Найдено одно лицо. Геометрия и выражение оценены непосредственно в браузере.');
          } else if (faceDetection.faceCount > 1) {
            setPhotoVisionMessage('Обнаружено несколько лиц. Для DV нужен отдельный снимок каждого заявителя.');
          } else {
            setPhotoVisionMessage('Лицо не распознано. Попробуйте чёткий снимок анфас или сверьте композицию вручную.');
          }
        } catch {
          setPhotoVisionMessage('AI-модель не загрузилась. Анализ света и резкости доступен, а положение лица проверьте вручную.');
        }

        try {
          pixelMetrics = analyzePhotoPixels(loadedImage, faceDetection.landmarks);
        } catch (pixelError) {
          setPhotoVisionMessage(current => (current ? current + ' ' : '') + 'Не удалось выполнить анализ света, резкости и бликов: ' + (pixelError?.message || 'ошибка браузера') + '.');
        }

        let segmentation = { available: false };
        try {
          segmentation = await analyzePhotoSegmentation(loadedImage, faceDetection.landmarks);
          if (segmentation.available) {
            setPhotoVisionMessage(current => current + ' Отдельно проверены контур волос и участки фона.');
          }
        } catch {
          // Face landmarks and pixel metrics remain available as a safe fallback.
        }

        setPhotoVisualReport(evaluatePhotoVisual({
          faceDetectionAvailable: faceDetection.available,
          faceCount: faceDetection.faceCount,
          landmarks: faceDetection.landmarks,
          blendshapes: faceDetection.blendshapes,
          pixelMetrics,
          segmentation,
        }));
      }
    } catch (error) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPhotoMeta({ name: file.name, size: file.size, type: file.type || 'не определён браузером' });
      setPhotoResult({
        technicalStatus: 'fail',
        passedCount: 0,
        checks: [{ id: 'read', label: 'Чтение файла', passed: false, detail: 'Не удалось прочитать файл в браузере. Попробуйте сохранить фотографию как JPEG и выбрать её снова.' }],
      });
    } finally {
      setPhotoInspectionBusy(false);
    }
  }

  async function inspectPhotoBatch(files) {
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;
    const limitedFiles = selectedFiles.slice(0, 8);
    setPhotoBatchResults([]);
    setPhotoBatchTotal(limitedFiles.length);
    setPhotoBatchMessage(selectedFiles.length > limitedFiles.length
      ? 'Выбраны первые 8 файлов. Для остальных запустите следующую проверку.'
      : 'Проверяем фотографии по очереди. Файлы остаются на этом устройстве.');
    setPhotoBatchBusy(true);
    let faceModelAvailable = true;
    let segmentationModelAvailable = true;
    const results = [];

    for (let index = 0; index < limitedFiles.length; index += 1) {
      const file = limitedFiles[index];
      let objectUrl = '';
      try {
        const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
        const hasJpegSignature = signature.length === 3
          && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
        const hasJpegName = /\.(jpe?g)$/i.test(file.name || '');
        let image = null;
        let width = null;
        let height = null;
        if (hasJpegSignature && hasJpegName && file.size <= 25 * 1024 * 1024) {
          objectUrl = URL.createObjectURL(file);
          const loaded = await new Promise(resolve => {
            const candidate = new Image();
            candidate.onload = () => resolve(candidate);
            candidate.onerror = () => resolve(null);
            candidate.src = objectUrl;
          });
          image = loaded;
          width = loaded?.naturalWidth || null;
          height = loaded?.naturalHeight || null;
        }

        const technical = evaluatePhotoMetadata({
          jpegSignature: hasJpegSignature && hasJpegName,
          sizeBytes: file.size,
          width,
          height,
          readable: Boolean(image),
        });

        let visual = null;
        let pixelMetrics = null;
        let vision = { available: false, faceCount: 0, landmarks: null, blendshapes: [] };
        if (image) {
          if (faceModelAvailable) {
            try {
              vision = await detectPhotoFace(image);
            } catch {
              faceModelAvailable = false;
            }
          }
          try {
            pixelMetrics = analyzePhotoPixels(image, vision.landmarks);
          } catch {
            // Keep the remaining checks available if the browser cannot sample pixels.
          }
          let segmentation = { available: false };
          if (segmentationModelAvailable) {
            try {
              segmentation = await analyzePhotoSegmentation(image, vision.landmarks);
            } catch {
              segmentationModelAvailable = false;
            }
          }
          visual = evaluatePhotoVisual({
            faceDetectionAvailable: vision.available,
            faceCount: vision.faceCount,
            landmarks: vision.landmarks,
            blendshapes: vision.blendshapes,
            pixelMetrics,
            segmentation,
          });
        }

        results.push({
          id: file.name + '-' + index,
          name: file.name || ('Фото ' + (index + 1)),
          size: file.size,
          width,
          height,
          technicalStatus: technical.technicalStatus,
          technicalPassed: technical.passedCount,
          technicalTotal: technical.checks.length,
          visualStatus: visual?.visualStatus || 'unknown',
          visualPassed: visual?.passedCount || 0,
          visualWarnings: visual?.warningCount || 0,
          visualUnknown: visual?.unknownCount || 0,
          checks: visual?.checks || [],
          note: image
            ? (vision.available
              ? (vision.faceCount === 1 ? 'Обнаружено одно лицо.' : vision.faceCount > 1 ? 'Несколько лиц: нужен отдельный снимок каждого человека.' : 'Лицо не распознано.')
              : 'AI-модель недоступна; показана только доступная проверка качества.')
            : 'Файл не удалось открыть как JPEG. Проверьте расширение, формат или размер файла.',
        });
      } catch {
        results.push({
          id: file.name + '-' + index,
          name: file.name || ('Фото ' + (index + 1)),
          size: file.size,
          technicalStatus: 'fail',
          technicalPassed: 0,
          technicalTotal: 3,
          technicalIssues: ['Не удалось прочитать или проверить технические параметры файла.'],
          visualStatus: 'unknown',
          visualPassed: 0,
          visualWarnings: 0,
          visualUnknown: 0,
          checks: [],
          note: 'Не удалось обработать этот файл в браузере.',
        });
      } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
      setPhotoBatchResults([...results]);
    }

    setPhotoBatchBusy(false);
    setPhotoBatchMessage('Проверка завершена: ' + results.length + ' фото обработано. Сверьте предупреждения и ручные требования для каждого человека.');
  }

  async function downloadDvPhoto() {
    const blob = photoExportBlob;
    if (!blob) {
      setPhotoDownloadMessage('Сначала сформируйте фотографию.');
      return;
    }
    const file = new File([blob], 'dv-photo-600x600.jpg', { type: 'image/jpeg', lastModified: Date.now() });
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        let canShareFiles = true;
        if (typeof navigator.canShare === 'function') canShareFiles = navigator.canShare({ files: [file] });
        if (canShareFiles) {
          await navigator.share({ files: [file], title: 'DV photo 600 × 600', text: 'Готовая фотография для DV Lottery' });
          setPhotoDownloadMessage('Открылось системное меню. Выберите «Сохранить изображение» или «Сохранить в Файлы».');
          return;
        }
      }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = 'dv-photo-600x600.jpg';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      setPhotoDownloadMessage('Команда скачивания отправлена. Если браузер открыл фото, воспользуйтесь меню браузера «Поделиться» → «Сохранить в Файлы».');
    } catch (error) {
      if (error?.name === 'AbortError') setPhotoDownloadMessage('Сохранение отменено. Нажмите кнопку ещё раз, чтобы открыть меню сохранения.');
      else setPhotoDownloadMessage('Не удалось открыть меню сохранения. Попробуйте открыть DV Navigator в Safari или Chrome и повторить.');
    }
  }

  async function exportDvPhoto() {
    setPhotoExportMessage('');
    setPhotoExportUrl('');
    setPhotoExportMeta(null);
    if (!photoPreviewUrl || !photoMeta?.readable || !photoVisualReport?.landmarks) {
      setPhotoExportMessage('Для умного кадрирования нужно распознать одно лицо на фотографии.');
      return;
    }
    if (photoMeta.width < 600 || photoMeta.height < 600) {
      setPhotoExportMessage('Исходное изображение меньше 600 px по одной из сторон. Увеличение не добавит детализации — выберите более качественный оригинал.');
      return;
    }

    try {
      const image = await new Promise((resolve, reject) => {
        const loaded = new Image();
        loaded.onload = () => resolve(loaded);
        loaded.onerror = () => reject(new Error('Не удалось повторно открыть исходное изображение.'));
        loaded.src = photoPreviewUrl;
      });
      const crop = getPhotoCropPlan(photoVisualReport.landmarks, image.naturalWidth, image.naturalHeight, photoVisualReport.segmentation);
      if (!crop) {
        setPhotoExportMessage('Для автоматического кадрирования не хватает свободного пространства вокруг головы. Сделайте снимок с большим запасом по краям.');
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 600;
      const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
      if (!context) throw new Error('Браузер не поддерживает подготовку JPEG.');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 600, 600);
      context.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, 600, 600);

      let outputBlob = null;
      let outputQuality = 0.94;
      for (const quality of [0.94, 0.9, 0.86, 0.82, 0.78, 0.74, 0.7]) {
        outputBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        outputQuality = quality;
        if (outputBlob && outputBlob.size <= PHOTO_MAX_BYTES) break;
      }
      if (!outputBlob || outputBlob.size > PHOTO_MAX_BYTES) {
        setPhotoExportMessage('Не удалось уменьшить файл до 240 kB без чрезмерного сжатия. Попробуйте исходник с более чистым фоном и меньшим шумом.');
        return;
      }

      // Re-open the exact JPEG that will be downloaded and repeat both file and
      // visual checks after cropping/compression, not just on the source image.
      const header = new Uint8Array(await outputBlob.slice(0, 3).arrayBuffer());
      const jpegSignature = header.length === 3
        && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
      const technicalReport = evaluatePhotoMetadata({
        jpegSignature,
        sizeBytes: outputBlob.size,
        width: 600,
        height: 600,
        readable: true,
      });
      if (technicalReport.technicalStatus !== 'pass') {
        setPhotoExportMessage('Финальная техническая проверка не пройдена. Файл не предлагается для сохранения; попробуйте другой исходный JPEG.');
        return;
      }

      const auditUrl = URL.createObjectURL(outputBlob);
      let exportedImage;
      try {
        exportedImage = await new Promise((resolve, reject) => {
          const loaded = new Image();
          loaded.onload = () => resolve(loaded);
          loaded.onerror = () => reject(new Error('Не удалось открыть готовый JPEG для повторной проверки.'));
          loaded.src = auditUrl;
        });
      } finally {
        URL.revokeObjectURL(auditUrl);
      }

      let outputVision = { available: false, faceCount: 0, landmarks: null, blendshapes: [] };
      try {
        outputVision = await detectPhotoFace(exportedImage);
      } catch {
        // Keep the file checks, but make unavailable visual analysis explicit.
      }
      let outputPixelMetrics = null;
      try {
        outputPixelMetrics = analyzePhotoPixels(exportedImage, outputVision.landmarks);
      } catch {
        // Missing pixel metrics remain unverified in the final audit.
      }
      let outputSegmentation = { available: false };
      try {
        outputSegmentation = await analyzePhotoSegmentation(exportedImage, outputVision.landmarks);
      } catch {
        // Missing segmentation remains an explicit manual review item.
      }
      const outputVisualReport = evaluatePhotoVisual({
        faceDetectionAvailable: outputVision.available,
        faceCount: outputVision.faceCount,
        landmarks: outputVision.landmarks,
        blendshapes: outputVision.blendshapes,
        pixelMetrics: outputPixelMetrics,
        segmentation: outputSegmentation,
      });
      const compressionRatio = (600 * 600 * 3) / outputBlob.size;
      const audit = buildPhotoExportAudit({
        technicalReport,
        visualReport: outputVisualReport,
        compressionRatio,
      });
      const downloadAllowed = audit.technicalStatus === 'pass' && compressionRatio <= 20;

      setPhotoExportBlob(downloadAllowed ? outputBlob : null);
      setPhotoDownloadMessage('');
      setPhotoExportUrl(URL.createObjectURL(outputBlob));
      setPhotoExportMeta({
        size: outputBlob.size,
        quality: outputQuality,
        width: 600,
        height: 600,
        compressionRatio,
        downloadAllowed,
        ...audit,
      });
      setPhotoExportMessage(downloadAllowed
        ? 'Готово: создан JPEG 600 × 600 px и повторно проверен после кадрирования и сжатия. Неопределённые визуальные параметры отмечены отдельно; ретушь и изменение внешности не применялись.'
        : 'Файл сформирован для просмотра, но не соответствует одному из технических параметров и не будет предложен для сохранения. Проверьте предупреждения ниже.');
    } catch (error) {
      setPhotoExportMessage(error?.message || 'Не удалось сформировать и проверить файл. Попробуйте другой JPEG.');
    }
  }

  function togglePhotoSelfCheck(checkId) {
    setPhotoSelfChecks(current => current.includes(checkId)
      ? current.filter(item => item !== checkId)
      : [...current, checkId]);
  }

  function resetPhotoCheck() {
    setPhotoResult(null);
    setPhotoMeta(null);
    setPhotoPreviewUrl('');
    setPhotoVisualReport(null);
    setPhotoVisionMessage('');
    setPhotoExportUrl('');
    setPhotoExportMeta(null);
    setPhotoExportMessage('');
    setPhotoSelfChecks([]);
  }

  function updateEligibilityField(field, value) {
    setEligibilityForm(current => ({ ...current, [field]: value }));
    setEligibilityResult(null);
    setEligibilityError('');
  }

  async function runEligibilityCheck() {
    if (!eligibilityForm.birthCountry) {
      setEligibilityError('Выберите страну рождения.');
      setEligibilityStep(0);
      return;
    }
    if (!eligibilityForm.education) {
      setEligibilityError('Укажите сведения об образовании.');
      setEligibilityStep(2);
      return;
    }
    setEligibilitySaving(true);
    setEligibilityError('');
    let cycleConfig = null;
    let configError = '';
    if (supabase) {
      const { data, error } = await supabase
        .from('dv_cycle_country_lists')
        .select('cycle,is_verified,excluded_country_codes,source_url,last_verified_at,notes')
        .eq('cycle', eligibilityForm.cycle)
        .maybeSingle();
      cycleConfig = data || null;
      if (error) configError = error.message;
    } else {
      configError = 'Supabase не подключён.';
    }

    const assessment = evaluateDvEligibility(eligibilityForm, cycleConfig, configError);
    const countryAssessment = assessment.country;
    const qualificationAssessment = assessment.qualification;
    const overallStatus = assessment.overallStatus;
    const result = {
      ...assessment,
      cycleListLastVerifiedAt: cycleConfig?.last_verified_at || null,
      cycleListSource: cycleConfig?.source_url || OFFICIAL_DV_INSTRUCTIONS,
      checkedAt: new Date().toISOString(),
    };
    setEligibilityResult(result);

    if (saveEligibilityToProfile && session?.user?.id && supabase) {
      const { error } = await supabase.from('user_eligibility_checks').insert({
        user_id: session.user.id,
        cycle: eligibilityForm.cycle,
        answers: eligibilityForm,
        overall_status: overallStatus,
        country_status: countryAssessment.status,
        qualification_status: qualificationAssessment.status,
        result,
      });
      if (error) {
        setEligibilityError(`Результат рассчитан, но не сохранён: ${error.message}`);
      } else {
        const { data } = await supabase.from('user_eligibility_checks').select('id,cycle,overall_status,result,created_at').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(5);
        setEligibilityHistory(data || []);
      }
    } else if (saveEligibilityToProfile && !session?.user?.id) {
      setEligibilityError('Результат рассчитан. Чтобы сохранить его в истории, откройте Mini App и войдите через Telegram.');
    }
    setEligibilitySaving(false);
  }

  function resetEligibilityCheck() {
    setEligibilityForm({ ...EMPTY_ELIGIBILITY_FORM });
    setEligibilityStep(0);
    setEligibilityResult(null);
    setEligibilityError('');
  }

  const statusTone = currentProgram?.status === 'visa_issuance_paused' ? 'warning' : currentProgram?.status === 'registration_open' ? 'positive' : 'neutral';
  const photoLandmarks = photoVisualReport?.landmarks;
  const photoAnalysisInsights = photoVisualReport ? buildPhotoAnalysisInsights(photoVisualReport) : null;

  const activeNavId = ['eligibility', 'photo', 'news', 'documents', 'assistant'].includes(section) ? 'tools' : section === 'winner' ? 'preparation' : section === 'premium' ? 'library' : section;
  const latestEntitlementExpiry = premiumEntitlements
    .filter(item => item.expires_at && new Date(item.expires_at).getTime() > accessClock)
    .sort((a, b) => new Date(b.expires_at) - new Date(a.expires_at))[0]?.expires_at;

  const selectedCycle = personalJourney.type === 'winner'
    ? winnerProfile.cycle || 'DV-2027'
    : eligibilityForm.cycle || 'DV-2027';
  const mobileHeader = (() => {
    switch (section) {
      case 'home':
        return {
          eyebrow: selectedCycle + ' · ЛИЧНЫЙ МАРШРУТ',
          title: 'Ваш маршрут DV',
          description: 'Следующий шаг: ' + personalJourney.stageTitle,
          progress: personalJourney.progress,
        };
      case 'tools':
        return {
          eyebrow: 'DV NAVIGATOR',
          title: 'Инструменты DV',
          description: 'Проверка участия, фото, документов и AI-помощник',
        };
      case 'preparation':
        return {
          eyebrow: 'ЛИЧНЫЙ ПЛАН · ' + selectedCycle,
          title: 'Мой план',
          description: preparationJourney.completed + ' из ' + preparationJourney.total + ' шагов выполнено',
          progress: preparationJourney.progress,
        };
      case 'eligibility':
        return {
          eyebrow: 'ПРЕДВАРИТЕЛЬНАЯ ОЦЕНКА · ' + (eligibilityForm.cycle || 'DV-2027'),
          title: 'Проверка участия',
          description: 'Страна допуска, образование и квалификация',
        };
      case 'photo':
        return {
          eyebrow: 'PHOTO CHECKER',
          title: 'Проверка фото',
          description: 'Анализ выполняется на устройстве · без загрузки снимка',
        };
      case 'documents':
        return {
          eyebrow: 'DOCUMENT READINESS · ' + selectedCycle,
          title: 'Проверка документов',
          description: 'Форматы файлов и личный список документов',
        };
      case 'assistant':
        return {
          eyebrow: 'DV NAVIGATOR AI',
          title: 'AI-помощник',
          description: session && Number.isFinite(aiQuotaSnapshot?.remaining)
            ? 'Осталось ' + aiQuotaSnapshot.remaining + ' из 15 вопросов сегодня'
            : 'Ответы со ссылками на официальные источники',
        };
      case 'winner':
        return {
          eyebrow: 'WINNER CENTER · ' + selectedCycle,
          title: 'После отбора',
          description: winnerProgress.completed + ' из ' + winnerProgress.total + ' шагов текущего маршрута',
          progress: winnerProgress.percent,
        };
      case 'library':
        return {
          eyebrow: 'DV NAVIGATOR LIBRARY',
          title: 'Библиотека материалов',
          description: hasPremiumAccess
            ? 'Поиск по руководствам и главам'
            : 'Руководства по документам, DS-260 и интервью',
        };
      case 'premium':
        return {
          eyebrow: 'ЛИЧНЫЙ ДОСТУП',
          title: 'Тарифы и доступ',
          description: 'Возможности аккаунта и срок действующего доступа',
        };
      case 'news':
        return {
          eyebrow: 'ЦЕНТР ОФИЦИАЛЬНЫХ ОБНОВЛЕНИЙ',
          title: 'Новости DV',
          description: (newsCycleFilter === 'all' ? 'Все программные циклы' : newsCycleFilter)
            + ' · Материалов: ' + filteredNews.length,
        };
      case 'profile':
        return {
          eyebrow: 'ЛИЧНЫЙ КАБИНЕТ',
          title: 'Профиль',
          description: session ? 'Telegram подключён · настройки и доступ' : 'Настройки, личный маршрут и вход',
        };
      default:
        return {
          eyebrow: 'DV NAVIGATOR',
          title: SECTION_LABELS[section] || 'DV Navigator',
          description: 'Ваш персональный помощник по Diversity Visa',
        };
    }
  })();

  return (
    <div className="app-shell" style={{ '--reader-scale': readerScale }}>
      <aside className="sidebar">
        <a className="brand-lockup" href="#home" onClick={(event) => { event.preventDefault(); navigateToSection('home'); }}>
          <span className="brand-mark">DV<span>.</span></span>
          <span className="brand-copy"><strong>DV Navigator</strong><small>GREEN CARD COMPANION</small></span>
        </a>

        <div className="sidebar-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="side-nav" aria-label="Основная навигация">
          {navItems.map(item => (
            <button type="button" key={item.id} className={`nav-item ${activeNavId === item.id ? 'active' : ''}`} aria-current={activeNavId === item.id ? 'page' : undefined} onClick={() => navigateToSection(item.id)}>
              <Icon name={item.icon} size={19}/><span>{item.label}</span>{activeNavId === item.id && <span className="nav-active-indicator"/>}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span className="sidebar-note-icon"><Icon name="shield" size={17}/></span>
            <strong>Информация с опорой на источники</strong>
            <p>Мы объясняем правила, но не являемся государственным сервисом или юридическим представителем.</p>
            <a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html" target="_blank" rel="noreferrer">Официальный сайт Госдепартамента <Icon name="arrow" size={13}/></a>
          </div>
          <button className={`sidebar-account ${section === 'profile' ? 'active' : ''}`} onClick={() => navigateToSection('profile')}>
            <span className="account-avatar"><Icon name="user" size={17}/></span>
            <span><strong>Мой профиль</strong><small>{session ? 'Telegram подключён' : 'Войти через Telegram'}</small></span>
            <span className="account-chevron">↗</span>
          </button>
          {adminAccessChecked && isAdmin && <a className="admin-link" href="/admin">Администрирование <span>↗</span></a>}
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-context"><span className="topbar-context-label">DV NAVIGATOR</span><span className="topbar-context-divider">/</span><span>{SECTION_LABELS[section] || 'DV Navigator'}</span></div>
          <div className="topbar-spacer"/>
          <div className="topbar-status"><span className={`status-dot ${supabaseConfigured ? 'online' : ''}`}/>{supabaseConfigured ? 'Синхронизация включена' : 'Предварительный просмотр'}</div>
          <div className="topbar-mobile-heading" aria-live="polite">
            <span className="topbar-mobile-eyebrow">{mobileHeader.eyebrow}</span>
            <div className="topbar-mobile-title" role="heading" aria-level={1}>{mobileHeader.title}</div>
            <span className="topbar-mobile-description">{mobileHeader.description}</span>
            {Number.isFinite(mobileHeader.progress) && <div className="topbar-mobile-progress" role="progressbar" aria-label="Прогресс маршрута" aria-valuemin={0} aria-valuemax={100} aria-valuenow={mobileHeader.progress}><span style={{ width: mobileHeader.progress + '%' }}/></div>}
            {section === 'news' && <div className="topbar-mobile-control topbar-mobile-filter">
              <label className="visually-hidden" htmlFor="mobile-news-cycle-filter">Фильтр новостей по циклу</label>
              <select id="mobile-news-cycle-filter" value={newsCycleFilter} onChange={event => setNewsCycleFilter(event.target.value)}>
                <option value="all">Все циклы</option>
                {newsCycles.map(cycle => <option key={cycle} value={cycle}>{cycle}</option>)}
              </select>
            </div>}
            {section === 'library' && hasPremiumAccess && <div className="topbar-mobile-control topbar-mobile-search">
              <Icon name="search" size={16}/>
              <label className="visually-hidden" htmlFor="mobile-library-search">Поиск по библиотеке</label>
              <input id="mobile-library-search" type="search" value={librarySearch} onChange={event => setLibrarySearch(event.target.value)} placeholder="Найти руководство или тему" autoComplete="off"/>
              {librarySearch && <button type="button" onClick={() => setLibrarySearch('')} aria-label="Очистить поиск">×</button>}
            </div>}
          </div>
          <button className="profile-chip" onClick={() => navigateToSection('profile')} aria-label="Открыть профиль"><span className="avatar">{greeting.slice(0, 1).toUpperCase()}</span><span>{session ? greeting : 'Мой профиль'}</span><span className="profile-chevron">⌄</span></button>
        </header>

        <div className={`content-wrap ${section !== 'home' ? 'mobile-contextual-content' : ''}`}>
          {section === 'home' && <div className={"home-dashboard " + (personalJourney.type === 'winner' ? 'is-winner' : 'is-preparation')}>
            <section className="hero-panel home-hero-focused">
              <div className="hero-copy">
                <div className="hero-kicker"><span/>{personalJourney.type === 'winner' ? ' ПЕРСОНАЛЬНЫЙ МАРШРУТ ПОСЛЕ ОТБОРА' : ' ЛИЧНЫЙ МАРШРУТ DV NAVIGATOR'}</div>
                <h1>
                  <span className="hero-title-main">{personalJourney.type === 'winner' ? 'Ваш маршрут после отбора' : 'Подготовка к DV'}</span>
                  <br/><em>{personalJourney.type === 'winner' ? 'следующий этап — по шагам.' : 'понятно и по шагам.'}</em>
                </h1>
                <p>{session ? 'Здравствуйте, ' + greeting + '. Ваш следующий шаг собран в одном месте.' : 'Проверяйте требования, готовьте документы и двигайтесь по персональному маршруту без лишней путаницы.'}</p>
                <div className="hero-actions">
                  <a className="button-primary" href={OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer">Официальные инструкции <Icon name="arrow" size={16}/></a>
                  <button type="button" className="button-ghost" onClick={() => navigateToSection('tools')}>Все инструменты</button>
                </div>
                <div className="hero-trust"><Icon name="shield" size={16}/> Независимый помощник · сверяйте решения с источниками Госдепартамента США</div>
              </div>

              <PersonalJourneyCard journey={personalJourney} onOpen={openPersonalJourney}/>
            </section>

            <section className="cycle-card" aria-label="Статус программы Diversity Visa">
              <div className="cycle-icon"><Icon name="globe" size={22}/></div>
              <div className="cycle-main">
                <span className="section-label">СТАТУС ПРОГРАММЫ</span>
                <h2>{currentProgram?.cycle || 'Diversity Visa Program'}</h2>
                <p>{currentProgram?.summary || 'Следите за объявлениями и проверяйте актуальные требования на официальном сайте Госдепартамента США.'}</p>
                {currentProgram?.official_url && <a href={currentProgram.official_url} target="_blank" rel="noreferrer">Открыть первоисточник <Icon name="arrow" size={13}/></a>}
              </div>
              <div className="cycle-status">
                <span className={'status-badge ' + statusTone}>{currentProgram?.status_label || 'Официальный статус не опубликован'}</span>
                <small className={currentProgram?.last_verified_at ? 'cycle-verified-note' : 'cycle-pending-note'}>{currentProgram?.last_verified_at ? 'Официальный источник проверен · ' + new Date(currentProgram.last_verified_at).toLocaleDateString('ru-RU') : 'Официальный источник ожидает подтверждения'}</small>
              </div>
            </section>

            <section className="content-section home-tools-section">
              <div className="section-title-row">
                <div><span className="section-label">БЫСТРЫЙ ДОСТУП</span><h2>{personalJourney.type === 'winner' ? 'Инструменты для вашего дела' : 'Что можно сделать сейчас?'}</h2><p>Частые действия и материалы — в одном нажатии.</p></div>
                <span className="section-counter">01 — 05</span>
              </div>
              <div className="tool-grid">
                <button type="button" className="tool-card tool-card-featured home-tool-eligibility" onClick={() => navigateToSection('eligibility')}>
                  <span className="tool-card-top"><span className="tool-icon icon-green"><Icon name="check" size={21}/></span><span className="tool-index">01</span></span>
                  <strong>Проверка участия</strong><p>Страна допуска, образование и предварительные требования программы.</p><span className="tool-card-link">Начать проверку <Icon name="arrow" size={15}/></span>
                </button>
                <button type="button" className="tool-card home-tool-photo" onClick={() => navigateToSection('photo')}>
                  <span className="tool-card-top"><span className="tool-icon icon-sand"><Icon name="camera" size={21}/></span><span className="tool-index">02</span></span>
                  <strong>Проверка фотографии</strong><p>Размеры, формат файла и основные требования к DV-фото.</p><span className="tool-card-link">Проверить фото <Icon name="arrow" size={15}/></span>
                </button>
                <button type="button" className="tool-card home-tool-preparation" onClick={() => navigateToSection('preparation')}>
                  <span className="tool-card-top"><span className="tool-icon icon-lilac"><Icon name="clipboard" size={21}/></span><span className="tool-index">03</span></span>
                  <strong>Мой план</strong><p>Базовые шаги подготовки и сохранение выполненных пунктов.</p><span className="tool-card-link">Открыть план <Icon name="arrow" size={15}/></span>
                </button>
                <button type="button" className="tool-card home-tool-winner" onClick={() => navigateToSection('winner')}>
                  <span className="tool-card-top"><span className="tool-icon icon-blue"><Icon name="award" size={21}/></span><span className="tool-index">04</span></span>
                  <strong>Winner Center</strong><p>DS-260, документы, медосмотр и подготовка к интервью.</p><span className="tool-card-link">Открыть маршрут <Icon name="arrow" size={15}/></span>
                </button>
                <button type="button" className="tool-card home-tool-library" onClick={() => navigateToSection('library')}>
                  <span className="tool-card-top"><span className="tool-icon icon-green"><Icon name="book" size={21}/></span><span className="tool-index">05</span></span>
                  <strong>Библиотека</strong><p>Руководства по этапам DV, поиск по главам и удобное чтение.</p><span className="tool-card-link">Открыть библиотеку <Icon name="arrow" size={15}/></span>
                </button>
              </div>
            </section>

            <section className="dashboard-lower home-updates-row">
              <div className="panel-card updates-panel">
                <div className="panel-head"><div><span className="section-label">ИНФОРМАЦИЯ И ОБНОВЛЕНИЯ</span><h2>Последние новости</h2></div><button type="button" className="text-link" onClick={() => navigateToSection('news')}>Все новости <Icon name="arrow" size={14}/></button></div>
                {filteredNews.length ? filteredNews.slice(0, 3).map(item => <article className="news-row" key={item.id}><span className="news-row-marker"><Icon name="file" size={15}/></span><div><span className="news-row-meta">{item.category}{item.cycle ? ' · ' + item.cycle : ''}</span><strong>{item.title}</strong><small>{item.last_verified_at ? 'Проверено ' + new Date(item.last_verified_at).toLocaleDateString('ru-RU') : item.published_at ? 'Опубликовано ' + new Date(item.published_at).toLocaleDateString('ru-RU') + ' · проверка не указана' : 'Дата не указана'}</small></div><Icon name="arrow" size={15}/></article>) : <div className="news-empty"><Icon name="news" size={22}/><p>Новые публикации с датами и ссылками на источники появятся здесь.</p></div>}
              </div>
            </section>
            <div className="disclaimer-strip"><Icon name="shield" size={17}/><p><strong>Важно:</strong> DV Navigator — независимый информационный продукт. Он не связан с Госдепартаментом США, не подаёт заявки от вашего имени и не гарантирует отбор или выдачу визы.</p></div>
          </div>}

          {section === 'tools' && <section className="page-panel tools-hub-page">
            <SectionHeader eyebrow="ИНСТРУМЕНТЫ DV" title="Выберите нужную проверку" description="Основные инструменты собраны в одном месте. Базовые проверки доступны бесплатно."/>
            <div className="tools-hub-grid">
              <button className="tools-hub-card" onClick={() => navigateToSection('eligibility')}><span className="tools-hub-icon tools-hub-green"><Icon name="check" size={24}/></span><strong>Eligibility Checker</strong><p>Предварительная оценка страны допуска и квалификации для выбранного цикла DV.</p><span>Открыть проверку <Icon name="arrow" size={15}/></span></button>
              <button className="tools-hub-card" onClick={() => navigateToSection('photo')}><span className="tools-hub-icon tools-hub-sand"><Icon name="camera" size={24}/></span><strong>Photo Checker</strong><p>Проверка файла, размеров изображения и визуальный чек-лист требований.</p><span>Проверить фотографию <Icon name="arrow" size={15}/></span></button>
              <button className="tools-hub-card" onClick={() => navigateToSection('documents')}><span className="tools-hub-icon tools-hub-blue"><Icon name="folder" size={24}/></span><strong>Проверка документов</strong><p>Локальная проверка формата файлов и личный список supporting documents.</p><span>Проверить документы <Icon name="arrow" size={15}/></span></button>
              <button className="tools-hub-card" onClick={() => navigateToSection('assistant')}><span className="tools-hub-icon tools-hub-lilac"><Icon name="spark" size={24}/></span><strong>AI-помощник DV</strong><p>Ответы с опорой на официальные источники и ссылки на материалы.</p><span>Задать вопрос <Icon name="arrow" size={15}/></span></button>
              <button className="tools-hub-card" onClick={() => navigateToSection('news')}><span className="tools-hub-icon tools-hub-blue"><Icon name="news" size={24}/></span><strong>Новости DV</strong><p>Публикации с датами проверки и ссылками на официальные источники.</p><span>Читать новости <Icon name="arrow" size={15}/></span></button>
              <button className="tools-hub-card" onClick={() => navigateToSection('preparation')}><span className="tools-hub-icon tools-hub-lilac"><Icon name="clipboard" size={24}/></span><strong>План подготовки</strong><p>Пять базовых шагов для последовательной подготовки к подаче заявки.</p><span>Открыть мой план <Icon name="arrow" size={15}/></span></button>
            </div>
            <div className="tools-hub-note"><Icon name="shield" size={20}/><p>Проверки DV Navigator носят информационный характер. Перед действиями сверяйте требования с официальными инструкциями Госдепартамента США.</p></div>
          </section>}

          {section === 'eligibility' && <section className="page-panel">
            <SectionHeader eyebrow="DV ELIGIBILITY REVIEW" title="Проверка участия" description="Пошагово оцените страну допуска и квалификацию по выбранному циклу. Если официальный список стран ещё не подтверждён, приложение честно покажет, что автоматический вывод пока невозможен." aside={<span className="heading-status"><Icon name="shield" size={15}/> Предварительная оценка</span>}/>
            <div className="eligibility-wizard-layout">
              <div className="eligibility-wizard-card">
                <div className="wizard-topline"><div><span className="section-label">ПЕРСОНАЛЬНАЯ ПРОВЕРКА</span><h2>{eligibilityResult ? 'Результат проверки' : ['Страна рождения', 'Альтернативная страна допуска', 'Образование и работа'][eligibilityStep]}</h2></div><span className="wizard-counter">{eligibilityResult ? 'ГОТОВО' : `ШАГ ${eligibilityStep + 1} ИЗ 3`}</span></div>
                {!eligibilityResult && <div className="wizard-progress"><span style={{ width: `${((eligibilityStep + 1) / 3) * 100}%` }}/></div>}

                {!eligibilityResult && eligibilityStep === 0 && <div className="wizard-step-content">
                  <p className="wizard-lead">Для DV страна допуска обычно определяется местом рождения, а не гражданством или страной проживания.</p>
                  <label className="wizard-field"><span>Программный цикл DV</span><select value={eligibilityForm.cycle} onChange={e => updateEligibilityField('cycle', e.target.value)}><option value="DV-2027">DV-2027</option><option value="DV-2028">DV-2028</option></select><small>Выберите тот год программы, по которому хотите проверить требования.</small></label>
                  <label className="wizard-field"><span>В какой стране вы родились?</span><select value={eligibilityForm.birthCountry} onChange={e => updateEligibilityField('birthCountry', e.target.value)}><option value="">Выберите страну рождения</option>{COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}{item.territory ? ' · нужна ручная сверка' : ''}</option>)}</select><small>Указывайте страну или территорию места рождения, а не текущее гражданство.</small></label>
                  <div className="wizard-info"><Icon name="info" size={18}/><p>Список стран, natives которых не допускаются, может меняться каждый год. Пока официальный список именно выбранного цикла не подтверждён в DV Navigator, приложение не будет автоматически считать страну допустимой или исключённой.</p></div>
                  <div className="wizard-info"><Icon name="info" size={18}/><p>Гражданство и место проживания сами по себе не заменяют страну рождения при определении chargeability. Для зависимых территорий и специальных административных районов могут действовать отдельные правила отнесения к стране.</p></div>
                </div>}

                {!eligibilityResult && eligibilityStep === 1 && <div className="wizard-step-content">
                  <p className="wizard-lead">Если страна рождения не подходит для выбранного цикла, в некоторых случаях можно использовать страну рождения супруга или одного из родителей. Эта проверка рассчитана на основного заявителя.</p>
                  <div className="wizard-subsection"><h3>Через супруга / супругу</h3>
                    <label className="wizard-field"><span>Вы состоите в законном браке на момент подачи заявки?</span><select value={eligibilityForm.marriedAtEntry} onChange={e => updateEligibilityField('marriedAtEntry', e.target.value)}><option value="no">Нет</option><option value="yes">Да</option><option value="unknown">Не уверен(а) / ситуация требует оценки</option></select></label>
                    {eligibilityForm.marriedAtEntry === 'yes' && <>
                      <label className="wizard-field"><span>Страна рождения супруга / супруги</span><select value={eligibilityForm.spouseCountry} onChange={e => updateEligibilityField('spouseCountry', e.target.value)}><option value="">Выберите страну</option>{COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}{item.territory ? ' · нужна ручная сверка' : ''}</option>)}</select></label>
                      <label className="wizard-field"><span>Будет ли супруг / супруга указан(а) в той же заявке, и готовы ли вы въехать в США вместе, если обоим выдадут визы?</span><select value={eligibilityForm.spouseWillEnterTogether} onChange={e => updateEligibilityField('spouseWillEnterTogether', e.target.value)}><option value="unknown">Не уверен(а)</option><option value="yes">Да</option><option value="no">Нет</option></select><small>Для этого альтернативного пути оба супруга должны быть указаны, признаны имеющими право на визы, получить визы и въехать вместе.</small></label>
                    </>}
                  </div>
                  <div className="wizard-subsection"><h3>Через родителей</h3>
                    <label className="wizard-field"><span>Был ли хотя бы один из ваших родителей рождён или проживал в стране вашего рождения на момент вашего рождения?</span><select value={eligibilityForm.parentBornOrResidentInBirthCountry} onChange={e => updateEligibilityField('parentBornOrResidentInBirthCountry', e.target.value)}><option value="unknown">Не знаю</option><option value="yes">Да</option><option value="no">Нет, ни один из родителей</option></select><small>По разъяснению Госдепартамента, простое посещение, учёба или временная работа обычно сами по себе не означают проживание для этой нормы.</small></label>
                    {eligibilityForm.parentBornOrResidentInBirthCountry === 'no' && <div className="wizard-field-grid">
                      <label className="wizard-field"><span>Страна рождения матери</span><select value={eligibilityForm.motherCountry} onChange={e => updateEligibilityField('motherCountry', e.target.value)}><option value="">Не указывать</option>{COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}{item.territory ? ' · ручная сверка' : ''}</option>)}</select></label>
                      <label className="wizard-field"><span>Страна рождения отца</span><select value={eligibilityForm.fatherCountry} onChange={e => updateEligibilityField('fatherCountry', e.target.value)}><option value="">Не указывать</option>{COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}{item.territory ? ' · ручная сверка' : ''}</option>)}</select></label>
                    </div>}
                  </div>
                  <div className="wizard-info"><Icon name="shield" size={18}/><p>Альтернативную страну можно выбрать только при выполнении точных условий инструкций. Неверное указание страны допуска может привести к дисквалификации.</p></div>
                </div>}

                {!eligibilityResult && eligibilityStep === 2 && <div className="wizard-step-content">
                  <p className="wizard-lead">Эта проверка квалификации рассчитана на основного заявителя. Супругу и детям не нужно отдельно выполнять это требование как производным заявителям.</p>
                  <label className="wizard-field"><span>Вы успешно завершили формальный курс начального и среднего образования, сопоставимый с 12-летним курсом в США?</span><select value={eligibilityForm.education} onChange={e => updateEligibilityField('education', e.target.value)}><option value="">Выберите ответ</option><option value="completed">Да, завершил(а) полный формальный курс</option><option value="not_completed">Нет, не завершил(а)</option><option value="ged_only">Только GED / сертификат эквивалентности</option><option value="correspondence_only">Только заочное / correspondence обучение</option><option value="unsure">Не уверен(а), требуется оценка документов</option></select><small>Имеется в виду формальное завершение 12-летнего курса или сопоставимого курса в другой стране. Сертификаты эквивалентности, включая GED, не принимаются; применимые детали сверяйте с инструкциями выбранного цикла.</small></label>
                  {eligibilityForm.education !== 'completed' && <div className="wizard-subsection"><h3>Альтернатива: трудовой опыт</h3>
                    <label className="wizard-field"><span>Было ли у вас не менее двух лет опыта в этой профессии за последние пять лет?</span><select value={eligibilityForm.workTwoYearsLastFive} onChange={e => updateEligibilityField('workTwoYearsLastFive', e.target.value)}><option value="unknown">Не уверен(а)</option><option value="yes">Да</option><option value="no">Нет</option></select></label>
                    <label className="wizard-field"><span>Профессия относится к Job Zone 4 или 5 в O*NET?</span><select value={eligibilityForm.workJobZone45} onChange={e => updateEligibilityField('workJobZone45', e.target.value)}><option value="unknown">Не проверял(а)</option><option value="yes">Да</option><option value="no">Нет</option></select></label>
                    <label className="wizard-field"><span>SVP rating профессии составляет 7.0 или выше?</span><select value={eligibilityForm.workSvp7Plus} onChange={e => updateEligibilityField('workSvp7Plus', e.target.value)}><option value="unknown">Не проверял(а)</option><option value="yes">Да</option><option value="no">Нет</option></select></label>
                    <label className="wizard-field"><span>Название вашей профессии (необязательно)</span><input value={eligibilityForm.occupation} onChange={e => updateEligibilityField('occupation', e.target.value)} placeholder="Например, инженер-механик"/></label>
                    <a className="wizard-inline-link" href={ONET_SEARCH} target="_blank" rel="noreferrer">Проверить профессию в O*NET <Icon name="arrow" size={14}/></a>
                    <small className="wizard-footnote">Для трудового пути нужны одновременно два года опыта в последние пять лет и соответствующая классификация профессии. Не определяйте Job Zone или SVP только по названию должности.</small>
                  </div>}
                  <label className="wizard-save-option"><input type="checkbox" checked={saveEligibilityToProfile} onChange={e => setSaveEligibilityToProfile(e.target.checked)}/><span><b>Сохранить результат в моём профиле</b><small>Сохранится только если вы вошли через Telegram. Вы можете оставить эту опцию выключенной.</small></span></label>
                </div>}

                {eligibilityResult && <div className="eligibility-result-wrap">
                  <div className={`eligibility-result-banner outcome-${eligibilityResult.overallStatus}`}><span className="result-symbol"><Icon name={eligibilityResult.overallStatus === 'pass' ? 'check' : eligibilityResult.overallStatus === 'fail' ? 'info' : 'shield'} size={22}/></span><div><span className="section-label">ИТОГ ПРЕДВАРИТЕЛЬНОЙ ПРОВЕРКИ</span><h3>{eligibilityResult.overallLabel}</h3><p>{eligibilityResult.summary}</p></div></div>
                  <div className="eligibility-result-grid">
                    <article className="eligibility-result-detail"><span className="section-label">ТРЕБОВАНИЕ 01</span><h3>Страна допуска</h3><b className={`result-status-text status-${eligibilityResult.country.status}`}>{eligibilityResult.country.status === 'pass' ? 'Предварительно подтверждено' : eligibilityResult.country.status === 'fail' ? 'Не подтверждено' : 'Требуется проверка'}</b><p>{eligibilityResult.country.message}</p>{eligibilityResult.country.route && <small>Путь: {eligibilityResult.country.route}</small>}</article>
                    <article className="eligibility-result-detail"><span className="section-label">ТРЕБОВАНИЕ 02</span><h3>Образование / работа</h3><b className={`result-status-text status-${eligibilityResult.qualification.status}`}>{eligibilityResult.qualification.status === 'pass' ? 'Предварительно подтверждено' : eligibilityResult.qualification.status === 'fail' ? 'Не подтверждено' : 'Требуется проверка'}</b><p>{eligibilityResult.qualification.message}</p></article>
                  </div>
                  <div className="wizard-info"><Icon name="info" size={18}/><p>Это информационная оценка по вашим ответам, а не юридическое заключение. Страну допуска, профессию, образование и документы окончательно оценивает Госдепартамент США. Правила и список стран могут меняться от цикла к циклу.</p></div>
                  {eligibilityResult.cycleListVerified && <p className="eligibility-source-note">Список исключённых стран для {eligibilityForm.cycle} отмечен администратором как проверенный{eligibilityResult.cycleListLastVerifiedAt ? ` · ${new Date(eligibilityResult.cycleListLastVerifiedAt).toLocaleDateString('ru-RU')}` : ''}. <a href={eligibilityResult.cycleListSource || OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer">Источник цикла <Icon name="arrow" size={13}/></a></p>}
                  {!eligibilityResult.cycleListVerified && <p className="eligibility-source-note">Список стран для {eligibilityForm.cycle} пока не подтверждён внутри DV Navigator. Это не означает, что ваша страна не подходит.</p>}
                  {eligibilityError && <p className="inline-message">{eligibilityError}</p>}
                  <div className="wizard-result-actions"><button className="button-primary" onClick={resetEligibilityCheck}>Начать новую проверку</button><button className="button-ghost-light" onClick={() => { setEligibilityResult(null); setEligibilityStep(2); }}>Изменить ответы</button></div>
                </div>}

                {!eligibilityResult && eligibilityError && <p className="inline-message">{eligibilityError}</p>}
                {!eligibilityResult && <div className="wizard-navigation">{eligibilityStep > 0 ? <button className="button-ghost-light" onClick={() => { setEligibilityError(''); setEligibilityStep(step => step - 1); }}>Назад</button> : <span/>}{eligibilityStep < 2 ? <button className="button-primary" onClick={() => { if (eligibilityStep === 0 && !eligibilityForm.birthCountry) { setEligibilityError('Выберите страну рождения, чтобы продолжить.'); return; } setEligibilityError(''); setEligibilityStep(step => step + 1); }}>Продолжить <Icon name="arrow" size={15}/></button> : <button className="button-primary" onClick={runEligibilityCheck} disabled={eligibilitySaving}>{eligibilitySaving ? 'Проверяем…' : 'Проверить соответствие'} <Icon name="arrow" size={15}/></button>}</div>}
              </div>
              <aside className="eligibility-wizard-aside"><div className="eligibility-aside-card"><span className="side-info-icon"><Icon name="book" size={21}/></span><span className="section-label">ОФИЦИАЛЬНЫЕ ИСТОЧНИКИ</span><h3>На чём основана проверка</h3><p>Условия страны допуска и альтернативной chargeability изложены в инструкциях Госдепартамента по каждому циклу.</p><a href={OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer">Инструкции DV <Icon name="arrow" size={14}/></a><a href={OFFICIAL_DV_QUALIFICATIONS} target="_blank" rel="noreferrer">Образование и опыт <Icon name="arrow" size={14}/></a><a href={ONET_SEARCH} target="_blank" rel="noreferrer">База профессий O*NET <Icon name="arrow" size={14}/></a></div>
                <div className="eligibility-aside-card"><span className="side-info-icon"><Icon name="shield" size={21}/></span><h3>Безопасность данных</h3><p>Для проверки не нужны паспорт, номер подтверждения заявки или сканы документов. История сохраняется в профиле только по вашему выбору.</p></div>
              </aside>
            </div>
            {eligibilityHistory.length > 0 && <div className="eligibility-history-card"><div><span className="section-label">ЛИЧНЫЙ ПРОФИЛЬ</span><h3>Последние проверки</h3></div>{eligibilityHistory.map(item => <div className="eligibility-history-row" key={item.id}><span>{item.cycle}</span><b className={`result-status-text status-${item.overall_status}`}>{item.overall_status === 'pass' ? 'Предварительно соответствует' : item.overall_status === 'fail' ? 'Требование не подтверждено' : 'Нужна проверка'}</b><small>{new Date(item.created_at).toLocaleDateString('ru-RU')}</small></div>)}{eligibilityHistoryMessage && <small>{eligibilityHistoryMessage}</small>}</div>}
          </section>}

          {section === 'photo' && <section className="page-panel">
            <SectionHeader eyebrow="PHOTO CHECKER" title="Проверка фотографии" description="Проверьте файл и самостоятельно сверьте композицию снимка с официальным шаблоном DV. Фотография остаётся на вашем устройстве и не отправляется на сервер."/>
            <PhotoLiveGuide onCapture={inspectPhoto}/>
            <div className="photo-checker-layout">
              <div className="photo-main-column">
                <div className="photo-upload-card">
                  <div className="photo-upload-heading">
                    <span className="photo-upload-icon"><Icon name="camera" size={25}/></span>
                    <div><span className="section-label">ШАГ 1 · ПОЛНАЯ ПРОВЕРКА</span><h2>Загрузите фотографию</h2><p>Проверим JPEG и размеры, затем распознаем лицо, композицию, свет и резкость прямо в браузере.</p></div>
                  </div>
                  <label className="photo-select-button">
                    <Icon name="plus" size={17}/><span>{photoMeta ? 'Выбрать другое фото' : 'Выбрать фотографию'}</span>
                    <input type="file" accept=".jpg,.jpeg,image/jpeg" onChange={e => inspectPhoto(e.target.files?.[0])}/>
                  </label>
                  <div className="photo-local-note"><Icon name="lock" size={15}/><span>Фото не загружается на сервер: распознавание и анализ выполняются на устройстве. Браузер скачивает MediaPipe и служебные файлы, но не передаёт им ваше изображение.</span></div>
                  {photoInspectionBusy && <div className="photo-loading" aria-live="polite">Проверяем фотографию…</div>}
                  {photoMeta && <div className="photo-file-summary"><div><strong>{photoMeta.name}</strong><span>{(photoMeta.size / 1000).toFixed(1)} kB · {photoMeta.type}</span></div>{photoMeta.width && <span className="photo-dimensions">{photoMeta.width} × {photoMeta.height} px</span>}</div>}
                  {photoPreviewUrl && <div className="photo-preview-wrap"><div className="photo-preview-image"><img src={photoPreviewUrl} alt="Предварительный просмотр выбранной фотографии"/>{photoLandmarks?.length >= 455 && photoMeta?.width && photoMeta?.height && <svg className="photo-landmark-overlay" viewBox={"0 0 " + photoMeta.width + " " + photoMeta.height} preserveAspectRatio="xMidYMid meet" aria-hidden="true"><line x1={photoLandmarks[33].x * photoMeta.width} y1={photoLandmarks[33].y * photoMeta.height} x2={photoLandmarks[263].x * photoMeta.width} y2={photoLandmarks[263].y * photoMeta.height}/><line x1={photoLandmarks[10].x * photoMeta.width} y1={photoLandmarks[10].y * photoMeta.height} x2={photoLandmarks[152].x * photoMeta.width} y2={photoLandmarks[152].y * photoMeta.height}/>{Number.isFinite(photoVisualReport?.segmentation?.hairTopY) && <line className="photo-hair-top-line" x1={(photoVisualReport.segmentation.hairBandLeft ?? 0.2) * photoMeta.width} y1={photoVisualReport.segmentation.hairTopY * photoMeta.height} x2={(photoVisualReport.segmentation.hairBandRight ?? 0.8) * photoMeta.width} y2={photoVisualReport.segmentation.hairTopY * photoMeta.height}/>} {[10, 152, 33, 263, 1].map(index => <circle key={index} cx={photoLandmarks[index].x * photoMeta.width} cy={photoLandmarks[index].y * photoMeta.height} r={Math.max(photoMeta.width * 0.009, 3)}/>)}</svg>}</div><div className="photo-preview-caption"><strong>Исходная фотография</strong><small>{photoLandmarks?.length >= 455 ? (Number.isFinite(photoVisualReport?.segmentation?.hairTopY) ? 'Метки показывают лицо, глаза и верхнюю точку волос (пунктир). Сверьте линию с макушкой.' : 'Метки показывают ориентиры лица, глаз и подбородка. Надёжный контур волос не найден — верх головы проверьте вручную.') : 'Результаты компьютерного анализа появятся ниже. Алгоритм не ретуширует и не меняет внешность.'}</small>{photoLandmarks?.length >= 455 && <div className="photo-landmark-legend"><span>Глаза</span><span>Ориентир лба</span><span>Подбородок</span></div>}</div></div>}
                  {photoResult && <div className={`photo-result-banner ${photoResult.technicalStatus === 'pass' ? 'photo-result-pass' : 'photo-result-fail'}`} aria-live="polite">
                    <span className="photo-result-symbol"><Icon name={photoResult.technicalStatus === 'pass' ? 'check' : 'info'} size={19}/></span>
                    <div><strong>{photoResult.technicalStatus === 'pass' ? 'Технические параметры пройдены' : 'Нужно исправить файл'}</strong><p>{photoResult.technicalStatus === 'pass' ? 'Файл соответствует трём проверяемым техническим параметрам. Это не подтверждает соответствие композиции и не означает одобрение фотографии.' : 'Один или несколько технических параметров не соответствуют требованиям для загрузки DV-фотографии.'}</p></div>
                  </div>}
                  {photoResult && <div className="photo-check-results"><div className="photo-check-results-head"><strong>Результаты проверки</strong><span>{photoResult.passedCount} из {photoResult.checks.length} пройдено</span></div>{photoResult.checks.map(item => <div className={`photo-check-row ${item.passed ? 'passed' : 'failed'}`} key={item.id}><span className="photo-check-mark"><Icon name={item.passed ? 'check' : 'info'} size={14}/></span><div><strong>{item.label}</strong><small>{item.detail}</small></div></div>)}</div>}
                  {photoVisualReport && <div className="photo-ai-card">
                    <div className="photo-ai-heading">
                      <div><span className="section-label">ШАГ 2 · AI PHOTO ANALYSIS</span><h3>Анализ композиции и качества</h3><p>Проверки выполнены в браузере; предупреждения требуют визуальной оценки.</p></div>
                      <span className={`photo-ai-status ${photoVisualReport.visualStatus === 'pass' ? 'is-pass' : 'is-review'}`}>{photoVisualReport.warningCount ? photoVisualReport.warningCount + ' замечаний' : photoVisualReport.unknownCount ? 'Нужна проверка' : 'Без замечаний'}</span>
                    </div>
                    {photoVisionMessage && <p className="photo-ai-message" aria-live="polite">{photoVisionMessage}</p>}
                    <div className="photo-ai-metrics"><span><strong>{photoVisualReport.passedCount}</strong> без замечаний</span><span><strong>{photoVisualReport.warningCount}</strong> предупреждений</span><span><strong>{photoVisualReport.unknownCount}</strong> не определено</span></div>
                    {photoAnalysisInsights && <div className={"photo-ai-insights priority-" + photoAnalysisInsights.priority}>
                      <div className="photo-ai-insights-head">
                        <div><span>ПРИОРИТЕТНЫЙ ВЫВОД AI</span><strong>{photoAnalysisInsights.headline}</strong></div>
                        <b>{photoAnalysisInsights.priorityLabel}</b>
                      </div>
                      <p>{photoAnalysisInsights.summary}</p>
                      <div className="photo-ai-coverage"><span>Автоматически оценено <strong>{photoAnalysisInsights.assessedCount} из {photoAnalysisInsights.totalCount}</strong></span><span>Ручная сверка <strong>{photoAnalysisInsights.unknownCount}</strong></span></div>
                      {photoAnalysisInsights.actions.length > 0 ? <div className="photo-ai-actions"><strong>Что сделать дальше</strong>{photoAnalysisInsights.actions.map(item => <div key={item.id} className={"photo-ai-action status-" + item.status}><span>{item.status === 'warning' ? '!' : '?'}</span><div><b>{item.label}</b><small>{item.instruction}</small></div></div>)}</div> : <p className="photo-ai-all-clear">Критичных автоматических замечаний нет. Сверьте требования, которые AI не может проверить.</p>}
                      <small className="photo-ai-priority-note">Приоритет показывает, что проверить сначала. Это не вероятность одобрения фотографии.</small>
                    </div>}
                    <div className="photo-visual-checks">
                      {photoVisualReport.checks.map(item => <div className={`photo-visual-check status-${item.status}`} key={item.id}>
                        <span className="photo-visual-check-icon"><Icon name={item.status === 'pass' ? 'check' : item.status === 'warning' ? 'info' : 'clock'} size={14}/></span>
                        <div><strong>{item.label}</strong><small>{item.detail}</small></div>
                      </div>)}
                    </div>
                    <div className="photo-export-tools">
                      <div><strong>Подготовить файл для DV</strong><small>Умное кадрирование по положению глаз и головы, JPEG 600 × 600 px, не более 240 kB. Без ретуши.</small></div>
                      <button type="button" className="button-primary" onClick={exportDvPhoto} disabled={!photoVisualReport.landmarks || photoMeta.width < 600 || photoMeta.height < 600}>Сформировать DV-фото <Icon name="arrow" size={14}/></button>
                    </div>
                    {photoExportMessage && <p className="photo-export-message" aria-live="polite">{photoExportMessage}</p>}
                    {photoExportUrl && photoExportMeta && <>
                      <div className="photo-export-result">
                        <img src={photoExportUrl} alt="Подготовленная фотография DV размером 600 на 600 пикселей"/>
                        <div><strong>Файл подготовлен</strong><small>{(photoExportMeta.size / 1000).toFixed(1)} kB · {photoExportMeta.width} × {photoExportMeta.height} px · JPEG · параметр качества {Math.round(photoExportMeta.quality * 100)}%</small>{photoExportMeta.downloadAllowed ? <button className="photo-download-link" type="button" onClick={downloadDvPhoto}><Icon name="file" size={14}/> Сохранить фото</button> : <small className="photo-download-message">Сохранение заблокировано: проверьте технические предупреждения в отчёте.</small>}{photoDownloadMessage && <small className="photo-download-message" aria-live="polite">{photoDownloadMessage}</small>}</div>
                      </div>
                      {photoPreviewUrl && <div className="photo-before-after">
                        <div><strong>До и после подготовки</strong><small>Сравните исходный снимок с JPEG, который будет сохранён. Изменяется только кадрирование и размер файла.</small></div>
                        <div className="photo-before-after-grid">
                          <figure><img src={photoPreviewUrl} alt="Исходная фотография до подготовки"/><figcaption>До · исходник</figcaption></figure>
                          <figure><img src={photoExportUrl} alt="Подготовленная фотография после кадрирования"/><figcaption>После · 600 × 600 px</figcaption></figure>
                        </div>
                      </div>}
                      <div className="photo-export-audit">
                        <div className="photo-export-audit-heading">
                          <strong>Повторная проверка готового файла</strong>
                          <span className={photoExportMeta.finalStatus === 'pass' ? 'is-pass' : 'is-warning'}>{photoExportMeta.finalStatus === 'pass' ? 'Автопроверка пройдена' : photoExportMeta.finalStatus === 'warning' ? 'Есть замечания' : 'Нужна ручная проверка'}</span>
                        </div>
                        <div className="photo-export-audit-stats">
                          <span><b>{photoExportMeta.passedCount}</b> без замечаний</span>
                          <span><b>{photoExportMeta.warningCount}</b> предупреждений</span>
                          <span><b>{photoExportMeta.unknownCount}</b> не определено</span>
                        </div>
                        <div className="photo-export-audit-list">
                          {photoExportMeta.checks.filter(item => item.status !== 'pass').map(item => <div className={`status-${item.status}`} key={item.id}><strong>{item.label}</strong><small>{item.detail}</small></div>)}
                          {photoExportMeta.checks.every(item => item.status === 'pass') && <p className="photo-export-audit-clean">Автоматические проверки не выявили замечаний. Ручная сверка официального шаблона всё равно обязательна.</p>}
                        </div>
                        <p>Проверен именно готовый JPEG после кадрирования и сжатия. Сегментация оценивает видимые волосы и фон, но может ошибаться на светлых/редких волосах, головных уборах и тенях. Дату съёмки и цифровую ретушь она не проверяет. Сверьте полный размер головы с официальным шаблоном.</p>
                      </div>
                    </>}
                    <p className="photo-ai-disclaimer">AI оценивает видимые волосы и сегментированный фон. При неуверенной маске измерение остаётся ручным; сверяйте итоговый JPEG с официальным шаблоном.</p>
                  </div>}
                  {photoMeta && <button className="photo-reset-button" type="button" onClick={resetPhotoCheck}>Удалить фотографию и начать заново</button>}
                </div>

                <div className="photo-self-review-card">
                  <div className="photo-self-review-heading"><span className="section-label">ШАГ 3 · ФИНАЛЬНАЯ ПРОВЕРКА</span><h2>Подтвердите детали вручную</h2><p>Часть требований нельзя надёжно установить автоматически: давность снимка, реальный цвет фона, одежду, медицинские исключения и отсутствие цифровой ретуши.</p></div>
                  <div className="photo-self-review-progress"><span>{photoSelfChecks.length} из 9 пунктов подтверждено вами</span><div><i style={{ width: `${(photoSelfChecks.length / 9) * 100}%` }}/></div></div>
                  <div className="photo-self-review-list">
                    {PHOTO_SELF_CHECKS.map(item => <label className={`photo-self-check ${photoSelfChecks.includes(item.id) ? 'checked' : ''}`} key={item.id}><input type="checkbox" checked={photoSelfChecks.includes(item.id)} onChange={() => togglePhotoSelfCheck(item.id)}/><span className="photo-self-check-box"><Icon name="check" size={13}/></span><span><strong>{item.title}</strong><small>{item.detail}</small></span></label>)}
                  </div>
                  <div className="photo-manual-note"><Icon name="shield" size={17}/><p>Алгоритм показывает только сигналы риска. Он не подтверждает, что фото принято Госдепартаментом США; окончательное решение остаётся за консульством.</p></div>
                </div>

                <div className="photo-batch-card">
                  <div className="photo-self-review-heading">
                    <span className="section-label">СЕМЕЙНЫЙ РЕЖИМ</span>
                    <h2>Проверить фотографии всей семьи</h2>
                    <p>Загрузите до 8 отдельных JPEG-фотографий. Каждый человек проверяется отдельно; лица не должны находиться вместе в одном кадре.</p>
                  </div>
                  <label className="photo-select-button photo-batch-select">
                    <Icon name="plus" size={17}/><span>Выбрать несколько фотографий</span>
                    <input type="file" accept=".jpg,.jpeg,image/jpeg" multiple onChange={e => { inspectPhotoBatch(e.target.files); e.target.value = ''; }}/>
                  </label>
                  {photoBatchBusy && <div className="photo-loading" aria-live="polite">Проверяем семейные фотографии… {photoBatchResults.length} из {photoBatchTotal} готово</div>}
                  {photoBatchMessage && <p className="photo-batch-message" aria-live="polite">{photoBatchMessage}</p>}
                  {photoBatchResults.length > 0 && <div className="photo-batch-list">
                    {photoBatchResults.map((item, index) => <div className="photo-batch-item" key={item.id}>
                      <div className="photo-batch-item-head">
                        <div><span>ЗАЯВИТЕЛЬ {index + 1}</span><strong>{item.name}</strong><small>{(item.size / 1000).toFixed(1)} kB{item.width ? ' · ' + item.width + ' × ' + item.height + ' px' : ''}</small></div>
                        <span className={`photo-batch-status ${item.technicalStatus === 'pass' && item.visualStatus === 'pass' ? 'is-pass' : 'is-review'}`}>{item.technicalStatus === 'pass' && item.visualStatus === 'pass' ? 'Без замечаний' : 'Проверить'}</span>
                      </div>
                      <div className="photo-batch-item-stats"><span>Техника: <b>{item.technicalPassed}/{item.technicalTotal}</b></span><span>AI: <b>{item.visualPassed} ok</b></span><span>Предупреждения: <b>{item.visualWarnings}</b></span></div>
                      <p>{item.note}</p>
                      {item.technicalIssues.map((detail, issueIndex) => <small className="photo-batch-warning" key={'tech-' + issueIndex}>Технические параметры: {detail}</small>)}
                      {item.checks.filter(check => check.status !== 'pass').map(check => <small className="photo-batch-warning" key={check.id}>{check.label}: {check.detail}</small>)}
                    </div>)}
                  </div>}
                  <div className="photo-manual-note"><Icon name="lock" size={17}/><p>Семейная проверка выполняется по очереди, локально в браузере. Снимки и результаты не сохраняются в профиле и не передаются на сервер.</p></div>
                </div>
              </div>

              <aside className="photo-side-column">
                <div className="photo-spec-panel">
                  <span className="section-label">ТЕХНИЧЕСКИЕ ТРЕБОВАНИЯ DV</span>
                  <div className="photo-spec-line"><span>Формат</span><strong>JPEG (.jpg)</strong></div>
                  <div className="photo-spec-line"><span>Размер файла</span><strong>≤ 240 kB</strong></div>
                  <div className="photo-spec-line"><span>Размер изображения</span><strong>600 × 600 px</strong></div>
                  <div className="photo-spec-footnote">Для записи на участие DV требования к цифровому изображению отличаются от требований к распечатанным фотографиям на интервью.</div>
                </div>
                <div className="photo-guide-panel">
                  <span className="photo-guide-icon"><Icon name="book" size={20}/></span>
                  <span className="section-label">ОФИЦИАЛЬНЫЙ ШАБЛОН</span>
                  <h3>Размер и положение головы</h3>
                  <p>В официальном шаблоне указано: высота головы от макушки до подбородка — 50–69% высоты изображения; уровень глаз — 56–69% от нижнего края.</p>
                  <a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html" target="_blank" rel="noreferrer">Открыть шаблон композиции <Icon name="arrow" size={14}/></a>
                </div>
                <div className="photo-guide-panel photo-warning-panel">
                  <span className="photo-guide-icon"><Icon name="shield" size={20}/></span>
                  <h3>Что инструмент не может подтвердить</h3>
                  <p>Алгоритм оценивает ориентиры лица, свет, углы фона и резкость. Давность снимка, одежду, тени на лице и отсутствие ретуши подтвердите сами. Не используйте обработку, меняющую внешность.</p>
                  <a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html" target="_blank" rel="noreferrer">Все требования Госдепартамента <Icon name="arrow" size={14}/></a>
                </div>
              </aside>
            </div>
          </section>}


          {section === 'documents' && <section className="page-panel">
            <SectionHeader eyebrow="DOCUMENT READINESS" title="Проверка и подготовка документов" description="Проверяйте технический формат файлов прямо в браузере и ведите личный список документов. Содержимое паспортов и свидетельств никуда не загружается." aside={<button type="button" className="library-plan-link" onClick={() => navigateToSection('assistant')}>Спросить AI-помощника <Icon name="arrow" size={14}/></button>}/>
            <DocumentReadinessChecker cycle={winnerProfile.cycle || eligibilityForm.cycle || 'DV-2027'} userId={session?.user?.id || ''}/>
          </section>}

          {section === 'assistant' && <section className="page-panel">
            <SectionHeader eyebrow="SOURCE-GROUNDED IMMIGRATION GUIDE" title="AI-помощник DV Navigator" description="Получайте понятные ответы по DV Lottery со ссылками на первоисточники. Помощник использует только официальный справочный контекст и опубликованные материалы, проверенные редактором."/>
            <DvAssistantPanel session={session} cycle={eligibilityForm.cycle || winnerProfile.cycle || 'DV-2027'} onQuotaUpdate={setAiQuotaSnapshot}/>
          </section>}

          {section === 'preparation' && <section className="page-panel">
            <SectionHeader eyebrow="ПЛАН ДЕЙСТВИЙ" title="Подготовка к заявке" description="Отмечайте завершённые шаги. После входа через Telegram прогресс синхронизируется с вашим профилем." aside={<span className="heading-status"><Icon name="lock" size={15}/> Личный чек-лист</span>}/>
            <div className="checklist-layout"><div className="checklist-card"><PersonalJourneyCard journey={preparationJourney} onOpen={() => openJourney(preparationJourney)} className="plan-journey-card"/>{tasks.map((task, index) => <label className={`check-row ${checkedTasks.includes(task.id) ? 'checked' : ''}`} key={task.id}><input type="checkbox" checked={checkedTasks.includes(task.id)} onChange={() => toggleTask(task.id)} disabled={savingTaskIds.includes(task.id)}/><span className="check-custom"><Icon name="check" size={14}/></span><span className="check-copy"><strong>{task.title}</strong><small>{task.detail}</small></span><span className="task-tag">{task.tag}</span></label>)}{journeyMessage && <p className="journey-save-message" role="status">{journeyMessage}</p>}{!session && <div className="form-hint"><Icon name="info" size={17}/><p>Без входа отметки действуют только в этой сессии. Откройте Mini App через Telegram, чтобы синхронизировать прогресс с облачным профилем.</p></div>}</div><aside className="side-info-card"><span className="side-info-icon"><Icon name="calendar" size={21}/></span><span className="section-label">ВАЖНО ПОМНИТЬ</span><h3>Не отправляйте анкету наспех</h3><p>Перед подачей проверьте spelling имён, состав семьи, фотографии и соответствие данных документам.</p><a href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer">Официальный портал подачи <Icon name="arrow" size={14}/></a></aside></div>
            <div className="plan-winner-callout"><span className="plan-winner-mark"><Icon name="award" size={22}/></span><div><strong>Уже получили уведомление об отборе?</strong><p>Откройте отдельный маршрут для DS-260, документов, медосмотра и интервью.</p></div><button type="button" className="button-primary" onClick={() => navigateToSection('winner')}>Открыть Winner Center <Icon name="arrow" size={15}/></button></div>
          </section>}

          {section === 'winner' && <section className="page-panel winner-center-panel">
            {accessLoading ? <div className="dv-access-loading">Проверяем действующий доступ…</div> : !hasWinnerPlusAccess ? <AccessGate tierLabel="WINNER PLUS" title="Winner Center доступен по тарифу Winner Plus" description="Оформите Winner Plus, чтобы открыть персональный маршрут, облачный профиль и расширенные чек-листы. Если подписка уже оплачена, обновите сведения о доступе на странице Premium." onUpgrade={() => navigateToSection('premium')}/> : winnerContentLoading || !winnerContent && !winnerContentError ? <div className="dv-access-loading">Загружаем защищённые материалы Winner Center…</div> : winnerContentError ? <div className="dv-access-error"><strong>Не удалось загрузить Winner Center</strong><p>{winnerContentError}</p><button type="button" className="button-primary" onClick={() => setWinnerContentRetry(value => value + 1)}>Повторить загрузку</button></div> : <>
            <SectionHeader eyebrow="WINNER CENTER · ЛИЧНЫЙ МАРШРУТ" title="После отбора" description="Персональный маршрут от подтверждения результата до интервью и дальнейших действий. Отбор не гарантирует выдачу визы." aside={<span className="winner-secure-label"><Icon name="shield" size={15}/> Личный чек-лист</span>}/>

            <div className="winner-overview-hero">
              <div className="winner-overview-copy">
                <span className="section-label">ВАШ ПРОГРЕСС</span>
                <h2>{winnerProgress.completed} из {winnerProgress.total} шагов выполнено</h2>
                <p>Отмечайте пройденные этапы. Прогресс синхронизируется с вашим Telegram-профилем.</p>
                <div className="winner-progress-track"><span style={{ width: `${winnerProgress.percent}%` }}/></div>
                <small>{winnerProgress.percent}% общего прогресса · цикл {winnerProfile.cycle}</small>
              </div>
              <div className="winner-progress-ring" aria-label={`${winnerProgress.percent}% выполнено`}><strong>{winnerProgress.percent}%</strong><span>готовность</span></div>
            </div>

            <div className="winner-tabs" role="tablist" aria-label="Разделы Winner Center">
              {winnerSections.map(item => <button type="button" key={item.id} role="tab" aria-selected={winnerTab === item.id} className={winnerTab === item.id ? 'active' : ''} onClick={() => setWinnerTab(item.id)}><span>{item.label}</span>{item.id !== 'overview' && <small>{getWinnerProgress(winnerChecklist, winnerTaskGroups[item.id].items).completed}/{winnerTaskGroups[item.id].items.length}</small>}</button>)}
            </div>

            {winnerTab === 'overview' && <>
              <div className="winner-overview-grid">
                <div className="winner-profile-card">
                  <div className="winner-card-heading"><div><span className="section-label">МОЁ ДЕЛО</span><h2>Настройте маршрут</h2><p>Сохраните только общие сведения о процессе. Чувствительные номера и документы здесь не нужны.</p></div><span className="winner-card-icon"><Icon name="user" size={22}/></span></div>
                  <form className="winner-profile-form" onSubmit={saveWinnerProfile}>
                    <label>Программный год<input value={winnerProfile.cycle} onChange={event => setWinnerProfile(current => ({ ...current, cycle: event.target.value }))} placeholder="DV-2027" maxLength={7}/></label>
                    <label>Текущий этап<select value={winnerProfile.case_stage} onChange={event => setWinnerProfile(current => ({ ...current, case_stage: event.target.value }))}>{winnerStageOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                    <label>Страна интервью (если назначено)<input value={winnerProfile.interview_country} onChange={event => setWinnerProfile(current => ({ ...current, interview_country: event.target.value }))} placeholder="Например, Poland" maxLength={100}/></label>
                    <label>Город интервью (если назначено)<input value={winnerProfile.interview_city} onChange={event => setWinnerProfile(current => ({ ...current, interview_city: event.target.value }))} placeholder="Например, Warsaw" maxLength={100}/></label>
                    <label>Дата интервью (если назначено)<input type="date" value={winnerProfile.interview_date || ''} onChange={event => setWinnerProfile(current => ({ ...current, interview_date: event.target.value }))}/></label>
                    <label>Количество заявителей<input type="number" min="1" max="20" value={winnerProfile.applicants_count} onChange={event => setWinnerProfile(current => ({ ...current, applicants_count: event.target.value }))}/></label>
                    <button className="button-primary" type="submit" disabled={winnerSaving || winnerLoading || !session}>{winnerSaving ? 'Сохраняем…' : 'Сохранить маршрут'} <Icon name="arrow" size={15}/></button>
                  </form>
                  {!session && <p className="winner-inline-note">Откройте Mini App через @DVNavigatorAppBot, чтобы сохранять персональный прогресс.</p>}
                  {winnerMessage && <p className="winner-message" role="status">{winnerMessage}</p>}
                </div>

                <aside className="winner-overview-side">
                  <div className="winner-next-card"><span className="winner-card-icon"><Icon name="award" size={22}/></span><span className="section-label">ВАЖНО</span><h3>Проверьте отбор только на официальном портале</h3><p>Госдепартамент не отправляет письма с уведомлением о выигрыше. Официальный результат отображается в Entrant Status Check.</p><a href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer">Открыть Entrant Status Check <Icon name="arrow" size={14}/></a></div>
                  <div className="winner-privacy-card"><Icon name="lock" size={18}/><div><strong>Не сохраняйте здесь секретные номера</strong><p>Не вводите DV case number, confirmation number, паспортные данные и не загружайте документы. Храните их отдельно в защищённом месте.</p></div></div>
                  <div className="winner-quick-links"><span className="section-label">ОФИЦИАЛЬНЫЕ СИСТЕМЫ</span><a href="https://ceac.state.gov/IV/Login.aspx" target="_blank" rel="noreferrer">Форма DS-260 <Icon name="arrow" size={13}/></a><a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/visa-bulletin.html" target="_blank" rel="noreferrer">Visa Bulletin <Icon name="arrow" size={13}/></a></div>
                </aside>
              </div>
              <div className="winner-overview-checklist">
                <div className="winner-section-heading"><div><span className="section-label">ПЕРВЫЕ ДЕЙСТВИЯ</span><h2>Начните с основного</h2></div><button type="button" className="winner-text-link" onClick={() => setWinnerTab('ds260')}>К DS-260 <Icon name="arrow" size={14}/></button></div>
                <div className="winner-task-list">{(winnerTaskGroups.overview?.items || []).map(task => <label className={`winner-task ${winnerChecklist.includes(task.id) ? 'is-done' : ''}`} key={task.id}><input type="checkbox" checked={winnerChecklist.includes(task.id)} onChange={() => toggleWinnerTask(task.id)} disabled={!session || winnerSavingTaskIds.includes(task.id)}/><span className="winner-task-check"><Icon name="check" size={14}/></span><span className="winner-task-copy"><strong>{task.title}</strong><small>{task.detail}</small>{task.note && <em>{task.note}</em>}</span>{task.applicability && <span className="winner-task-tag">По ситуации</span>}</label>)}</div>
              </div>
            </>}

            {winnerTab !== 'overview' && <div className="winner-workspace">
              <div className="winner-section-heading winner-workspace-heading"><div><span className="section-label">{winnerCurrentGroup.eyebrow}</span><h2>{winnerCurrentGroup.title}</h2><p>{winnerCurrentGroup.description}</p></div><div className="winner-section-progress"><strong>{winnerGroupProgress.completed}/{winnerGroupProgress.total}</strong><span>выполнено</span></div></div>
              {winnerCurrentGroup.notice && <div className="winner-important-note"><Icon name="info" size={18}/><p>{winnerCurrentGroup.notice}</p></div>}
              <div className="winner-task-list">{(winnerCurrentGroup.items || []).map(task => <label className={`winner-task ${winnerChecklist.includes(task.id) ? 'is-done' : ''}`} key={task.id}><input type="checkbox" checked={winnerChecklist.includes(task.id)} onChange={() => toggleWinnerTask(task.id)} disabled={!session || winnerSavingTaskIds.includes(task.id)}/><span className="winner-task-check"><Icon name="check" size={14}/></span><span className="winner-task-copy"><strong>{task.title}</strong><small>{task.detail}</small>{task.note && <em>{task.note}</em>}</span>{task.applicability && <span className="winner-task-tag">По ситуации</span>}</label>)}</div>
              <div className="winner-sources-card"><div><span className="section-label">ПЕРВОИСТОЧНИКИ</span><p>Проверяйте страновые и консульские инструкции для своего места интервью. Ссылки ведут на официальные страницы Госдепартамента США.</p></div><div className="winner-source-links">{(winnerCurrentGroup.sources || []).map(source => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.label} <Icon name="arrow" size={13}/></a>)}</div></div>
              {winnerMessage && <p className="winner-message" role="status">{winnerMessage}</p>}
              <div className="winner-workspace-footer"><button type="button" className="button-ghost-light" onClick={() => setWinnerTab('overview')}>← К обзору</button><button type="button" className="button-primary" onClick={() => { const currentIndex = winnerSections.findIndex(item => item.id === winnerTab); setWinnerTab(winnerSections[Math.min(currentIndex + 1, winnerSections.length - 1)].id); }}>Следующий раздел <Icon name="arrow" size={15}/></button></div>
            </div>}

            <div className="winner-legal-footnote"><Icon name="shield" size={17}/><p>DV Navigator — независимый информационный сервис, не связанный с Госдепартаментом США. Отметки в приложении не означают, что Госдепартамент получил документы или подтвердил выполнение требований. Решения принимает только уполномоченный консульский сотрудник.</p></div>
            </>}
          </section>}

          {section === 'library' && <section className="page-panel library-page">
            <SectionHeader eyebrow="DV NAVIGATOR LIBRARY" title="Библиотека материалов" description="Практические руководства с крупным текстом, пошаговыми пояснениями и прямыми ссылками на официальные источники." aside={<button type="button" className="library-plan-link" onClick={() => navigateToSection('premium')}>Тарифы и доступ <Icon name="arrow" size={14}/></button>}/>
            {accessLoading ? <div className="dv-access-loading">Проверяем доступ к библиотеке…</div> : !hasPremiumAccess ? <div className="library-locked-panel"><span className="library-lock-icon"><Icon name="lock" size={25}/></span><div><span className="section-label">БИБЛИОТЕКА PREMIUM</span><h2>Материалы доступны с Premium</h2><p>Базовые проверки и официальные источники остаются бесплатными. Четыре расширенных руководства по документам, DS-260, интервью и медосмотру открываются с Premium или Winner Plus.</p><button type="button" className="button-primary" onClick={() => navigateToSection('premium')}>Посмотреть тарифы <Icon name="arrow" size={15}/></button></div></div> : <>
              <div className="library-access-banner"><span><Icon name="check" size={18}/></span><div><strong>{isAdmin ? 'Полный доступ администратора' : hasWinnerPlusAccess ? 'Библиотека включена в Winner Plus' : 'Библиотека включена в Premium'}</strong><small>{latestEntitlementExpiry ? `Доступ действует до ${new Date(latestEntitlementExpiry).toLocaleDateString('ru-RU')}` : isAdmin ? 'Администраторский доступ' : 'Действующая подписка подтверждена'}</small></div><button type="button" onClick={() => navigateToSection('premium')}>Управление тарифом</button></div>
              {premiumLibraryNotice && <details className="library-current-notice"><summary className="library-notice-toggle"><span className="library-notice-heading"><Icon name="info" size={18}/><strong>{premiumLibraryNotice.title}</strong></span><span className="library-notice-expand">Подробнее <span aria-hidden="true">⌄</span></span></summary><div className="library-notice-content"><p>{premiumLibraryNotice.text}</p><div className="library-notice-footer"><span>{premiumLibraryNotice.date}</span><a href={premiumLibraryNotice.sourceUrl} target="_blank" rel="noreferrer">{premiumLibraryNotice.sourceLabel} ↗</a></div></div></details>}
              <div className="library-search">
                <label className="library-search-label" htmlFor="premium-library-search">Найти в библиотеке</label>
                <div className="library-search-control">
                  <Icon name="search" size={19}/>
                  <input id="premium-library-search" type="search" value={librarySearch} onChange={(event) => setLibrarySearch(event.target.value)} placeholder="Например: свидетельство о рождении, DS-260, интервью…" autoComplete="off"/>
                  {librarySearch && <button type="button" onClick={() => setLibrarySearch('')} aria-label="Очистить поиск">×</button>}
                </div>
                <span className="library-search-hint">{librarySearch ? 'Найдено совпадений: ' + librarySearchResults.length : 'Ищите по названию, терминам и содержанию глав'}</span>
              </div>
              {normalizedLibrarySearch && !premiumLibraryLoading && !premiumLibraryError && <div className="library-search-results" aria-live="polite">
                <div className="library-search-results-heading"><strong>Результаты поиска</strong><span>{librarySearchResults.length} совпадений</span></div>
                {librarySearchResults.length > 0 ? librarySearchResults.map((result) => <a className="library-search-result" key={result.key} href={result.chapterIndex >= 0 ? '/library/' + encodeURIComponent(result.guideId) + '?chapter=' + result.chapterIndex : '/library/' + encodeURIComponent(result.guideId)}>
                  <span className="library-search-result-number">{result.guideNumber}</span>
                  <span className="library-search-result-copy"><strong>{result.guideTitle}</strong><small>{result.chapterTitle}</small><span>{result.excerpt}</span></span>
                  <span className="library-search-result-action">Открыть <Icon name="arrow" size={15}/></span>
                </a>) : <div className="library-search-empty"><Icon name="search" size={24}/><strong>Ничего не найдено</strong><p>Попробуйте другое слово: «DS-260», «справка», «интервью» или «медосмотр».</p><button type="button" onClick={() => setLibrarySearch('')}>Очистить поиск</button></div>}
              </div>}
              <div className="library-reading-progress"><div><strong>Ваш прогресс чтения</strong><span>{libraryReadIds.filter(id => premiumLibraryGuides.some(guide => guide.id === id)).length} из {premiumLibraryGuides.length} руководств отмечено</span></div><div className="library-progress-track"><span style={{ width: `${premiumLibraryGuides.length ? (libraryReadIds.filter(id => premiumLibraryGuides.some(guide => guide.id === id)).length / premiumLibraryGuides.length) * 100 : 0}%` }}/></div></div>
              {premiumLibraryLoading && <div className="premium-inline-message">Загружаем руководства…</div>}
              {premiumLibraryError && <div className="premium-inline-message" role="alert">{premiumLibraryError}</div>}
              {!normalizedLibrarySearch && !premiumLibraryLoading && !premiumLibraryError && premiumLibraryGuides.length > 0 && <div className="library-guide-list">{premiumLibraryGuides.map((guide, index) => {
                const isRead = libraryReadIds.includes(guide.id);
                return <article className="library-guide-card" key={guide.id}><div className="library-guide-number">{String(index + 1).padStart(2, '0')}</div><div className="library-guide-content"><div className="library-guide-meta"><span>{guide.number} · {guide.category}</span><span>{guide.readingMinutes || 8} мин. чтения</span><span>Проверено {guide.lastReviewed || '—'}</span></div><h2>{guide.title}</h2><p>{guide.summary}</p><div className="library-guide-card-footer">
                  <span className={isRead ? 'library-guide-status is-read' : 'library-guide-status'}>{isRead ? 'Прочитано' : libraryPositions[guide.id]?.progress ? 'Прогресс ' + libraryPositions[guide.id].progress + '%' : 'Доступно подписчикам'}</span>
                  <a className="library-open-guide" href={'/library/' + encodeURIComponent(guide.id)} aria-label={'Открыть руководство: ' + guide.title}>{libraryPositions[guide.id]?.progress ? 'Продолжить чтение' : isRead ? 'Открыть снова' : 'Открыть руководство'} <Icon name="arrow" size={16}/></a>
                </div></div></article>;
              })}</div>}
              {!premiumLibraryLoading && !premiumLibraryError && premiumLibraryGuides.length === 0 && <div className="empty-state"><span className="empty-state-icon"><Icon name="book" size={24}/></span><h2>Материалы пока не опубликованы</h2><p>Когда руководства будут доступны, они появятся здесь.</p></div>}
            </>}
          </section>}

          {section === 'premium' && <section className="page-panel premium-page">
            <SectionHeader eyebrow="ТАРИФЫ И УПРАВЛЕНИЕ ДОСТУПОМ" title="Выберите свой уровень" description="Сравните возможности, проверьте срок действующего доступа и при необходимости оформите разовую покупку." aside={<span className="heading-status"><Icon name="clock" size={15}/> 30 дней · без автопродления</span>}/>
            <div className="premium-page-actions"><button type="button" className="library-plan-link" onClick={() => navigateToSection('library')}><Icon name="book" size={16}/> Перейти в библиотеку <Icon name="arrow" size={14}/></button></div>
            <div className="premium-hero">
              <div className="premium-hero-copy">
                <span className="premium-eyebrow">БОЛЬШЕ ЯСНОСТИ НА КАЖДОМ ЭТАПЕ</span>
                <h2>Подготовка, которой<br/><em>можно управлять.</em></h2>
                <p>Пошаговые материалы, расширенные памятки и структурированные планы. Покупка — разовая, автоматического продления нет.</p>
                <div className="premium-hero-pills"><span><Icon name="shield" size={14}/> Разовая оплата</span><span><Icon name="clock" size={14}/> 30 дней доступа</span><span><Icon name="lock" size={14}/> Через Telegram Stars</span></div>
              </div>
              <div className="premium-hero-mark"><div className="premium-star-orbit"><Icon name="spark" size={46}/></div><span>DV</span><small>NAVIGATOR PLUS</small></div>
            </div>

            {hasPremiumAccess && <div className="premium-active-banner"><span className="premium-active-check"><Icon name="check" size={18}/></span><div><strong>{hasWinnerPlusAccess ? 'Winner Plus активен' : 'Premium активен'}</strong><small>Доступ действует до {new Date([...premiumEntitlements].sort((a,b) => new Date(b.expires_at)-new Date(a.expires_at))[0]?.expires_at).toLocaleDateString('ru-RU')}.</small></div><span className="premium-active-tag">АКТИВНО</span></div>}

            <div className="premium-section-heading"><div><span className="section-label">ТАРИФЫ</span><h2>Выберите доступ</h2><p>Оплата цифровых функций внутри Telegram проводится только в Telegram Stars.</p></div><span className="premium-payment-badge"><span/> XTR</span></div>
            {premiumLoading && <div className="premium-inline-message">Загружаем тарифы и историю…</div>}
            {!premiumLoading && !premiumProducts.length && <div className="premium-inline-message">Тарифы пока не загружены. Убедитесь, что миграция PREMIUM_STARS.sql выполнена в Supabase.</div>}
            <div className="premium-products-grid">
              {premiumProducts.map((product, index) => {
                const entitled = product.tier === 'winner_plus' ? hasWinnerPlusAccess : hasPremiumAccess;
                const features = Array.isArray(product.features) ? product.features : [];
                return <article className={`premium-product-card ${index === 1 ? 'premium-product-featured' : ''}`} key={product.product_key}>
                  {index === 1 && <span className="premium-recommended">ДЛЯ ПОБЕДИТЕЛЕЙ</span>}
                  <div className="premium-product-top"><span className="premium-product-icon"><Icon name={product.tier === 'winner_plus' ? 'award' : 'spark'} size={21}/></span><span className="premium-product-duration">{product.duration_days} дней</span></div>
                  <h3>{product.title}</h3><p className="premium-product-description">{product.description}</p>
                  <div className="premium-price"><strong>{product.price_stars}</strong><span>⭐ Stars</span></div>
                  <div className="premium-price-caption">Разовая оплата · без автопродления</div>
                  <ul className="premium-feature-list">{features.map((feature, featureIndex) => <li key={`${product.product_key}-${featureIndex}`}><Icon name="check" size={15}/><span>{feature}</span></li>)}</ul>
                  <button className={entitled ? 'premium-buy-button premium-owned-button' : 'premium-buy-button'} disabled={entitled || !paymentsUiEnabled || premiumBusyKey === product.product_key} onClick={() => buyPremiumProduct(product.product_key)}>
                    {entitled ? 'Доступ активен' : premiumBusyKey === product.product_key ? 'Создаём счёт…' : 'Получить доступ'}
                    {!entitled && <Icon name="arrow" size={15}/>}
                  </button>
                </article>;
              })}
            </div>

            {!paymentsUiEnabled && <div className="premium-disabled-note"><Icon name="info" size={17}/><p><strong>Платежи пока выключены.</strong> Мы сначала проверим оплату в тестовой среде Telegram. Реальные списания сейчас не производятся.</p></div>}
            <label className="premium-terms-check"><input type="checkbox" checked={premiumTermsAccepted} onChange={event => setPremiumTermsAccepted(event.target.checked)}/><span>Я прочитал(а) <a href="/terms" target="_blank" rel="noreferrer">условия цифрового доступа</a> и ознакомился(лась) с <a href="/privacy" target="_blank" rel="noreferrer">политикой конфиденциальности</a>. Доступ предоставляется после подтверждённого платежа Telegram.</span></label>
            {premiumMessage && <p className="premium-inline-message" role="status">{premiumMessage}</p>}

            <div className="premium-history-card"><div className="premium-section-heading"><div><span className="section-label">ПЛАТЕЖИ</span><h2>История покупок</h2></div><button className="premium-refresh-button" onClick={() => refreshPremiumData(true)} disabled={premiumLoading}><Icon name="clock" size={14}/> Обновить</button></div>
              {premiumOrders.length ? <div className="premium-order-list">{premiumOrders.map(order => <div className="premium-order-row" key={order.id}><div><strong>{productTitle(premiumProducts, order.product_key)}</strong><small>{new Date(order.created_at).toLocaleString('ru-RU')}</small><code>#{order.id.slice(0, 8)}</code></div><div className="premium-order-meta"><b>{order.amount_stars} ⭐</b><span className={`premium-order-status status-${order.status}`}>{order.status === 'paid' ? 'Оплачен' : order.status === 'pending' ? 'Ожидает оплаты' : order.status === 'refunded' ? 'Возвращён' : 'Не завершён'}</span></div></div>)}</div> : <p className="premium-empty-history">Покупок пока нет.</p>}
            </div>
            <p className="premium-legal-note">Цифровой доступ предоставляется на указанный срок после получения подтверждённого события successful_payment от Telegram. Оплата не гарантирует участие, отбор, запись на интервью или выдачу визы. DV Navigator не является государственным сервисом или юридическим представителем.</p>
            <div className="premium-support-links"><a href="/terms" target="_blank" rel="noreferrer">Условия покупки</a><a href="/privacy" target="_blank" rel="noreferrer">Конфиденциальность</a><a href="/paysupport" target="_blank" rel="noreferrer">Поддержка по платежам</a>{adminAccessChecked && isAdmin && <a href="/admin/payments">Управление тарифами</a>}</div>
          </section>}

          {section === 'news' && <section className="page-panel">
            <SectionHeader eyebrow="ЦЕНТР ОФИЦИАЛЬНЫХ ОБНОВЛЕНИЙ" title="Новости программы DV" description="Хронология подтверждённых публикаций по программным циклам. Сверяйте дату проверки и открывайте первоисточник перед принятием решения."/>
            <div className="updates-official-panel">
              <div className="updates-official-heading"><span className="updates-official-mark"><Icon name="shield" size={19}/></span><div><strong>Проверяйте информацию по первоисточнику</strong><p>Даты регистрации, результаты и доступность виз публикуются Госдепартаментом отдельно для каждого этапа и цикла.</p></div></div>
              <div className="updates-official-links">
                <a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html" target="_blank" rel="noreferrer">Официальная страница DV <Icon name="arrow" size={13}/></a>
                <a href="https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html" target="_blank" rel="noreferrer">Visa Bulletin <Icon name="arrow" size={13}/></a>
                <a href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer">Entrant Status Check <Icon name="arrow" size={13}/></a>
              </div>
            </div>
            <div className="updates-filter-row">
              <label>История цикла
                <select value={newsCycleFilter} onChange={event => setNewsCycleFilter(event.target.value)}>
                  <option value="all">Все циклы</option>
                  {newsCycles.map(cycle => <option key={cycle} value={cycle}>{cycle}</option>)}
                </select>
              </label>
              <span>{filteredNews.length} {filteredNews.length === 1 ? 'публикация' : filteredNews.length >= 2 && filteredNews.length <= 4 ? 'публикации' : 'публикаций'}</span>
            </div>
            {filteredNews.length ? <div className="news-list">{filteredNews.map(item => <article className="news-card" key={item.id}><div className="news-card-top"><span className="news-category">{item.category}</span><span className="news-cycle">{item.cycle || 'Diversity Visa'}</span>{item.published_at && <span className="news-published">Опубликовано · {new Date(item.published_at).toLocaleDateString('ru-RU')}</span>}<span className={item.last_verified_at ? 'news-verification is-verified' : 'news-verification'}>{item.last_verified_at ? `Источник проверен · ${new Date(item.last_verified_at).toLocaleDateString('ru-RU')}` : 'Дата проверки не указана'}</span></div><h2 className="news-card-title">{item.title}</h2><p className="news-card-deck">{item.summary}</p><details><summary>Читать подробнее <Icon name="arrow" size={13}/></summary>{renderNewsBody(item.body)}{item.source_url && <a href={item.source_url} target="_blank" rel="noreferrer">{item.source_name || 'Первоисточник'} <Icon name="arrow" size={13}/></a>}</details></article>)}</div> : <div className="empty-state"><span className="empty-state-icon"><Icon name="news" size={24}/></span><h2>Пока нет опубликованных материалов</h2><p>Здесь появятся подтверждённые администратором обновления с датой проверки и ссылкой на официальный источник.</p></div>}
          </section>}

          {section === 'profile' && <section className="page-panel profile-page">
            <SectionHeader eyebrow="ЛИЧНЫЙ КАБИНЕТ" title="Профиль" description="Персональный маршрут, доступ и настройки DV Navigator — в одном месте."/>

            <div className="profile-hero">
              <div className="profile-hero-identity">
                <span className="profile-hero-avatar">{greeting.slice(0, 1).toUpperCase()}</span>
                <div>
                  <span className="profile-hero-eyebrow">DV NAVIGATOR ACCOUNT</span>
                  <h2>{session ? greeting : 'Ваш личный кабинет'}</h2>
                  <p>{session ? (telegramUser?.username ? '@' + telegramUser.username : session.user.user_metadata?.telegram_username ? '@' + session.user.user_metadata.telegram_username : 'Telegram подключён') : 'Войдите через Telegram, чтобы синхронизировать персональный маршрут.'}</p>
                </div>
              </div>
              <span className={session ? 'profile-connection-pill is-connected' : 'profile-connection-pill is-guest'}>
                <span/>
                {session ? 'Аккаунт подключён' : 'Гостевой режим'}
              </span>
            </div>

            <div className="profile-summary-grid">
              <article className="profile-summary-card">
                <span>ПРОГРАММНЫЙ ЦИКЛ</span>
                <strong>{personalJourney.type === 'winner' ? winnerProfile.cycle : eligibilityForm.cycle}</strong>
                <small>Выбран в вашем маршруте</small>
              </article>
              <article className="profile-summary-card">
                <span>ТЕКУЩИЙ ЭТАП</span>
                <strong>{personalJourney.type === 'winner' ? 'После отбора' : 'Подготовка'}</strong>
                <small>{personalJourney.stageLabel}</small>
              </article>
              <article className="profile-summary-card">
                <span>УРОВЕНЬ ДОСТУПА</span>
                <strong>{isAdmin ? 'ADMIN' : hasWinnerPlusAccess ? 'WINNER PLUS' : hasPremiumAccess ? 'PREMIUM' : 'FREE'}</strong>
                <small>{isAdmin ? 'Полный доступ администратора' : latestEntitlementExpiry ? 'Действует до ' + new Date(latestEntitlementExpiry).toLocaleDateString('ru-RU') : 'Базовые функции доступны бесплатно'}</small>
              </article>
            </div>

            <section className="profile-next-step" aria-labelledby="profile-next-step-title">
              <div className="profile-next-step-copy">
                <span className="profile-section-eyebrow"><Icon name="clipboard" size={14}/> ВАШ ПЕРСОНАЛЬНЫЙ МАРШРУТ</span>
                <h2 id="profile-next-step-title">{personalJourney.stageTitle}</h2>
                <strong>{personalJourney.title}</strong>
                <p>{personalJourney.description}</p>
                <button type="button" className="button-primary" onClick={openPersonalJourney}>
                  Перейти к следующему шагу <Icon name="arrow" size={15}/>
                </button>
              </div>
              <div className="profile-progress-card">
                <div className="profile-progress-ring" style={{ '--profile-progress': personalJourney.progress + '%' }}>
                  <div><strong>{personalJourney.progress}%</strong><small>прогресс</small></div>
                </div>
                <div className="profile-progress-caption">
                  <strong>{personalJourney.completed} из {personalJourney.total}</strong>
                  <span>{session ? 'пунктов сохранено в маршруте' : 'пунктов в текущей сессии'}</span>
                </div>
                <div className="profile-progress-track" role="progressbar" aria-label="Прогресс персонального маршрута" aria-valuemin={0} aria-valuemax={100} aria-valuenow={personalJourney.progress}>
                  <span style={{ width: personalJourney.progress + '%' }}/>
                </div>
              </div>
            </section>

            {adminAccessChecked && isAdmin && <section className="profile-admin-panel" aria-label="Панель администратора">
              <span className="profile-admin-panel-icon"><Icon name="settings" size={21}/></span>
              <div className="profile-admin-panel-copy">
                <span>ADMINISTRATOR WORKSPACE</span>
                <strong>Администрирование DV Navigator</strong>
                <small>Новости, официальные статусы, мониторинг источников и управление доступом</small>
              </div>
              <a className="profile-admin-panel-link" href="/admin">Открыть панель <Icon name="arrow" size={15}/></a>
            </section>}

            <div className="profile-content-grid">
              <section className="profile-card profile-account-card" aria-labelledby="profile-account-title">
                <div className="profile-section-heading">
                  <div><span className="profile-section-eyebrow">ЛИЧНЫЕ ДАННЫЕ</span><h2 id="profile-account-title">Аккаунт и безопасность</h2></div>
                  <span className={session ? 'profile-account-status is-connected' : 'profile-account-status'}><Icon name={session ? 'check' : 'lock'} size={13}/>{session ? 'Подключён' : 'Не выполнен вход'}</span>
                </div>

                {session ? <>
                  <div className="profile-telegram-identity">
                    <span className="profile-telegram-avatar"><Icon name="user" size={19}/></span>
                    <div>
                      <strong>{telegramUser?.first_name || session.user.user_metadata?.name || greeting}</strong>
                      <small>{telegramUser?.username ? '@' + telegramUser.username : session.user.user_metadata?.telegram_username ? '@' + session.user.user_metadata.telegram_username : 'Аккаунт Telegram подключён'}</small>
                    </div>
                    <span className="profile-verified-label"><Icon name="shield" size={14}/> Проверен</span>
                  </div>
                  <form className="profile-form" onSubmit={saveProfile}>
                    <label>Отображаемое имя<input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Как к вам обращаться" maxLength={80}/></label>
                    <button type="submit" className="button-primary" disabled={loading}>{loading ? 'Сохраняем…' : 'Сохранить имя'} <Icon name="arrow" size={15}/></button>
                  </form>
                  {authMessage && <p className="profile-inline-message" role="status">{authMessage}</p>}
                  <div className="profile-account-footer">
                    
                    <button type="button" className="profile-signout-button" onClick={signOut}>Выйти из аккаунта <Icon name="arrow" size={15}/></button>
                  </div>
                </> : <div className="profile-login-panel">
                  <span className="profile-login-icon"><Icon name="user" size={22}/></span>
                  <div><strong>Войдите через Telegram</strong><p>Так персональный прогресс и настройки будут связаны с вашим аккаунтом, а не только с текущей сессией.</p></div>
                  {telegramAuthStatus === 'not_telegram'
                    ? <a className="button-primary" href="https://t.me/DVNavigatorAppBot">Открыть @DVNavigatorAppBot <Icon name="arrow" size={15}/></a>
                    : <button type="button" className="button-primary" onClick={loginWithTelegram} disabled={loading || !supabaseConfigured}>{loading ? 'Проверяем…' : 'Войти через Telegram'} <Icon name="arrow" size={15}/></button>}
                  {!supabaseConfigured && <p className="profile-inline-message">Подключение Supabase не настроено.</p>}
                  {authMessage && <p className="profile-inline-message" role="status">{authMessage}</p>}
                </div>}
              </section>

              <div className="profile-side-column">
                <section className="profile-card profile-ai-quota" aria-labelledby="profile-ai-title">
                  <div className="profile-section-heading">
                    <div><span className="profile-section-eyebrow">AI NAVIGATOR</span><h2 id="profile-ai-title">Вопросы помощнику</h2></div>
                    <span className="profile-ai-icon"><Icon name="spark" size={19}/></span>
                  </div>
                  <div className="profile-quota-value">
                    <strong>{session && Number.isFinite(aiQuotaSnapshot?.remaining) ? aiQuotaSnapshot.remaining : '15'}</strong>
                    <span>{session && Number.isFinite(aiQuotaSnapshot?.remaining) ? 'из 15 осталось по последнему ответу' : 'до 15 вопросов в сутки'}</span>
                  </div>
                  <p>{!session
                    ? 'Войдите через Telegram, чтобы использовать личную дневную квоту.'
                    : aiQuotaSnapshot?.resetsAt
                      ? 'Обновление лимита: ' + new Date(aiQuotaSnapshot.resetsAt).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC.'
                      : aiQuotaSnapshot?.checkedAt
                        ? 'Последняя проверка: ' + new Date(aiQuotaSnapshot.checkedAt).toLocaleString('ru-RU') + '. Точный остаток обновится после следующего ответа.'
                        : 'Точный остаток появится после первого ответа AI-помощника. Лимит обновляется ежедневно по UTC.'}</p>
                  <button type="button" className="profile-card-link" onClick={() => navigateToSection('assistant')}>Задать вопрос <Icon name="arrow" size={14}/></button>
                </section>

                <section className="profile-card profile-reading-card" aria-labelledby="profile-reading-title">
                  <div className="profile-section-heading"><div><span className="profile-section-eyebrow">ПРЕДПОЧТЕНИЯ</span><h2 id="profile-reading-title">Комфорт чтения</h2></div><span className="profile-reading-icon"><Icon name="book" size={18}/></span></div>
                  <p>Размер текста применяется ко всем разделам и сохраняется на этом устройстве.</p>
                  <div className="reader-setting-controls">
                    <button type="button" onClick={() => adjustReaderScale(-0.1)} disabled={readerScale <= 0.9} aria-label="Уменьшить размер текста">A−</button>
                    <span>{Math.round(readerScale * 100)}%</span>
                    <button type="button" onClick={() => adjustReaderScale(0.1)} disabled={readerScale >= 1.25} aria-label="Увеличить размер текста">A+</button>
                    <button type="button" className="reader-reset" onClick={() => { setReaderScale(1); try { window.localStorage.setItem('dv-navigator-reader-scale', '1'); } catch {} }}>Сбросить</button>
                  </div>
                </section>

                <section className="profile-card profile-privacy-card" aria-labelledby="profile-privacy-title">
                  <div className="profile-section-heading"><div><span className="profile-section-eyebrow">КОНФИДЕНЦИАЛЬНОСТЬ</span><h2 id="profile-privacy-title">Контроль данных</h2></div><span className="profile-privacy-icon"><Icon name="shield" size={18}/></span></div>
                  <p>Не отправляйте в AI-помощник паспортные данные, confirmation number, номера дел и сканы документов. Проверка фото и файлов выполняется на устройстве.</p>
                  <div className="profile-legal-links"><a href="/privacy" target="_blank" rel="noreferrer">Политика конфиденциальности <Icon name="arrow" size={13}/></a><a href="/terms" target="_blank" rel="noreferrer">Условия использования <Icon name="arrow" size={13}/></a></div>
                  <div className="profile-delete-request"><span><strong>Нужен запрос на удаление аккаунта?</strong><small>Напишите в поддержку — запрос обработает команда вручную.</small></span><a href="https://t.me/dvn_support" target="_blank" rel="noreferrer" aria-label="Написать в поддержку по удалению аккаунта"><Icon name="arrow" size={15}/></a></div>
                </section>
              </div>
            </div>
          </section>}
        </div>

        <footer className="footer"><span>© {new Date().getFullYear()} DV Navigator</span><span>Независимый информационный сервис · Не аффилирован с Госдепартаментом США</span><nav className="footer-legal-links" aria-label="Юридическая информация"><a href="/privacy">Конфиденциальность</a><a href="/terms">Условия</a><a href="/paysupport">Поддержка платежей</a></nav><a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html" target="_blank" rel="noreferrer">Официальный источник <Icon name="arrow" size={12}/></a></footer>
      </main>

      <nav className="mobile-nav" aria-label="Основная навигация">
        {navItems.map(item => <button type="button" key={item.id} className={activeNavId === item.id ? 'active' : ''} aria-current={activeNavId === item.id ? 'page' : undefined} onClick={() => navigateToSection(item.id)}><Icon name={item.icon} size={19}/><small>{item.short}</small></button>)}
      </nav>
    </div>
  );
}
