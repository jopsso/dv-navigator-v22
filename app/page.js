'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from './GlobalProvider';
import { supabase } from '../lib/supabase';
import { buildPreparationJourney, buildWinnerJourney } from '../lib/dv-journey.mjs';
import { Icon } from './components/AppUi';
import PersonalJourneyCard from './components/PersonalJourneyCard';
import { ACTIVE_PROGRAM_CYCLE } from '../lib/dv-program-cycle.mjs';

const tasks = [
  { id: 'eligibility', title: 'Проверить право на участие', detail: 'Страна допуска, образование и условия цикла', tag: 'Старт' },
  { id: 'passport', title: 'Сверить паспортные требования', detail: 'Проверить правила и исключения для нужного цикла DV', tag: 'Документы' },
  { id: 'documents', title: 'Собрать и сверить supporting documents', detail: 'Документы заявителя и семьи, условные справки, переводы и требования страны', tag: 'Документы' },
  { id: 'photo', title: 'Подготовить фотографию', detail: 'Формат, разрешение, фон и кадрирование', tag: 'Фото' },
  { id: 'family', title: 'Подготовить сведения о семье', detail: 'Супруг или супруга и дети, если применимо', tag: 'Данные' },
  { id: 'official', title: 'Сверить официальные инструкции', detail: 'Проверить актуальные условия перед отправкой заявки', tag: 'Финальный шаг' },
];

