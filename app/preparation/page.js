'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { useChecklistProgress } from '../hooks/use-checklist-progress';
import PersonalJourneyCard from '../components/PersonalJourneyCard';
import { buildPreparationJourney } from '../../lib/dv-journey.mjs';
import { Icon } from '../components/AppUi';
import { readDocumentVaultProfile, subscribeDocumentVault } from '../../lib/document-vault.mjs';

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
  const [documentVaultProfile, setDocumentVaultProfile] = useState(null);

  useEffect(() => {
    const syncDocumentVault = profile => setDocumentVaultProfile(profile);
    syncDocumentVault(readDocumentVaultProfile());
    return subscribeDocumentVault(syncDocumentVault);
  }, []);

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
    if (preparationJourney.targetSection === 'documents') {
      router.push('/documents?from=preparation');
      return;
    }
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
    <div className="fullscreen-wizard native-preparation-page">
      <div className="wizard-header-native fade-slide-up">
        <h2>План подготовки</h2>
        <p>Базовые шаги для участия в лотерее</p>
      </div>

      <div className="wizard-step-container fade-slide-up">
        <PersonalJourneyCard
          journey={preparationJourney}
          onOpen={openPersonalJourney}
          showIcon={false}
          showDecorativeGlobe
          className="hero-card fade-slide-up"
        />

        <div className="native-list-group" style={{ marginTop: '18px', marginBottom: '20px' }}>
          <button
            type="button"
            className="native-list-item"
            onClick={() => router.push('/documents?from=preparation')}
            style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'left', cursor: 'pointer' }}
          >
            <span className="list-icon" style={{ background: '#E9F2FF', color: '#0A84FF' }}><Icon name="folder" size={18} /></span>
            <span className="list-body">
              <strong>Личные данные и документы</strong>
              <span>{documentVaultProfile
                ? ((documentVaultProfile.applicant.firstName || documentVaultProfile.applicant.lastName)
                  ? 'Заявитель: ' + [documentVaultProfile.applicant.firstName, documentVaultProfile.applicant.lastName].filter(Boolean).join(' ')
                  : 'Добавьте ФИО заявителя') + (documentVaultProfile.family.length
                    ? ' · членов семьи: ' + documentVaultProfile.family.length
                    : ' · семья не добавлена')
                : 'Локальные данные для анкеты, семьи и документов после отбора'}</span>
            </span>
            <Icon name="chevron-right" size={16} />
          </button>
        </div>

        <h3 className="native-preparation-checklist-heading">Базовые шаги</h3>
        <div className="native-list-group native-checklist-group native-preparation-checklist">
          {tasks.map((task) => {
            const isChecked = checkedTasks.includes(task.id);
            const isSaving = savingTaskIds.includes(task.id);

            return (
              <label
                key={task.id}
                className={
                  'native-checkbox-label check-row native-check-row'
                  + (isChecked ? ' checked' : '')
                  + (isSaving ? ' saving' : '')
                }
                aria-busy={isSaving ? 'true' : undefined}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleTask(task.id)}
                  disabled={isSaving}
                  aria-label={task.title}
                  aria-describedby={task.id + '-detail'}
                />
                <span className="native-checkmark" aria-hidden="true">
                  {isChecked ? <Icon name="check" size={16} /> : null}
                </span>
                <span className="native-check-copy">
                  <strong>{task.title}</strong>
                  <small id={task.id + '-detail'}>{task.detail}</small>
                  <span className="native-task-tag">{task.tag}</span>
                </span>
              </label>
            );
          })}
        </div>

        {journeyMessage && (
          <p
            className="native-preparation-feedback"
            role="status"
            data-state={journeyMessage.startsWith('Ошибка') ? 'error' : 'success'}
          >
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
          className="bento-item large native-preparation-winner-card"
          style={{ marginTop: '24px', background: 'linear-gradient(135deg, #0A84FF, #0058DD)', color: '#fff', border: 'none' }}
        >
          <div className="native-preparation-winner-layout">
            <div className="bento-icon">
              <Icon name="award" size={24} />
            </div>
            <div className="native-preparation-winner-copy">
              <strong>Уже получили уведомление об отборе?</strong>
              <p>Откройте отдельный маршрут для заполнения DS-260 и подготовки к интервью.</p>
              <button type="button" className="native-preparation-winner-link" onClick={() => handleNav('winner')}>
                Открыть Winner Center <Icon name="arrow" size={15} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
