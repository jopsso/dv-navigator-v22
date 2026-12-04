'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { useChecklistProgress } from '../hooks/use-checklist-progress';
import { getWinnerProgress } from '../../lib/winner-progress.mjs';
import { Icon } from '../components/AppUi';
import { COUNTRIES } from '../../lib/countries.mjs';

const DEFAULT_WINNER_PROFILE = {
  cycle: 'DV-2027',
  case_stage: 'selected',
  interview_country: '',
  interview_city: '',
  interview_date: '',
  applicants_count: 1,
};

function NativeSpinner({ text }) {
  return (
    <div className="loading-view fade-scale-in">
      <div className="native-spinner" />
      {text && <span>{text}</span>}
    </div>
  );
}

export default function WinnerPage() {
  const router = useRouter();
  const { session, hasWinnerPlusAccess, accessLoading, openWinnerPaywall, isTelegramMiniApp } = useGlobal();

  const winnerChecklistState = useChecklistProgress();
  const winnerChecklist = winnerChecklistState.checkedIds;
  const setWinnerChecklist = winnerChecklistState.replace;
  const winnerSavingTaskIds = winnerChecklistState.savingIds;

  const [winnerTab, setWinnerTab] = useState('overview');

  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get('tab');
    if (['ds260', 'documents', 'medical', 'interview', 'after'].includes(requestedTab)) {
      setWinnerTab(requestedTab);
    }
  }, []);
  const [winnerProfile, setWinnerProfile] = useState(DEFAULT_WINNER_PROFILE);
  const [winnerLoading, setWinnerLoading] = useState(false);
  const [winnerSaving, setWinnerSaving] = useState(false);
  const [winnerMessage, setWinnerMessage] = useState('');
  const [winnerContent, setWinnerContent] = useState(null);
  const [winnerContentLoading, setWinnerContentLoading] = useState(false);
  const [winnerContentError, setWinnerContentError] = useState('');
  const [winnerContentRetry, setWinnerContentRetry] = useState(0);

  const accessIsLoading = Boolean(session?.user?.id) && accessLoading;

  useEffect(() => {
    if (accessLoading) return undefined;
    if (!supabase || !session?.user?.id || !hasWinnerPlusAccess) {
      setWinnerProfile(DEFAULT_WINNER_PROFILE);
      setWinnerChecklist([]);
      setWinnerMessage('');
      setWinnerLoading(false);
      return undefined;
    }

    let active = true;
    const userId = session.user.id;
    setWinnerLoading(true);

    async function loadWinnerProfile() {
      try {
        const { data, error } = await supabase
          .from('dv_winner_profiles')
          .select('cycle,case_stage,interview_country,interview_city,interview_date,applicants_count')
          .eq('user_id', userId)
          .maybeSingle();

        if (!active) return;
        if (error) {
          setWinnerMessage('Не удалось загрузить облачный профиль.');
          return;
        }
        if (data) {
          setWinnerProfile({
            cycle: data.cycle || 'DV-2027',
            case_stage: data.case_stage || 'selected',
            interview_country: data.interview_country || '',
            interview_city: data.interview_city || '',
            interview_date: data.interview_date || '',
            applicants_count: data.applicants_count || 1,
          });
        } else {
          setWinnerProfile(DEFAULT_WINNER_PROFILE);
        }
      } catch (error) {
        if (active) setWinnerMessage(error?.message || 'Не удалось загрузить облачный профиль.');
      } finally {
        if (active) setWinnerLoading(false);
      }
    }

    loadWinnerProfile();
    return () => {
      active = false;
    };
  }, [session?.user?.id, hasWinnerPlusAccess, accessLoading, setWinnerChecklist]);

  useEffect(() => {
    if (accessLoading) return undefined;
    if (!supabase || !session?.user?.id || !hasWinnerPlusAccess) {
      setWinnerChecklist([]);
      return undefined;
    }

    let active = true;
    const userId = session.user.id;
    const cycle = winnerProfile.cycle;

    supabase.from('dv_winner_checklist_items')
      .select('task_key')
      .eq('user_id', userId)
      .eq('cycle', cycle)
      .then(({ data, error }) => {
        if (active && !error) {
          setWinnerChecklist((data || []).map((item) => item.task_key));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [session?.user?.id, winnerProfile.cycle, hasWinnerPlusAccess, accessLoading, setWinnerChecklist]);

  useEffect(() => {
    if (accessLoading) return undefined;
    if (!hasWinnerPlusAccess || !session?.access_token) {
      setWinnerContent(null);
      setWinnerContentError('');
      setWinnerContentLoading(false);
      return undefined;
    }

    let active = true;
    const controller = new AbortController();

    async function loadWinnerContent() {
      setWinnerContentLoading(true);
      setWinnerContentError('');
      try {
        const response = await fetch('/api/winner-center/content', {
          headers: { Authorization: 'Bearer ' + session.access_token },
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.ok || !payload?.groups || !payload?.sections || !payload?.stageOptions) {
          throw new Error(payload?.error || 'Не удалось загрузить маршрут после отбора.');
        }
        if (active) setWinnerContent(payload);
      } catch (error) {
        if (active && error?.name !== 'AbortError') {
          setWinnerContent(null);
          setWinnerContentError(error?.message || 'Ошибка загрузки защищённых материалов.');
        }
      } finally {
        if (active) setWinnerContentLoading(false);
      }
    }

    loadWinnerContent();
    return () => {
      active = false;
      controller.abort();
    };
  }, [session?.access_token, hasWinnerPlusAccess, accessLoading, winnerContentRetry]);

  const winnerSections = winnerContent?.sections || [];
  const winnerTaskGroups = winnerContent?.groups || {};
  const winnerStageOptions = winnerContent?.stageOptions || [];
  const winnerAllTasks = useMemo(
    () => Object.values(winnerTaskGroups).flatMap((group) => group.items || []),
    [winnerTaskGroups],
  );
  const winnerProgress = getWinnerProgress(winnerChecklist, winnerAllTasks);
  const winnerCurrentGroup = winnerTaskGroups[winnerTab]
    || winnerTaskGroups.overview
    || { eyebrow: '', title: '', description: '', notice: '', sources: [], items: [] };
  const interviewCountryValue = String(winnerProfile.interview_country || '');
  const hasListedInterviewCountry = COUNTRIES.some((country) => country.label === interviewCountryValue);

  async function saveWinnerProfile(event) {
    event.preventDefault();
    triggerHaptic();

    if (!hasWinnerPlusAccess) {
      setWinnerMessage('Нужен Winner Plus.');
      if (!openWinnerPaywall()) router.push('/premium');
      return;
    }
    if (!supabase || !session?.user?.id) return;
    if (!/^DV-\d{4}$/.test(winnerProfile.cycle.trim())) {
      setWinnerMessage('Укажите год в формате DV-2027.');
      return;
    }

    const applicantsCount = Number(winnerProfile.applicants_count);
    if (!Number.isInteger(applicantsCount) || applicantsCount < 1 || applicantsCount > 20) {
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
      applicants_count: applicantsCount,
      updated_at: new Date().toISOString(),
    };

    try {
      const { error } = await supabase.from('dv_winner_profiles').upsert(payload, { onConflict: 'user_id' });
      setWinnerMessage(error ? 'Ошибка: ' + error.message : 'Маршрут сохранён.');
    } catch (error) {
      setWinnerMessage('Ошибка: ' + (error?.message || 'не удалось сохранить маршрут.'));
    } finally {
      setWinnerSaving(false);
    }
  }

  async function toggleWinnerTask(taskKey) {
    triggerHaptic();
    if (!hasWinnerPlusAccess) {
      if (!openWinnerPaywall()) router.push('/premium');
      return;
    }
    if (!supabase || !session?.user?.id) return;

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
      setWinnerMessage('');
    } catch (error) {
      setWinnerMessage('Ошибка: ' + (error?.message || 'не удалось обновить чек-лист.'));
    }
  }

  const handleNav = (id) => {
    triggerHaptic();
    router.push(id ? '/' + id : '/');
  };

  const currentSectionIndex = Math.max(0, winnerSections.findIndex((item) => item.id === winnerTab));
  const nextSection = winnerSections[Math.min(currentSectionIndex + 1, Math.max(0, winnerSections.length - 1))];

  return (
    <div className="fullscreen-wizard winner-center-panel">
      <div className="wizard-header-native">
        <h2>Маршрут после отбора</h2>
        <p>Персональный маршрут после отбора</p>
      </div>

      <div className="wizard-step-container fade-slide-up">
        {accessIsLoading ? (
          <NativeSpinner text="Проверяем доступ…" />
        ) : !hasWinnerPlusAccess ? (
          <div className="native-list-group native-library-locked-panel" style={{ padding: '32px 20px', textAlign: 'center' }}>
            <div className="bento-icon" style={{ background: '#FFF2D9', color: '#FF9500', margin: '0 auto 16px', width: 56, height: 56 }}>
              <Icon name="award" size={28} />
            </div>
            <h3>Расширенный маршрут доступен по тарифу Winner Plus</h3>
            <p>Оформите Winner Plus, чтобы открыть персональный маршрут, облачный профиль и расширенные чек-листы.</p>
            <button type="button" className="btn-primary" onClick={() => {
              if (!openWinnerPaywall()) handleNav('premium');
            }}>{isTelegramMiniApp ? 'Открыть Winner Plus' : 'Посмотреть тарифы'}</button>
          </div>
        ) : winnerContentLoading || (!winnerContent && !winnerContentError) ? (
          <NativeSpinner text="Загружаем защищённые материалы…" />
        ) : winnerContentError ? (
          <div className="native-info-box error" role="alert">
            <Icon name="info" size={24} />
            <div>
              <strong>Ошибка загрузки</strong>
              <p>{winnerContentError}</p>
              <button type="button" className="btn-secondary" onClick={() => setWinnerContentRetry((value) => value + 1)}>Повторить</button>
            </div>
          </div>
        ) : (
          <>
            <div className="winner-overview-hero" style={{ marginBottom: '24px' }}>
              <div className="winner-overview-copy">
                <span className="section-label">ВАШ ПРОГРЕСС</span>
                <h2>{winnerProgress.completed} из {winnerProgress.total} шагов выполнено</h2>
                <div className="winner-progress-track"><span style={{ width: String(winnerProgress.percent) + '%' }} /></div>
              </div>
              <div className="winner-progress-ring"><strong>{winnerProgress.percent}%</strong></div>
            </div>

            <div className="winner-tabs native-segmented-control" role="tablist" aria-label="Разделы маршрута после отбора">
              {winnerSections.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  role="tab"
                  aria-selected={winnerTab === item.id}
                  className={winnerTab === item.id ? 'active' : ''}
                  onClick={() => {
                    triggerHaptic();
                    setWinnerTab(item.id);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {winnerTab === 'overview' ? (
              <>
                <h3 style={{ fontSize: '20px', margin: '24px 0 16px 16px', color: 'var(--ink)' }}>Настройте маршрут</h3>
                <div className="native-list-group" style={{ padding: '20px' }}>
                  <form className="winner-profile-form" onSubmit={saveWinnerProfile}>
                    <label className="native-field">
                      <span>Программный год</span>
                      <select className="native-select" value={winnerProfile.cycle} onChange={(event) => setWinnerProfile((current) => ({ ...current, cycle: event.target.value }))}>
                        {!['DV-2026', 'DV-2027', 'DV-2028'].includes(winnerProfile.cycle) && <option value={winnerProfile.cycle}>{winnerProfile.cycle}</option>}
                        <option value="DV-2026">DV-2026</option>
                        <option value="DV-2027">DV-2027</option>
                        <option value="DV-2028">DV-2028</option>
                      </select>
                    </label>
                    <label className="native-field">
                      <span>Текущий этап</span>
                      <select className="native-select" value={winnerProfile.case_stage} onChange={(event) => setWinnerProfile((current) => ({ ...current, case_stage: event.target.value }))}>
                        {winnerStageOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                    <label className="native-field">
                      <span>Страна интервью</span>
                      <select
                        className="native-select"
                        value={winnerProfile.interview_country}
                        onChange={(event) => setWinnerProfile((current) => ({ ...current, interview_country: event.target.value }))}
                      >
                        <option value="">Выберите страну</option>
                        {interviewCountryValue && !hasListedInterviewCountry && (
                          <option value={interviewCountryValue}>Сохранённое значение: {interviewCountryValue}</option>
                        )}
                        {COUNTRIES.map((country) => (
                          <option key={country.code} value={country.label}>
                            {country.label}{country.territory ? ' (территория)' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="native-field">
                      <span>Город интервью</span>
                      <input className="native-input" value={winnerProfile.interview_city} onChange={(event) => setWinnerProfile((current) => ({ ...current, interview_city: event.target.value }))} maxLength={100} placeholder="Warsaw" />
                    </label>
                    <label className="native-field">
                      <span>Дата интервью</span>
                      <input type="date" className="native-input" value={winnerProfile.interview_date || ''} onChange={(event) => setWinnerProfile((current) => ({ ...current, interview_date: event.target.value }))} />
                    </label>
                    <label className="native-field">
                      <span>Количество заявителей</span>
                      <select className="native-select" value={winnerProfile.applicants_count} onChange={(event) => setWinnerProfile((current) => ({ ...current, applicants_count: event.target.value }))}>
                        {Array.from({ length: 20 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
                      </select>
                    </label>
                    <button type="submit" className="btn-primary" disabled={winnerSaving || winnerLoading || !session}>
                      {winnerSaving ? <NativeSpinner text="Сохраняем…" /> : 'Сохранить маршрут'}
                    </button>
                  </form>
                  {winnerMessage && <p className="winner-message" role="status">{winnerMessage}</p>}
                </div>
              </>
            ) : (
              <>
                <div className="winner-section-heading winner-workspace-heading" style={{ margin: '24px 0 16px' }}>
                  <span className="section-label">{winnerCurrentGroup.eyebrow}</span>
                  <h2>{winnerCurrentGroup.title}</h2>
                  <p>{winnerCurrentGroup.description}</p>
                </div>
                {winnerCurrentGroup.notice && <div className="native-info-box warning"><Icon name="info" size={22} /><p>{winnerCurrentGroup.notice}</p></div>}
                <div className="native-list-group">
                  {(winnerCurrentGroup.items || []).map((task) => (
                    <label className="native-checkbox-label" key={task.id} style={{ margin: 0, border: 'none', borderBottom: '1px solid var(--line)', borderRadius: 0 }}>
                      <input
                        type="checkbox"
                        checked={winnerChecklist.includes(task.id)}
                        onChange={() => toggleWinnerTask(task.id)}
                        disabled={!session || winnerSavingTaskIds.includes(task.id)}
                      />
                      <span>
                        <b>{task.title}</b>
                        <small>{task.detail}</small>
                        {task.note && <small style={{ color: 'var(--warning)', marginTop: '4px' }}>{task.note}</small>}
                        {task.applicability && <span className="guide-meta-native" style={{ display: 'block', marginTop: '6px' }}>По ситуации</span>}
                      </span>
                    </label>
                  ))}
                </div>
                {winnerCurrentGroup.sources?.length > 0 && (
                  <div className="native-list-group" style={{ marginTop: '24px' }}>
                    {winnerCurrentGroup.sources.map((source) => (
                      <a className="native-list-item" key={source.url} href={source.url} target="_blank" rel="noreferrer">
                        <span className="list-icon"><Icon name="book" size={18} /></span>
                        <span className="list-body"><strong>{source.label}</strong><span>Официальный источник</span></span>
                        <Icon name="arrow" size={16} className="chevron" />
                      </a>
                    ))}
                  </div>
                )}
                {winnerMessage && <p className="winner-message" role="status">{winnerMessage}</p>}
              </>
            )}
          </>
        )}
      </div>

      <div className="bottom-action-bar">
        {winnerTab !== 'overview' && hasWinnerPlusAccess ? (
          <>
            <button type="button" className="btn-secondary" onClick={() => { triggerHaptic(); setWinnerTab('overview'); }}>К обзору</button>
            <button
              type="button"
              className="btn-primary"
              disabled={!nextSection || nextSection.id === winnerTab}
              onClick={() => {
                triggerHaptic();
                if (nextSection) setWinnerTab(nextSection.id);
              }}
            >
              Далее
            </button>
          </>
        ) : (
          <button type="button" className="btn-secondary" onClick={() => handleNav('')}>На главную</button>
        )}
      </div>
    </div>
  );
}
