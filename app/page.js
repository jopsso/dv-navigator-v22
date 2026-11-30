'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from './GlobalProvider';
import { supabase } from '../lib/supabase';
import PersonalJourneyCard from './components/PersonalJourneyCard';
import { buildPreparationJourney, buildWinnerJourney } from '../lib/dv-journey.mjs';
import { Icon } from './components/AppUi';

const OFFICIAL_DV_INSTRUCTIONS = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html';

const tasks = [
  { id: 'eligibility', title: 'Проверить предварительное соответствие', detail: 'Страна допуска, образование и условия выбранного цикла', tag: 'Старт' },
  { id: 'passport', title: 'Сверить паспортные требования', detail: 'Проверить правила и исключения для нужного цикла DV', tag: 'Документы' },
  { id: 'documents', title: 'Собрать и сверить supporting documents', detail: 'Документы заявителя и семьи, условные справки, переводы и требования страны', tag: 'Документы' },
  { id: 'photo', title: 'Подготовить фотографию', detail: 'Формат, разрешение, фон и кадрирование', tag: 'Фото' },
  { id: 'family', title: 'Подготовить сведения о семье', detail: 'Супруг или супруга и дети, если применимо', tag: 'Данные' },
  { id: 'official', title: 'Сверить официальные инструкции', detail: 'Проверить актуальные условия перед отправкой заявки', tag: 'Финальный шаг' },
];

export default function HomePage() {
  const router = useRouter();
  const { session, displayName, telegramUser, hasWinnerPlusAccess } = useGlobal();

  const [news, setNews] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [checkedTasks, setCheckedTasks] = useState([]);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);
  const [winnerProfile, setWinnerProfile] = useState({ cycle: 'DV-2027', case_stage: 'selected' });
  const [winnerChecklist, setWinnerChecklist] = useState([]);
  const [winnerContent, setWinnerContent] = useState(null);
  const [greetingTime, setGreetingTime] = useState('Доброе утро');

  const greeting = displayName?.trim()
    || session?.user?.user_metadata?.name
    || telegramUser?.first_name
    || 'друг';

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

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  const handleCarouselKeyDown = (event, id) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleNav(id);
    }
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
    () => buildPreparationJourney(tasks, checkedTasks, eligibilityHistory[0], 'DV-2027'),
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

  function openPersonalJourney() {
    triggerHaptic();
    router.push(`/${personalJourney.targetSection}`);
  }

  return (
    <div className="bento-layout home-dashboard">
      <header className="bento-header">
        <h1 className="bento-title">Обзор</h1>
        <p className="bento-subtitle">
          {session ? `Здравствуйте, ${greeting}` : 'Ваш персональный DV консьерж'}
        </p>
      </header>

      <div className="bento-grid">
        <div className="bento-item large bento-journey" onClick={openPersonalJourney}>
          <div className="bento-journey-header">
            <span className="bento-tag">СЛЕДУЮЩИЙ ШАГ</span>
            <Icon name="arrow" size={16} />
          </div>
          <h3>{personalJourney.type === 'winner' ? 'Ваш маршрут после отбора' : 'Подготовка к DV'}</h3>
          <PersonalJourneyCard journey={personalJourney} onOpen={openPersonalJourney} />
        </div>

        <div
          className="bento-item large bento-status"
          onClick={() => window.open(currentProgram?.official_url || OFFICIAL_DV_INSTRUCTIONS, '_blank')}
        >
          <div className="bento-status-top">
            <div className="bento-icon" style={{ background: '#EBF4FF', color: 'var(--brand-blue)' }}>
              <Icon name="globe" size={22} />
            </div>
            <span className={'status-dot ' + statusTone} />
          </div>
          <h3 style={{ fontSize: '18px', fontWeight: 600 }}>
            {currentProgram?.cycle || 'Diversity Visa Program'}
          </h3>
          <p className="bento-desc">{currentProgram?.status_label || 'Статус не опубликован'}</p>
          <small style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '8px' }}>
            Дата последней проверки не указана
          </small>
        </div>

        <div
          className="bento-item large"
          style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '16px', padding: '20px' }}
          onClick={() => handleNav('eligibility')}
        >
          <div className="bento-icon" style={{ margin: 0, flex: '0 0 44px', background: '#F0F9F4', color: 'var(--success)' }}>
            <Icon name="check" size={20} />
          </div>
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: '18px' }}>Допуск</strong>
            <p className="bento-desc">Предварительная оценка страны и квалификации</p>
          </div>
          <Icon name="arrow" size={16} style={{ color: 'var(--muted)' }} />
        </div>

        <div
          className="bento-item large"
          style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '16px', padding: '20px' }}
          onClick={() => handleNav('photo')}
        >
          <div className="bento-icon" style={{ margin: 0, flex: '0 0 44px', background: '#F5F0FF', color: '#8A2BE2' }}>
            <Icon name="camera" size={20} />
          </div>
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: '18px' }}>Фотография</strong>
            <p className="bento-desc">Техническая проверка и анализ композиции</p>
          </div>
          <Icon name="arrow" size={16} style={{ color: 'var(--muted)' }} />
        </div>

        <section className="bento-carousel-section" aria-labelledby="bento-carousel-title">
          <div className="bento-carousel-header">
            <h3 id="bento-carousel-title">Другие инструменты</h3>
            <span>листайте</span>
          </div>
          <div
            className="bento-carousel-wrapper"
            role="region"
            aria-label="Другие инструменты"
            tabIndex={0}
          >
            <div className="bento-carousel-track">
              <div
                className="bento-item bento-carousel-card"
                role="button"
                tabIndex={0}
                onClick={() => handleNav('documents')}
                onKeyDown={(event) => handleCarouselKeyDown(event, 'documents')}
              >
                <div className="bento-icon" style={{ background: '#F0F4F8' }}>
                  <Icon name="folder" size={20} />
                </div>
                <strong>Документы</strong>
                <p className="bento-desc">Список supporting documents</p>
              </div>
              <div
                className="bento-item bento-carousel-card"
                role="button"
                tabIndex={0}
                onClick={() => handleNav('assistant')}
                onKeyDown={(event) => handleCarouselKeyDown(event, 'assistant')}
              >
                <div className="bento-icon">
                  <Icon name="spark" size={20} />
                </div>
                <strong>Помощник</strong>
                <p className="bento-desc">Умный AI-чат</p>
              </div>
              <div
                className="bento-item bento-carousel-card"
                role="button"
                tabIndex={0}
                onClick={() => handleNav('preparation')}
                onKeyDown={(event) => handleCarouselKeyDown(event, 'preparation')}
              >
                <div className="bento-icon" style={{ background: '#FFF5E5', color: '#FF9500' }}>
                  <Icon name="clipboard" size={20} />
                </div>
                <strong>План</strong>
                <p className="bento-desc">Базовые шаги</p>
              </div>
              <div
                className="bento-item bento-carousel-card"
                role="button"
                tabIndex={0}
                onClick={() => handleNav('library')}
                onKeyDown={(event) => handleCarouselKeyDown(event, 'library')}
              >
                <div className="bento-icon" style={{ background: '#F0F9F4', color: 'var(--success)' }}>
                  <Icon name="book" size={20} />
                </div>
                <strong>Библиотека</strong>
                <p className="bento-desc">База знаний</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
