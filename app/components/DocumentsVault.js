'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useGlobal } from '../GlobalProvider';
import {
  createEmptyDocumentVaultProfile,
  readDocumentVaultProfile,
  readEligibilityBirthCountry,
  transliterateToLatin,
  writeDocumentVaultProfile,
} from '../../lib/document-vault.mjs';

const DOS_COUNTRY_DOCS_URL = 'https://travel.state.gov/content/travel/en/us-visas/Visa-Reciprocity-and-Civil-Documents-by-Country.html';
const DOS_SUPPORTING_DOCS_URL = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-prepare-supporting-documents.html';
const DOS_INTERVIEW_URL = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-interview/diversity-visa-applicant-interview.html';

const ORIGINAL_CHECKS = [
  {
    title: 'Фамилия и имя сверены по нижней машиносчитываемой строке (MRZ)',
    detail: 'Латинское написание в анкете должно совпадать с паспортом. Сверьте символы в строках внизу страницы (например, P<RUS...).',
  },
  {
    title: 'Дата и место рождения совпадают со свидетельством о рождении',
    detail: 'Сверьте дату и название города; если сведения расходятся, заранее выясните порядок исправления.',
  },
  {
    title: 'Фото-страница и MRZ не повреждены',
    detail: 'Проверьте целостность ламинации и читаемость символов: без царапин, разрывов и закрывающих знаки отметок.',
  },
  {
    title: 'Проверены документы всех членов семьи',
    detail: 'Сверьте сведения супруга или супруги и всех не состоящих в браке детей младше 21 года, включая детей от предыдущих браков, даже если они не планируют иммигрировать.',
  },
];

const SELECTION_GROUPS = [
  {
    title: 'Гражданские документы',
    items: [
      {
        title: 'Свидетельства о рождении',
        detail: 'Для каждого заявителя на визу. Проверьте формат и длинную форму документа по правилам страны выдачи.',
      },
      {
        title: 'Свидетельство о браке и документы о расторжении брака',
        detail: 'Подготовьте текущие и относящиеся к делу предыдущие браки, если применимо.',
      },
      {
        title: 'Документы о смене имени, усыновлении или опеке',
        detail: 'Добавьте официальные подтверждения, если они относятся к вашей семейной или личной истории.',
      },
    ],
  },
  {
    title: 'Справки и воинский учёт',
    items: [
      {
        title: 'Справки о несудимости — по правилам для каждой страны',
        detail: 'Обычно: страна гражданства и страна текущего проживания при проживании более 6 месяцев после 16 лет; другие страны — при проживании более 12 месяцев после 16 лет; страна ареста — независимо от срока. Уточните исключения и доступность документа по правилам взаимности и требованиям к документам конкретной страны.',
      },
      {
        title: 'Военные, судебные и тюремные документы — если применимо',
        detail: 'Военные документы — при прохождении службы; судебные и тюремные записи — при соответствующих арестах, обвинениях или приговорах.',
      },
    ],
  },
  {
    title: 'Образование, паспорт и подтверждение интервью',
    items: [
      {
        title: 'Подтверждение требуемого образования или квалифицируемого опыта',
        detail: 'Основной заявитель: среднее образование, эквивалентное окончанию средней школы в США, ИЛИ 2 года квалифицируемого опыта за последние 5 лет по работе с Job Zone 4 или 5 и SVP 7.0 или выше по O*NET.',
      },
      {
        title: 'Паспорт, страница подтверждения DS-260 (Confirmation Page) и уведомление о собеседовании',
        detail: 'Для каждого заявителя — действующий паспорт; подготовьте страницу подтверждения DS-260 (Confirmation Page) и распечатку информации о назначенном интервью. Для интервью проверьте требуемый запас срока действия паспорта.',
      },
    ],
  },
  {
    title: 'Переводы на английский язык',
    items: [
      {
        title: 'Сертифицированные переводы документов, для которых они требуются',
        detail: 'Перевод сопровождается подписанным заявлением переводчика о полноте и точности перевода и его компетентности. Нотариальное заверение не является универсальным требованием Госдепартамента, но проверьте правила конкретной страны и консульского поста.',
      },
    ],
  },
];

function formatDate(value) {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? match[3] + '.' + match[2] + '.' + match[1] : value;
}

