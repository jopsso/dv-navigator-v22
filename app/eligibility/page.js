'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { COUNTRIES } from '../../lib/countries.mjs';
import {
  evaluateDvEligibility,
  hasCompleteChargeabilityAnswers,
  hasCompleteQualificationAnswers,
  isBirthCountryEligible,
} from '../../lib/eligibility.mjs';
import { Icon } from '../components/AppUi';
import './eligibility.css';

const EMPTY_ELIGIBILITY_FORM = {
  cycle: 'DV-2027',
  birthCountry: '',
  marriedAtEntry: '',
  spouseCountry: '',
  spouseWillEnterTogether: '',
  motherCountry: '',
  fatherCountry: '',
  parentBornOrResidentInBirthCountry: '',
  education: '',
  workTwoYearsLastFive: '',
  workQualificationConfirmed: '',
  occupation: '',
};

const OFFICIAL_DV_INSTRUCTIONS = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html';
const OFFICIAL_DV_QUALIFICATIONS = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-confirm-your-qualifications.html';
const ONET_SEARCH = 'https://www.onetonline.org/find/';

const YES_NO = [
  { value: 'yes', label: 'Да' },
  { value: 'no', label: 'Нет' },
];

const YES_NO_UNKNOWN = [
  ...YES_NO,
  { value: 'unknown', label: 'Не знаю' },
];

