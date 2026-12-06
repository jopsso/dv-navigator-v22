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
import SplashOnboarding from './components/SplashOnboarding';
import ReadinessDashboard from './components/ReadinessDashboard';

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
    case 'eligibility': return 'Допуск';
    case 'passport': return 'Паспорт';
    case 'family': return 'Семья';
    case 'photo': return 'Фото';
    case 'fee': return 'Сбор $1';
    default: return 'Допуск';
  }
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
  const [homeStage, setHomeStage] = useState('loading');
  const [onboardingProfile, setOnboardingProfile] = useState(null);
  const [photoCheckOpen, setPhotoCheckOpen] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setHomeStage('dashboard');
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

    setPhotoCheckOpen(true);
  }

  function navigate(path) {
    if (path === '/photo') {
      openPhotoCheck();
      return;
    }
    impactLight();

    router.push(path);
  }

  async function handleAlertToggle(nextValue) {
    impactLight();
    if (!session?.user?.id || !supabase) {
      setAlertMessage('Войдите через Telegram, чтобы сохранить подписку на уведомление.');

      return;
    }
    if (!hasLinkedTelegramAccount) {
      setAlertMessage('Сначала откройте @DVNavigatorAppBot и нажмите Start, затем включите алерт.');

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

  if (homeStage === 'loading') {
    return <main className="grid min-h-[100svh] place-items-center bg-[#081426]" role="status" aria-label="Загружаем профиль"><span className="h-10 w-10 animate-spin rounded-full border-[3px] border-white/15 border-t-cyan-300" /></main>;
  }
  if (homeStage === 'onboarding') {
    return <SplashOnboarding onComplete={(profile) => { setOnboardingProfile(profile); setHomeStage('dashboard'); }} />;
  }
  const metadata = session?.user?.user_metadata || {};
  const telegramPhoto = metadata.avatar_url || metadata.photo_url || null;
  const telegramName = metadata.first_name || metadata.full_name || metadata.name || null;
  return (
    <>
      <ReadinessDashboard
        user={{ firstName: telegramName, photoUrl: telegramPhoto }}
        profile={onboardingProfile || {}}
        progress={progress}
        readinessSteps={readinessSteps}
        nextStepRoute={nextStepRoute}
        nextStepShort={nextStepShort}
        preparationReady={preparationReady}
        cycleStatus={{
          statusText: islandStatusText,
          registrationOpen,
          summary: cycleStatusSummary,
          officialUrl: officialSourceUrl,
          lastVerifiedAt: cycleProgram?.last_verified_at || null,
          alertsEnabled: dvAlertsEnabled,
          hasLinkedTelegramAccount,
          userLoggedIn: Boolean(session?.user?.id),
          alertBusy,
          alertMessage,
        }}
        planLabel={planLabel}
        aiBadge={compactAiBadge}
        offerKind={offerKind}
        newsItems={NEWS_ITEMS}
        onNavigate={navigate}
        onToggleAlerts={handleAlertToggle}
      />
      {photoCheckOpen ? <PhotoCheckEngine onClose={() => setPhotoCheckOpen(false)} /> : null}
    </>
  );

}
