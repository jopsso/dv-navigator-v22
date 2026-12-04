'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from './GlobalProvider';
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

const NEWS_ITEMS = [
  {
    id: 'ivannikov-hearing',
    title: 'Слушание по Ivannikov v. Rubio назначено на 11 декабря',
    meta: 'Суд и сроки · 4 дек',
    summary: 'Рассмотрение ходатайства о предварительном запрете назначено на 11 декабря 2026 года, 10:00. Это дата судебного слушания, а не открытия регистрации DV-2027.',
    href: 'https://www.drdocket.com/case/ivan-ivannikov-v-marco-rubio-cacd-2026',
    external: true,
  },
  {
    id: 'passport-fee-rules',
    title: 'Новые требования: паспортные данные, скан страниц и сбор $1',
    meta: 'Правила DV-2027 · Важно',
    summary: 'Для официальной анкеты требуется действующий паспорт и скан биографической и подписной страниц, если не применяется исключение. Сбор за регистрацию — $1. В DV Navigator сканы не загружаются.',
    href: 'https://www.govinfo.gov/content/pkg/FR-2026-03-11/html/2026-04737.htm',
    external: true,
    secondaryHref: 'https://www.govinfo.gov/content/pkg/FR-2025-09-16/html/2025-17851.htm',
  },
  {
    id: 'why-cycle',
    title: 'Почему приложение сейчас сосредоточено на DV-2027',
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

function getAiQuotaLabel(snapshot, planId) {
  const hasRemaining = snapshot?.remaining !== null && snapshot?.remaining !== undefined && Number.isFinite(Number(snapshot.remaining));
  const remaining = hasRemaining ? Number(snapshot.remaining) : null;
  const dailyLimit = Number(snapshot?.dailyLimit);
  if (hasRemaining) {
    if (remaining <= 0) return 'Лимит вопросов исчерпан';
    if (Number.isFinite(dailyLimit) && dailyLimit > 0) return 'Осталось ' + remaining + ' · ' + dailyLimit + '/день';
    return 'Осталось ' + remaining + ' вопросов';
  }
  if (planId === 'family_season') return '20 вопросов/день';
  if (planId === 'winner_60d') return '30 вопросов/день';
  if (planId === 'agency_pack_25') return '50 вопросов/день';
  if (planId === 'solo_season') return 'До 7 вопросов на сезон';
  return 'Осталось 2 вопроса';
}

export default function HomePage() {
  const router = useRouter();
  const {
    session,
    currentPlanId,
    isAdmin,
    isTelegramMiniApp,
    aiQuotaSnapshot,
    openMainPaywall,
    dvAlertsEnabled,
    setDvAlertsEnabled,
    hasLinkedTelegramAccount,
  } = useGlobal();

  const [documentProfile, setDocumentProfile] = useState(null);
  const [preparedPhotos, setPreparedPhotos] = useState([]);
  const [checkedTasks, setCheckedTasks] = useState([]);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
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

  const planLabel = getPlanLabel(isAdmin, currentPlanId);
  const quotaLabel = getAiQuotaLabel(aiQuotaSnapshot, currentPlanId);
  const isFree = !isAdmin && (!currentPlanId || currentPlanId === 'free');
  const married = latestEligibility?.answers?.marriedAtEntry === 'yes';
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
  const eligibilityStatusLabel = progress.eligibilityIsReady ? 'Проверка пройдена ✓' : 'Пройти за 1 мин ›';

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
    setAlertBusy(false);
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
          <h1>DV Navigator</h1>
          <p>Ваш командный центр подготовки</p>
        </div>
        <button
          type="button"
          className="home-command-plan-pill"
          aria-label={'Текущий тариф: ' + planLabel + '. Открыть профиль'}
          onClick={() => navigate('/profile')}
        >
          {planLabel}
          <Icon name="chevron-right" size={16} />
        </button>
      </header>

      <section className="home-cycle-card" aria-labelledby="home-cycle-title">
        <div className="home-cycle-card-top">
          <span className="home-cycle-live-label"><i aria-hidden="true" />{ACTIVE_PROGRAM_CYCLE} · Ожидаем окно подачи</span>
          <a href="https://travel.state.gov/en/newsroom/visas/2025/changes-to-2027-dv-program-entry-period.html" target="_blank" rel="noreferrer noopener">Госдепартамент ↗</a>
        </div>
        <h2 id="home-cycle-title" className="home-visually-hidden">Статус регистрации DV-2027</h2>
        <p className="home-cycle-summary">
          Регистрация DV-2027 пока не открыта. Апелляционный суд приостановил действие предыдущего предписания об открытии регистрации; отдельное ходатайство о предварительном запрете в деле <em>Ivannikov v. Rubio</em> назначено к слушанию на 11 декабря 2026 года. Это не дата старта лотереи.
        </p>
        <div className="home-cycle-alert-row">
          <div className="home-cycle-alert-copy">
            <strong>Уведомить в Telegram после подтверждения старта DV-2027</strong>
            <small>{hasLinkedTelegramAccount
              ? dvAlertsEnabled ? 'Подписка включена' : 'Сообщение придёт после проверки официального статуса'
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
            <a className="home-alert-connect" href="https://t.me/DVNavigatorAppBot?start=dv_alerts" target="_blank" rel="noreferrer noopener">Подключить ↗</a>
          )}
        </div>
        {alertMessage && <p className="home-inline-feedback" role="status">{alertMessage}</p>}
      </section>

      <section className="home-progress-card" aria-labelledby="home-progress-title">
        <div className="home-section-heading">
          <h2 id="home-progress-title">Сборка заявки {ACTIVE_PROGRAM_CYCLE}</h2>
          <strong>{progress.completedCount} из {progress.total} · {progress.progressPercent}%</strong>
        </div>
        <div className="home-progress-track" role="progressbar" aria-label="Готовность заявки" aria-valuenow={progress.progressPercent} aria-valuemin="0" aria-valuemax="100">
          <span style={{ width: progress.progressPercent + '%' }} />
        </div>
        <button type="button" className="home-next-step" onClick={() => navigate(nextStepRoute)}>
          <span>{nextStepLabel}</span>
          <Icon name="chevron-right" size={20} />
        </button>
        {loadingProgress && <small className="home-sync-note">Синхронизируем прогресс…</small>}
      </section>

      <section className="home-tools-section" aria-labelledby="home-tools-title">
        <div className="home-section-heading"><h2 id="home-tools-title">Основные инструменты</h2></div>
        <div className="home-tool-grid">
          <button type="button" className="home-tool-card home-tool-photo" onClick={() => navigate('/photo')}>
            <span className="home-tool-accent"><Icon name="camera" size={23} /></span>
            <span className="home-tool-copy">
              <strong>Проверка фото 600×600</strong>
              <small>Локальный аудит по правилам Госдепа и экспорт JPEG ≤ 240 КБ</small>
            </span>
            <span className="home-tool-status">{photoStatus}</span>
            <Icon name="chevron-right" size={19} />
          </button>

          <button type="button" className="home-tool-card home-tool-half home-tool-eligibility" onClick={() => navigate('/eligibility')}>
            <span className="home-tool-accent"><Icon name="check" size={23} /></span>
            <strong>Допуск к DV-2027</strong>
            <small>Страна рождения, образование и стаж</small>
            <span className="home-tool-status">{eligibilityStatusLabel}</span>
            <Icon name="chevron-right" size={18} />
          </button>

          <button type="button" className="home-tool-card home-tool-half home-tool-ai" onClick={() => navigate('/assistant')}>
            <span className="home-tool-accent"><Icon name="spark" size={23} /></span>
            <strong>AI-помощник</strong>
            <small>Ответы со ссылками на официальные правила США</small>
            <span className="home-tool-status">{quotaLabel}</span>
            <Icon name="chevron-right" size={18} />
          </button>

          <button type="button" className="home-tool-card home-tool-data" onClick={() => navigate('/documents')}>
            <span className="home-tool-accent"><Icon name="file" size={20} /></span>
            <span className="home-tool-copy">
              <strong>Данные паспорта и ФИО</strong>
              <small>Латиница без отчества и срок действия · Сканы в DV Navigator не загружаются</small>
            </span>
            <Icon name="chevron-right" size={19} />
          </button>
        </div>
      </section>

      <section className="home-offer-card" aria-label="Рекомендованный тариф">
        {isFree ? (
          <>
            <span className="home-offer-kicker">СЕМЕЙНАЯ ПОДГОТОВКА</span>
            <h2>{married ? 'Подготовьте две отдельные анкеты супругов' : 'Подготовьте заявку всей семьи'}</h2>
            <p>Каждый супруг, если самостоятельно соответствует условиям программы, может подать собственную анкету. В каждой анкете нужно правильно указать супруга и детей.</p>
            <div className="home-offer-price"><strong>Семья + AI</strong><b>399 ⭐</b><small>на сезон · до 8 профилей</small></div>
            <button type="button" onClick={openOffer}>Посмотреть семейный доступ <Icon name="arrow" size={16} /></button>
          </>
        ) : (
          <>
            <span className="home-offer-kicker">ВАЖНО ПЕРЕД ПОДАЧЕЙ</span>
            <h2>Новые правила DV-2027: паспорт и сбор $1</h2>
            <p>Для официальной анкеты нужны данные действующего паспорта и скан биографической и подписной страниц, если нет применимого исключения. Этот скан не загружается в DV Navigator.</p>
            <button type="button" onClick={() => navigate('/library/entry-rules')}>Открыть памятку по правилам <Icon name="arrow" size={16} /></button>
          </>
        )}
      </section>

      <section className="home-news-section" aria-labelledby="home-news-title">
        <div className="home-section-heading">
          <h2 id="home-news-title">Актуальное по {ACTIVE_PROGRAM_CYCLE}</h2>
          <button type="button" className="home-news-all" onClick={() => navigate('/news')}>Все <Icon name="chevron-right" size={16} /></button>
        </div>
        <div className="home-news-group">
          {NEWS_ITEMS.map(item => (
            <article className="home-news-item" key={item.id}>
              <div className="home-news-item-copy">
                <small>{item.meta}</small>
                <h3>{item.title}</h3>
                <p>{item.summary}</p>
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

      <p className="home-command-disclaimer">DV Navigator — независимый сервис подготовки к лотерее и не связан с Госдепартаментом США.</p>
    </div>
  );
}