function SegmentedChoice({ value, onChange, options, label }) {
  return (
    <div className="eligibility-segmented" role="group" aria-label={label}>
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          className={value === option.value ? 'is-selected' : ''}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function statusLabel(status) {
  if (status === 'pass') return 'Допущен';
  if (status === 'fail') return 'Не подтверждено';
  return 'Нужна проверка';
}

function statusClass(status) {
  if (status === 'pass') return 'is-pass';
  if (status === 'fail') return 'is-fail';
  return 'is-review';
}

function resultTitle(status) {
  if (status === 'pass') return 'Предварительно: вы подходите';
  if (status === 'fail') return 'Одно из условий не выполнено';
  return 'Нужно уточнить детали';
}

function formatDate(value) {
  if (!value) return 'Дата не указана';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Дата не указана' : date.toLocaleDateString('ru-RU');
}

export default function EligibilityPage() {
  const router = useRouter();
  const { session, selectedCycle, setSelectedCycle, isTelegramMiniApp, currentPlanId, openMainPaywall } = useGlobal();

  const [eligibilityForm, setEligibilityForm] = useState({ ...EMPTY_ELIGIBILITY_FORM, cycle: selectedCycle || EMPTY_ELIGIBILITY_FORM.cycle });
  const [eligibilityStep, setEligibilityStep] = useState(0);
  const [eligibilityResult, setEligibilityResult] = useState(null);
  const [eligibilityError, setEligibilityError] = useState('');
  const [eligibilitySaving, setEligibilitySaving] = useState(false);
  const [saveEligibilityToProfile, setSaveEligibilityToProfile] = useState(true);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [eligibilityHistoryMessage, setEligibilityHistoryMessage] = useState('');
  const [cycleConfig, setCycleConfig] = useState(null);
  const [cycleConfigCycle, setCycleConfigCycle] = useState('');
  const [cycleConfigError, setCycleConfigError] = useState('');
  const [cycleConfigLoading, setCycleConfigLoading] = useState(true);

  useEffect(() => {
    const nextCycle = ['DV-2026', 'DV-2027', 'DV-2028'].includes(selectedCycle) ? selectedCycle : 'DV-2027';
    setEligibilityForm(current => current.cycle === nextCycle ? current : { ...current, cycle: nextCycle });
    setEligibilityStep(0);
    setEligibilityResult(null);
    setEligibilityError('');
  }, [selectedCycle]);

  useEffect(() => {
    let active = true;
    const cycle = eligibilityForm.cycle;
    setCycleConfig(null);
    setCycleConfigCycle('');
    setCycleConfigError('');
    setCycleConfigLoading(true);

    if (!supabase) {
      setCycleConfigCycle(cycle);
      setCycleConfigLoading(false);
      return () => { active = false; };
    }

    supabase.from('dv_cycle_country_lists')
      .select('cycle,is_verified,excluded_country_codes,source_url,last_verified_at,notes')
      .eq('cycle', cycle)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        setCycleConfig(data || null);
        setCycleConfigCycle(cycle);
        setCycleConfigError(error?.message || '');
        setCycleConfigLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setCycleConfig(null);
        setCycleConfigCycle(cycle);
        setCycleConfigError('Не удалось загрузить перечень стран.');
        setCycleConfigLoading(false);
      });

    return () => { active = false; };
  }, [eligibilityForm.cycle]);

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setEligibilityHistory([]);
      setEligibilityHistoryMessage('');
      return undefined;
    }
    let active = true;
    supabase.from('user_eligibility_checks')
      .select('id,cycle,answers,overall_status,result,created_at')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(5)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setEligibilityHistoryMessage('История проверок пока недоступна.');
          return;
        }
        setEligibilityHistoryMessage('');
        setEligibilityHistory(data || []);
        const previousBirthCountry = data?.[0]?.answers?.birthCountry;
        if (previousBirthCountry && typeof window !== 'undefined') {
          const country = COUNTRIES.find(item => item.code === previousBirthCountry);
          try {
            window.localStorage.setItem('dv-document-vault-eligibility-country-v1', JSON.stringify({
              code: previousBirthCountry,
              label: country?.label || previousBirthCountry,
              updatedAt: new Date().toISOString(),
            }));
          } catch {}
        }
      })
      .catch(() => {
        if (active) setEligibilityHistoryMessage('История проверок пока недоступна.');
      });
    return () => { active = false; };
  }, [session?.user?.id]);

  const skipChargeabilityStep = cycleConfigCycle === eligibilityForm.cycle
    && isBirthCountryEligible(eligibilityForm.birthCountry, cycleConfig);
  const showUnverifiedChargeabilityHint = cycleConfigCycle !== eligibilityForm.cycle || !cycleConfig?.is_verified;
  const totalSteps = skipChargeabilityStep ? 2 : 3;
  const visibleStep = eligibilityStep === 0
    ? 1
    : eligibilityStep === 2 && skipChargeabilityStep
      ? 2
      : eligibilityStep + 1;
  const progress = Math.round((visibleStep / totalSteps) * 100);

  function updateEligibilityField(field, value) {
    if (field === 'cycle') setSelectedCycle(value);
    setEligibilityForm(current => ({ ...current, [field]: value }));
    if (field === 'birthCountry' && typeof window !== 'undefined') {
      const country = COUNTRIES.find(item => item.code === value);
      try {
        window.localStorage.setItem('dv-document-vault-eligibility-country-v1', JSON.stringify({
          code: value,
          label: country?.label || value,
          updatedAt: new Date().toISOString(),
        }));
      } catch {}
    }
    setEligibilityResult(null);
    setEligibilityError('');
  }

  function handleNav(id) {
    triggerHaptic();
    router.push('/' + id);
  }

  function goBack() {
    setEligibilityError('');
    setEligibilityStep(current => {
      if (current === 2 && skipChargeabilityStep) return 0;
      return Math.max(0, current - 1);
    });
  }

  function continueEligibility() {
    triggerHaptic();
    if (eligibilityStep === 0) {
      if (!eligibilityForm.birthCountry) {
        setEligibilityError('Выберите страну рождения.');
        return;
      }
      if (cycleConfigLoading || cycleConfigCycle !== eligibilityForm.cycle) {
        setEligibilityError('Проверяем перечень стран для выбранного цикла. Попробуйте ещё раз через несколько секунд.');
        return;
      }
      setEligibilityError('');
      setEligibilityStep(skipChargeabilityStep ? 2 : 1);
      return;
    }
    if (eligibilityStep === 1 && !hasCompleteChargeabilityAnswers(eligibilityForm)) {
      setEligibilityError('Ответьте на обязательные вопросы и укажите страны родителей, если выбрали этот путь.');
      return;
    }
    setEligibilityError('');
    setEligibilityStep(2);
  }

  async function runEligibilityCheck() {
    triggerHaptic();
    if (!eligibilityForm.birthCountry) {
      setEligibilityError('Выберите страну рождения.');
      setEligibilityStep(0);
      return;
    }
    if (!hasCompleteQualificationAnswers(eligibilityForm)) {
      setEligibilityError(!eligibilityForm.education
        ? 'Укажите образование.'
        : 'Ответьте на вопросы о трудовом опыте и квалификации профессии.');
      setEligibilityStep(2);
      return;
    }

    setEligibilitySaving(true);
    setEligibilityError('');
    try {
      let activeCycleConfig = cycleConfig;
      let configError = cycleConfigError;
      if (supabase) {
        const { data, error } = await supabase.from('dv_cycle_country_lists')
          .select('cycle,is_verified,excluded_country_codes,source_url,last_verified_at,notes')
          .eq('cycle', eligibilityForm.cycle)
          .maybeSingle();
        activeCycleConfig = data || null;
        configError = error?.message || '';
        setCycleConfig(activeCycleConfig);
        setCycleConfigCycle(eligibilityForm.cycle);
        setCycleConfigError(configError);
        setCycleConfigLoading(false);
      } else {
        activeCycleConfig = null;
        configError = 'Supabase не подключён.';
      }

      const assessment = evaluateDvEligibility(eligibilityForm, activeCycleConfig, configError);
      const result = {
        ...assessment,
        cycleListLastVerifiedAt: activeCycleConfig?.last_verified_at || null,
        cycleListSource: activeCycleConfig?.source_url || OFFICIAL_DV_INSTRUCTIONS,
        checkedAt: new Date().toISOString(),
      };
      setEligibilityResult(result);

      if (saveEligibilityToProfile && session?.user?.id && supabase) {
        const { error } = await supabase.from('user_eligibility_checks').insert({
          user_id: session.user.id,
          cycle: eligibilityForm.cycle,
          answers: eligibilityForm,
          overall_status: assessment.overallStatus,
          country_status: assessment.country.status,
          qualification_status: assessment.qualification.status,
          result,
        });
        if (error) {
          setEligibilityError('Не удалось сохранить результат. Попробуйте ещё раз.');
        } else {
          const { data } = await supabase.from('user_eligibility_checks')
            .select('id,cycle,answers,overall_status,result,created_at')
            .eq('user_id', session.user.id)
            .order('created_at', { ascending: false })
            .limit(5);
          setEligibilityHistory(data || []);
        }
      } else if (saveEligibilityToProfile && !session?.user?.id) {
        setEligibilityError('Войдите через Telegram, чтобы сохранить результат.');
      }
    } catch {
      setEligibilityError('Не удалось выполнить проверку. Попробуйте ещё раз.');
    } finally {
      setEligibilitySaving(false);
    }
  }

  function resetEligibilityCheck() {
    triggerHaptic();
    setEligibilityForm({ ...EMPTY_ELIGIBILITY_FORM });
    setEligibilityStep(0);
    setEligibilityResult(null);
    setEligibilityError('');
    setSaveEligibilityToProfile(true);
  }

  function openHistoryItem(item) {
    if (!item?.result) return;
    if (item.answers) setEligibilityForm({ ...EMPTY_ELIGIBILITY_FORM, ...item.answers, cycle: item.cycle || item.answers.cycle || EMPTY_ELIGIBILITY_FORM.cycle });
    setEligibilityResult(item.result);
    setEligibilityError('');
  }

  const resultStatus = eligibilityResult?.overallStatus || 'review';
  const countryStatus = eligibilityResult?.country?.status || 'review';
  const qualificationStatus = eligibilityResult?.qualification?.status || 'review';

  return (
    <div className="fullscreen-wizard service-workspace service-workspace--eligibility">
      <div className="eligibility-page-back">
        <button type="button" onClick={() => handleNav('tools')}>
          <span aria-hidden="true">‹</span> Сервисы
        </button>
      </div>

      <div className="wizard-header-native service-page-heading eligibility-page-heading">
        <h2>Допуск к лотерее</h2>
        <p>
          {eligibilityResult
            ? 'Предварительная оценка по выбранному циклу DV'
            : 'Шаг ' + visibleStep + ' из ' + totalSteps + ' · страна рождения и квалификация'}
        </p>
      </div>

      {!eligibilityResult && (
        <div className="native-progress-bar service-progress eligibility-progress" aria-label={'Прогресс: ' + progress + '%'}>
          <span style={{ width: progress + '%' }} />
        </div>
      )}

      <div key={eligibilityResult ? 'result' : 'step-' + eligibilityStep} className="wizard-step-container fade-slide-up service-step-panel eligibility-step-panel">
        {!eligibilityResult && eligibilityStep === 0 && (
          <>
            <div className="native-info-box">
              <Icon name="info" size={22} />
              <p>Для DV важна страна рождения, а не гражданство или место проживания.</p>
            </div>

            <label className="native-field">
              <span>Программный цикл DV</span>
              <div className="eligibility-select-wrap">
                <select className="native-select" value={eligibilityForm.cycle} onChange={event => updateEligibilityField('cycle', event.target.value)}>
                  <option value="DV-2026">DV-2026</option>
                  <option value="DV-2027">DV-2027</option>
                  <option value="DV-2028">DV-2028</option>
                </select>
              </div>
            </label>

            <label className="native-field">
              <span>В какой стране вы родились?</span>
              <div className="eligibility-select-wrap">
                <select className="native-select" value={eligibilityForm.birthCountry} onChange={event => updateEligibilityField('birthCountry', event.target.value)}>
                  <option value="">Выберите страну рождения</option>
                  {COUNTRIES.map(item => (
                    <option key={item.code} value={item.code}>
                      {item.label}{item.territory ? ' · нужна сверка' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </label>

            {cycleConfigError && (
              <div className="eligibility-branch-note is-review" role="status">
                Не удалось автоматически загрузить перечень исключений. После продолжения результат по стране может потребовать ручной проверки.
              </div>
            )}

            <div className="native-list-group eligibility-official-links">
              <a className="native-list-item" href={OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer">
                <div className="list-icon"><Icon name="book" size={18} /></div>
                <div className="list-body">
                  <strong>Официальные инструкции</strong>
                  <span>Список стран и правила программы</span>
                </div>
                <span className="eligibility-chevron" aria-hidden="true">›</span>
              </a>
              <a className="native-list-item" href={OFFICIAL_DV_QUALIFICATIONS} target="_blank" rel="noreferrer">
                <div className="list-icon"><Icon name="book" size={18} /></div>
                <div className="list-body">
                  <strong>Квалификационные требования</strong>
                  <span>Образование и опыт работы</span>
                </div>
                <span className="eligibility-chevron" aria-hidden="true">›</span>
              </a>
            </div>
          </>
        )}

        {!eligibilityResult && eligibilityStep === 1 && (
          <>
            <div className="native-info-box">
              <Icon name="info" size={22} />
              <p>
                {showUnverifiedChargeabilityHint
                  ? eligibilityForm.cycle === 'DV-2027'
                    ? 'Официальный список стран для DV-2027 ещё не опубликован, поэтому оценка по стране пока предварительная. При необходимости можно проверить альтернативный путь через супруга или родителей.'
                    : 'Для выбранного цикла в приложении пока нет подтверждённого списка стран. Оценка по стране предварительная; при необходимости можно проверить альтернативный путь через супруга или родителей.'
                  : 'Этот шаг нужен, если страна рождения указана в списке исключений. В отдельных случаях можно использовать страну рождения супруга или родителя.'}
              </p>
            </div>

            <div className="native-sub-fields">
              <h3>Через супруга / супругу</h3>
              <div className="native-field">
                <span>Состоите ли вы в законном браке?</span>
                <SegmentedChoice
                  label="Состоите ли вы в законном браке?"
                  value={eligibilityForm.marriedAtEntry}
                  onChange={value => updateEligibilityField('marriedAtEntry', value)}
                  options={YES_NO}
                />
              </div>

              {isTelegramMiniApp && eligibilityForm.marriedAtEntry === 'yes' && (
                <>
                  <label className="native-field">
                    <span>Страна рождения супруга / супруги</span>
                    <div className="eligibility-select-wrap">
                      <select className="native-select" value={eligibilityForm.spouseCountry} onChange={event => updateEligibilityField('spouseCountry', event.target.value)}>
                        <option value="">Выберите страну</option>
                        {COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
                      </select>
                    </div>
                  </label>
                  <div className="native-field">
                    <span>Будет ли супруг(а) указан(а) в той же заявке и въедете ли вы вместе, если оба получите визы?</span>
                    <SegmentedChoice
                      label="Будете ли вы указаны в одной заявке и въедете ли вместе?"
                      value={eligibilityForm.spouseWillEnterTogether}
                      onChange={value => updateEligibilityField('spouseWillEnterTogether', value)}
                      options={YES_NO_UNKNOWN}
                    />
                    <small>Для этого пути оба супруга должны быть указаны в одной заявке и въехать в США вместе.</small>
                  </div>
                  <div className="eligibility-spouse-tip">
                    <p>Если каждый супруг самостоятельно соответствует требованиям DV, муж и жена могут подать отдельные заявки, указав друг друга и всех соответствующих детей. Это создаёт для семьи две отдельные возможности отбора.</p>
                    <button type="button" onClick={() => handleNav('photo')}>Подготовить семейные фото <span aria-hidden="true">›</span></button>
                  </div>
                </>
              )}
            </div>

            <div className="native-sub-fields">
              <h3>Через родителей</h3>
              <div className="native-field">
                <span>Был ли хотя бы один из родителей рождён или постоянно проживал в стране вашего рождения на момент вашего рождения?</span>
                <SegmentedChoice
                  label="Был ли родитель рождён или проживал в стране вашего рождения?"
                  value={eligibilityForm.parentBornOrResidentInBirthCountry}
                  onChange={value => updateEligibilityField('parentBornOrResidentInBirthCountry', value)}
                  options={[
                    { value: 'yes', label: 'Да' },
                    { value: 'no', label: 'Нет' },
                    { value: 'unknown', label: 'Не знаю' },
                  ]}
                />
              </div>

              {eligibilityForm.parentBornOrResidentInBirthCountry === 'no' && (
                <>
                  <label className="native-field">
                    <span>Страна рождения матери</span>
                    <div className="eligibility-select-wrap">
                      <select className="native-select" value={eligibilityForm.motherCountry} onChange={event => updateEligibilityField('motherCountry', event.target.value)}>
                        <option value="">Выберите страну</option>
                        {COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
                      </select>
                    </div>
                  </label>
                  <label className="native-field">
                    <span>Страна рождения отца</span>
                    <div className="eligibility-select-wrap">
                      <select className="native-select" value={eligibilityForm.fatherCountry} onChange={event => updateEligibilityField('fatherCountry', event.target.value)}>
                        <option value="">Выберите страну</option>
                        {COUNTRIES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
                      </select>
                    </div>
                  </label>
                </>
              )}
            </div>
          </>
        )}

        {!eligibilityResult && eligibilityStep === 2 && (
          <>
            {skipChargeabilityStep && (
              <div className="eligibility-branch-note is-pass">
                Страна вашего рождения входит в подтверждённый список допуска. Проверка через супруга или родителей не требуется.
              </div>
            )}

            <div className="native-info-box">
              <Icon name="info" size={22} />
              <p>Квалификационное требование проверяется для основного заявителя. Супругу и детям не нужно отдельно выполнять это условие.</p>
            </div>

            <div className="native-field">
              <span>Завершили ли вы формальный курс школьного образования продолжительностью 12 лет?</span>
              <SegmentedChoice
                label="Завершили ли вы формальный курс школьного образования продолжительностью 12 лет?"
                value={eligibilityForm.education}
                onChange={value => updateEligibilityField('education', value)}
                options={[
                  { value: 'completed', label: 'Да' },
                  { value: 'not_completed', label: 'Нет' },
                  { value: 'unsure', label: 'Не знаю' },
                ]}
              />
              <small>Речь о формальном начальном и среднем образовании или его признанном эквиваленте. GED и только заочное обучение сами по себе не заменяют это требование.</small>
            </div>

            {eligibilityForm.education === 'not_completed' && (
              <div className="native-sub-fields eligibility-work-alternative">
                <h3>Альтернатива: трудовой опыт</h3>
                <div className="native-field">
                  <span>Есть ли у вас не менее 2 лет опыта по этой профессии за последние 5 лет?</span>
                  <SegmentedChoice
                    label="Есть ли у вас не менее 2 лет опыта по этой профессии за последние 5 лет?"
                    value={eligibilityForm.workTwoYearsLastFive}
                    onChange={value => updateEligibilityField('workTwoYearsLastFive', value)}
                    options={YES_NO}
                  />
                </div>
                <label className="native-field">
                  <span>Название вашей профессии</span>
                  <input className="native-input" value={eligibilityForm.occupation} onChange={event => updateEligibilityField('occupation', event.target.value)} placeholder="Например: инженер-механик" />
                </label>
                <a className="native-list-item eligibility-onet-link" href={ONET_SEARCH} target="_blank" rel="noreferrer">
                  <div className="list-icon"><Icon name="search" size={18} /></div>
                  <div className="list-body">
                    <strong>Проверить профессию в O*NET</strong>
                    <span>Найдите профессию и сверьте её категорию</span>
                  </div>
                  <span className="eligibility-chevron" aria-hidden="true">›</span>
                </a>
                <div className="native-field">
                  <span>Подтверждён ли уровень профессии в O*NET (Job Zone 4–5 / SVP ≥ 7.0)?</span>
                  <SegmentedChoice
                    label="Подтверждён ли уровень профессии в O*NET (Job Zone 4–5 / SVP 7.0 или выше)?"
                    value={eligibilityForm.workQualificationConfirmed}
                    onChange={value => updateEligibilityField('workQualificationConfirmed', value)}
                    options={YES_NO_UNKNOWN}
                  />
                </div>
              </div>
            )}

            {eligibilityForm.education === 'unsure' && (
              <div className="eligibility-branch-note is-review">
                Сначала нужно уточнить, соответствует ли ваше образование формальному 12-летнему курсу. Не выбирайте трудовой путь, пока этот вопрос не прояснён.
              </div>
            )}

            <label className="native-checkbox-label eligibility-save-option">
              <input type="checkbox" checked={saveEligibilityToProfile} onChange={event => setSaveEligibilityToProfile(event.target.checked)} />
              <span>
                <b>Сохранить результат</b>
                <small>Он появится в истории проверок вашего Telegram-профиля.</small>
              </span>
            </label>
          </>
        )}

        {eligibilityResult && (
          <>
            <div className={'result-banner ' + (resultStatus === 'pass' ? 'success' : resultStatus === 'fail' ? 'error' : 'warning') + ' eligibility-result-banner'}>
              <div className="result-icon">
                <Icon name={resultStatus === 'pass' ? 'check' : resultStatus === 'fail' ? 'info' : 'shield'} size={20} />
              </div>
              <div className="result-content">
                <h3>{resultTitle(resultStatus)}</h3>
                <p>{eligibilityResult.summary}</p>
              </div>
            </div>

            {eligibilityForm.marriedAtEntry === 'yes' && (
              <section className="eligibility-spouse-entry-card">
                <div className="eligibility-spouse-entry-heading">
                  <span className="eligibility-spouse-entry-icon"><Icon name="users" size={19} /></span>
                  <div>
                    <strong>Удвойте шанс на выигрыш в DV-2027</strong>
                    <p>Каждый из супругов может подать собственную анкету, если сам соответствует требованиям программы. В каждой анкете нужно указать второго супруга и всех требуемых детей.</p>
                  </div>
                </div>
                <small>Это две независимые заявки, а не гарантия выигрыша или выдачи визы. Сведения о семье должны быть полными и одинаково корректными в обеих анкетах.</small>
                <button type="button" onClick={() => {
                  if (isTelegramMiniApp && ['free', 'solo_season'].includes(currentPlanId)) {
                    openMainPaywall({ trigger: 'photo_export', onPaid: () => handleNav('photo') });
                    return;
                  }
                  handleNav('photo');
                }}>
                  Подготовить фото для двоих <span aria-hidden="true">›</span>
                </button>
              </section>
            )}

            <div className="native-list-group eligibility-criteria-list">
              <div className="native-list-item eligibility-criteria-row">
                <div className="list-body">
                  <div className="eligibility-criteria-heading">
                    <strong>Страна допуска</strong>
                    <span className={'eligibility-status-pill ' + statusClass(countryStatus)}>{statusLabel(countryStatus)}</span>
                  </div>
                  <span className="eligibility-criteria-description">{eligibilityResult.country.message}</span>
                  {eligibilityResult.country.route && <small>Путь: {eligibilityResult.country.route}</small>}
                </div>
              </div>
              <div className="native-list-item eligibility-criteria-row">
                <div className="list-body">
                  <div className="eligibility-criteria-heading">
                    <strong>Образование / опыт</strong>
                    <span className={'eligibility-status-pill ' + statusClass(qualificationStatus)}>{statusLabel(qualificationStatus)}</span>
                  </div>
                  <span className="eligibility-criteria-description">{eligibilityResult.qualification.message}</span>
                </div>
              </div>
            </div>

            {eligibilityHistoryMessage && <p className="native-inline-message" role="status">{eligibilityHistoryMessage}</p>}
            {eligibilityHistory.length > 0 && (
              <section className="eligibility-history-section">
                <h3>ПОСЛЕДНИЕ ПРОВЕРКИ</h3>
                <div className="native-list-group eligibility-history-list">
                  {eligibilityHistory.map(item => (
                    <button
                      className="eligibility-history-item"
                      key={item.id}
                      type="button"
                      onClick={() => openHistoryItem(item)}
                      disabled={!item.result}
                      aria-label={'Открыть проверку ' + item.cycle + ' от ' + formatDate(item.created_at)}
                    >
                      <span className="eligibility-history-main">
                        <strong>{item.cycle}</strong>
                        <small>{formatDate(item.created_at)}</small>
                      </span>
                      <span className="eligibility-history-trailing">
                        <span className={'eligibility-status-pill ' + statusClass(item.overall_status)}>{statusLabel(item.overall_status)}</span>
                        <span className="eligibility-chevron" aria-hidden="true">›</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div className="eligibility-result-footer">
              <a href={eligibilityResult.cycleListSource || OFFICIAL_DV_INSTRUCTIONS} target="_blank" rel="noreferrer">
                Официальные инструкции <span aria-hidden="true">›</span>
              </a>
              <p>Оценка носит информационный характер. Окончательное решение принимает Госдепартамент США.</p>
            </div>
          </>
        )}

        {eligibilityError && (
          <div className="native-info-box error native-inline-error" role="alert">
            <Icon name="info" size={18} />
            <p>{eligibilityError}</p>
          </div>
        )}
      </div>

      <div className="bottom-action-bar eligibility-bottom-action-bar">
        {!eligibilityResult ? (
          <>
            {eligibilityStep > 0 && (
              <button className="btn-secondary" type="button" onClick={goBack}>Назад</button>
            )}
            {eligibilityStep < 2 ? (
              <button
                className="btn-primary"
                type="button"
                onClick={continueEligibility}
                disabled={
                  (eligibilityStep === 0 && (!eligibilityForm.birthCountry || cycleConfigLoading || cycleConfigCycle !== eligibilityForm.cycle))
                  || (eligibilityStep === 1 && !hasCompleteChargeabilityAnswers(eligibilityForm))
                }
              >
                Продолжить
              </button>
            ) : (
              <button className="btn-primary" type="button" onClick={runEligibilityCheck} disabled={eligibilitySaving || !hasCompleteQualificationAnswers(eligibilityForm)}>
                {eligibilitySaving && <span className="native-spinner native-spinner-inline" aria-hidden="true" />}
                {eligibilitySaving ? 'Проверяем...' : 'Проверить'}
              </button>
            )}
          </>
        ) : (
          <>
            <button className="btn-secondary" type="button" onClick={() => { setEligibilityResult(null); setEligibilityStep(0); setEligibilityError(''); }}>
              Изменить ответы
            </button>
            <button className="btn-primary" type="button" onClick={resetEligibilityCheck}>Новая проверка</button>
          </>
        )}
      </div>
    </div>
  );
}
