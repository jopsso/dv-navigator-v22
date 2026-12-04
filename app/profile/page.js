'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, useProfile, useQuota, triggerHaptic } from '../GlobalProvider';
import { supabase, supabaseConfigured } from '../../lib/supabase';
import { signInWithTelegram } from '../../lib/telegram-auth';
import { useChecklistProgress } from '../hooks/use-checklist-progress';
import { Icon } from '../components/AppUi';
import {
  createEmptyDocumentVaultProfile,
  DOCUMENT_VAULT_STORAGE_KEY,
  ELIGIBILITY_BIRTH_COUNTRY_STORAGE_KEY,
  readDocumentVaultProfile,
  subscribeDocumentVault,
  writeDocumentVaultProfile,
} from '../../lib/document-vault.mjs';
import {
  clearPreparedPhotos,
  PREPARED_PHOTOS_KEY,
  PREPARATION_CONFIRMATION_KEY,
  PREPARATION_STORAGE_EVENT,
  PREPARATION_TIMER_KEY,
  readPreparedPhotoEntries,
  subscribePreparationStorage,
} from '../../lib/preparation-plan.mjs';
import './profile.css';

import { ACTIVE_PROGRAM_CYCLE } from '../../lib/dv-program-cycle.mjs';
const REMINDERS_STORAGE_KEY = 'dv-important-date-reminders-enabled';

