'use client';

import { useEffect, useMemo, useState } from 'react';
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
import './home.css';

const NEWS_ITEMS = [
  {
    id: 'ivannikov-hearing',
    title: 'Слушание по делу Ivannikov v. Rubio назначено на 11 декабря',
    meta: 'Суд и сроки · 4 дек',
    summary: 'Рассмотрение ходатайства о предварительном запрете назначено на 11 декабря 2026 года, 10:00. Это дата судебного слушания, а не открытия регистрации DV-2027.',
    href: 'https://www.drdocket.com/case/ivan-ivannikov-v-marco-rubio-cacd-2026',
    external: true,
  },
  {
    id: 'passport-fee-rules',
    title: 'Утверждены новые правила: действующий паспорт и сбор $1',
    meta: 'Правила DV-2027 · Важно',
    summary: 'Для официальной анкеты требуется действующий паспорт; регистрационный сбор составляет $1. Данные и документы для подготовки заявки в DV Navigator остаются на устройстве и не загружаются в приложение.',
    href: 'https://www.govinfo.gov/content/pkg/FR-2026-03-11/html/2026-04737.htm',
    external: true,
    secondaryHref: 'https://www.govinfo.gov/content/pkg/FR-2025-09-16/html/2025-17851.htm',
  },
  {
    id: 'why-cycle',
    title: 'Почему ближайший цикл называется DV-2027, а не DV-2028',
    meta: 'Разбор · 2 мин',
    summary: 'Госдепартамент отдельно объявит дату старта регистрации DV-2027. Официального окна пока нет; мы не обещаем даты и не выдаём судебное слушание за старт лотереи.',
    href: '/library',
    external: false,
  },
];

function getPlanLabel(isAdmin, planId) {
  if (isAdmin) return 'Admin';
  if (planId === 'family_season') return 'Семья + AI';
  if (planId === 'solo_season') return '1 Заявитель';
  if (planId === 'winner_60d') return 'Winner Plus';
  if (planId === 'agency_pack_25') return 'Агентство';
  return 'Базовый';
}

