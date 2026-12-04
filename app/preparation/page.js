'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { useChecklistProgress } from '../hooks/use-checklist-progress';
import { Icon } from '../components/AppUi';
import {
  readDocumentVaultProfile,
  readEligibilityBirthCountry,
  subscribeDocumentVault,
} from '../../lib/document-vault.mjs';
import {
  isConfirmationNumberValid,
  normalizeConfirmationRecord,
  readConfirmationRecord,
  readPreparationTimer,
  readPreparedPhotoEntries,
  removePreparedPhoto,
  subscribePreparationStorage,
  writeConfirmationRecord,
  writePreparationTimer,
} from '../../lib/preparation-plan.mjs';
import { COUNTRIES } from '../../lib/countries.mjs';
import { ACTIVE_PROGRAM_CYCLE } from '../../lib/dv-program-cycle.mjs';
import './preparation.css';

const STAGES = [
  { id: 'assembly', label: 'Сборка заявки' },
  { id: 'submission', label: 'Подача и код' },
  { id: 'selected', label: 'После отбора' },
];

const SUBMISSION_CHECKS = [
  {
    id: 'submission_official_site',
    title: 'Открыть только официальный сайт dvprogram.state.gov',
    detail: 'Проверяйте адрес в строке браузера. Не отправляйте данные через сайты посредников и ссылки из писем.',
  },
  {
    id: 'submission_files_ready',
    title: 'Подготовить актуальные фото и скан паспорта',
    detail: 'Фото каждого участника: JPEG 600 × 600 px, 54–240 КБ, сделано не ранее чем за 6 месяцев до подачи и не использовано в прошлых циклах. Скан биографической и подписной страниц паспорта основного заявителя: JPEG/JFIF до 5 МБ; PDF не принимается, кроме официальных исключений.',
  },
  {
    id: 'submission_confirmation_saved',
    title: 'Сохранить страницу подтверждения после отправки',
    detail: 'Проверьте имя и Confirmation Number, сохраните страницу или распечатайте её. Не закрывайте вкладку, пока не сохраните подтверждение.',
  },
];

const TIMER_DURATION_MS = 60 * 60 * 1000;
const E_DV_URL = 'https://dvprogram.state.gov/';
const ESC_URL = 'https://dvprogram.state.gov/ESC/';
const CEAC_URL = 'https://ceac.state.gov/IV/Login.aspx';
const DOS_DV_INSTRUCTIONS_URL = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html';
const PASSPORT_RULE_URL = 'https://www.govinfo.gov/content/pkg/FR-2026-03-11/html/2026-04737.htm';
const DV_ENTRY_FEE_URL = 'https://www.govinfo.gov/app/details/FR-2025-09-16/2025-17851';

function formatDate(value) {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  return match ? match[3] + '.' + match[2] + '.' + match[1] : String(value);
}

function getCountryLabel(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return COUNTRIES.find(country => country.code === raw || country.label.toLowerCase() === raw.toLowerCase())?.label || raw;
}

function isDateInFuture(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  return new Date(value + 'T23:59:59').getTime() >= Date.now();
}

function formatCountdown(milliseconds) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  return String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

async function copyText(value) {
  if (!value || typeof window === 'undefined') return false;
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch {}
    area.remove();
    return copied;
  }
}