function passportExpiryMessage(expiry, noPassport) {
  if (noPassport) {
    return {
      tone: 'warning',
      title: 'Пока нет действующего паспорта',
      detail: 'Можно подготовить остальные сведения, но для обычной подачи основной заявки DV требуется действующий паспорт. Исключения ограничены и должны прямо подходить под официальные правила.',
    };
  }
  if (!expiry) return null;
  const date = new Date(expiry + 'T12:00:00');
  if (Number.isNaN(date.getTime())) return { tone: 'warning', title: 'Проверьте дату', detail: 'Не удалось распознать срок действия паспорта.' };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (date < today) {
    return {
      tone: 'danger',
      title: 'Срок действия истёк',
      detail: 'Для обычной подачи основной заявки нужен действующий паспорт. Проверьте, применимо ли к вам официальное исключение, либо оформите новый документ.',
    };
  }
  const days = Math.ceil((date.getTime() - today.getTime()) / 86400000);
  const months = Math.max(0, Math.floor(days / 30.4375));
  if (days <= 183) {
    return {
      tone: 'warning',
      title: 'Осталось менее 6 месяцев',
      detail: 'Паспорт ещё действителен, но к визовому интервью Госдепартамент требует паспорт, действительный не менее 6 месяцев после предполагаемой даты въезда в США. Планируйте обновление заранее.',
    };
  }
  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;
  const duration = years > 0
    ? years + ' ' + (years === 1 ? 'год' : years < 5 ? 'года' : 'лет') + (remainingMonths ? ' ' + remainingMonths + ' мес.' : '')
    : months + ' мес.';
  return {
    tone: 'success',
    title: 'Действителен ещё ' + duration,
    detail: 'Календарный запас выглядит достаточным. Это не гарантия соответствия требованиям на дату подачи или интервью — проверьте срок повторно перед каждым этапом.',
  };
}

function CopyButton({ value, label, onCopied }) {
  const [isCopied, setIsCopied] = useState(false);
  if (!String(value || '').trim()) return null;

  return (
    <button type="button" className="dv-vault__copy" onClick={async () => {
      let didCopy = false;
      try {
        await navigator.clipboard.writeText(value);
        didCopy = true;
      } catch {
        const area = document.createElement('textarea');
        area.value = value;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        try { didCopy = document.execCommand('copy'); } catch {}
        area.remove();
      }
      if (didCopy) {
        setIsCopied(true);
        window.setTimeout(() => setIsCopied(false), 1500);
        onCopied(label);
      }
    }}>
      {isCopied ? 'Скопировано ✓' : 'Скопировать'}
    </button>
  );
}

function NameField({ label, value, placeholder, onChange, copyLabel, onCopied }) {
  return (
    <label className="dv-vault__field">
      <span>{label}</span>
      <div className="dv-vault__field-with-action">
        <input value={value} onChange={event => onChange(transliterateToLatin(event.target.value))} placeholder={placeholder} autoCapitalize="characters" spellCheck="false" />
        <CopyButton value={value} label={copyLabel} onCopied={onCopied} />
      </div>
    </label>
  );
}