function ChevronIcon() {
  return (
    <svg className="profile-v2-chevron" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="m5 2.5 4.5 4.5L5 11.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="m14.2 5.8 4 4M4.5 19.5l4.1-.9L19 8.2a2.1 2.1 0 0 0-3-3L5.6 15.5l-1.1 4Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function isDateInFuture(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  return new Date(value + 'T23:59:59').getTime() >= Date.now();
}

function getPlanTitle(entitlement, isAdmin, planId = 'free') {
  const planTitles = {
    free: 'Базовый (Бесплатный)',
    solo_season: '1 Заявитель',
    family_season: 'Семья + AI',
    winner_60d: 'Winner Plus',
    agency_pack_25: 'Агентство · 25 клиентов',
  };
  if (isAdmin) return 'Администратор · полный доступ';
  if (!planId || planId === 'free') {
    if (entitlement?.tier === 'winner_plus') return 'Winner Plus';
    if (entitlement?.tier === 'premium') return 'Семейный Pro';
    if (entitlement?.tier === 'photo_pass') return 'Photo Pass';
    return 'Базовый (Бесплатный)';
  }
  return planTitles[planId] || 'Базовый (Бесплатный)';
}

export default function ProfilePage() {
  const router = useRouter();
  const {
    session,
    telegramUser,
    isAdmin,
    currentPlanId,
    hasPhotoPassAccess,
    hasPremiumAccess,
    hasWinnerPlusAccess,
    premiumEntitlements,
    accessLoading,
    accessClock,
    openMainPaywall,
  } = useGlobal();
  const { displayName, setDisplayName } = useProfile();
  const { aiQuotaSnapshot } = useQuota();

  const checklist = useChecklistProgress();
  const checkedIds = checklist.checkedIds;
  const replaceCheckedIds = checklist.replace;
  const [loading, setLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [documentProfile, setDocumentProfile] = useState(null);
  const [preparedPhotos, setPreparedPhotos] = useState([]);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [isTelegramMiniApp, setIsTelegramMiniApp] = useState(null);
  const [activeSheet, setActiveSheet] = useState(null);

  const greeting = displayName?.trim()
    || session?.user?.user_metadata?.name
    || telegramUser?.first_name
    || 'Пользователь';

  const telegramHandle = telegramUser?.username
    ? '@' + telegramUser.username
    : 'Аккаунт Telegram';

  useEffect(() => {
    setIsTelegramMiniApp(Boolean(window.Telegram?.WebApp?.initData));
    try {
      setRemindersEnabled(window.localStorage.getItem(REMINDERS_STORAGE_KEY) === 'true');
    } catch {
      setRemindersEnabled(false);
    }
  }, []);

  useEffect(() => {
    const syncLocalData = () => {
      setDocumentProfile(readDocumentVaultProfile());
      setPreparedPhotos(readPreparedPhotoEntries());
    };

    syncLocalData();
    const unsubscribeDocuments = subscribeDocumentVault(profile => setDocumentProfile(profile));
    const unsubscribePreparation = subscribePreparationStorage(syncLocalData);

    return () => {
      unsubscribeDocuments();
      unsubscribePreparation();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      replaceCheckedIds([]);
      setEligibilityHistory([]);
      return undefined;
    }

    let active = true;
    const userId = session.user.id;

    Promise.all([
      supabase.from('user_checklist_items')
        .select('task_key')
        .eq('user_id', userId)
        .eq('cycle', 'current'),
      supabase.from('user_eligibility_checks')
        .select('cycle,answers,overall_status,result,created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1),
    ]).then(([checklistResult, historyResult]) => {
      if (!active) return;
      if (!checklistResult.error) {
        replaceCheckedIds((checklistResult.data || []).map(item => item.task_key));
      } else {
        setAuthMessage('Не удалось обновить облачный прогресс плана.');
      }
      if (!historyResult.error) setEligibilityHistory(historyResult.data || []);
    }).catch(() => {
      if (active) setAuthMessage('Не удалось загрузить часть данных профиля.');
    });

    return () => {
      active = false;
    };
  }, [session?.user?.id, replaceCheckedIds]);

  useEffect(() => {
    setNameDraft(displayName || '');
  }, [displayName]);

  const activeEntitlement = useMemo(() => {
    const now = Number(accessClock) || Date.now();
    const priority = { free: 0, solo_season: 10, family_season: 20, winner_60d: 30, agency_pack_25: 40 };
    return premiumEntitlements
      .filter(item => {
        const expiry = Date.parse(item?.expires_at || '');
        const start = item?.starts_at ? Date.parse(item.starts_at) : Number.NEGATIVE_INFINITY;
        return (item?.status === 'active' || (!isTelegramMiniApp && !item?.status)) && Number.isFinite(expiry) && expiry > now && (!Number.isFinite(start) || start <= now);
      })
      .sort((a, b) => {
        const aRank = priority[a.plan_id] || ({ photo_pass: 10, premium: 20, winner_plus: 30 }[a.tier] || 0);
        const bRank = priority[b.plan_id] || ({ photo_pass: 10, premium: 20, winner_plus: 30 }[b.tier] || 0);
        return bRank - aRank;
      })[0] || null;
  }, [premiumEntitlements, accessClock]);

  const planTitle = getPlanTitle(activeEntitlement, isAdmin, isTelegramMiniApp ? currentPlanId : 'free');
  const planQuotaDefaults = { free: 2, solo_season: 7, family_season: 20, winner_60d: 30, agency_pack_25: 50 };
  const quotaType = isTelegramMiniApp
    ? aiQuotaSnapshot?.quotaType || (currentPlanId === 'solo_season' ? 'lifetime_bonus' : hasPremiumAccess ? 'daily' : 'lifetime')
    : hasPremiumAccess ? 'daily' : 'lifetime';
  const quotaLimit = Number(aiQuotaSnapshot?.dailyLimit) || (isTelegramMiniApp ? planQuotaDefaults[currentPlanId] : (hasPremiumAccess ? 20 : 2)) || 2;
  const quotaCheckedAt = Date.parse(aiQuotaSnapshot?.checkedAt || '');
  const hasFreshQuota = Number.isFinite(quotaCheckedAt)
    && Number.isFinite(aiQuotaSnapshot?.remaining)
    && Date.now() - quotaCheckedAt < 24 * 60 * 60 * 1000;
  const quotaLabel = !isTelegramMiniApp
    ? (hasFreshQuota ? 'Осталось ' + Math.max(0, aiQuotaSnapshot.remaining) + ' из ' + (hasPremiumAccess ? 20 : 2) + ' сегодня' : 'До ' + (hasPremiumAccess ? 20 : 2) + ' вопросов в сутки')
    : hasFreshQuota
    ? quotaType === 'daily'
      ? 'Осталось ' + Math.max(0, aiQuotaSnapshot.remaining) + ' из ' + quotaLimit + ' сегодня'
      : quotaType === 'lifetime_bonus'
        ? 'Осталось ' + (aiQuotaSnapshot.packageRemaining ?? Math.max(0, aiQuotaSnapshot.remaining - 2)) + ' из 5 вопросов пакета'
        : 'Осталось ' + Math.max(0, aiQuotaSnapshot.remaining) + ' из 2 бесплатных вопросов'
    : quotaType === 'daily'
      ? 'До ' + quotaLimit + ' вопросов в сутки'
      : quotaType === 'lifetime_bonus'
        ? '5 вопросов пакета + 2 бесплатных'
        : '2 бесплатных вопроса';

  const journeyProgress = useMemo(() => {
    const applicant = documentProfile?.applicant || {};
    const family = Array.isArray(documentProfile?.family) ? documentProfile.family : [];
    const latestEligibility = eligibilityHistory[0] || null;
    const eligibilityReady = latestEligibility?.overall_status === 'pass';
    const passportReady = Boolean(
      String(applicant.lastName || '').trim()
      && String(applicant.firstName || '').trim()
      && isDateInFuture(applicant.passportExpiry)
      && !applicant.noPassport
      && documentProfile?.originalChecks?.[0]
    );

    const familyMode = checkedIds.includes('family_mode_single')
      ? 'single'
      : checkedIds.includes('family_mode_family')
        ? 'family'
        : '';
    const familyChecksComplete = checkedIds.includes('family_spouse_confirmed')
      && checkedIds.includes('family_children_confirmed')
      && checkedIds.includes('family_documents_confirmed')
      && family.length > 0;
    const familyReady = familyMode === 'single'
      ? family.length === 0
      : familyMode === 'family' && familyChecksComplete;

    const participants = [{ id: 'applicant' }];
    const spouse = family.find(person => person.role === 'spouse');
    const children = family.filter(person => person.role === 'child');
    if (spouse) participants.push({ id: String(spouse.id || 'spouse') });
    children.forEach((child, index) => participants.push({ id: String(child.id || 'child-' + index) }));

    const preparedPhotoIds = new Set(preparedPhotos.map(item => item.participantId));
    const photosReady = participants.length > 0 && participants.every(person => preparedPhotoIds.has(person.id));
    const feeReady = checkedIds.includes('application_fee_ready');
    const completion = [eligibilityReady, passportReady, familyReady, photosReady, feeReady];
    const completed = completion.filter(Boolean).length;
    const nextIncomplete = completion.indexOf(false);
    const nextSteps = [
      'Пройдите предварительную проверку допуска',
      'Подготовьте фото и данные паспорта',
      'Подтвердите состав семьи',
      'Подготовьте фотографии всех участников',
      'Подготовьте карту для официального сбора',
    ];

    return {
      completed,
      total: completion.length,
      progress: Math.round(completed / completion.length * 100),
      nextStep: nextIncomplete < 0
        ? 'Основные сведения собраны. Перед отправкой сверьте официальные инструкции.'
        : nextSteps[nextIncomplete],
    };
  }, [documentProfile, eligibilityHistory, checkedIds, preparedPhotos]);

  const cycleValue = ACTIVE_PROGRAM_CYCLE;
  const hasFullPhotoAccess = isAdmin || hasPremiumAccess;
  const hasEightPersonPhotoAccess = isAdmin || ['family_season', 'winner_60d'].includes(currentPlanId);
  const agencyProfileLimit = Number(premiumEntitlements.find((item) => item?.plan_id === 'agency_pack_25' && item?.status === 'active')?.max_profiles) || 25;
  const familyAccessLabel = hasEightPersonPhotoAccess
    ? 'Полный доступ · до 8 человек'
    : currentPlanId === 'agency_pack_25'
      ? 'Полный доступ · до ' + agencyProfileLimit + ' клиентских мест'
      : isTelegramMiniApp
        ? currentPlanId === 'free'
          ? 'Только диагностика'
          : currentPlanId === 'solo_season'
            ? 'Безлимит для 1 человека'
            : 'До 8 членов семьи'
        : hasPhotoPassAccess ? 'Безлимитный экспорт 600×600 (1 чел. / до 8 чел.)' : 'Одиночный режим';

  const deletionRequestText = 'Здравствуйте! Прошу удалить мой профиль в DV Navigator. ' + (
    telegramUser?.username ? 'Мой Telegram: @' + telegramUser.username + '.' : 'Я обращаюсь со своего аккаунта Telegram.'
  );
  const deletionRequestUrl = 'https://t.me/dvn_support?text=' + encodeURIComponent(deletionRequestText);

  function handleNav(path) {
    triggerHaptic();
    router.push(path);
  }

  async function loginWithTelegram() {
    triggerHaptic();
    if (!supabase) {
      setAuthMessage('Supabase не подключён.');
      return;
    }

    setLoading(true);
    setAuthMessage('');
    try {
      const result = await signInWithTelegram(supabase);
      if (!result.ok) {
        setAuthMessage(result.error || 'Не удалось войти через Telegram.');
        return;
      }
      setAuthMessage('Вход через Telegram выполнен.');
    } catch (error) {
      setAuthMessage(error?.message || 'Ошибка входа через Telegram.');
    } finally {
      setLoading(false);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    triggerHaptic();
    const nextName = nameDraft.trim().slice(0, 80);
    if (!nextName) {
      setAuthMessage('Введите имя.');
      return;
    }
    if (!supabase || !session?.user?.id) {
      setAuthMessage('Не удалось сохранить имя: аккаунт не подключён.');
      return;
    }

    setLoading(true);
    setAuthMessage('');
    try {
      const { error } = await supabase.from('user_profiles').upsert({
        id: session.user.id,
        display_name: nextName,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      setDisplayName(nextName);
      setEditingName(false);
      setAuthMessage('Имя сохранено.');
    } catch (error) {
      setAuthMessage('Не удалось сохранить имя: ' + (error?.message || 'попробуйте ещё раз.'));
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    triggerHaptic();
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      setAuthMessage('Не удалось выйти: ' + error.message);
      return;
    }
    setAuthMessage('Вы вышли из аккаунта.');
    router.push('/');
  }

  function saveReminderPreference(value) {
    triggerHaptic();
    setRemindersEnabled(value);
    try {
      window.localStorage.setItem(REMINDERS_STORAGE_KEY, value ? 'true' : 'false');
    } catch {
      setAuthMessage('Не удалось сохранить настройку на этом устройстве.');
    }
  }

  function clearLocalVault() {
    triggerHaptic();
    try {
      window.localStorage.removeItem(DOCUMENT_VAULT_STORAGE_KEY);
      window.localStorage.removeItem(ELIGIBILITY_BIRTH_COUNTRY_STORAGE_KEY);
      window.localStorage.removeItem(PREPARATION_TIMER_KEY);
      window.localStorage.removeItem(PREPARATION_CONFIRMATION_KEY);
      window.localStorage.removeItem(PREPARED_PHOTOS_KEY);
      if (!writeDocumentVaultProfile(createEmptyDocumentVaultProfile())) throw new Error('document vault storage unavailable');
      if (!clearPreparedPhotos()) throw new Error('prepared photo storage unavailable');
      window.dispatchEvent(new Event(PREPARATION_STORAGE_EVENT));
      setDocumentProfile(createEmptyDocumentVaultProfile());
      setPreparedPhotos([]);
      setActiveSheet(null);
      setAuthMessage('Локальные записи паспорта, состава семьи, фотоотметок и Confirmation Number очищены. Облачный прогресс плана сохранён.');
    } catch {
      setAuthMessage('Не удалось полностью очистить локальные данные. Проверьте настройки хранилища устройства.');
    }
  }

  return (
    <main className="profile-v2-page">
      <header className="profile-v2-header">
        <h1 className="t-display">Профиль</h1>
      </header>

      <section className="profile-v2-section" aria-label="Пользователь">
        {session ? (
          <div className="profile-v2-user-card">
            <div className="profile-v2-avatar" aria-hidden="true">{greeting.slice(0, 1).toUpperCase()}</div>
            <div className="profile-v2-user-copy">
              <div className="profile-v2-user-name">
                <strong className="t-title-lg">{greeting}</strong>
                {isAdmin && <span className="profile-v2-badge is-admin">Admin</span>}
              </div>
              <span>{telegramHandle}</span>
            </div>
            <button
              type="button"
              className="profile-v2-edit-button"
              aria-label="Изменить имя"
              title="Изменить имя"
              onClick={() => {
                triggerHaptic();
                setNameDraft(displayName || greeting);
                setEditingName(value => !value);
                setAuthMessage('');
              }}
            >
              <PencilIcon />
              <span>Изменить</span>
            </button>
          </div>
        ) : (
          <button type="button" className="profile-v2-login-card" onClick={loginWithTelegram} disabled={loading || !supabaseConfigured}>
            <span className="profile-v2-login-icon"><Icon name="user" size={21} /></span>
            <span><strong className="t-title-sm">{loading ? 'Подключаем аккаунт…' : 'Войти через Telegram'}</strong><small className="t-sub">Синхронизация прогресса и личных данных</small></span>
            <ChevronIcon />
          </button>
        )}

        {session && editingName && (
          <form className="profile-v2-edit-form" onSubmit={saveProfile}>
            <label htmlFor="profile-v2-name">Имя в приложении</label>
            <input
              id="profile-v2-name"
              value={nameDraft}
              onChange={event => setNameDraft(event.target.value.slice(0, 80))}
              maxLength={80}
              autoComplete="name"
              autoFocus
            />
            <div className="profile-v2-edit-actions">
              <button type="button" className="profile-v2-secondary-button t-title-lg" onClick={() => {
                setEditingName(false);
                setNameDraft(displayName || '');
              }}>Отмена</button>
              <button type="submit" className="profile-v2-primary-button t-title-lg" disabled={loading || !nameDraft.trim()}>
                {loading ? 'Сохраняем…' : 'Сохранить'}
              </button>
            </div>
          </form>
        )}
        {authMessage && <p className="profile-v2-status t-callout" role="status">{authMessage}</p>}
      </section>

      <section className="profile-v2-section" aria-labelledby="profile-v2-plan-title">
        <div className="profile-v2-section-heading"><h2 className="t-overline">ТАРИФ И ЛИМИТЫ</h2></div>
        <article className="profile-v2-plan-card">
          <div className="profile-v2-plan-top">
            <div>
              <span className="profile-v2-overline t-overline">ТЕКУЩИЙ ПЛАН</span>
              <h3 id="profile-v2-plan-title" className="t-h2">{accessLoading ? 'Проверяем доступ…' : planTitle}</h3>
            </div>
            <span className={'profile-v2-badge t-badge ' + (isAdmin || activeEntitlement ? 'is-active' : 'is-free')}>
              {isAdmin || activeEntitlement ? 'Активен' : 'Базовый'}
            </span>
          </div>
          {activeEntitlement && <p className="profile-v2-expiry">
            {isTelegramMiniApp && (currentPlanId === 'winner_60d' || currentPlanId === 'agency_pack_25')
              ? 'Доступ до ' + new Date(activeEntitlement.expires_at).toLocaleDateString('ru-RU')
              : 'Сезон DV-2027 · Активен'}
          </p>}
          {isTelegramMiniApp && ['family_season', 'winner_60d', 'agency_pack_25'].includes(currentPlanId) && activeEntitlement && (
            <p className="profile-v2-expiry">
              {currentPlanId === 'agency_pack_25' ? 'Использовано ' : 'Профили: '}
              {Number(activeEntitlement.used_profiles_count) || 0} из {Number(activeEntitlement.max_profiles) || (currentPlanId === 'agency_pack_25' ? 25 : 8)}
              {currentPlanId === 'agency_pack_25' ? ' мест' : ' человек'}
            </p>
          )}

          <div className="profile-v2-plan-metrics">
            <div className="profile-v2-metric">
              <span className="profile-v2-metric-icon profile-v2-metric-icon--ai"><Icon name="spark" size={18} /></span>
              <span className="profile-v2-metric-copy">
                <strong className="t-title-sm">AI-помощник</strong>
                <small className="t-sub t-num">{quotaLabel}</small>
              </span>
              <button type="button" className="profile-v2-metric-action" aria-label="Открыть AI-помощник" onClick={() => handleNav('/assistant')}>
                <ChevronIcon />
              </button>
            </div>
            <div className="profile-v2-metric">
              <span className="profile-v2-metric-icon profile-v2-metric-icon--photo"><Icon name="camera" size={18} /></span>
              <span className="profile-v2-metric-copy">
                <strong className="t-title-sm">Проверка фото</strong>
                <small className="t-sub t-num">{familyAccessLabel}</small>
              </span>
              <button type="button" className="profile-v2-metric-action" aria-label="Открыть проверку фото" onClick={() => handleNav('/photo')}>
                <ChevronIcon />
              </button>
            </div>
          </div>

          <button type="button" className="profile-v2-plan-action t-title-lg" onClick={() => {
            if (hasFullPhotoAccess) {
              handleNav('/premium');
              return;
            }
            if (!openMainPaywall({ trigger: 'profile' })) handleNav('/premium');
          }}>
            {hasFullPhotoAccess
              ? 'Тарифы и условия'
              : isTelegramMiniApp
                ? currentPlanId === 'free'
                  ? 'Открыть семейный доступ и Pro'
                  : currentPlanId === 'solo_season'
                    ? 'Расширить до Семья + AI'
                    : 'Условия тарифа'
                : activeEntitlement ? 'Тарифы и условия' : 'Открыть семейный доступ и Pro'}
            <ChevronIcon />
          </button>
        </article>
      </section>

      <section className="profile-v2-section" aria-labelledby="profile-v2-journey-title">
        <div className="profile-v2-section-heading"><h2 className="t-overline">ПРОГРЕСС ПОДГОТОВКИ</h2></div>
        <button type="button" className="profile-v2-journey-card" onClick={() => handleNav('/preparation')}>
          <span className={'profile-v2-journey-icon' + (journeyProgress.completed === journeyProgress.total ? ' is-complete' : '')}><Icon name="clipboard" size={20} /></span>
          <span className="profile-v2-journey-copy">
            <strong id="profile-v2-journey-title" className="t-title-sm">Сборка заявки · {cycleValue}</strong>
            <small className="t-sub t-num">{journeyProgress.nextStep} · {journeyProgress.completed} из {journeyProgress.total} шагов</small>
            <span className="profile-v2-progress-track" role="progressbar" aria-label="Прогресс сборки заявки" aria-valuemin={0} aria-valuemax={100} aria-valuenow={journeyProgress.progress}>
              <span style={{ width: journeyProgress.progress + '%' }} />
            </span>
          </span>
          <ChevronIcon />
        </button>
      </section>

      <section className="profile-v2-section" aria-labelledby="profile-v2-settings-title">
        <div className="profile-v2-section-heading"><h2 id="profile-v2-settings-title" className="t-overline">НАСТРОЙКИ И ДАННЫЕ</h2></div>
        <div className="profile-v2-group">
          <div className="profile-v2-row profile-v2-reminder-row">
            <span className="profile-v2-row-icon"><Icon name="bell" size={19} /></span>
            <span className="profile-v2-row-copy"><strong className="t-title-sm">Напоминания о важных датах</strong><small className="t-sub">Регистрация DV и проверка результатов в мае</small></span>
            <label className="profile-v2-switch">
              <input type="checkbox" checked={remindersEnabled} onChange={event => saveReminderPreference(event.target.checked)} />
              <span aria-hidden="true" />
            </label>
          </div>

          <button type="button" className="profile-v2-row profile-v2-row-button" onClick={() => {
            triggerHaptic();
            setActiveSheet('vault');
          }}>
            <span className="profile-v2-row-icon"><Icon name="lock" size={19} /></span>
            <span className="profile-v2-row-copy"><strong className="t-title-sm">Сейф и кэш</strong><small className="t-sub">Паспортные данные, фото и Confirmation Number</small></span>
            <ChevronIcon />
          </button>
        </div>
        <p className="profile-v2-settings-note">Цикл и это напоминание сохраняются на устройстве. Подписка на сообщение от @DVNavigatorAppBot при официальном старте DV-2027 включается на Главной.</p>
      </section>

      <section className="profile-v2-section" aria-label="Поддержка">
        <div className="profile-v2-section-heading"><h2 className="t-overline">ПОДДЕРЖКА</h2></div>
        <div className="profile-v2-group">
          <a className="profile-v2-row profile-v2-support-link" href="https://t.me/dvn_support" target="_blank" rel="noreferrer noopener">
            <span className="profile-v2-row-icon"><Icon name="message-circle" size={19} /></span>
            <span className="profile-v2-row-copy"><strong className="t-title-sm">Написать в поддержку</strong><small className="t-sub">Ответы по работе DV Navigator</small></span>
            <ChevronIcon />
          </a>
        </div>
      </section>

      {!accessLoading && isAdmin && (
        <section className="profile-v2-section" aria-label="Администрирование">
          <div className="profile-v2-section-heading"><h2 className="t-overline">АДМИНИСТРИРОВАНИЕ</h2></div>
          <div className="profile-v2-group">
            <a className="profile-v2-row" href="/admin">
              <span className="profile-v2-row-icon"><Icon name="settings" size={19} /></span>
              <span className="profile-v2-row-copy"><strong className="t-title-sm">Редакция и доступ</strong><small className="t-sub">Публикации, программа DV и права</small></span>
              <ChevronIcon />
            </a>
            <a className="profile-v2-row" href="/admin/payments">
              <span className="profile-v2-row-icon"><Icon name="file" size={19} /></span>
              <span className="profile-v2-row-copy"><strong className="t-title-sm">Управление платежами</strong><small className="t-sub">Заказы и статусы оплаты</small></span>
              <ChevronIcon />
            </a>
          </div>
        </section>
      )}

      <section className="profile-v2-section" aria-label="Правовая информация и аккаунт">
        <div className="profile-v2-section-heading"><h2 className="t-overline">ПРАВОВАЯ ИНФОРМАЦИЯ</h2></div>
        <div className="profile-v2-group">
          <a className="profile-v2-row" href="/privacy" target="_blank" rel="noreferrer noopener">
            <span className="profile-v2-row-icon"><Icon name="shield" size={19} /></span>
            <span className="profile-v2-row-copy"><strong className="t-title-sm">Политика конфиденциальности</strong><small className="t-sub">Обработка и хранение данных</small></span>
            <ChevronIcon />
          </a>
          <a className="profile-v2-row" href="/terms" target="_blank" rel="noreferrer noopener">
            <span className="profile-v2-row-icon"><Icon name="file" size={19} /></span>
            <span className="profile-v2-row-copy"><strong className="t-title-sm">Условия использования</strong><small className="t-sub">Правила работы с сервисом</small></span>
            <ChevronIcon />
          </a>
          <button type="button" className="profile-v2-row profile-v2-row-button" onClick={() => {
            triggerHaptic();
            setActiveSheet('account');
          }}>
            <span className="profile-v2-row-icon"><Icon name="user" size={19} /></span>
            <span className="profile-v2-row-copy"><strong className="t-title-sm">Управление аккаунтом и данными</strong><small className="t-sub">Локальная очистка и запрос на удаление профиля</small></span>
            <ChevronIcon />
          </button>
        </div>
      </section>

      {session && isTelegramMiniApp === false && (
        <section className="profile-v2-section profile-v2-signout-section" aria-label="Выход из аккаунта">
          <button type="button" className="profile-v2-signout" onClick={signOut} disabled={loading}>
            Выйти из аккаунта
          </button>
        </section>
      )}

      <footer className="profile-v2-footer t-caption">
        DV Navigator — независимый информационный сервис, не связанный с Госдепартаментом США. Версия 1.0
      </footer>

      {activeSheet && (
        <div className="profile-v2-sheet-scrim" role="presentation" onClick={() => setActiveSheet(null)}>
          <section
            className="profile-v2-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-v2-sheet-title"
            onClick={event => event.stopPropagation()}
          >
            <div className="profile-v2-sheet-grabber" />
            <header>
              <h2 id="profile-v2-sheet-title" className="t-h1">
                {activeSheet === 'vault' ? 'Очистить локальный сейф?' : 'Управление аккаунтом и данными'}
              </h2>
              <button type="button" aria-label="Закрыть" onClick={() => setActiveSheet(null)}>×</button>
            </header>

            {activeSheet === 'vault' ? (
              <>
                <p className="t-callout">Удалить сохранённые данные паспорта и Confirmation Number с этого устройства? Также будут очищены сведения о составе семьи и отметки о подготовленных фото. Облачный прогресс плана сохранится. Локальные записи хранятся в браузере без шифрования; уже скачанные JPEG-файлы эта команда не удаляет.</p>
                <div className="profile-v2-sheet-actions">
                  <button type="button" className="profile-v2-secondary-button t-title-lg" onClick={() => setActiveSheet(null)}>Отмена</button>
                  <button type="button" className="profile-v2-danger-button t-title-lg" onClick={clearLocalVault}>Очистить данные</button>
                </div>
              </>
            ) : (
              <>
                <div className="profile-v2-account-option">
                  <strong>Локальные данные на устройстве</strong>
                  <p className="t-callout">Можно сразу удалить данные паспорта, семейный состав, фотоотметки и Confirmation Number. Облачные отметки плана останутся.</p>
                  <button type="button" className="profile-v2-secondary-button t-title-lg" onClick={() => setActiveSheet('vault')}>Очистить локальный сейф</button>
                </div>
                <div className="profile-v2-account-option">
                  <strong>Полное удаление профиля</strong>
                  <p className="t-callout">Откроется чат поддержки с подготовленным запросом. Для подтверждения отправьте сообщение в Telegram.</p>
                  <a className="profile-v2-danger-link" href={deletionRequestUrl} target="_blank" rel="noreferrer noopener">
                    Подготовить запрос на удаление
                    <ChevronIcon />
                  </a>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
