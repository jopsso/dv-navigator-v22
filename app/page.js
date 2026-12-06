'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useGlobal, useProfile, useQuota, triggerHaptic } from './GlobalProvider';
import { supabase } from '../lib/supabase';
import { ACTIVE_PROGRAM_CYCLE } from '../lib/dv-program-cycle.mjs';
import { derivePreparationProgress } from '../lib/preparation-progress.mjs';
import {
  readDocumentVaultProfile,
  subscribeDocumentVault,
} from '../lib/document-vault.mjs';
import {
  readPreparedPhotoEntries,
  subscribePreparationStorage,
} from '../lib/preparation-plan.mjs';
import { Icon } from './components/AppUi';
import SplashOnboarding from './components/SplashOnboarding';
import './home.css';

const PhotoCheckEngine = dynamic(() => import('./components/PhotoCheckEngine'), { ssr: false, loading: () => null });

const NEWS_ITEMS = [
  {
    id: 'ivannikov-hearing',
    dot: 'amber',
    meta: 'Суд · 11 дек',
    title: 'Слушание по делу Ivannikov v. Rubio назначено на 11 декабря',
    summary:
      'Рассмотрение ходатайства о предварительном запрете назначено на 11 декабря 2026 года, 10:00. Это дата судебного слушания, а не открытия регистрации DV-2027.',
    href: 'https://www.drdocket.com/case/ivan-ivannikov-v-marco-rubio-cacd-2026',
    actionLabel: 'Открыть карточку дела',
    external: true,
  },
  {
    id: 'passport-fee-rules',
    dot: 'blue',
    meta: 'Правила · $1',
    title: 'Утверждены новые правила: действующий паспорт и сбор $1',
    summary:
      'Для официальной анкеты требуется действующий паспорт; регистрационный сбор составляет $1. Данные и документы для подготовки заявки в DV Navigator остаются на устройстве и не загружаются в приложение.',
    href: 'https://www.govinfo.gov/content/pkg/FR-2026-03-11/html/2026-04737.htm',
    actionLabel: 'Официальный текст о паспорте',
    external: true,
    secondaryHref: 'https://www.govinfo.gov/content/pkg/FR-2025-09-16/html/2025-17851.htm',
    secondaryLabel: 'Правило о сборе $1',
  },
  {
    id: 'why-cycle',
    dot: 'emerald',
    meta: 'Разбор · 2027',
    title: 'Почему ближайший цикл называется DV-2027, а не DV-2028',
    summary:
      'Госдепартамент отдельно объявит дату старта регистрации DV-2027. Официального окна пока нет; мы не обещаем даты и не выдаём судебное слушание за старт лотереи.',
    href: '/library',
    actionLabel: 'Открыть библиотеку',
    external: false,
  },
];

function impactLight() {
  if (typeof window === 'undefined') return;
  try {
    if (window.Telegram?.WebApp?.HapticFeedback?.impactOccurred) {
      window.Telegram.WebApp.HapticFeedback.impactOccurred('light');
      return;
    }
  } catch {}
  triggerHaptic();
}

function getPlanLabel(isAdmin, planId) {
  if (isAdmin) return 'Admin';
  if (planId === 'family_season') return 'Семья + AI';
  if (planId === 'solo_season') return '1 Заявитель';
  if (planId === 'winner_60d') return 'Winner Plus';
  if (planId === 'agency_pack_25') return 'Агентство';
  return 'Базовый';
}

function getCompactAiBadge(snapshot, planId, isAdmin) {
  if (isAdmin) return 'Admin';
  const hasRemaining =
    snapshot?.remaining !== null &&
    snapshot?.remaining !== undefined &&
    Number.isFinite(Number(snapshot.remaining));
  const remaining = hasRemaining ? Number(snapshot.remaining) : null;
  if (hasRemaining) {
    if (remaining <= 0) return '0 left';
    if (!planId || planId === 'free') return remaining + ' free';
    return remaining + ' ост.';
  }
  if (planId === 'family_season') return '20/д';
  if (planId === 'winner_60d') return '30/д';
  if (planId === 'agency_pack_25') return '50/д';
  if (planId === 'solo_season') return '7 ост.';
  return '2 free';
}

function getShortNextStepLabel(nextStep, preparationReady) {
  if (preparationReady) return 'Шпаргалка';
  switch (nextStep?.id) {
    case 'eligibility':
      return 'Допуск';
    case 'passport':
      return 'Паспорт';
    case 'family':
      return 'Семья';
    case 'photo':
      return 'Фото';
    case 'fee':
      return 'Сбор $1';
    default:
      return 'Допуск';
  }
}