export default function DocumentsVault() {
  const router = useRouter();
  const { hasWinnerPlusAccess, openWinnerPaywall, isTelegramMiniApp, currentPlanId, premiumEntitlements } = useGlobal();
  const [profile, setProfile] = useState(createEmptyDocumentVaultProfile);
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState('entry');
  const [fromPreparation, setFromPreparation] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState('');
  const [familySheet, setFamilySheet] = useState(null);
  const [familyDraft, setFamilyDraft] = useState(null);
  const [copied, setCopied] = useState('');
  const agencyEntitlement = premiumEntitlements.find((item) => item?.plan_id === 'agency_pack_25' && item?.status === 'active') || null;
  const agencyProfileLimit = Math.min(100, Math.max(25, Number(agencyEntitlement?.max_profiles) || 25));
  const maxAdditionalProfiles = isTelegramMiniApp && currentPlanId === 'agency_pack_25' ? agencyProfileLimit - 1 : 7;

  useEffect(() => {
    const initial = readDocumentVaultProfile();
    const country = readEligibilityBirthCountry();
    if (!initial.applicant.birthCountry && country?.label) {
      initial.applicant.birthCountry = country.label;
    }
    setProfile(initial);
    setLoaded(true);
    const params = new URLSearchParams(window.location.search);
    setFromPreparation(params.get('from') === 'preparation');
    if (params.get('tab') === 'after-selection') setActiveTab('selected');
  }, []);

  useEffect(() => {
    if (!loaded) return;
    writeDocumentVaultProfile(profile);
  }, [profile, loaded]);

  const completedDocuments = profile.afterSelectionChecks.filter(Boolean).length;
  const expiryStatus = useMemo(
    () => passportExpiryMessage(profile.applicant.passportExpiry, profile.applicant.noPassport),
    [profile.applicant.passportExpiry, profile.applicant.noPassport],
  );
  const spouse = profile.family.find(item => item.role === 'spouse');
  const spouseFilled = Boolean(spouse?.firstName || spouse?.lastName);
  const children = profile.family.filter(item => item.role === 'child');

  function updateApplicant(field, value) {
    setProfile(current => ({
      ...current,
      applicant: { ...current.applicant, [field]: value },
    }));
  }

  function updateOriginalCheck(index, value) {
    setProfile(current => ({
      ...current,
      originalChecks: current.originalChecks.map((checked, currentIndex) => currentIndex === index ? value : checked),
    }));
  }

  function updateSelectionCheck(index, value) {
    setProfile(current => ({
      ...current,
      afterSelectionChecks: current.afterSelectionChecks.map((checked, currentIndex) => currentIndex === index ? value : checked),
    }));
  }

  function openFamilyMember(role, person) {
    const draft = person || {
      id: '',
      role,
      lastName: '',
      firstName: '',
      middleName: '',
      birthDate: '',
      birthCity: '',
      birthCountry: '',
    };
    setFamilyDraft({ ...draft });
    setFamilySheet({ isNew: !person, role });
  }

  function saveFamilyMember(event) {
    event.preventDefault();
    if (!familyDraft) return;
    const normalized = {
      ...familyDraft,
      id: familyDraft.id || 'family-' + Date.now(),
      role: familyDraft.role === 'spouse' ? 'spouse' : 'child',
      lastName: transliterateToLatin(familyDraft.lastName),
      firstName: transliterateToLatin(familyDraft.firstName),
      middleName: transliterateToLatin(familyDraft.middleName),
    };
    setProfile(current => {
      let family = current.family.filter(item => item.id !== normalized.id);
      if (normalized.role === 'spouse') family = family.filter(item => item.role !== 'spouse');
      if (family.length >= maxAdditionalProfiles) return current;
      return { ...current, family: [...family, normalized] };
    });
    setFamilySheet(null);
    setFamilyDraft(null);
  }

  function deleteFamilyMember() {
    if (!familyDraft?.id) return;
    setProfile(current => ({ ...current, family: current.family.filter(item => item.id !== familyDraft.id) }));
    setFamilySheet(null);
    setFamilyDraft(null);
  }

  function addFamilyMember() {
    if (profile.family.length >= maxAdditionalProfiles) return;
    openFamilyMember(isTelegramMiniApp && currentPlanId === 'agency_pack_25' ? 'child' : spouse ? 'child' : 'spouse');
  }

  function notifyCopied(label) {
    setCopied(label);
    window.setTimeout(() => setCopied(''), 1500);
  }

  function renderEntryTab() {
    return (
      <>
        <section className="dv-vault__card">
          <div className="dv-vault__section-heading">
            <div>
              <span className="dv-vault__eyebrow">{isTelegramMiniApp && currentPlanId === 'agency_pack_25' ? 'КЛИЕНТ 1 ИЗ 25' : 'ОСНОВНОЙ ЗАЯВИТЕЛЬ'}</span>
              <h3>{isTelegramMiniApp && currentPlanId === 'agency_pack_25' ? 'Данные первого клиента' : 'Паспорт и написание ФИО'}</h3>
            </div>
            <span className="dv-vault__section-icon">ID</span>
          </div>
          <div className="dv-vault__fields">
            <NameField label="Фамилия · Last / Family Name" value={profile.applicant.lastName} placeholder="IVANOV" onChange={value => updateApplicant('lastName', value)} copyLabel="Фамилия" onCopied={notifyCopied} />
            <NameField label="Имя · First Name" value={profile.applicant.firstName} placeholder="IVAN" onChange={value => updateApplicant('firstName', value)} copyLabel="Имя" onCopied={notifyCopied} />
            <small className="dv-vault__hint">Автотранслитерация — только черновая подсказка. Перед подачей сверьте каждую букву с латинским написанием в действующем паспорте.</small>
            <div className="dv-vault__field">
              <span>Отчество · Middle Name</span>
              <div className="dv-vault__segmented" role="group" aria-label="Указание отчества в паспорте">
                <button type="button" className={profile.applicant.middleMode === 'none' ? 'is-active' : ''} aria-pressed={profile.applicant.middleMode === 'none'} onClick={() => updateApplicant('middleMode', 'none')}>Нет в паспорте</button>
                <button type="button" className={profile.applicant.middleMode === 'passport' ? 'is-active' : ''} aria-pressed={profile.applicant.middleMode === 'passport'} onClick={() => updateApplicant('middleMode', 'passport')}>Указано в паспорте</button>
              </div>
              {profile.applicant.middleMode === 'passport' && (
                <input className="dv-vault__plain-input" value={profile.applicant.middleName} onChange={event => updateApplicant('middleName', transliterateToLatin(event.target.value))} placeholder="MIDDLE NAME" autoCapitalize="characters" />
              )}
              <small className="dv-vault__hint">Указывайте Middle Name только если он присутствует в латинском написании паспорта. Не переводите отчество самостоятельно и не придумывайте транслитерацию.</small>
            </div>
          </div>
          <div className="dv-vault__subsection">
            <div className="dv-vault__subheading">Срок действия загранпаспорта</div>
            <label className="dv-vault__field">
              <span>Действителен до</span>
              <div className="dv-vault__date-control">
                <input
                  className={profile.applicant.passportExpiry ? 'is-populated' : 'is-empty'}
                  type="date"
                  value={profile.applicant.passportExpiry}
                  disabled={profile.applicant.noPassport}
                  aria-label="Действителен до"
                  onChange={event => updateApplicant('passportExpiry', event.target.value)}
                />
                {!profile.applicant.passportExpiry && <span className="dv-vault__date-placeholder">ДД.ММ.ГГГГ</span>}
                <svg className="dv-vault__date-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                  <rect x="3.5" y="5" width="17" height="16" rx="3" stroke="currentColor" strokeWidth="1.7" />
                  <path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
              </div>
            </label>
            {expiryStatus && (
              <div className={'dv-vault__expiry is-' + expiryStatus.tone} role="status" aria-live="polite">
                <strong>{expiryStatus.title}</strong><p>{expiryStatus.detail}</p>
              </div>
            )}
            <label className="dv-vault__inline-check">
              <input type="checkbox" checked={profile.applicant.noPassport} onChange={event => updateApplicant('noPassport', event.target.checked)} />
              <span>Пока нет действующего паспорта</span>
            </label>
            <div className="dv-vault__rule-callout">
              <strong>Безопасность паспортных данных</strong>
              <p>Мы принципиально не запрашиваем номер и скан вашего паспорта — все данные сохраняются только на вашем устройстве.</p>
            </div>
          </div>
          <div className="dv-vault__subsection">
            <div className="dv-vault__subheading">Место рождения</div>
            <NameField label="Город рождения латиницей" value={profile.applicant.birthCity} placeholder="MOSCOW" onChange={value => updateApplicant('birthCity', value)} copyLabel="Город рождения" onCopied={notifyCopied} />
            <label className="dv-vault__inline-check">
              <input type="checkbox" checked={profile.applicant.cityUnknown} onChange={event => updateApplicant('cityUnknown', event.target.checked)} />
              <span>Город неизвестен / не указан в документах</span>
            </label>
            <small className="dv-vault__hint">Укажите только город, без области и страны. Если город не известен, используйте соответствующий вариант в официальной анкете.</small>
            <label className="dv-vault__field">
              <span>Страна рождения · современное название</span>
              <div className="dv-vault__field-with-action">
                <input value={profile.applicant.birthCountry} onChange={event => updateApplicant('birthCountry', event.target.value)} placeholder="Например, Kazakhstan" />
                <CopyButton value={profile.applicant.birthCountry} label="Страна рождения" onCopied={notifyCopied} />
              </div>
            </label>
            <small className="dv-vault__hint">Подставлено из «Допуска к лотерее», если страна там уже указана. Для места рождения в СССР используйте современное название страны, где сейчас находится город; страна рождения и страна, по которой определяется допуск, — не всегда одно и то же.</small>
          </div>
        </section>

        <section className="dv-vault__section">
          <div className="dv-vault__section-title">
            <h3>{isTelegramMiniApp && currentPlanId === 'agency_pack_25' ? 'Клиентские профили' : 'Данные семьи'}</h3>
            <p>{isTelegramMiniApp && currentPlanId === 'agency_pack_25'
              ? 'До ' + agencyProfileLimit + ' клиентских мест. Имена, документы и фотографии остаются на этом устройстве; сервер получает только ID занятого слота и роль для проверки лимита.'
              : 'Сведения будут доступны для сверки с семейными фотографиями и планом подготовки на этом устройстве.'}</p>
          </div>
          <div className="dv-vault__group">
            {isTelegramMiniApp && currentPlanId === 'agency_pack_25' ? (
              profile.family.map((person, index) => (
                <button type="button" className="dv-vault__family-row" key={person.id} onClick={() => openFamilyMember(person.role === 'spouse' ? 'spouse' : 'child', person)}>
                  <span className="dv-vault__avatar">{index + 1}</span>
                  <span className="dv-vault__family-copy">
                    <strong>Клиент {index + 2}</strong>
                    <small>{[person.firstName, person.lastName].filter(Boolean).join(' ') || 'Данные не заполнены'}</small>
                  </span>
                  <span className={person.firstName || person.lastName ? 'dv-vault__status is-done' : 'dv-vault__status'}>{person.firstName || person.lastName ? 'Заполнено' : 'Добавить ›'}</span>
                </button>
              ))
            ) : (
              <>
                <button type="button" className="dv-vault__family-row" onClick={() => spouse ? openFamilyMember('spouse', spouse) : openFamilyMember('spouse')}>
                  <span className="dv-vault__avatar">♡</span><span className="dv-vault__family-copy"><strong>Супруг / Супруга</strong><small>{spouse ? [spouse.firstName, spouse.lastName].filter(Boolean).join(' ') || 'Данные не заполнены' : 'Добавить данные'}</small></span><span className={spouseFilled ? 'dv-vault__status is-done' : 'dv-vault__status'}>{spouseFilled ? 'Заполнено' : 'Добавить ›'}</span>
                </button>
                {children.map((child, index) => (
                  <button type="button" className="dv-vault__family-row" key={child.id} onClick={() => openFamilyMember('child', child)}>
                    <span className="dv-vault__avatar">{index + 1}</span><span className="dv-vault__family-copy"><strong>Ребёнок {index + 1}</strong><small>{[child.firstName, child.lastName].filter(Boolean).join(' ') || 'Данные не заполнены'}</small></span><span className={child.firstName || child.lastName ? 'dv-vault__status is-done' : 'dv-vault__status'}>{child.firstName || child.lastName ? 'Заполнено' : 'Добавить ›'}</span>
                  </button>
                ))}
              </>
            )}
            <button type="button" className="dv-vault__add-family" onClick={addFamilyMember} disabled={profile.family.length >= maxAdditionalProfiles}>
              ＋ {isTelegramMiniApp && currentPlanId === 'agency_pack_25' ? 'Добавить клиента' : 'Добавить члена семьи'}
            </button>
          </div>
          <p className="dv-vault__hint dv-vault__family-footnote">
            {isTelegramMiniApp && currentPlanId === 'agency_pack_25'
              ? 'Для каждого клиента используется отдельное место. На сервер передаётся только технический ID слота и роль; имена, документы и изображения остаются на устройстве.'
              : 'При подготовке семейных фото добавляйте участников в том же порядке: заявитель, супруг(а), затем дети. Имена можно сверить и изменить в карточке фото.'}
          </p>
        </section>

        <section className="dv-vault__section">
          <div className="dv-vault__section-title"><h3>Сверка оригинала загранпаспорта</h3><p>4 проверки по оригиналу — отмечайте после личной сверки.</p></div>
          <div className="dv-vault__group dv-vault__checks">
            {ORIGINAL_CHECKS.map((item, index) => (
              <label className="dv-vault__check-row" key={item.title}>
                <input type="checkbox" checked={Boolean(profile.originalChecks[index])} onChange={event => updateOriginalCheck(index, event.target.checked)} />
                <span className="dv-vault__checkmark" aria-hidden="true">✓</span>
                <span><strong>{item.title}</strong><small>{item.detail}</small></span>
              </label>
            ))}
          </div>
        </section>

        <section className="dv-vault__section">
          <div className="dv-vault__section-title"><h3>Справочник</h3><p>Короткие памятки и официальные требования.</p></div>
          <div className="dv-vault__group">
            <button type="button" className="dv-vault__reference-row" onClick={() => setReferenceOpen(referenceOpen === 'names' ? '' : 'names')} aria-expanded={referenceOpen === 'names'}>
              <span>Правила транслитерации и смены фамилии</span><b>{referenceOpen === 'names' ? '⌄' : '›'}</b>
            </button>
            {referenceOpen === 'names' && <div className="dv-vault__reference-body">
              <p><strong>Сверяйте латиницу с паспортом.</strong> Подсказка DV Navigator преобразует кириллицу по общей таблице, но не заменяет написание в загранпаспорте и MRZ.</p>
              <p><strong>Разные фамилии после брака или развода:</strong> указывайте имя в соответствии с вопросом официальной анкеты; подготовьте свидетельство о браке, разводе или перемене имени и документы, подтверждающие прежние фамилии.</p>
              <p><strong>Старый и новый паспорт:</strong> не смешивайте варианты написания. Для текущей анкеты используйте данные действующего паспорта, а подтверждения прежних имён сохраните для консульского этапа.</p>
            </div>}
            <button type="button" className="dv-vault__reference-row" onClick={() => setReferenceOpen(referenceOpen === 'country' ? '' : 'country')} aria-expanded={referenceOpen === 'country'}>
              <span>Требования к документам по странам (Travel.State.Gov)</span><b>{referenceOpen === 'country' ? '⌄' : '›'}</b>
            </button>
            {referenceOpen === 'country' && <div className="dv-vault__reference-body">
              <p>Формы документов, доступность справок и дополнительные требования различаются по странам. Выбирайте страну выдачи документа и страну консульского оформления отдельно.</p>
              <a href={DOS_COUNTRY_DOCS_URL} target="_blank" rel="noreferrer noopener">Открыть официальный справочник по странам ↗</a>
            </div>}
            <button type="button" className="dv-vault__reference-row" onClick={() => setReferenceOpen(referenceOpen === 'passport-jpeg' ? '' : 'passport-jpeg')} aria-expanded={referenceOpen === 'passport-jpeg'}>
              <span>Как самому сделать JPEG-скан паспорта ≤ 5 МБ</span><b>{referenceOpen === 'passport-jpeg' ? '⌄' : '›'}</b>
            </button>
            {referenceOpen === 'passport-jpeg' && <div className="dv-vault__reference-body">
              <p><strong>Сначала сделайте чёткий снимок.</strong> Положите паспорт ровно при дневном свете, держите камеру параллельно странице. Отключите вспышку, уберите блики и тени; все края и строки должны быть в фокусе. Не ретушируйте и не меняйте содержание изображения.</p>
              <p><strong>iPhone — преобразование в JPEG.</strong> В приложении «Фото» нажмите «Поделиться» → «Сохранить в Файлы». Затем откройте «Файлы», удерживайте изображение → «Быстрые команды» (Quick Actions) → «Преобразовать изображение» (Convert Image) → JPEG. Выберите Large или Original и сохраните. Для новых снимков: Настройки → Камера → Форматы → Наиболее совместимый.</p>
              <p><strong>Android.</strong> Меню зависят от производителя и модели. На Samsung отключите «Высокоэффективные изображения» (High efficiency pictures) в настройках камеры для будущих снимков; на некоторых версиях Gallery есть опция «Конвертировать HEIF при отправке». На других телефонах проверьте встроенную Галерею: ⋮ → «Сохранить копию» или «Экспорт» → JPEG. Если такого пункта нет, отключите HEIF/HEIC в настройках камеры и сделайте снимок заново.</p>
              <p><strong>Проверьте результат.</strong> В сведениях о файле должны быть формат JPG/JPEG и размер не более 5 МБ; откройте файл и убедитесь, что текст читается. Простое переименование .heic в .jpg не преобразует изображение.</p>
            </div>}
          </div>
        </section>
        <p className="dv-vault__footnote">Сверяйте сведения с официальными инструкциями Госдепартамента. DV Navigator помогает организовать подготовку, но не подтверждает соответствие требованиям.</p>
      </>
    );
  }

  function renderAfterSelectionTab() {
    let index = 0;
    return (
      <>
        <section className="dv-vault__progress-card">
          <div><span className="dv-vault__eyebrow">DS-260 · ИНТЕРВЬЮ</span><h3>Готовность пакета документов</h3><p>Отмечено {completedDocuments} из 8 пунктов</p></div>
          <strong>{completedDocuments}<small> / 8</small></strong>
          <div className="dv-vault__progress-track"><span style={{ width: (completedDocuments / 8 * 100) + '%' }} /></div>
        </section>
        {SELECTION_GROUPS.map(group => {
          const groupStart = index;
          const items = group.items.map(item => {
            const currentIndex = index++;
            return { ...item, index: currentIndex };
          });
          return (
            <section className="dv-vault__section" key={group.title}>
              <div className="dv-vault__section-title"><h3>{group.title}</h3></div>
              <div className="dv-vault__group dv-vault__checks">
                {items.map(item => (
                  <label className="dv-vault__check-row" key={item.title}>
                    <input type="checkbox" checked={Boolean(profile.afterSelectionChecks[item.index])} onChange={event => {
                      const nextValue = event.target.checked;
                      if (isTelegramMiniApp && !hasWinnerPlusAccess) {
                        if (openWinnerPaywall({ onPaid: () => updateSelectionCheck(item.index, nextValue) })) return;
                      }
                      updateSelectionCheck(item.index, nextValue);
                    }} />
                    <span className="dv-vault__checkmark" aria-hidden="true">✓</span>
                    <span><strong>{item.title}</strong><small>{item.detail}</small></span>
                  </label>
                ))}
              </div>
            </section>
          );
        })}
        <div className="dv-vault__note-card">
          <strong>Финансовые документы</strong>
          <p>Единый обязательный финансовый пакет для всех DV-заявителей не установлен этим списком. Подготовьте подтверждения средств или спонсорства только если их запрашивает назначенное консульство или это следует из вашей конкретной ситуации.</p>
        </div>
        <div className="dv-vault__note-card">
          <strong>Перед собеседованием</strong>
          <p>Для каждого заявителя проверьте оригинал паспорта и срок действия — по инструкции Госдепартамента он должен быть действителен не менее 6 месяцев после предполагаемой даты въезда. Возьмите страницу подтверждения DS-260 (Confirmation Page) и информацию о назначенном интервью и оригиналы или заверенные копии требуемых гражданских документов.</p>
        </div>
        <div className="dv-vault__official-links">
          <a href={DOS_SUPPORTING_DOCS_URL} target="_blank" rel="noreferrer noopener">Подтверждающие документы для DV ↗</a>
          <a href={DOS_INTERVIEW_URL} target="_blank" rel="noreferrer noopener">Инструкции перед интервью ↗</a>
          <a href={DOS_COUNTRY_DOCS_URL} target="_blank" rel="noreferrer noopener">Справочник документов по странам ↗</a>
        </div>
        {isTelegramMiniApp && (
        <section className="dv-vault__section dv-vault__winner-locked" aria-label="Расширенное сопровождение после отбора">
          <div className="dv-vault__section-title">
            <h3>Расширенное сопровождение после отбора</h3>
            <p>DS-260, документы семьи и подготовка к визовому интервью</p>
          </div>
          <div className="dv-vault__note-card">
            <strong>{hasWinnerPlusAccess ? 'Winner Plus активен' : 'Инструменты Winner Plus'}</strong>
            <p>Персональный трекер DS-260 для семьи и конструктор документов к интервью доступны в отдельном маршруте после отбора.</p>
            <button type="button" onClick={() => {
              if (!hasWinnerPlusAccess && openWinnerPaywall({ onPaid: () => router.push('/winner?tab=ds260') })) return;
              router.push('/winner?tab=ds260');
            }}>
              {hasWinnerPlusAccess ? 'Открыть сопровождение' : 'Открыть Winner Plus'}
            </button>
          </div>
        </section>
        )}
        <p className="dv-vault__footnote">Не отправляйте оригиналы в KCC без прямого указания. Перечень зависит от страны выдачи и консульского поста; отметки — личный трекер, а не подтверждение готовности дела.</p>
      </>
    );
  }

  return (
    <div className="dv-vault">
      <div className="dv-vault__topbar">
        <Link href={fromPreparation ? '/preparation' : '/tools'} className="dv-vault__back"><span>‹</span>{fromPreparation ? 'Мой план' : 'Сервисы'}</Link>
        <button type="button" className="dv-vault__privacy-pill" onClick={() => setPrivacyOpen(true)}><i />Хранится только на устройстве</button>
      </div>
      <header className="dv-vault__header">
        <h2>Документы</h2>
        <p>Паспорт, написание ФИО и данные для анкеты</p>
      </header>
      <div className="dv-vault__tabs" role="tablist" aria-label="Этап подготовки документов">
        <button type="button" role="tab" aria-selected={activeTab === 'entry'} className={activeTab === 'entry' ? 'is-active' : ''} onClick={() => setActiveTab('entry')}>Для заявки</button>
        <button type="button" role="tab" aria-selected={activeTab === 'selected'} className={activeTab === 'selected' ? 'is-active' : ''} onClick={() => setActiveTab('selected')}>После отбора</button>
      </div>
      {activeTab === 'entry' ? renderEntryTab() : renderAfterSelectionTab()}
      {copied && <div className="dv-vault__toast" role="status">Скопировано: {copied}</div>}
      {privacyOpen && (
        <div className="dv-vault__scrim" role="presentation" onClick={() => setPrivacyOpen(false)}>
          <div className="dv-vault__modal" role="dialog" aria-modal="true" aria-labelledby="dv-vault-privacy-title" onClick={event => event.stopPropagation()}>
            <button type="button" className="dv-vault__modal-close" aria-label="Закрыть" onClick={() => setPrivacyOpen(false)}>×</button>
            <span className="dv-vault__modal-icon">⌑</span>
            <h3 id="dv-vault-privacy-title">Локальное хранение</h3>
            <p>Имя, дата рождения, страна рождения и отметки хранятся в локальном хранилище браузера на этом устройстве. DV Navigator не передаёт эти поля в Supabase.</p>
            <p>Это не зашифрованный менеджер паролей: человек с доступом к разблокированному устройству и браузеру может увидеть сохранённые записи. При очистке данных сайта или браузера они могут быть удалены.</p>
            <button type="button" className="dv-vault__modal-primary" onClick={() => setPrivacyOpen(false)}>Понятно</button>
          </div>
        </div>
      )}
      {familySheet && familyDraft && (
        <div className="dv-vault__scrim dv-vault__sheet-scrim" role="presentation" onClick={() => setFamilySheet(null)}>
          <div className="dv-vault__sheet" role="dialog" aria-modal="true" aria-labelledby="dv-vault-family-title" onClick={event => event.stopPropagation()}>
            <div className="dv-vault__sheet-grabber" />
            <div className="dv-vault__sheet-header"><div><h3 id="dv-vault-family-title">{familySheet.isNew ? 'Добавить члена семьи' : 'Данные члена семьи'}</h3><p>Данные сохраняются локально на этом устройстве.</p></div><button type="button" onClick={() => setFamilySheet(null)}>Готово</button></div>
            <form className="dv-vault__sheet-form" onSubmit={saveFamilyMember}>
              {familySheet.isNew && (
                <label className="dv-vault__field"><span>Кто это?</span><select value={familyDraft.role} onChange={event => setFamilyDraft(current => ({ ...current, role: event.target.value }))}><option value="spouse">Супруг / Супруга</option><option value="child">Ребёнок</option></select></label>
              )}
              <NameField label="Фамилия латиницей" value={familyDraft.lastName} placeholder="IVANOVA" onChange={value => setFamilyDraft(current => ({ ...current, lastName: value }))} copyLabel="Фамилия" onCopied={notifyCopied} />
              <NameField label="Имя латиницей" value={familyDraft.firstName} placeholder="ANNA" onChange={value => setFamilyDraft(current => ({ ...current, firstName: value }))} copyLabel="Имя" onCopied={notifyCopied} />
              <label className="dv-vault__field"><span>Отчество / Middle Name (если указано в латинице паспорта)</span><input value={familyDraft.middleName} onChange={event => setFamilyDraft(current => ({ ...current, middleName: transliterateToLatin(event.target.value) }))} placeholder="MIDDLE NAME" /></label>
              <label className="dv-vault__field"><span>Дата рождения</span><input type="date" value={familyDraft.birthDate} onChange={event => setFamilyDraft(current => ({ ...current, birthDate: event.target.value }))} /></label>
              <label className="dv-vault__field"><span>Город рождения латиницей</span><input value={familyDraft.birthCity} onChange={event => setFamilyDraft(current => ({ ...current, birthCity: transliterateToLatin(event.target.value) }))} placeholder="MOSCOW" /></label>
              <label className="dv-vault__field"><span>Страна рождения</span><input value={familyDraft.birthCountry} onChange={event => setFamilyDraft(current => ({ ...current, birthCountry: event.target.value }))} placeholder="Kazakhstan" /></label>
              <div className="dv-vault__sheet-actions">
                {familyDraft.id && <button type="button" className="dv-vault__delete" onClick={deleteFamilyMember}>Удалить</button>}
                <button type="submit" className="dv-vault__save">Сохранить данные</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