export default function PreparationPage() {
  const router = useRouter();
  const { session, hasWinnerPlusAccess, openWinnerPaywall, isTelegramMiniApp } = useGlobal();
  const checklist = useChecklistProgress();
  const checkedIds = checklist.checkedIds;
  const replaceCheckedIds = checklist.replace;
  const savingIds = checklist.savingIds;

  const [stage, setStage] = useState('assembly');
  const [documentProfile, setDocumentProfile] = useState(null);
  const [eligibilityCountry, setEligibilityCountry] = useState(null);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [preparedPhotos, setPreparedPhotos] = useState([]);
  const [familySheetOpen, setFamilySheetOpen] = useState(false);
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);
  const [timerStartedAt, setTimerStartedAt] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [confirmationDraft, setConfirmationDraft] = useState({ code: '', lastName: '', birthYear: '' });
  const [confirmationRecord, setConfirmationRecord] = useState({ code: '', lastName: '', birthYear: '' });
  const [confirmationMessage, setConfirmationMessage] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [copiedField, setCopiedField] = useState('');

  useEffect(() => {
    const syncLocalData = () => {
      setDocumentProfile(readDocumentVaultProfile());
      setEligibilityCountry(readEligibilityBirthCountry());
      setPreparedPhotos(readPreparedPhotoEntries());
      const timer = readPreparationTimer();
      setTimerStartedAt(timer?.startedAt || null);
      const record = readConfirmationRecord();
      setConfirmationRecord(record);
      setConfirmationDraft(record);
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
      setEligibilityLoading(false);
      return undefined;
    }
    let active = true;
    setEligibilityLoading(true);
    Promise.all([
      supabase.from('user_checklist_items')
        .select('task_key')
        .eq('user_id', session.user.id)
        .eq('cycle', 'current'),
      supabase.from('user_eligibility_checks')
        .select('cycle,answers,overall_status,result,created_at')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(1),
    ]).then(([checklistResult, eligibilityResult]) => {
      if (!active) return;
      if (!checklistResult.error) replaceCheckedIds((checklistResult.data || []).map(item => item.task_key));
      if (!eligibilityResult.error) setEligibilityHistory(eligibilityResult.data || []);
    }).catch(() => {
      if (active) setActionMessage('Не удалось обновить облачный прогресс. Проверьте подключение.');
    }).finally(() => {
      if (active) setEligibilityLoading(false);
    });
    return () => { active = false; };
  }, [session?.user?.id, replaceCheckedIds]);

  useEffect(() => {
    if (!timerStartedAt || stage !== 'submission') return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [timerStartedAt, stage]);

  const applicant = documentProfile?.applicant || {};
  const family = Array.isArray(documentProfile?.family) ? documentProfile.family : [];
  const latestEligibility = eligibilityHistory[0] || null;
  const eligibilityStatus = latestEligibility?.overall_status || '';
  const eligibilityIsReady = eligibilityStatus === 'pass';
  const eligibilityReviewNeeded = eligibilityStatus === 'review';
  const eligibilityCountryPath = latestEligibility?.result?.country || {};
  const eligibilityCountryLabel = getCountryLabel(
    eligibilityCountryPath?.spouse?.label
      || eligibilityCountryPath?.parent?.label
      || eligibilityCountryPath?.birth?.label
      || latestEligibility?.answers?.birthCountry
      || eligibilityCountry?.label
      || eligibilityCountry?.code,
  );
  const eligibilityRoute = eligibilityCountryPath?.route || 'Страна рождения';
  const passportExpiryValid = isDateInFuture(applicant.passportExpiry);
  const passportNamesReady = Boolean(String(applicant.lastName || '').trim() && String(applicant.firstName || '').trim());
  const passportReady = passportNamesReady
    && passportExpiryValid
    && !applicant.noPassport
    && Boolean(documentProfile?.originalChecks?.[0]);

  const participants = useMemo(() => {
    const result = [{
      id: 'applicant',
      role: 'Заявитель',
      displayName: [applicant.firstName, applicant.lastName].filter(Boolean).join(' ').trim(),
    }];
    const spouse = family.find(person => person.role === 'spouse');
    const children = family.filter(person => person.role === 'child');
    if (spouse) result.push({
      id: String(spouse.id || 'spouse'),
      role: 'Супруг(а)',
      displayName: [spouse.firstName, spouse.lastName].filter(Boolean).join(' ').trim(),
    });
    children.forEach((child, index) => result.push({
      id: String(child.id || 'child-' + index),
      role: 'Ребёнок',
      displayName: [child.firstName, child.lastName].filter(Boolean).join(' ').trim(),
    }));
    return result;
  }, [applicant.firstName, applicant.lastName, family]);

  const preparedPhotoIds = useMemo(
    () => new Set(preparedPhotos.map(item => item.participantId)),
    [preparedPhotos],
  );
  const preparedPhotoCount = participants.filter(person => preparedPhotoIds.has(person.id)).length;
  const allPhotosReady = participants.length > 0 && preparedPhotoCount === participants.length;
  const missingPhotoParticipant = participants.find(person => !preparedPhotoIds.has(person.id)) || participants[0];

  const familyMode = checkedIds.includes('family_mode_single')
    ? 'single'
    : checkedIds.includes('family_mode_family')
      ? 'family'
      : '';
  const familyChecksComplete = checkedIds.includes('family_spouse_confirmed')
    && checkedIds.includes('family_children_confirmed')
    && checkedIds.includes('family_documents_confirmed')
    && family.length > 0;
  const familyAuditReady = familyMode === 'single'
    ? family.length === 0
    : familyMode === 'family' && familyChecksComplete;
  const feeReady = checkedIds.includes('application_fee_ready');

  const taskCompletion = [
    eligibilityIsReady,
    passportReady,
    familyAuditReady,
    allPhotosReady,
    feeReady,
  ];
  const completedCount = taskCompletion.filter(Boolean).length;
  const progressPercent = Math.round(completedCount / taskCompletion.length * 100);
  const nextIncomplete = taskCompletion.indexOf(false);
  const progressSummary = nextIncomplete < 0
    ? 'Основные данные собраны. Перед отправкой ещё раз сверьте инструкции выбранного цикла.'
    : [
      eligibilityIsReady ? '' : 'Осталось пройти проверку допуска',
      passportReady ? '' : 'Осталось подготовить паспорт и данные заявителя',
      familyAuditReady ? '' : 'Осталось подтвердить состав семьи',
      allPhotosReady ? '' : 'Осталось подготовить фотографии всех участников',
      feeReady ? '' : 'Подготовьте карту для официального сбора',
    ][nextIncomplete];

  const countryOfBirth = getCountryLabel(applicant.birthCountry);
  const familyComposition = familyMode === 'single'
    ? (family.length ? 'Проверьте: в документах есть члены семьи' : 'Только заявитель')
    : familyMode === 'family'
      ? 'Заявитель' + (family.some(person => person.role === 'spouse') ? ' + супруг(а)' : '')
        + (family.filter(person => person.role === 'child').length
          ? ' + ' + family.filter(person => person.role === 'child').length + ' ' + (family.filter(person => person.role === 'child').length === 1 ? 'ребёнок' : 'детей')
          : '')
      : 'Состав семьи не выбран';

  useEffect(() => {
    if (eligibilityIsReady && passportReady) setCheatSheetOpen(true);
  }, [eligibilityIsReady, passportReady]);

  async function setChecklistItem(taskKey, shouldBeChecked, useHaptic = true) {
    if (useHaptic) triggerHaptic();
    const currentlyChecked = checkedIds.includes(taskKey);
    if (currentlyChecked === shouldBeChecked || savingIds.includes(taskKey)) return;
    const userId = session?.user?.id;
    const persist = supabase && userId
      ? async isChecked => {
        const query = supabase.from('user_checklist_items');
        const result = isChecked
          ? await query.upsert({
            user_id: userId,
            cycle: 'current',
            task_key: taskKey,
            is_done: true,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'user_id,cycle,task_key' })
          : await query.delete()
            .eq('user_id', userId)
            .eq('cycle', 'current')
            .eq('task_key', taskKey);
        if (result.error) throw result.error;
      }
      : undefined;
    try {
      const result = await checklist.toggle(taskKey, persist);
      setActionMessage(result.persisted ? 'Отметка сохранена.' : 'Отметка действует в этой сессии.');
    } catch (error) {
      setActionMessage('Не удалось сохранить отметку: ' + (error?.message || 'повторите попытку'));
    }
  }

  async function chooseFamilyMode(mode) {
    triggerHaptic();
    if (mode === 'family' && familyMode !== 'family') {
      for (const key of ['family_spouse_confirmed', 'family_children_confirmed', 'family_documents_confirmed']) {
        await setChecklistItem(key, false, false);
      }
    }
    await setChecklistItem('family_mode_single', mode === 'single', false);
    await setChecklistItem('family_mode_family', mode === 'family', false);
  }

  function openTool(route) {
    triggerHaptic();
    router.push(route);
  }

  async function handleCopy(label, value) {
    if (!value) return;
    const copied = await copyText(value);
    setCopiedField(copied ? label : 'Не удалось скопировать');
    window.setTimeout(() => setCopiedField(''), 1600);
  }

  function startEntryTimer() {
    triggerHaptic();
    const startedAt = Date.now();
    writePreparationTimer(startedAt);
    setTimerStartedAt(startedAt);
    setNow(startedAt);
  }

  function saveConfirmation(event) {
    event.preventDefault();
    triggerHaptic();
    const normalized = normalizeConfirmationRecord(confirmationDraft);
    if (!isConfirmationNumberValid(normalized.code)) {
      setConfirmationMessage('Номер должен содержать 16 символов: 4 цифры года программы и 12 букв или цифр.');
      return;
    }
    if (!normalized.lastName || !/^\d{4}$/.test(normalized.birthYear)) {
      setConfirmationMessage('Укажите фамилию точно как в заявке и четырёхзначный год рождения.');
      return;
    }
    if (!writeConfirmationRecord(normalized)) {
      setConfirmationMessage('Не удалось сохранить данные в браузере. Проверьте настройки хранилища устройства.');
      return;
    }
    setConfirmationRecord(normalized);
    setConfirmationDraft(normalized);
    setConfirmationMessage('Сохранено только на этом устройстве.');
  }

  async function handleStatusOpen() {
    if (!confirmationRecord.code) return;
    const copied = await copyText(confirmationRecord.code);
    setConfirmationMessage(copied
      ? 'Confirmation Number скопирован. Введите его на официальной странице ESC.'
      : 'Не удалось автоматически скопировать код. Скопируйте его вручную перед проверкой.');
  }

  const remainingMs = timerStartedAt
    ? Math.max(0, TIMER_DURATION_MS - Math.max(0, now - timerStartedAt))
    : TIMER_DURATION_MS;
  const timerExpired = Boolean(timerStartedAt) && remainingMs === 0;

  function renderCountryFields() {
    if (eligibilityIsReady && eligibilityRoute !== 'Страна рождения' && eligibilityCountryLabel) {
      return (
        <>
          {renderCopyField('Country of Birth', countryOfBirth, 'birth-country')}
          {renderCopyField('Country of Eligibility', eligibilityCountryLabel, 'eligibility-country')}
        </>
      );
    }
    if (eligibilityIsReady && eligibilityCountryLabel) {
      return renderCopyField('Country of Birth / Eligibility', eligibilityCountryLabel, 'country');
    }
    return renderCopyField('Country of Birth', countryOfBirth, 'birth-country', Boolean(countryOfBirth));
  }

  function renderCopyField(label, value, key, canCopy = true) {
    const normalized = String(value || '').trim();
    return (
      <div className="pp-cheat-row" key={key}>
        <span className="pp-cheat-copy"><small>{label}</small><strong>{normalized || 'Заполните в разделе «Документы»'}</strong></span>
        {normalized && canCopy && <button type="button" className="pp-copy-button" onClick={() => handleCopy(label, normalized)}>{copiedField === label ? 'Скопировано ✓' : 'Скопировать'}</button>}
      </div>
    );
  }

  return (
    <div className={'fullscreen-wizard preparation-plan' + (familySheetOpen ? ' has-family-sheet-open' : '')}>
      <header className="pp-header">
        <div className="pp-header-title"><h1>Мой план</h1><p className="pp-cycle-status"><strong>{ACTIVE_PROGRAM_CYCLE}</strong> · Ожидаем официальное окно подачи</p><small className="pp-cycle-hearing">Слушание по ходатайству — 11 декабря 2026, не дата регистрации</small></div>
        <span
          className="pp-cloud-status"
          title="Отметки плана синхронизируются через облачный профиль. Данные документов, фото и Confirmation Number остаются на устройстве."
        >
          {session?.user?.id && supabase ? 'Облако ✓' : 'На устройстве'}
        </span>
      </header>

      <div className="pp-stage-switch" role="tablist" aria-label="Этапы заявки">
        {STAGES.map(item => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={stage === item.id}
            className={stage === item.id ? 'is-active' : ''}
            onClick={() => {
              triggerHaptic();
              setStage(item.id);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {stage === 'assembly' && (
        <>
          <section className="pp-progress-card" aria-label="Готовность пакета к подаче">
            <div className="pp-progress-heading">
              <strong>Готовность пакета к подаче</strong>
              <span>{completedCount} из 5 · {progressPercent}%</span>
            </div>
            <div className="pp-progress-track" role="progressbar" aria-label="Готовность пакета" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}>
              <span style={{ width: progressPercent + '%' }} />
            </div>
            <p>{progressSummary}</p>
          </section>

          <section className="pp-section" aria-labelledby="pp-pipeline-title">
            <div className="pp-section-heading"><h2 id="pp-pipeline-title">Сборочный конвейер</h2><span>5 шагов</span></div>
            <div className="pp-step-group">
              <div className="pp-step-row">
                <span className="pp-step-marker">
                  <span className={'pp-step-indicator' + (eligibilityIsReady ? ' is-complete' : '')} aria-label={eligibilityIsReady ? 'Выполнено автоматически' : 'Ожидает проверки'}>
                    {eligibilityIsReady ? <Icon name="check" size={14} /> : '1'}
                  </span>
                </span>
                <button type="button" className="pp-step-open" onClick={() => openTool('/eligibility')}>
                  <span className="pp-step-copy"><strong>Право на участие и страна приписки</strong><small>{eligibilityLoading ? 'Загружаем результат проверки…' : eligibilityIsReady
                    ? (latestEligibility?.cycle ? latestEligibility.cycle + ' · ' : '') + 'Страна приписки: ' + (eligibilityCountryLabel || 'указана') + (eligibilityRoute !== 'Страна рождения' ? ' · ' + eligibilityRoute : '') + ' · Образование проверено'
                    : eligibilityReviewNeeded ? 'Требуется ручная проверка результата'
                      : eligibilityStatus === 'fail' ? 'В последней проверке найдено возможное несоответствие'
                        : 'Проверка ещё не пройдена'}</small></span>
                  <Icon name="chevron-right" size={17} />
                </button>
              </div>

              <div className="pp-step-row">
                <span className="pp-step-marker">
                  <span className={'pp-step-indicator' + (passportReady ? ' is-complete' : '')} aria-label={passportReady ? 'Выполнено автоматически' : 'Ожидает подготовки'}>
                    {passportReady ? <Icon name="check" size={14} /> : '2'}
                  </span>
                </span>
                <button type="button" className="pp-step-open" onClick={() => openTool('/documents?from=preparation')}>
                  <span className="pp-step-copy"><strong>Паспорт и написание ФИО латиницей</strong><small>{passportNamesReady
                    ? [applicant.lastName, applicant.firstName].filter(Boolean).join(' ') + (applicant.passportExpiry ? ' · Паспорт до ' + formatDate(applicant.passportExpiry) : ' · Укажите срок действия')
                    : 'Добавьте фамилию и имя латиницей в разделе «Документы»'}
                    {!passportReady ? ' · ' + (applicant.noPassport ? 'Проверьте применимость официального исключения' : !passportExpiryValid ? 'Проверьте срок действия' : 'Сверьте ФИО по MRZ') : ''}
                  </small></span>
                  <Icon name="chevron-right" size={17} />
                </button>
              </div>

              <div className="pp-step-row">
                <button type="button" className="pp-step-toggle" aria-label="Открыть аудит состава семьи" onClick={() => { triggerHaptic(); setFamilySheetOpen(true); }}>
                  <span className={'pp-step-indicator' + (familyAuditReady ? ' is-complete' : '')}>
                    {familyAuditReady ? <Icon name="check" size={14} /> : '3'}
                  </span>
                </button>
                <button type="button" className="pp-step-open" onClick={() => { triggerHaptic(); setFamilySheetOpen(true); }}>
                  <span className="pp-step-copy"><strong>Аудит состава семьи</strong><small>{familyAuditReady
                    ? (familyMode === 'single' ? 'Только заявитель · Состав подтверждён' : familyComposition + ' · Состав подтверждён')
                    : familyMode === 'family' ? familyComposition + ' · Требуются 3 подтверждения'
                      : familyMode === 'single' && family.length ? 'В «Документах» уже есть члены семьи — проверьте выбор'
                        : 'Проверьте супруга(у) и всех детей до 21 года'}</small></span>
                  <Icon name="chevron-right" size={17} />
                </button>
              </div>

              <div className="pp-step-row">
                <span className="pp-step-marker">
                  <span className={'pp-step-indicator' + (allPhotosReady ? ' is-complete' : '')} aria-label={allPhotosReady ? 'Все JPEG подготовлены' : 'Не все JPEG подготовлены'}>
                    {allPhotosReady ? <Icon name="check" size={14} /> : '4'}
                  </span>
                </span>
                <button type="button" className="pp-step-open" onClick={() => openTool('/photo?participant=' + encodeURIComponent(missingPhotoParticipant?.id || 'applicant'))}>
                  <span className="pp-step-copy"><strong>Пакет фотографий 600 × 600 JPEG</strong><small>Готово {preparedPhotoCount} из {participants.length} фото · {participants.map(person => (person.displayName || person.role) + (preparedPhotoIds.has(person.id) ? ' ✓' : ' — нужно фото')).join(' · ')}</small><small className="pp-step-rule">Официальный формат: 54–240 КБ, фото сделано в течение 6 месяцев до подачи и не использовалось в прошлых циклах.</small></span>
                  <Icon name="chevron-right" size={17} />
                </button>
              </div>

              <div className="pp-step-row">
                <button type="button" className="pp-step-toggle" aria-label={feeReady ? 'Снять отметку о подготовке карты' : 'Отметить подготовку карты'} onClick={() => setChecklistItem('application_fee_ready', !feeReady)}>
                  <span className={'pp-step-indicator' + (feeReady ? ' is-complete' : '')}>{feeReady ? <Icon name="check" size={14} /> : '5'}</span>
                </button>
                <div className="pp-step-open pp-step-open--payment">
                  <button type="button" className="pp-step-payment-main" onClick={() => window.open(E_DV_URL, '_blank', 'noopener,noreferrer')}>
                    <span className="pp-step-copy"><strong>Подготовить карту для официального сбора $1</strong><small>Сбор $1 за регистрацию невозвратный и оплачивается через официальный портал. Это отдельный сбор, не визовый сбор $330, который оплачивается после отбора.</small></span>
                    <Icon name="chevron-right" size={17} />
                  </button>
                  <div className="pp-step-followup pp-step-payment-actions">
                    {isTelegramMiniApp ? (
                      <button type="button" onClick={() => openTool('/library/entry-rules')}>
                        Как оплатить $1 из РФ и СНГ <span aria-hidden="true">›</span>
                      </button>
                    ) : (
                      <button type="button" disabled aria-describedby="pp-payment-guide-status">
                        Как оплатить $1 из РФ и СНГ <span aria-hidden="true">›</span>
                      </button>
                    )}
                    <a href={E_DV_URL} target="_blank" rel="noreferrer noopener">Официальный сайт E-DV ↗</a>
                  </div>
                  {!isTelegramMiniApp && (
                    <p className="pp-payment-guide-status" id="pp-payment-guide-status">Памятка готовится. Ссылка появится после публикации гайда.</p>
                  )}
                </div>
              </div>
            </div>
            {actionMessage && <p className="pp-feedback" role="status">{actionMessage}</p>}
          </section>

          <section className="pp-cheat-section">
            <button
              type="button"
              className="pp-cheat-trigger"
              aria-expanded={cheatSheetOpen}
              onClick={() => setCheatSheetOpen(value => !value)}
            >
              <span><strong>Данные для быстрой вставки в анкету</strong><small>Открыть шпаргалку для подачи · 6 полей</small></span>
              <span className="pp-cheat-chevron">{cheatSheetOpen ? '⌄' : '›'}</span>
            </button>
            {cheatSheetOpen && (
              <div className="pp-cheat-card">
                {renderCopyField('Last / Family Name', applicant.lastName, 'last')}
                {renderCopyField('First Name', applicant.firstName, 'first')}
                {renderCopyField('Middle Name', middleNameValue, 'middle', applicant.middleMode === 'passport' && Boolean(String(applicant.middleName || '').trim()))}
                {renderCopyField('City of Birth', applicant.cityUnknown ? 'Неизвестен / не указан' : applicant.birthCity, 'city', !applicant.cityUnknown && Boolean(applicant.birthCity))}
                {renderCountryFields()}
                {renderCopyField('Состав семьи в заявке', familyComposition, 'family')}
                <p className="pp-muted-note">Сверяйте каждое поле с оригинальными документами. Автоматическая транслитерация не заменяет написание в паспорте.</p>
              </div>
            )}
          </section>
        </>
      )}

      {stage === 'submission' && (
        <>
          <section className="pp-section">
            <div className="pp-section-heading"><h2>Перед отправкой анкеты</h2><span>{SUBMISSION_CHECKS.filter(item => checkedIds.includes(item.id)).length} из 3</span></div>
            <div className="pp-step-group pp-submit-checks">
              {SUBMISSION_CHECKS.map((item, index) => {
                const checked = checkedIds.includes(item.id);
                return (
                  <label key={item.id} className="pp-submit-check">
                    <input type="checkbox" checked={checked} onChange={() => setChecklistItem(item.id, !checked)} disabled={savingIds.includes(item.id)} />
                    <span className={'pp-submit-mark' + (checked ? ' is-complete' : '')}>{checked ? <Icon name="check" size={13} /> : index + 1}</span>
                    <span><strong>{item.title}</strong><small>{item.detail}</small></span>
                  </label>
                );
              })}
            </div>
            <a className="pp-primary-link" href={E_DV_URL} target="_blank" rel="noreferrer noopener">Открыть официальный сайт E-DV ↗</a>
          </section>

          <section className="pp-timer-card">
            <div className="pp-timer-heading"><span><strong>Таймер заполнения E-DV</strong><small>Запустите, когда откроете форму на официальном сайте</small></span><span className="pp-timer-value" aria-live="off">{formatCountdown(remainingMs)}</span></div>
            <div className="pp-timer-actions">
              <button type="button" className="pp-primary-button" onClick={startEntryTimer}>{timerStartedAt && !timerExpired ? 'Перезапустить 60 минут' : 'Я открыл(а) форму — начать'}</button>
            </div>
            <p>{timerExpired
              ? 'Отсчёт завершён. Проверьте состояние формы на официальном сайте; таймер DV Navigator не управляет сессией E-DV.'
              : 'В последней опубликованной инструкции E-DV для DV-2026 указано 60 минут с момента открытия формы. Для нового цикла проверьте актуальную инструкцию: лимит может измениться.'}</p>
            <a href={DOS_DV_INSTRUCTIONS_URL} target="_blank" rel="noreferrer noopener">Инструкции Госдепартамента ↗</a>
          </section>

          <section className="pp-section">
            <div className="pp-section-heading pp-confirmation-heading"><div><h2>Сейф Confirmation Number</h2><span className="pp-local-tag">Только на устройстве</span></div></div>
            <form className="pp-confirmation-form" onSubmit={saveConfirmation}>
              <label><span>Confirmation Number · 16 символов</span><input value={confirmationDraft.code} onChange={event => setConfirmationDraft(current => ({ ...current, code: event.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 16) }))} placeholder="YYYYXXXXXXXXXXXX" maxLength={16} autoCapitalize="characters" spellCheck={false} /></label>
              <label><span>Last / Family Name</span><input value={confirmationDraft.lastName} onChange={event => setConfirmationDraft(current => ({ ...current, lastName: event.target.value.slice(0, 80) }))} placeholder="Фамилия точно как в заявке" autoComplete="family-name" /></label>
              <label><span>Year of Birth</span><input value={confirmationDraft.birthYear} onChange={event => setConfirmationDraft(current => ({ ...current, birthYear: event.target.value.replace(/\D/g, '').slice(0, 4) }))} placeholder="1998" inputMode="numeric" maxLength={4} /></label>
              <button type="submit" className="pp-primary-button">Сохранить на устройстве</button>
            </form>
            {confirmationRecord.code && (
              <div className="pp-confirmation-saved">
                <span><strong>Номер сохранён локально</strong><small>{confirmationRecord.lastName} · {confirmationRecord.birthYear} · {confirmationRecord.code.slice(0, 4)}••••••••••••</small></span>
                <a href={ESC_URL} target="_blank" rel="noreferrer noopener" onClick={handleStatusOpen}>Проверить статус на dvprogram.state.gov ↗</a>
              </div>
            )}
            {confirmationMessage && <p className="pp-feedback" role="status">{confirmationMessage}</p>}
            <p className="pp-security-note">Код, фамилия и год рождения не передаются на серверы приложения и не синхронизируются с облаком. Они записываются в локальное хранилище браузера без шифрования: не используйте общий компьютер, включите блокировку устройства и сохраните копию в надёжном месте.</p>
          </section>
          <section className="pp-note-card">
            <strong>Сохраните подтверждение сразу</strong>
            <p>Госдепартамент требует Confirmation Number и фамилию с годом рождения для проверки статуса. Не полагайтесь только на запись в приложении: сохраните оригинальную страницу Confirmation Page отдельно.</p>
            <a href={ESC_URL} target="_blank" rel="noreferrer noopener">Официальная проверка статуса ↗</a>
          </section>
        </>
      )}

      {stage === 'selected' && (
        <>
          <section className="pp-selected-intro">
            <span className="pp-selected-symbol"><Icon name="award" size={22} /></span>
            <div><strong>Отбор — начало следующего этапа, а не гарантия визы</strong><p>Проверяйте статус только в Entrant Status Check и выполняйте инструкции для своего программного года.</p></div>
          </section>
          <div className="pp-selected-list">
            <article className="pp-selected-card">
              <button
                type="button"
                className={'pp-selected-number' + (checkedIds.includes('selected_result_confirmed') ? ' is-complete' : '')}
                aria-label={checkedIds.includes('selected_result_confirmed') ? 'Снять отметку: Подтвердить результат отбора' : 'Отметить этап выполненным: Подтвердить результат отбора'}
                aria-pressed={checkedIds.includes('selected_result_confirmed')}
                disabled={savingIds.includes('selected_result_confirmed')}
                onClick={() => setChecklistItem('selected_result_confirmed', !checkedIds.includes('selected_result_confirmed'))}
              >
                {checkedIds.includes('selected_result_confirmed') ? <Icon name="check" size={14} /> : '1'}
              </button>
              <div><strong>Подтвердить результат отбора</strong><p>Откройте Entrant Status Check и сохраните своё уведомление. Не доверяйте письмам и сообщениям, обещающим выигрыш.</p><a href={ESC_URL} target="_blank" rel="noreferrer noopener">Официальный Entrant Status Check ↗</a></div>
            </article>
            <article className="pp-selected-card">
              <button
                type="button"
                className={'pp-selected-number' + (checkedIds.includes('selected_ds260_submitted') ? ' is-complete' : '')}
                aria-label={checkedIds.includes('selected_ds260_submitted') ? 'Снять отметку: Заполнить DS-260' : 'Отметить этап выполненным: Заполнить DS-260'}
                aria-pressed={checkedIds.includes('selected_ds260_submitted')}
                disabled={savingIds.includes('selected_ds260_submitted')}
                onClick={() => setChecklistItem('selected_ds260_submitted', !checkedIds.includes('selected_ds260_submitted'))}
              >
                {checkedIds.includes('selected_ds260_submitted') ? <Icon name="check" size={14} /> : '2'}
              </button>
              <div><strong>Заполнить DS-260 для каждого заявителя на визу</strong><p>Ответы сверяйте с паспортами и документами. После отправки сохраните отдельную страницу подтверждения для каждого заявителя.</p><div className="pp-link-row"><a href={CEAC_URL} target="_blank" rel="noreferrer noopener">Открыть CEAC / DS-260 ↗</a><button type="button" onClick={() => {
                    if (!hasWinnerPlusAccess && openWinnerPaywall({ onPaid: () => openTool('/winner?tab=ds260') })) return;
                    openTool('/winner?tab=ds260');
                  }}>Маршрут и памятка DS-260</button></div></div>
            </article>
            <article className="pp-selected-card">
              <button
                type="button"
                className={'pp-selected-number' + (checkedIds.includes('selected_documents_prepared') ? ' is-complete' : '')}
                aria-label={checkedIds.includes('selected_documents_prepared') ? 'Снять отметку: Собрать гражданские документы' : 'Отметить этап выполненным: Собрать гражданские документы'}
                aria-pressed={checkedIds.includes('selected_documents_prepared')}
                disabled={savingIds.includes('selected_documents_prepared')}
                onClick={() => setChecklistItem('selected_documents_prepared', !checkedIds.includes('selected_documents_prepared'))}
              >
                {checkedIds.includes('selected_documents_prepared') ? <Icon name="check" size={14} /> : '3'}
              </button>
              <div><strong>Собрать гражданские документы</strong><p>Перечень зависит от вашей страны и личной истории. Не отправляйте документы в KCC, пока Госдепартамент не даст соответствующих инструкций.</p><button type="button" onClick={() => openTool('/documents?from=preparation&tab=after-selection')}>Документы · После отбора</button></div>
            </article>
            <article className="pp-selected-card">
              <button
                type="button"
                className={'pp-selected-number' + (checkedIds.includes('selected_interview_prepared') ? ' is-complete' : '')}
                aria-label={checkedIds.includes('selected_interview_prepared') ? 'Снять отметку: Подготовиться к медосмотру и интервью' : 'Отметить этап выполненным: Подготовиться к медосмотру и интервью'}
                aria-pressed={checkedIds.includes('selected_interview_prepared')}
                disabled={savingIds.includes('selected_interview_prepared')}
                onClick={() => setChecklistItem('selected_interview_prepared', !checkedIds.includes('selected_interview_prepared'))}
              >
                {checkedIds.includes('selected_interview_prepared') ? <Icon name="check" size={14} /> : '4'}
              </button>
              <div><strong>Подготовиться к медосмотру и интервью</strong><p>Используйте список уполномоченных врачей и требования именно вашего консульства. Возьмите оригиналы документов и подтверждения DS-260.</p><button type="button" onClick={() => {
                  if (!hasWinnerPlusAccess && openWinnerPaywall({ onPaid: () => openTool('/winner?tab=interview') })) return;
                  openTool('/winner?tab=interview');
                }}>Открыть маршрут подготовки</button></div>
            </article>
          </div>
        </>
      )}

      <footer className="pp-footer">
        <p>DV Navigator помогает организовать подготовку, но не принимает решений о допуске или выдаче визы и не заменяет официальные инструкции Госдепартамента США.</p>
        <div><a href={DV_ENTRY_FEE_URL} target="_blank" rel="noreferrer noopener">Правило о сборе $1 ↗</a><a href={PASSPORT_RULE_URL} target="_blank" rel="noreferrer noopener">Правило о паспорте ↗</a><a href={DOS_DV_INSTRUCTIONS_URL} target="_blank" rel="noreferrer noopener">Инструкции DV ↗</a></div>
      </footer>

      {familySheetOpen && (
        <div className="pp-sheet-scrim" role="presentation" onClick={() => setFamilySheetOpen(false)}>
          <section className="pp-family-sheet" role="dialog" aria-modal="true" aria-labelledby="pp-family-title" onClick={event => event.stopPropagation()}>
            <div className="pp-sheet-grabber" />
            <header><div><h2 id="pp-family-title">Аудит состава семьи</h2><p>Проверьте каждого человека до отправки заявки.</p></div><button type="button" aria-label="Закрыть" onClick={() => setFamilySheetOpen(false)}>×</button></header>
            <div className="pp-family-mode" role="group" aria-label="Состав семьи">
              <button type="button" className={familyMode === 'single' ? 'is-active' : ''} aria-pressed={familyMode === 'single'} onClick={() => chooseFamilyMode('single')}>Подаю один(а)</button>
              <button type="button" className={familyMode === 'family' ? 'is-active' : ''} aria-pressed={familyMode === 'family'} onClick={() => chooseFamilyMode('family')}>Есть супруг(а) или дети</button>
            </div>
            {familyMode === 'single' ? (
              <div className="pp-family-single-note">
                {family.length
                  ? 'В разделе «Документы» уже сохранены члены семьи. Проверьте их и измените выбор, если они должны быть указаны в заявке.'
                  : 'Вы подтвердили, что подаёте один(а) и у вас нет супруга или детей, которых нужно указать в заявке DV.'}
              </div>
            ) : familyMode === 'family' ? (
              <div className="pp-family-confirmations">
                <label><input type="checkbox" checked={checkedIds.includes('family_spouse_confirmed')} onChange={() => setChecklistItem('family_spouse_confirmed', !checkedIds.includes('family_spouse_confirmed'))} /><span><strong>Указан официальный супруг или супруга</strong><small>Даже при раздельном проживании или если супруг(а) не планирует переезжать. Если супруга нет, подтвердите, что это неприменимо.</small></span></label>
                <label><input type="checkbox" checked={checkedIds.includes('family_children_confirmed')} onChange={() => setChecklistItem('family_children_confirmed', !checkedIds.includes('family_children_confirmed'))} /><span><strong>Указаны все не состоящие в браке дети младше 21 года</strong><small>Включая детей супруга(и) от предыдущих браков, если они подпадают под определение ребёнка для DV.</small></span></label>
                <label className={family.length ? '' : 'is-disabled'}><input type="checkbox" checked={checkedIds.includes('family_documents_confirmed')} disabled={!family.length} onChange={() => setChecklistItem('family_documents_confirmed', !checkedIds.includes('family_documents_confirmed'))} /><span><strong>Все указанные члены семьи добавлены в «Документы»</strong><small>{family.length ? 'В локальном сейфе сейчас записано: ' + family.length + ' человек.' : 'Сначала добавьте супруга(у) или детей в разделе «Документы».'}</small></span></label>
                <button type="button" className="pp-secondary-button" onClick={() => openTool('/documents?from=preparation')}>Проверить данные семьи в «Документах»</button>
              </div>
            ) : (
              <p className="pp-family-placeholder">Выберите один из вариантов, чтобы пройти проверку состава семьи.</p>
            )}
            <p className="pp-family-warning">Ошибки или пропуск существовавшего супруга либо ребёнка в первоначальной заявке могут привести к дисквалификации. Если семейная ситуация нестандартная, сверьтесь с официальными инструкциями или обратитесь к квалифицированному иммиграционному юристу.</p>
            <button type="button" className="pp-primary-button" onClick={() => setFamilySheetOpen(false)}>Подтвердить и закрыть</button>
          </section>
        </div>
      )}
    </div>
  );
}