function BiometricViewfinder() {
  return (
    <svg
      className="lg-viewfinder-svg"
      viewBox="0 0 92 92"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="lgBracketGlow" x1="12" y1="12" x2="80" y2="80" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93C5FD" />
          <stop offset="50%" stopColor="#60A5FA" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
        <linearGradient id="lgHeadFill" x1="46" y1="18" x2="46" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="rgba(147, 197, 253, 0.24)" />
          <stop offset="100%" stopColor="rgba(56, 189, 248, 0.04)" />
        </linearGradient>
      </defs>

      {/* Proportion guide grid */}
      <line x1="46" y1="11" x2="46" y2="81" stroke="rgba(147, 197, 253, 0.24)" strokeWidth="0.9" strokeDasharray="2.5 2.5" />
      <line x1="11" y1="44" x2="81" y2="44" stroke="rgba(147, 197, 253, 0.22)" strokeWidth="0.9" strokeDasharray="2.5 2.5" />
      <line x1="18" y1="22" x2="74" y2="22" stroke="rgba(147, 197, 253, 0.14)" strokeWidth="0.75" />
      <line x1="18" y1="68" x2="74" y2="68" stroke="rgba(147, 197, 253, 0.14)" strokeWidth="0.75" />

      {/* US State Dept head & shoulders silhouette */}
      <ellipse cx="46" cy="43" rx="16.5" ry="20.5" fill="url(#lgHeadFill)" stroke="rgba(191, 219, 254, 0.62)" strokeWidth="1.2" />
      <path d="M23 79c3.4-9.8 11.4-14.2 23-14.2S65.6 69.2 69 79" stroke="rgba(191, 219, 254, 0.48)" strokeWidth="1.2" strokeLinecap="round" />

      {/* Subtle facial landmarks */}
      <circle cx="39.5" cy="42.5" r="1.4" fill="#93C5FD" />
      <circle cx="52.5" cy="42.5" r="1.4" fill="#93C5FD" />
      <path d="M41.5 52.5c2.7 2.2 6.3 2.2 9 0" stroke="rgba(147, 197, 253, 0.72)" strokeWidth="1.2" strokeLinecap="round" />

      {/* Luminous corner focus brackets */}
      <path d="M13 24V17a4 4 0 0 1 4-4h7" stroke="url(#lgBracketGlow)" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M68 13h7a4 4 0 0 1 4 4v7" stroke="url(#lgBracketGlow)" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M79 68v7a4 4 0 0 1-4 4h-7" stroke="url(#lgBracketGlow)" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M24 79h-7a4 4 0 0 1-4-4v-7" stroke="url(#lgBracketGlow)" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

export default function HomePage() {
  const router = useRouter();
  const {
    session,
    currentPlanId,
    isAdmin,
    isTelegramMiniApp,
    openMainPaywall,
  } = useGlobal();
  const { aiQuotaSnapshot } = useQuota();
  const { dvAlertsEnabled, setDvAlertsEnabled, hasLinkedTelegramAccount } = useProfile();

  const [documentProfile, setDocumentProfile] = useState(null);
  const [preparedPhotos, setPreparedPhotos] = useState([]);
  const [checkedTasks, setCheckedTasks] = useState([]);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [cycleProgram, setCycleProgram] = useState(null);
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  const [activeSheet, setActiveSheet] = useState(null); // null | { type: 'cycle' } | { type: 'steps' } | { type: 'news', item }
  const [homeStage, setHomeStage] = useState('loading');
  const [onboardingProfile, setOnboardingProfile] = useState(null);
  const [photoCheckOpen, setPhotoCheckOpen] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setHomeStage('onboarding');
      return undefined;
    }
    if (!session?.user?.id) {
      const timer = window.setTimeout(() => setHomeStage('onboarding'), 1400);
      return () => window.clearTimeout(timer);
    }
    let active = true;
    supabase
      .from('user_profiles')
      .select('country_of_birth,education_level,has_valid_passport,onboarding_completed_at')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setHomeStage('onboarding');
          return;
        }
        const complete = Boolean(data?.onboarding_completed_at && data?.country_of_birth && data?.education_level);
        if (complete) {
          setOnboardingProfile({ countryOfBirth: data.country_of_birth, educationLevel: data.education_level, hasValidPassport: Boolean(data.has_valid_passport) });
          setHomeStage('dashboard');
        } else {
          setHomeStage('onboarding');
        }
      })
      .catch(() => { if (active) setHomeStage('onboarding'); });
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => {
    if (homeStage !== 'dashboard') return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('open') !== 'photo-check') return;
    url.searchParams.delete('open');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    setPhotoCheckOpen(true);
  }, [homeStage]);

  useEffect(() => {
    const syncLocalData = () => {
      setDocumentProfile(readDocumentVaultProfile());
      setPreparedPhotos(readPreparedPhotoEntries());
    };
    syncLocalData();
    const unsubscribeDocuments = subscribeDocumentVault(syncLocalData);
    const unsubscribePreparation = subscribePreparationStorage(syncLocalData);
    return () => {
      unsubscribeDocuments();
      unsubscribePreparation();
    };
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;
    supabase
      .from('dv_programs')
      .select('cycle,status,status_label,summary,official_url,is_published,last_verified_at')
      .eq('cycle', ACTIVE_PROGRAM_CYCLE)
      .maybeSingle()
      .then(({ data, error }) => {
        if (active && !error) setCycleProgram(data || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setCheckedTasks([]);
      setEligibilityHistory([]);
      return undefined;
    }

    let active = true;
    Promise.all([
      supabase
        .from('user_checklist_items')
        .select('task_key')
        .eq('user_id', session.user.id)
        .eq('cycle', 'current')
        .eq('is_done', true),
      supabase
        .from('user_eligibility_checks')
        .select('cycle,answers,overall_status,result,created_at')
        .eq('user_id', session.user.id)
        .eq('cycle', ACTIVE_PROGRAM_CYCLE)
        .order('created_at', { ascending: false })
        .limit(1),
    ])
      .then(([checklistResult, eligibilityResult]) => {
        if (!active) return;
        if (!checklistResult.error) {
          setCheckedTasks((checklistResult.data || []).map(item => item.task_key));
        }
        if (!eligibilityResult.error) {
          setEligibilityHistory(eligibilityResult.data || []);
        }
      })
      .catch(() => {
        if (active) setAlertMessage('Не удалось обновить облачный прогресс. Проверьте подключение.');
      });
    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!activeSheet) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') setActiveSheet(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSheet]);

  const latestEligibility = eligibilityHistory[0] || null;
  const progress = useMemo(
    () =>
      derivePreparationProgress({
        documentProfile,
        checkedIds: checkedTasks,
        preparedPhotos,
        latestEligibility,
      }),
    [documentProfile, checkedTasks, preparedPhotos, latestEligibility],
  );

  const cycleVerifiedAt = cycleProgram?.last_verified_at ? new Date(cycleProgram.last_verified_at) : null;
  const cycleVerificationAge =
    cycleVerifiedAt && Number.isFinite(cycleVerifiedAt.getTime())
      ? Date.now() - cycleVerifiedAt.getTime()
      : Number.POSITIVE_INFINITY;
  const cyclePublished = cycleProgram?.is_published === true && Boolean(cycleVerifiedAt);
  const cycleVerificationFresh =
    cyclePublished && cycleVerificationAge >= 0 && cycleVerificationAge <= 7 * 24 * 60 * 60 * 1000;
  const registrationOpen = cycleVerificationFresh && cycleProgram?.status === 'registration_open';

  const islandStatusText = registrationOpen
    ? 'Регистрация DV-2027 открыта'
    : cycleVerificationFresh && cycleProgram?.status_label
      ? cycleProgram.status_label
      : 'Пауза до суда 11 дек';

  const cycleStatusSummary =
    cycleVerificationFresh && String(cycleProgram.summary || '').trim()
      ? String(cycleProgram.summary).trim().slice(0, 520)
      : cyclePublished
        ? 'Последняя ручная проверка статуса была ' +
          cycleVerifiedAt.toLocaleDateString('ru-RU') +
          '. До повторной сверки не используйте эту запись как актуальное расписание.'
        : 'DV-2027 пока не открыта: прежний судебный приказ об открытии регистрации приостановлен. Слушание по делу Ivannikov v. Rubio назначено на 11 декабря 2026 года — это дата судебного заседания, а не старта лотереи.';

  const officialSourceUrl =
    cycleProgram?.official_url ||
    'https://travel.state.gov/en/newsroom/visas/2025/changes-to-2027-dv-program-entry-period.html';

  const planLabel = getPlanLabel(isAdmin, currentPlanId);
  const compactAiBadge = getCompactAiBadge(aiQuotaSnapshot, currentPlanId, isAdmin);
  const isFree = !isAdmin && (!currentPlanId || currentPlanId === 'free');
  const showSeasonOffer = !isAdmin && ['solo_season', 'family_season'].includes(currentPlanId);
  const marriedAtEntry = latestEligibility?.answers?.marriedAtEntry;
  const offerKind = isFree
    ? marriedAtEntry === 'no'
      ? 'family-general'
      : 'family-spouse'
    : showSeasonOffer
      ? 'fee'
      : null;

  const preparationReady = progress.completedCount === progress.total;
  const nextStepRoute = preparationReady
    ? '/preparation#pp-cheat-sheet'
    : progress.nextStep?.route || '/eligibility';
  const nextStepShort = getShortNextStepLabel(progress.nextStep, preparationReady);

  const ringRadius = 17;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.min(100, Math.max(0, progress.progressPercent)) / 100);

  const readinessSteps = useMemo(
    () => [
      {
        id: 'eligibility',
        title: 'Допуск к DV-2027',
        subtitle: progress.eligibilityIsReady
          ? 'Допущен · проверка пройдена'
          : 'Страна рождения, образование и стаж',
        done: progress.eligibilityIsReady,
        route: '/eligibility',
      },
      {
        id: 'passport',
        title: 'Паспорт и латиница ФИО',
        subtitle: progress.passportReady
          ? 'Данные проверены локально'
          : 'Написание без отчества и срок действия',
        done: progress.passportReady,
        route: '/documents',
      },
      {
        id: 'family',
        title: 'Состав семьи в анкете',
        subtitle: progress.familyAuditReady
          ? 'Состав семьи подтверждён'
          : 'Супруг(а) и неженатые дети до 21 года',
        done: progress.familyAuditReady,
        route: '/preparation?open=family-audit',
      },
      {
        id: 'photo',
        title: 'Фото 600×600 JPEG',
        subtitle:
          progress.preparedPhotoCount > 0
            ? 'Готово ' + progress.preparedPhotoCount + ' из ' + progress.participantCount + ' фото'
            : 'AI-анализ · 600×600 JPEG · ≤ 240 КБ',
        done: progress.allPhotosReady,
        route: '/photo',
      },
      {
        id: 'fee',
        title: 'Регистрационный сбор $1',
        subtitle: progress.feeReady
          ? 'Карта для оплаты подготовлена'
          : 'Новое правило Госдепа США для DV-2027',
        done: progress.feeReady,
        route: '/library/entry-rules',
      },
    ],
    [progress],
  );

  function openPhotoCheck() {
    impactLight();
    setActiveSheet(null);
    setPhotoCheckOpen(true);
  }

  function navigate(path) {
    if (path === '/photo') {
      openPhotoCheck();
      return;
    }
    impactLight();
    setActiveSheet(null);
    router.push(path);
  }

  async function handleAlertToggle(nextValue) {
    impactLight();
    if (!session?.user?.id || !supabase) {
      setAlertMessage('Войдите через Telegram, чтобы сохранить подписку на уведомление.');
      setActiveSheet({ type: 'cycle' });
      return;
    }
    if (!hasLinkedTelegramAccount) {
      setAlertMessage('Сначала откройте @DVNavigatorAppBot и нажмите Start, затем включите алерт.');
      setActiveSheet({ type: 'cycle' });
      return;
    }
    setAlertBusy(true);
    setAlertMessage('');
    try {
      const { error } = await supabase
        .from('user_profiles')
        .upsert(
          {
            id: session.user.id,
            dv_alerts_enabled: Boolean(nextValue),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' },
        );
      if (error) {
        setAlertMessage('Не удалось сохранить подписку. Повторите попытку.');
      } else {
        setDvAlertsEnabled(Boolean(nextValue));
        setAlertMessage(
          nextValue
            ? 'Алерт включён. Напишем в Telegram в минуту официального старта.'
            : 'Уведомление о старте отключено.',
        );
      }
    } catch {
      setAlertMessage('Не удалось связаться с сервером. Повторите попытку.');
    } finally {
      setAlertBusy(false);
    }
  }

  function handleIslandAlertClick() {
    if (hasLinkedTelegramAccount && session?.user?.id && supabase) {
      handleAlertToggle(!dvAlertsEnabled);
      return;
    }
    impactLight();
    setActiveSheet({ type: 'cycle' });
  }

  function openOffer() {
    impactLight();
    if (isTelegramMiniApp && openMainPaywall({ trigger: 'photo_export' })) return;
    navigate('/premium');
  }

  function openSheet(sheet) {
    impactLight();
    setActiveSheet(sheet);
  }

  function closeSheet() {
    impactLight();
    setActiveSheet(null);
  }

  if (homeStage === 'loading') {
    return <main className="loading-view" role="status" aria-label="Загружаем профиль"><span className="native-spinner" /></main>;
  }

  if (homeStage === 'onboarding') {
    return <SplashOnboarding onComplete={(profile) => { setOnboardingProfile(profile); setHomeStage('dashboard'); }} />;
  }

  return (
    <div className="lg-home" data-cycle={ACTIVE_PROGRAM_CYCLE} data-onboarding-country={onboardingProfile?.countryOfBirth || undefined}>
      {/* MODULE 1: Ultra-Clean Header + Dynamic Island (Live Activity) */}
      <section className="lg-top-stack" aria-label="Статус программы и профиль">
        <header className="lg-header">
          <div className="lg-brand-row">
            <h1 className="lg-title">DV Navigator</h1>
            <span className={'lg-cycle-badge' + (registrationOpen ? ' is-open' : '')}>
              {ACTIVE_PROGRAM_CYCLE}
            </span>
          </div>
          <button
            type="button"
            className="lg-plan-pill lg-glass-material lg-tactile"
            aria-label={'Текущий тариф: ' + planLabel + '. Открыть профиль'}
            onClick={() => navigate('/profile')}
          >
            <span>{planLabel}</span>
            <Icon name="chevron-right" size={14} />
          </button>
        </header>

        <div className="lg-island lg-obsidian-material" role="region" aria-label="Статус регистрации DV-2027">
          <button
            type="button"
            className="lg-island-status lg-tactile"
            onClick={() => openSheet({ type: 'cycle' })}
            aria-label="Открыть подробности о статусе DV-2027 и деле Ivannikov v. Rubio"
          >
            <span className={'lg-island-dot' + (registrationOpen ? ' is-open' : '')} aria-hidden="true" />
            <span className="lg-island-label">{islandStatusText}</span>
            <span className="lg-island-info" aria-hidden="true">
              <Icon name="info" size={15} />
            </span>
          </button>

          {registrationOpen ? (
            <a
              className="lg-island-alert-btn is-active lg-tactile"
              href="https://dvprogram.state.gov/"
              target="_blank"
              rel="noreferrer noopener"
              onClick={() => impactLight()}
            >
              Подать ↗
            </a>
          ) : (
            <button
              type="button"
              className={'lg-island-alert-btn lg-tactile' + (dvAlertsEnabled ? ' is-active' : '')}
              disabled={alertBusy}
              aria-pressed={dvAlertsEnabled === true}
              onClick={handleIslandAlertClick}
            >
              {dvAlertsEnabled ? (
                <>
                  <span>Вкл ✓</span>
                </>
              ) : (
                <>
                  <Icon name="bell" size={13} />
                  <span>Алерт</span>
                </>
              )}
            </button>
          )}
        </div>

        {alertMessage && !activeSheet && (
          <div className="lg-alert-toast lg-glass-material" role="status">
            <span>{alertMessage}</span>
            <button type="button" aria-label="Скрыть уведомление" onClick={() => setAlertMessage('')}>
              ×
            </button>
          </div>
        )}
      </section>

      {/* MODULE 2: Hero Center — AI Photo Studio & Readiness Pass */}
      <section className="lg-hero-pass lg-glass-material" aria-label="Photo Check и готовность заявки">
        <div className="lg-studio-stage">
          <div className="lg-studio-copy">
            <span className="lg-studio-badge">
              <Icon name="spark" size={11} />
              AI STUDIO · ГОСДЕП США
            </span>
            <h2 className="lg-studio-title">Photo Check</h2>
            <p className="lg-studio-sub">
              {progress.preparedPhotoCount > 0
                ? 'Готово ' + progress.preparedPhotoCount + ' из ' + progress.participantCount + ' · 600×600 JPEG · ≤ 240 КБ'
                : 'Автокадрирование, свет и вес ≤ 240 КБ'}
            </p>
            <button
              type="button"
              className="lg-studio-cta lg-tactile"
              onClick={() => navigate('/photo')}
            >
              <span>Открыть Photo Check</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>

          <button
            type="button"
            className="lg-viewfinder-btn lg-tactile"
            aria-label="Открыть AI-проверку фото 600×600"
            onClick={() => navigate('/photo')}
          >
            <span className="lg-viewfinder">
              <BiometricViewfinder />
              <span className="lg-viewfinder-scan" aria-hidden="true" />
            </span>
            <span className="lg-viewfinder-status">AI READY</span>
          </button>
        </div>

        <div className="lg-readiness-dock">
          <button
            type="button"
            className="lg-readiness-trigger lg-tactile"
            onClick={() => openSheet({ type: 'steps' })}
            aria-label={'Готовность заявки ' + progress.progressPercent + '%. Открыть все 5 шагов'}
          >
            <span className="lg-ring-wrap" aria-hidden="true">
              <svg className="lg-ring-svg" viewBox="0 0 42 42">
                <circle className="lg-ring-track" cx="21" cy="21" r={ringRadius} />
                <circle
                  className={'lg-ring-fill' + (preparationReady ? ' is-complete' : '')}
                  cx="21"
                  cy="21"
                  r={ringRadius}
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <span className="lg-ring-pct">{progress.progressPercent}%</span>
            </span>

            <span className="lg-readiness-copy">
              <strong>Готовность заявки</strong>
              <span>
                Этап {progress.completedCount} из {progress.total} · Все шаги ›
              </span>
            </span>
          </button>

          <button
            type="button"
            className="lg-next-pill lg-tactile"
            onClick={() => navigate(nextStepRoute)}
          >
            <span>{nextStepShort}</span>
            <Icon name="chevron-right" size={14} />
          </button>
        </div>
      </section>

      {/* MODULE 3: Dual Liquid Glass Dock (2 Symmetrical 50/50 Cards) */}
      <section className="lg-bento-dock" aria-label="Ключевые сервисы">
        <button
          type="button"
          className="lg-bento-card lg-glass-material lg-tactile"
          onClick={() => navigate('/eligibility')}
        >
          <div className="lg-bento-top">
            <span className="lg-lens lg-lens-emerald" aria-hidden="true">
              <Icon name="shield" size={22} />
            </span>
            <span
              className={'lg-bento-arrow' + (progress.eligibilityIsReady ? ' is-ready' : '')}
              aria-hidden="true"
            >
              {progress.eligibilityIsReady ? '✓' : '↗'}
            </span>
          </div>
          <div className="lg-bento-copy">
            <strong>Допуск к лотерее</strong>
            <span>
              {progress.eligibilityIsReady
                ? 'Допущен · Проверить заново'
                : 'Страна, диплом и стаж · 1 мин'}
            </span>
          </div>
        </button>

        <button
          type="button"
          className="lg-bento-card lg-glass-material lg-tactile"
          onClick={() => navigate('/assistant')}
        >
          <div className="lg-bento-top">
            <span className="lg-lens lg-lens-sapphire" aria-hidden="true">
              <Icon name="spark" size={22} />
            </span>
            <span className="lg-bento-quota">{compactAiBadge}</span>
          </div>
          <div className="lg-bento-copy">
            <strong>AI-помощник</strong>
            <span>База правил США и сбор $1</span>
          </div>
        </button>
      </section>

      {/* MODULE 4: Compact Premium Capsule «Family Pass · ×2 шанса» */}
      {offerKind && (
        <section aria-label="Семейный доступ и правила сезона">
          {offerKind === 'fee' ? (
            <button
              type="button"
              className="lg-family-pass lg-tactile"
              onClick={() => navigate('/library/entry-rules')}
            >
              <div className="lg-family-top">
                <span className="lg-family-badge">ВАЖНО ПЕРЕД ПОДАЧЕЙ · {ACTIVE_PROGRAM_CYCLE}</span>
              </div>
              <div className="lg-family-main">
                <div className="lg-family-copy">
                  <strong>Новые правила: сбор $1 и паспорт</strong>
                  <span>Проверьте требования Госдепа США перед открытием окна</span>
                </div>
                <span className="lg-price-pill">
                  Памятка <Icon name="chevron-right" size={14} />
                </span>
              </div>
            </button>
          ) : (
            <button
              type="button"
              className="lg-family-pass lg-tactile"
              onClick={openOffer}
            >
              <div className="lg-family-top">
                <span className="lg-avatar-stack" aria-hidden="true">
                  <span className="lg-avatar-orb is-him">
                    <Icon name="user" size={14} />
                  </span>
                  <span className="lg-avatar-orb is-her">
                    <Icon name="user" size={14} />
                  </span>
                </span>
                <span className="lg-family-badge">×2 ШАНСА НА ВЫИГРЫШ</span>
              </div>
              <div className="lg-family-main">
                <div className="lg-family-copy">
                  <strong>Семейный доступ до 8 чел.</strong>
                  <span>Две анкеты для супругов · Весь сезон {ACTIVE_PROGRAM_CYCLE}</span>
                </div>
                <span className="lg-price-pill">
                  <span>399 ⭐</span>
                  <Icon name="chevron-right" size={14} />
                </span>
              </div>
            </button>
          )}
        </section>
      )}

      {/* MODULE 5: Horizontal Ticker «Сводка DV-2027» + Disclaimer */}
      <section className="lg-ticker-section" aria-labelledby="lg-ticker-title">
        <div className="lg-ticker-head">
          <h2 id="lg-ticker-title">Сводка {ACTIVE_PROGRAM_CYCLE}</h2>
          <button
            type="button"
            className="lg-ticker-all lg-tactile"
            onClick={() => navigate('/news')}
          >
            <span>Все</span>
            <Icon name="chevron-right" size={15} />
          </button>
        </div>

        <div className="lg-ticker-rail" role="list">
          {NEWS_ITEMS.map(item => (
            <button
              type="button"
              role="listitem"
              key={item.id}
              className="lg-news-card lg-glass-material lg-tactile"
              onClick={() => openSheet({ type: 'news', item })}
            >
              <span className="lg-news-meta">
                <span className={'lg-news-dot is-' + item.dot} aria-hidden="true" />
                <span>{item.meta}</span>
              </span>
              <h3 className="lg-news-title">{item.title}</h3>
            </button>
          ))}
        </div>
      </section>

      <p className="lg-disclaimer">
        DV Navigator — независимый сервис подготовки к лотерее и не связан с Госдепартаментом США.
      </p>

      {/* iOS 26 LIQUID GLASS BOTTOM SHEETS */}
      {activeSheet && (
        <div
          className="lg-sheet-overlay"
          role="presentation"
          onClick={event => {
            if (event.target === event.currentTarget) closeSheet();
          }}
        >
          <div className="lg-sheet" role="dialog" aria-modal="true" aria-labelledby="lg-sheet-title">
            <div className="lg-sheet-grabber" aria-hidden="true" />

            {activeSheet.type === 'cycle' && (
              <>
                <div className="lg-sheet-head">
                  <div>
                    <span className="lg-sheet-kicker">
                      {ACTIVE_PROGRAM_CYCLE} · {registrationOpen ? 'РЕГИСТРАЦИЯ ОТКРЫТА' : 'ОФИЦИАЛЬНЫЙ СТАТУС'}
                    </span>
                    <h3 id="lg-sheet-title">{islandStatusText}</h3>
                  </div>
                  <button type="button" className="lg-sheet-close lg-tactile" aria-label="Закрыть" onClick={closeSheet}>
                    ×
                  </button>
                </div>

                <div className="lg-sheet-body">
                  <p className="lg-sheet-text">{cycleStatusSummary}</p>
                  {cycleVerificationFresh && cycleVerifiedAt && (
                    <p className="lg-sheet-meta-note">
                      Последняя сверка: {cycleVerifiedAt.toLocaleDateString('ru-RU')}
                    </p>
                  )}

                  {!registrationOpen && (
                    <div className="lg-sheet-alert-box">
                      <div className="lg-sheet-alert-copy">
                        <strong>Уведомить в минуту старта {ACTIVE_PROGRAM_CYCLE}</strong>
                        <small>
                          {hasLinkedTelegramAccount
                            ? dvAlertsEnabled
                              ? 'Подписка активна — пришлём сообщение в Telegram сразу после подтверждения.'
                              : 'Пришлём сообщение в Telegram после официальной сверки Госдепа.'
                            : 'Откройте @DVNavigatorAppBot, нажмите Start и вернитесь в приложение.'}
                        </small>
                      </div>
                      {hasLinkedTelegramAccount && session?.user?.id ? (
                        <button
                          type="button"
                          className={'lg-island-alert-btn lg-tactile' + (dvAlertsEnabled ? ' is-active' : '')}
                          disabled={alertBusy}
                          onClick={() => handleAlertToggle(!dvAlertsEnabled)}
                        >
                          {dvAlertsEnabled ? 'Вкл ✓' : 'Включить'}
                        </button>
                      ) : (
                        <a
                          className="lg-island-alert-btn lg-tactile"
                          href="https://t.me/DVNavigatorAppBot?start=dv_alerts"
                          target="_blank"
                          rel="noreferrer noopener"
                          onClick={() => impactLight()}
                        >
                          Бот ↗
                        </a>
                      )}
                    </div>
                  )}

                  {alertMessage && (
                    <p className="lg-sheet-feedback" role="status">
                      {alertMessage}
                    </p>
                  )}

                  <div className="lg-sheet-actions">
                    {registrationOpen ? (
                      <a
                        className="lg-sheet-primary lg-tactile"
                        href="https://dvprogram.state.gov/"
                        target="_blank"
                        rel="noreferrer noopener"
                        onClick={() => impactLight()}
                      >
                        Перейти на dvprogram.state.gov ↗
                      </a>
                    ) : (
                      <a
                        className="lg-sheet-primary lg-tactile"
                        href={officialSourceUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        onClick={() => impactLight()}
                      >
                        Официальная страница Госдепа США ↗
                      </a>
                    )}
                    <a
                      className="lg-sheet-secondary lg-tactile"
                      href="https://www.drdocket.com/case/ivan-ivannikov-v-marco-rubio-cacd-2026"
                      target="_blank"
                      rel="noreferrer noopener"
                      onClick={() => impactLight()}
                    >
                      Дело Ivannikov v. Rubio (11 дек) ↗
                    </a>
                  </div>
                </div>
              </>
            )}

            {activeSheet.type === 'steps' && (
              <>
                <div className="lg-sheet-head">
                  <div>
                    <span className="lg-sheet-kicker">
                      СБОРКА ЗАЯВКИ · {progress.completedCount} ИЗ {progress.total} ({progress.progressPercent}%)
                    </span>
                    <h3 id="lg-sheet-title">Готовность к {ACTIVE_PROGRAM_CYCLE}</h3>
                  </div>
                  <button type="button" className="lg-sheet-close lg-tactile" aria-label="Закрыть" onClick={closeSheet}>
                    ×
                  </button>
                </div>

                <div className="lg-sheet-body">
                  <div className="lg-steps-list">
                    {readinessSteps.map((step, index) => {
                      const isNext = !step.done && progress.nextStep?.id === step.id;
                      return (
                        <button
                          type="button"
                          key={step.id}
                          className={
                            'lg-step-row lg-tactile' +
                            (step.done ? ' is-done' : '') +
                            (isNext ? ' is-next' : '')
                          }
                          onClick={() => navigate(step.route)}
                        >
                          <span className="lg-step-num" aria-hidden="true">
                            {step.done ? '✓' : index + 1}
                          </span>
                          <span className="lg-step-copy">
                            <strong>{step.title}</strong>
                            <small>{step.subtitle}</small>
                          </span>
                          <Icon name="chevron-right" size={16} />
                        </button>
                      );
                    })}
                  </div>

                  <div className="lg-sheet-actions">
                    <button
                      type="button"
                      className="lg-sheet-primary lg-tactile"
                      onClick={() => navigate(nextStepRoute)}
                    >
                      {preparationReady ? 'Открыть шпаргалку для подачи' : 'Продолжить: ' + nextStepShort}
                    </button>
                  </div>
                </div>
              </>
            )}

            {activeSheet.type === 'news' && activeSheet.item && (
              <>
                <div className="lg-sheet-head">
                  <div>
                    <span className="lg-sheet-kicker">{activeSheet.item.meta}</span>
                    <h3 id="lg-sheet-title">{activeSheet.item.title}</h3>
                  </div>
                  <button type="button" className="lg-sheet-close lg-tactile" aria-label="Закрыть" onClick={closeSheet}>
                    ×
                  </button>
                </div>

                <div className="lg-sheet-body">
                  <p className="lg-sheet-text">{activeSheet.item.summary}</p>
                  <div className="lg-sheet-actions">
                    {activeSheet.item.external ? (
                      <a
                        className="lg-sheet-primary lg-tactile"
                        href={activeSheet.item.href}
                        target="_blank"
                        rel="noreferrer noopener"
                        onClick={() => impactLight()}
                      >
                        {activeSheet.item.actionLabel} ↗
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="lg-sheet-primary lg-tactile"
                        onClick={() => navigate(activeSheet.item.href)}
                      >
                        {activeSheet.item.actionLabel}
                      </button>
                    )}

                    {activeSheet.item.secondaryHref && (
                      <a
                        className="lg-sheet-secondary lg-tactile"
                        href={activeSheet.item.secondaryHref}
                        target="_blank"
                        rel="noreferrer noopener"
                        onClick={() => impactLight()}
                      >
                        {activeSheet.item.secondaryLabel || 'Правило о сборе $1'} ↗
                      </a>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {photoCheckOpen ? <PhotoCheckEngine onClose={() => setPhotoCheckOpen(false)} /> : null}

    </div>
  );
}
