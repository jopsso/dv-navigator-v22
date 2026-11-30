'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { useChecklistProgress } from '../hooks/use-checklist-progress';
import PersonalJourneyCard from '../components/PersonalJourneyCard';
import { buildPreparationJourney } from '../../lib/dv-journey.mjs';
import { Icon } from '../components/AppUi';

const tasks = [
  { id: 'eligibility', title: 'Проверить предварительное соответствие', detail: 'Страна допуска, образование и условия выбранного цикла DV', tag: 'Старт' },
  { id: 'passport', title: 'Сверить паспортные требования', detail: 'Проверить правила и исключения для нужного цикла DV', tag: 'Документы' },
  { id: 'documents', title: 'Собрать и сверить supporting documents', detail: 'Документы заявителя и семьи, условные справки, переводы и требования страны', tag: 'Документы' },
  { id: 'photo', title: 'Подготовить фотографию', detail: 'Формат, разрешение, фон и кадрирование', tag: 'Фото' },
  { id: 'family', title: 'Подготовить сведения о семье', detail: 'Супруг или супруга и дети, если применимо', tag: 'Данные' },
  { id: 'official', title: 'Сверить официальные инструкции', detail: 'Проверить актуальные условия перед отправкой заявки', tag: 'Финальный шаг' },
];

export default function PreparationPage() {
  const router = useRouter();
  const { session } = useGlobal();

  const preparationChecklist = useChecklistProgress();
  const checkedTasks = preparationChecklist.checkedIds;
  const setCheckedTasks = preparationChecklist.replace;
  const savingTaskIds = preparationChecklist.savingIds;

  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [journeyMessage, setJourneyMessage] = useState('');

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setCheckedTasks([]);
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
        .select('cycle,overall_status,result,created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1),
    ]).then(([checklistResult, historyResult]) => {
      if (!active) return;
      if (!checklistResult.error) {
        setCheckedTasks((checklistResult.data || []).map((item) => item.task_key));
      }
      if (!historyResult.error) setEligibilityHistory(historyResult.data || []);
    }).catch(() => {});

    return () => {
      active = false;
    };
  }, [session?.user?.id, setCheckedTasks]);

  const preparationJourney = useMemo(
    () => buildPreparationJourney(tasks, checkedTasks, eligibilityHistory[0], 'DV-2027'),
    [checkedTasks, eligibilityHistory],
  );

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  function openPersonalJourney() {
    triggerHaptic();
    router.push(`/${preparationJourney.targetSection}`);
  }

  async function toggleTask(taskId) {
    triggerHaptic();

    const userId = session?.user?.id;
    const persist = supabase && userId
      ? async (isChecked) => {
          const query = supabase.from('user_checklist_items');
          const result = isChecked
            ? await query.upsert({
                user_id: userId,
                cycle: 'current',
                task_key: taskId,
                is_done: true,
                updated_at: new Date().toISOString(),
              }, { onConflict: 'user_id,cycle,task_key' })
            : await query.delete()
                .eq('user_id', userId)
                .eq('cycle', 'current')
                .eq('task_key', taskId);
          if (result.error) throw result.error;
        }
      : undefined;

    try {
      const result = await preparationChecklist.toggle(taskId, persist);
      if (result.persisted) setJourneyMessage('Прогресс сохранён.');
      else setJourneyMessage('Отметка сохранена в этой сессии.');
    } catch (error) {
      setJourneyMessage(`Ошибка сохранения: ${error?.message || 'повторите попытку'}`);
    }
  }

  return (
    <div className="fullscreen-wizard">
      <div className="wizard-header-native">
        <h2>План действий</h2>
        <p>Подготовка к заявке на Diversity Visa</p>
      </div>
      <div className="wizard-step-container fade-slide-up">
        <div
          className="bento-item large bento-journey"
          style={{ marginBottom: '24px' }}
          role="button"
          tabIndex={0}
          onClick={openPersonalJourney}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openPersonalJourney();
            }
          }}
        >
          <div className="bento-journey-header">
            <span className="bento-tag">СЛЕДУЮЩИЙ ШАГ</span>
            <Icon name="arrow" size={16} />
          </div>
          <h3>Ваш маршрут</h3>
          <PersonalJourneyCard journey={preparationJourney} onOpen={openPersonalJourney} className="plan-journey-card" />
        </div>

        <h3 style={{ fontSize: '20px', margin: '0 0 16px 16px', color: 'var(--ink)' }}>Базовые шаги</h3>
        <div className="native-list-group native-checklist-group">
          {tasks.map((task) => (
            <label
              className="native-checkbox-label check-row native-check-row"
              key={task.id}
              style={{ margin: 0, border: 'none', borderBottom: '1px solid var(--line)', borderRadius: 0 }}
            >
              <input
                type="checkbox"
                checked={checkedTasks.includes(task.id)}
                onChange={() => toggleTask(task.id)}
                disabled={savingTaskIds.includes(task.id)}
              />
              <span className="native-checkmark" aria-hidden="true">
                {checkedTasks.includes(task.id) ? <Icon name="check" size={13} /> : null}
              </span>
              <span className="native-check-copy">
                <strong>{task.title}</strong>
                <small>{task.detail}</small>
              </span>
              <span className="native-task-tag">{task.tag}</span>
            </label>
          ))}
        </div>

        {journeyMessage && (
          <p style={{ padding: '0 20px', color: journeyMessage.startsWith('Ошибка') ? 'var(--danger)' : 'var(--success)', textAlign: 'center', fontWeight: 600 }}>
            {journeyMessage}
          </p>
        )}

        <div className="native-info-box native-sync-box" role="status" style={{ marginTop: '20px' }}>
          <Icon name={session ? 'cloud' : 'info'} size={18} />
          <p>{session
            ? 'Отметки автоматически сохраняются в облачном профиле после каждого изменения.'
            : 'Без входа отметки действуют только в этой сессии. Откройте Mini App через Telegram, чтобы синхронизировать прогресс с облачным профилем.'}</p>
        </div>

        <div className="native-list-group native-preparation-reminder" style={{ marginTop: '24px' }}>
          <div className="native-list-item" style={{ cursor: 'default' }}>
            <div className="list-icon" style={{ background: '#EBF0F5', color: '#0058DD' }}>
              <Icon name="calendar" size={18} />
            </div>
            <div className="list-body">
              <strong>Не отправляйте анкету наспех</strong>
              <span>Перед подачей проверьте spelling имён, состав семьи и фото.</span>
            </div>
          </div>
        </div>

        <div
          className="bento-item large"
          style={{ marginTop: '24px', background: 'linear-gradient(135deg, var(--accent), var(--brand-blue))', color: '#fff', border: 'none' }}
          role="button"
          tabIndex={0}
          onClick={() => handleNav('winner')}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              handleNav('winner');
            }
          }}
        >
          <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
            <div className="bento-icon" style={{ background: 'rgba(255,255,255,0.2)', color: '#fff', margin: 0 }}>
              <Icon name="award" size={24} />
            </div>
            <div>
              <strong style={{ color: '#fff', fontSize: '16px', display: 'block', margin: '0 0 4px' }}>
                Уже получили уведомление об отборе?
              </strong>
              <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: '13px', margin: 0 }}>
                Откройте маршрут для DS-260 и интервью.
              </p>
            </div>
          </div>
        </div>
      </div>
      <div className="bottom-action-bar">
        <button type="button" className="btn-secondary" onClick={() => handleNav('')}>На главную</button>
      </div>
    </div>
  );
}