export default function HomePage() {
  const router = useRouter();
  const { session, displayName, telegramUser, hasWinnerPlusAccess, hasPhotoPassAccess, hasPremiumAccess, isAdmin } = useGlobal();

  const [news, setNews] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [checkedTasks, setCheckedTasks] = useState([]);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [winnerProfile, setWinnerProfile] = useState({ cycle: 'DV-2027', case_stage: 'selected' });
  const [winnerChecklist, setWinnerChecklist] = useState([]);
  const [winnerContent, setWinnerContent] = useState(null);
  const [greetingTime, setGreetingTime] = useState('Доброе утро');

  const currentProgram = programs[0] || null;

  useEffect(() => {
    const updateGreeting = () => {
      const hour = new Date().getHours();
      setGreetingTime(hour >= 5 && hour < 12 ? 'Доброе утро'
        : hour >= 12 && hour < 17 ? 'Добрый день'
          : hour >= 17 && hour < 23 ? 'Добрый вечер' : 'Доброй ночи');
    };
    updateGreeting();
    const timer = window.setInterval(updateGreeting, 60000);
    window.addEventListener('focus', updateGreeting);
    document.addEventListener('visibilitychange', updateGreeting);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', updateGreeting);
      document.removeEventListener('visibilitychange', updateGreeting);
    };
  }, []);

  const userName = displayName?.trim()
    || session?.user?.user_metadata?.name
    || telegramUser?.first_name
    || '';
  const statusTone = currentProgram?.status === 'visa_issuance_paused'
    ? 'warning'
    : currentProgram?.status === 'registration_open'
      ? 'positive'
      : 'neutral';
  const accessLabel = isAdmin || hasPremiumAccess
    ? 'Полный доступ ★'
    : hasPhotoPassAccess
      ? 'Доступ · Фото'
      : 'Тариф · Базовый';

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  useEffect(() => {
    if (!supabase) return undefined;

    let active = true;

    async function loadPublicData() {
      const [newsResult, programResult] = await Promise.all([
        supabase
          .from('news_articles')
          .select('id,title,category,cycle')
          .eq('status', 'published')
          .order('published_at', { ascending: false })
          .limit(2),
        supabase
          .from('dv_programs')
          .select('id,cycle,status,status_label,official_url')
          .eq('is_published', true)
          .order('cycle', { ascending: false }),
      ]);

      if (!active) return;
      if (!newsResult.error) setNews(newsResult.data || []);
      if (!programResult.error) setPrograms(programResult.data || []);
    }

    loadPublicData().catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setCheckedTasks([]);
      setEligibilityHistory([]);
      return undefined;
    }

    let active = true;

    supabase
      .from('user_checklist_items')
      .select('task_key')
      .eq('user_id', session.user.id)
      .eq('cycle', 'current')
      .then(({ data }) => {
        if (active) setCheckedTasks((data || []).map((item) => item.task_key));
      })
      .catch(() => {});

    supabase
      .from('user_eligibility_checks')
      .select('cycle,overall_status,result,created_at')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (active) setEligibilityHistory(data || []);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!supabase || !session?.user?.id || !hasWinnerPlusAccess) return undefined;

    let active = true;

    supabase
      .from('dv_winner_profiles')
      .select('cycle,case_stage')
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (active && !error && data) setWinnerProfile(data);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [session?.user?.id, hasWinnerPlusAccess]);

  useEffect(() => {
    if (!supabase || !session?.user?.id || !hasWinnerPlusAccess) return undefined;

    let active = true;

    supabase
      .from('dv_winner_checklist_items')
      .select('task_key')
      .eq('user_id', session.user.id)
      .eq('cycle', winnerProfile.cycle)
      .then(({ data, error }) => {
        if (active && !error) setWinnerChecklist((data || []).map((item) => item.task_key));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [session?.user?.id, winnerProfile.cycle, hasWinnerPlusAccess]);

  useEffect(() => {
    if (!hasWinnerPlusAccess || !session?.access_token) return undefined;

    let active = true;

    fetch('/api/winner-center/content', {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: 'no-store',
    })
      .then((response) => response.json())
      .then((payload) => {
        if (active && payload?.ok) setWinnerContent(payload);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [session?.access_token, hasWinnerPlusAccess]);

  const winnerStageOptions = winnerContent?.stageOptions || [];
  const winnerTaskGroups = winnerContent?.groups || {};

  const preparationJourney = useMemo(
    () => buildPreparationJourney(tasks, checkedTasks, eligibilityHistory[0], ACTIVE_PROGRAM_CYCLE),
    [checkedTasks, eligibilityHistory],
  );

  const winnerJourney = useMemo(
    () => hasWinnerPlusAccess && winnerContent
      ? buildWinnerJourney({
          stage: winnerProfile.case_stage,
          stageOptions: winnerStageOptions,
          groups: winnerTaskGroups,
          completedTaskIds: winnerChecklist,
        })
      : null,
    [
      hasWinnerPlusAccess,
      winnerContent,
      winnerProfile.case_stage,
      winnerStageOptions,
      winnerTaskGroups,
      winnerChecklist,
    ],
  );

  const personalJourney = winnerJourney || preparationJourney;
  const isEligibilityStart = personalJourney?.type === 'preparation'
    && personalJourney.title === 'Проверить право на участие';

  function openPersonalJourney() {
    triggerHaptic();
    router.push(`/${personalJourney.targetSection}`);
  }

  return (
    <div className="apple-home home-dashboard">
      <header className="apple-home-header fade-slide-up">
        <div className="apple-home-heading">
          <h1 className="apple-home-title">{greetingTime}{userName ? ', ' + userName : ''}</h1>
          <p className="apple-home-subtitle">Подготовка к лотерее DV</p>
          <p className="apple-home-cycle-status"><strong>{ACTIVE_PROGRAM_CYCLE}</strong><span>Ожидаем официальное окно подачи</span><small>Слушание по ходатайству назначено на 11 декабря 2026 · это не дата регистрации</small></p>
        </div>
        <button
          type="button"
          className="apple-home-access-pill"
          aria-label="Посмотреть тариф и доступные возможности"
          onClick={() => handleNav('premium')}
        >
          {accessLabel}
        </button>
      </header>

      <PersonalJourneyCard
        journey={personalJourney}
        onOpen={openPersonalJourney}
        showIcon={false}
        compact
        showFootnote={false}
        titleOverride={isEligibilityStart ? 'Проверить право на участие' : undefined}
        descriptionOverride={isEligibilityStart ? 'Страна допуска, образование и условия цикла' : undefined}
        buttonLabelOverride={isEligibilityStart ? 'Начать проверку' : undefined}
        className="hero-card fade-slide-up"
      />

      <section className="apple-app-section" aria-labelledby="apple-apps-title">
        <div className="apple-section-heading"><h2 id="apple-apps-title">Инструменты</h2></div>
        <div className="ios-app-grid">
          <button type="button" className="ios-app-item" onClick={() => handleNav('eligibility')}><span className="ios-app-icon" style={{ background: 'linear-gradient(145deg, #34C759, #249A45)' }}><Icon name="check" size={30} /></span><span className="ios-app-label">Допуск</span></button>
          <button type="button" className="ios-app-item" onClick={() => handleNav('photo')}><span className="ios-app-icon" style={{ background: 'linear-gradient(145deg, #BF5AF2, #6655D9)' }}><Icon name="camera" size={29} /></span><span className="ios-app-label">Фото</span></button>
          <button type="button" className="ios-app-item" onClick={() => handleNav('assistant')}><span className="ios-app-icon" style={{ background: 'linear-gradient(145deg, #0A84FF, #0058DD)' }}><Icon name="spark" size={30} /></span><span className="ios-app-label">AI-помощник</span></button>
          <button type="button" className="ios-app-item" onClick={() => handleNav('documents')}><span className="ios-app-icon" style={{ background: 'linear-gradient(145deg, #FF9F0A, #E66A18)' }}><Icon name="folder" size={29} /></span><span className="ios-app-label">Документы</span></button>
          <button type="button" className="ios-app-item" onClick={() => handleNav('library')}><span className="ios-app-icon" style={{ background: 'linear-gradient(145deg, #32ADE6, #087FA8)' }}><Icon name="book" size={29} /></span><span className="ios-app-label">Библиотека</span></button>
          <button type="button" className="ios-app-item" onClick={() => handleNav('news')}><span className="ios-app-icon" style={{ background: 'linear-gradient(145deg, #FF375F, #D71945)' }}><Icon name="news" size={29} /></span><span className="ios-app-label">Новости</span></button>
        </div>
      </section>

      <section className="apple-home-info" aria-label="Актуальная информация программы DV">
        <button type="button" className="apple-info-row" onClick={() => handleNav('news')}>
          <span className={'apple-info-leading-icon apple-info-program ' + statusTone}>
            <Icon name="calendar" size={18} />
          </span>
          <span className="apple-info-copy">
            <strong>Статус программы DV</strong>
            <small>{currentProgram?.status_label || 'Статус программы пока не опубликован'}</small>
          </span>
          <Icon name="chevron-right" size={16} />
        </button>
        <button type="button" className="apple-info-row apple-news-row" onClick={() => handleNav('news')}>
          <span className="apple-info-leading-icon apple-info-latest">
            <Icon name="bell" size={18} />
          </span>
          <span className="apple-info-copy">
            <strong>Последнее обновление</strong>
            <small>{news[0]?.title || 'Новые публикации и объявления появятся здесь'}</small>
          </span>
          <Icon name="chevron-right" size={16} />
        </button>
      </section>

      <p className="apple-home-disclaimer">
        Личный прогресс в приложении помогает организовать подготовку, но не является юридической консультацией и не заменяет официальные правила Госдепартамента США.
      </p>
    </div>
  );
}