function getAiQuotaLabel(snapshot, planId, isAdmin) {
  if (isAdmin) return 'Доступ администратора';
  const hasRemaining = snapshot?.remaining !== null && snapshot?.remaining !== undefined && Number.isFinite(Number(snapshot.remaining));
  const remaining = hasRemaining ? Number(snapshot.remaining) : null;
  const dailyLimit = Number(snapshot?.dailyLimit);
  if (hasRemaining) {
    if (remaining <= 0) return 'Лимит вопросов исчерпан';
    if (planId === 'free') return 'Осталось ' + remaining + ' бесплатных вопросов';
    if (planId === 'solo_season') return 'Осталось ' + remaining + ' из 7 на сезон';
    if (Number.isFinite(dailyLimit) && dailyLimit > 0) return 'Осталось ' + remaining + ' из ' + dailyLimit + ' сегодня';
    return 'Осталось ' + remaining + ' вопросов';
  }
  if (planId === 'family_season') return '20 вопросов/день';
  if (planId === 'winner_60d') return '30 вопросов/день';
  if (planId === 'agency_pack_25') return '50 вопросов/день';
  if (planId === 'solo_season') return '5 в пакете + 2 бесплатно';
  return 'Осталось 2 бесплатных вопроса';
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
  const [loadingProgress, setLoadingProgress] = useState(false);
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');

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
    supabase.from('dv_programs')
      .select('cycle,status,status_label,summary,official_url,is_published,last_verified_at')
      .eq('cycle', ACTIVE_PROGRAM_CYCLE)
      .maybeSingle()
      .then(({ data, error }) => {
        if (active && !error) setCycleProgram(data || null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setCheckedTasks([]);
      setEligibilityHistory([]);
      setLoadingProgress(false);
      return undefined;
    }

    let active = true;
    setLoadingProgress(true);
    Promise.all([
      supabase.from('user_checklist_items')
        .select('task_key')
        .eq('user_id', session.user.id)
        .eq('cycle', 'current')
        .eq('is_done', true),
      supabase.from('user_eligibility_checks')
        .select('cycle,answers,overall_status,result,created_at')
        .eq('user_id', session.user.id)
        .eq('cycle', ACTIVE_PROGRAM_CYCLE)
        .order('created_at', { ascending: false })
        .limit(1),
    ]).then(([checklistResult, eligibilityResult]) => {
      if (!active) return;
      if (!checklistResult.error) setCheckedTasks((checklistResult.data || []).map(item => item.task_key));
      if (!eligibilityResult.error) setEligibilityHistory(eligibilityResult.data || []);
    }).catch(() => {
      if (active) setAlertMessage('Не удалось обновить облачный прогресс. Проверьте подключение.');
    }).finally(() => {
      if (active) setLoadingProgress(false);
    });
    return () => { active = false; };
  }, [session?.user?.id]);

  const latestEligibility = eligibilityHistory[0] || null;
  const progress = useMemo(() => derivePreparationProgress({
    documentProfile,
    checkedIds: checkedTasks,
    preparedPhotos,
    latestEligibility,
  }), [documentProfile, checkedTasks, preparedPhotos, latestEligibility]);

  const cycleVerifiedAt = cycleProgram?.last_verified_at ? new Date(cycleProgram.last_verified_at) : null;
  const cycleVerificationAge = cycleVerifiedAt && Number.isFinite(cycleVerifiedAt.getTime())
    ? Date.now() - cycleVerifiedAt.getTime()
    : Number.POSITIVE_INFINITY;
  const cyclePublished = cycleProgram?.is_published === true && Boolean(cycleVerifiedAt);
  const cycleVerificationFresh = cyclePublished
    && cycleVerificationAge >= 0
    && cycleVerificationAge <= 7 * 24 * 60 * 60 * 1000;
  const registrationOpen = cycleVerificationFresh && cycleProgram?.status === 'registration_open';
  const cycleStatusLabel = cycleVerificationFresh
    ? cycleProgram.status_label || 'Статус подтверждён'
    : cyclePublished
      ? 'Требуется повторная проверка'
      : 'Ожидаем окно подачи';
  const cycleStatusSummary = cycleVerificationFresh && String(cycleProgram.summary || '').trim()
    ? String(cycleProgram.summary).trim().slice(0, 520)
    : cyclePublished
      ? 'Последняя ручная проверка статуса была ' + cycleVerifiedAt.toLocaleDateString('ru-RU') + '. До повторной сверки не используйте эту запись как актуальное расписание.'
      : 'DV-2027 пока не открыта: прежний судебный приказ об открытии регистрации приостановлен. Слушание по делу Ivannikov v. Rubio — 11 декабря 2026 года; это не дата старта.';

  const planLabel = getPlanLabel(isAdmin, currentPlanId);
  const quotaLabel = getAiQuotaLabel(aiQuotaSnapshot, currentPlanId, isAdmin);
  const isFree = !isAdmin && (!currentPlanId || currentPlanId === 'free');
  const showSeasonOffer = !isAdmin && ['solo_season', 'family_season'].includes(currentPlanId);
  const marriedAtEntry = latestEligibility?.answers?.marriedAtEntry;
  const offerKind = isFree
    ? marriedAtEntry === 'no' ? 'family-general' : 'family-spouse'
    : showSeasonOffer ? 'fee' : null;
  const preparationReady = progress.completedCount === progress.total;
  const nextStepLabel = preparationReady
    ? 'Пакет готов · Открыть шпаргалку для подачи'
    : 'Следующий шаг: ' + (progress.nextStep?.label || 'Продолжить подготовку') + ' ›';
  const nextStepRoute = preparationReady
    ? '/preparation#pp-cheat-sheet'
    : progress.nextStep?.route || '/preparation';
  const photoStatus = progress.preparedPhotoCount === 0
    ? 'Не проверено'
    : 'Готово ' + progress.preparedPhotoCount + ' из ' + progress.participantCount + ' фото';
  const eligibilityStatusLabel = progress.eligibilityIsReady
    ? 'Допущен ✓'
    : ['fail', 'review', 'manual_review'].includes(latestEligibility?.overall_status)
      ? 'Проверить результат ›'
      : 'Пройти за 1 мин ›';

  function navigate(path) {
    triggerHaptic();
    router.push(path);
  }

  async function handleAlertToggle(nextValue) {
    triggerHaptic();
    if (!session?.user?.id || !supabase) {
      setAlertMessage('Войдите через Telegram, чтобы сохранить подписку на уведомление.');
      return;
    }
    if (!hasLinkedTelegramAccount) {
      setAlertMessage('Сначала откройте @DVNavigatorAppBot и нажмите Start — затем включите уведомление здесь.');
      return;
    }
    setAlertBusy(true);
    setAlertMessage('');
    try {
      const { error } = await supabase.from('user_profiles').upsert({
        id: session.user.id,
        dv_alerts_enabled: Boolean(nextValue),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });
      if (error) {
        setAlertMessage('Не удалось сохранить подписку. Повторите попытку.');
      } else {
        setDvAlertsEnabled(Boolean(nextValue));
        setAlertMessage(nextValue
          ? 'Подписка включена. Напишем в Telegram после официального подтверждения старта.'
          : 'Уведомление отключено.');
      }
    } catch {
      setAlertMessage('Не удалось связаться с сервером. Повторите попытку.');
    } finally {
      setAlertBusy(false);
    }
  }

  function openOffer() {
    triggerHaptic();
    if (isTelegramMiniApp && openMainPaywall({ trigger: 'photo_export' })) return;
    navigate('/premium');
  }

  return (
    <div className="home-command" data-cycle={ACTIVE_PROGRAM_CYCLE}>
      <header className="home-command-header">
        <div className="home-command-brand">
          <h1 className="t-display">DV Navigator</h1>
          <p className="t-caption">Ваш командный центр подготовки</p>
        </div>
        <button
          type="button"
          className="home-command-plan-pill t-badge"
          aria-label={'Текущий тариф: ' + planLabel + '. Открыть профиль'}
          onClick={() => navigate('/profile')}
        >
          {planLabel}
          <Icon name="chevron-right" size={16} />
        </button>
      </header>

      <section className="home-cycle-card" aria-labelledby="home-cycle-title">
        <div className="home-cycle-card-top">
          <span className={'home-cycle-live-label t-callout t-num' + (registrationOpen ? ' is-open' : '')}><i aria-hidden="true" />{ACTIVE_PROGRAM_CYCLE} · {cycleStatusLabel}</span>
          <a className="t-caption" href="https://travel.state.gov/en/newsroom/visas/2025/changes-to-2027-dv-program-entry-period.html" target="_blank" rel="noreferrer noopener">Госдепартамент ↗</a>
        </div>
        <h2 id="home-cycle-title" className="home-visually-hidden">Статус регистрации DV-2027</h2>
        <p className="home-cycle-summary t-callout">{cycleStatusSummary}</p>
        {cycleVerificationFresh && cycleVerifiedAt && (
          <small className="home-cycle-verified t-caption t-num">Проверено {cycleVerifiedAt.toLocaleDateString('ru-RU')}</small>
        )}
        <div className="home-cycle-alert-row">
          {registrationOpen ? (
            <div className="home-cycle-alert-open">
              <strong>Регистрация открыта</strong>
              <small>Подавайте анкету только на официальном сайте Госдепартамента.</small>
              <a href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer noopener">Перейти к регистрации <Icon name="arrow" size={14} /></a>
            </div>
          ) : (
            <>
              <div className="home-cycle-alert-copy">
                <strong className="t-callout">Уведомить в минуту старта DV-2027</strong>
                <small className="t-caption">{hasLinkedTelegramAccount
                  ? dvAlertsEnabled ? 'Подписка включена' : 'После официальной сверки и публикации статуса'
                  : 'Откройте @DVNavigatorAppBot, нажмите Start и затем кнопку «Открыть DV Navigator»'}</small>
              </div>
              {hasLinkedTelegramAccount ? (
                <button
                  type="button"
                  className="home-ios-switch"
                  role="switch"
                  aria-checked={dvAlertsEnabled === true}
                  aria-label="Уведомить в Telegram после подтверждения старта DV-2027"
                  disabled={alertBusy || !session?.user?.id}
                  onClick={() => handleAlertToggle(!dvAlertsEnabled)}
                >
                  <span />
                </button>
              ) : (
                <a className="home-alert-connect t-title-sm" href="https://t.me/DVNavigatorAppBot?start=dv_alerts" target="_blank" rel="noreferrer noopener">Подключить ↗</a>
              )}
            </>
          )}
        </div>
        {alertMessage && <p className="home-inline-feedback t-caption" role="status">{alertMessage}</p>}
      </section>

      <section className="home-progress-card" aria-labelledby="home-progress-title">
        <div className="home-section-heading">
          <h2 id="home-progress-title" className="t-title-lg">Сборка заявки {ACTIVE_PROGRAM_CYCLE}</h2>
          <strong className="t-caption t-num">{progress.completedCount} из {progress.total} · {progress.progressPercent}%</strong>
        </div>
        <div className="home-progress-track" role="progressbar" aria-label="Готовность заявки" aria-valuenow={progress.progressPercent} aria-valuemin="0" aria-valuemax="100">
          <span style={{ width: progress.progressPercent + '%' }} />
        </div>
        <button type="button" className="home-next-step t-title-lg" onClick={() => navigate(nextStepRoute)}>
          <span>{nextStepLabel}</span>
          <Icon name="chevron-right" size={20} />
        </button>
        {loadingProgress && <small className="home-sync-note t-caption">Синхронизируем прогресс…</small>}
      </section>

      <section className="home-tools-section" aria-labelledby="home-tools-title">
        <div className="home-section-heading"><h2 id="home-tools-title" className="t-title-sm">Основные инструменты</h2></div>
        <div className="home-tool-grid">
          <button type="button" className="home-tool-card home-tool-photo" onClick={() => navigate('/photo')}>
            <span className="home-tool-accent"><Icon name="camera" size={23} /></span>
            <span className="home-tool-copy">
              <strong className="t-title-sm">Проверка фото 600×600</strong>
              <small className="t-sub">Локальный аудит по правилам Госдепа и экспорт JPEG ≤ 240 КБ</small>
            </span>
            <span className="home-tool-status t-badge t-num">{photoStatus}</span>
            <Icon name="chevron-right" size={19} />
          </button>

          <button type="button" className="home-tool-card home-tool-half home-tool-eligibility" onClick={() => navigate('/eligibility')}>
            <span className="home-tool-accent"><Icon name="check" size={23} /></span>
            <strong className="t-title-sm">Допуск к DV-2027</strong>
            <small className="t-sub">Страна рождения, образование и стаж</small>
            <span className="home-tool-status t-badge t-num">{eligibilityStatusLabel}</span>
            <Icon name="chevron-right" size={18} />
          </button>

          <button type="button" className="home-tool-card home-tool-half home-tool-ai" onClick={() => navigate('/assistant')}>
            <span className="home-tool-accent"><Icon name="spark" size={23} /></span>
            <strong className="t-title-sm">AI-помощник</strong>
            <small className="t-sub">Ответы со ссылками на официальные правила США</small>
            <span className="home-tool-status t-badge t-num">{quotaLabel}</span>
            <Icon name="chevron-right" size={18} />
          </button>

          <button type="button" className="home-tool-card home-tool-data" onClick={() => navigate('/documents')}>
            <span className="home-tool-accent"><Icon name="file" size={20} /></span>
            <span className="home-tool-copy">
              <strong className="t-title-sm">Данные паспорта и ФИО</strong>
              <small className="t-sub">Латиница без отчества и срок действия · Без загрузки паспортных файлов · Сведения локально на устройстве</small>
            </span>
            <Icon name="chevron-right" size={19} />
          </button>
        </div>
      </section>

      {offerKind && (
        <section className="home-offer-card" aria-label="Рекомендованное действие">
          {offerKind === 'family-spouse' ? (
            <>
              <span className="home-offer-kicker t-overline">СЕМЕЙНАЯ ПОДГОТОВКА</span>
              <h2 className="t-h2">Удвойте шанс на выигрыш в DV-2027</h2>
              <p className="t-sub">Каждый супруг, если самостоятельно соответствует условиям программы, может подать собственную анкету. В каждой анкете нужно правильно указать супруга и детей.</p>
              <div className="home-offer-price"><strong>Семья + AI</strong><b className="t-title-lg t-num">399 ⭐</b><small className="t-caption t-num">на сезон · до 8 профилей</small></div>
              <button type="button" className="t-title-lg" onClick={openOffer}>Посмотреть семейный доступ <Icon name="arrow" size={16} /></button>
            </>
          ) : offerKind === 'family-general' ? (
            <>
              <span className="home-offer-kicker t-overline">СЕМЕЙНАЯ ПОДГОТОВКА</span>
              <h2 className="t-h2">Подготовьте всю семью к DV-2027 в одном месте</h2>
              <p className="t-sub t-num">До 8 профилей, 20 вопросов к AI-помощнику в сутки и все руководства по подготовке и этапу после отбора.</p>
              <div className="home-offer-price"><strong>Семья + AI</strong><b className="t-title-lg t-num">399 ⭐</b><small className="t-caption t-num">на сезон · до 8 профилей</small></div>
              <button type="button" className="t-title-lg" onClick={openOffer}>Посмотреть семейный доступ <Icon name="arrow" size={16} /></button>
            </>
          ) : (
            <>
              <span className="home-offer-kicker t-overline">ВАЖНО ПЕРЕД ПОДАЧЕЙ</span>
              <h2 className="t-h2">Новые правила DV-2027: оплата сбора $1</h2>
              <p className="t-sub t-num">Сверьте требования к действующему паспорту и подготовьте регистрационный сбор $1. Данные и документы в DV Navigator остаются на устройстве; приложение не принимает паспортные файлы.</p>
              <button type="button" className="t-title-lg" onClick={() => navigate('/library/entry-rules')}>Открыть памятку по правилам <Icon name="arrow" size={16} /></button>
            </>
          )}
        </section>
      )}

      <section className="home-news-section" aria-labelledby="home-news-title">
        <div className="home-section-heading">
          <h2 id="home-news-title" className="t-title-sm">Актуальное по {ACTIVE_PROGRAM_CYCLE}</h2>
          <button type="button" className="home-news-all t-title-sm" onClick={() => navigate('/news')}>Все <Icon name="chevron-right" size={16} /></button>
        </div>
        <div className="home-news-group">
          {NEWS_ITEMS.map(item => (
            <article className="home-news-item" key={item.id}>
              <div className="home-news-item-copy">
                <small className="t-caption t-num">{item.meta}</small>
                <h3 className="t-title-sm">{item.title}</h3>
                <p className="t-sub">{item.summary}</p>
                {item.secondaryHref && <a href={item.secondaryHref} target="_blank" rel="noreferrer noopener">Правило о сборе $1 ↗</a>}
              </div>
              {item.external ? (
                <a className="home-news-open" href={item.href} target="_blank" rel="noreferrer noopener" aria-label={'Открыть источник: ' + item.title}>
                  <Icon name="chevron-right" size={19} />
                </a>
              ) : (
                <button className="home-news-open" type="button" aria-label={'Открыть: ' + item.title} onClick={() => navigate(item.href)}>
                  <Icon name="chevron-right" size={19} />
                </button>
              )}
            </article>
          ))}
        </div>
      </section>

      <p className="home-command-disclaimer t-caption">DV Navigator — независимый сервис подготовки к лотерее и не связан с Госдепартаментом США.</p>
    </div>
  );
}
