'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { COUNTRIES } from '../../lib/countries.mjs';
import { evaluateDvEligibility } from '../../lib/eligibility.mjs';
import { Icon } from '../components/AppUi';

const EMPTY_ELIGIBILITY_FORM = {
  cycle: 'DV-2027', birthCountry: '', marriedAtEntry: 'no', spouseCountry: '', spouseWillEnterTogether: 'unknown',
  motherCountry: '', fatherCountry: '', parentBornOrResidentInBirthCountry: 'unknown', education: '',
  workTwoYearsLastFive: 'unknown', workJobZone45: 'unknown', workSvp7Plus: 'unknown', occupation: '',
};

const OFFICIAL_DV_INSTRUCTIONS = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html';
const OFFICIAL_DV_QUALIFICATIONS = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-confirm-your-qualifications.html';
const ONET_SEARCH = 'https://www.onetonline.org/find/';

export default function EligibilityPage() {
  const router = useRouter();
  const { session } = useGlobal();

  const [eligibilityForm, setEligibilityForm] = useState({ ...EMPTY_ELIGIBILITY_FORM });
  const [eligibilityStep, setEligibilityStep] = useState(0);
  const [eligibilityResult, setEligibilityResult] = useState(null);
  const [eligibilityError, setEligibilityError] = useState('');
  const [eligibilitySaving, setEligibilitySaving] = useState(false);
  const [saveEligibilityToProfile, setSaveEligibilityToProfile] = useState(false);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [eligibilityHistoryMessage, setEligibilityHistoryMessage] = useState('');

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setEligibilityHistory([]);
      setEligibilityHistoryMessage('');
      return undefined;
    }
    let active = true;
    const userId = session.user.id;
    supabase.from('user_eligibility_checks')
      .select('id,cycle,overall_status,result,created_at')
      .eq('user_id', userId)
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
      })
      .catch(() => {
        if (active) setEligibilityHistoryMessage('История проверок пока недоступна.');
      });
    return () => { active = false; };
  }, [session?.user?.id]);

function updateEligibilityField(field, value) { setEligibilityForm(current => ({ ...current, [field]: value })); setEligibilityResult(null); setEligibilityError(''); }

async function runEligibilityCheck() {
    triggerHaptic();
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

function resetEligibilityCheck() { triggerHaptic(); setEligibilityForm({ ...EMPTY_ELIGIBILITY_FORM }); setEligibilityStep(0); setEligibilityResult(null); setEligibilityError(''); }

  function handleNav(id) {
    triggerHaptic();
    router.push(`/${id}`);
  }

  return (
<div className="fullscreen-wizard service-workspace service-workspace--eligibility">
            <div className="wizard-header-native service-page-heading">
              <h2>{eligibilityResult ? 'Результат проверки' : 'Допуск к DV'}</h2>
              <p>{eligibilityResult ? 'Персональная оценка шансов на участие' : `Шаг ${eligibilityStep + 1} из 3 · оценка страны рождения и квалификации`}</p>
            </div>

            {!eligibilityResult && <div className="native-progress-bar service-progress"><span style={{ width: `${((eligibilityStep + 1) / 3) * 100}%` }} /></div>}

            <div key={eligibilityResult ? "result" : "step-" + eligibilityStep} className="wizard-step-container fade-slide-up service-step-panel">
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

                  {eligibilityForm.marriedAtEntry === 'yes' && (
                    <div className="eligibility-spouse-tip">
                      <p>Совет для супругов: если каждый супруг самостоятельно соответствует требованиям DV, муж и жена могут подать отдельные заявки, указав друг друга и всех соответствующих детей. Это создаёт для семьи две отдельные возможности отбора. Подготовить фотографии для всех членов семьи можно в пакете за 399 ⭐.</p>
                      <button type="button" onClick={() => handleNav('photo')}>Подготовить семейные фото <Icon name="arrow" size={14}/></button>
                    </div>
                  )}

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
          </div>
  );
}
