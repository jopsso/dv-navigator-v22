'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { signInWithTelegram } from '../lib/telegram-auth';

const navItems = [
  { id: 'home', label: 'Главная', short: 'Главная', icon: 'home' },
  { id: 'eligibility', label: 'Проверка участия', short: 'Проверка', icon: 'check' },
  { id: 'photo', label: 'Проверка фото', short: 'Фото', icon: 'camera' },
  { id: 'preparation', label: 'Подготовка', short: 'План', icon: 'clipboard' },
  { id: 'winner', label: 'Победителям', short: 'Победителям', icon: 'award' },
  { id: 'news', label: 'Новости DV', short: 'Новости', icon: 'news' },
];

const tasks = [
  { id: 'eligibility', title: 'Проверить предварительное соответствие', detail: 'Страна допуска, образование и условия выбранного цикла', tag: 'Старт' },
  { id: 'passport', title: 'Сверить паспортные требования', detail: 'Проверить правила и исключения для нужного цикла DV', tag: 'Документы' },
  { id: 'photo', title: 'Подготовить фотографию', detail: 'Формат, разрешение, фон и кадрирование', tag: 'Фото' },
  { id: 'family', title: 'Подготовить сведения о семье', detail: 'Супруг или супруга и дети, если применимо', tag: 'Данные' },
  { id: 'official', title: 'Сверить официальные инструкции', detail: 'Проверить актуальные условия перед отправкой заявки', tag: 'Финальный шаг' },
];

const winnerSteps = [
  { n: '01', icon: 'search', title: 'Проверьте результат', description: 'Используйте только Entrant Status Check на официальном сайте. Сообщение или письмо о выигрыше само по себе не является подтверждением.' },
  { n: '02', icon: 'file', title: 'Изучите инструкции своего цикла', description: 'Проверьте сроки, номер дела и инструкции именно для своего программного года.' },
  { n: '03', icon: 'form', title: 'Подготовьте DS-260', description: 'Сверьте сведения с документами и сохраните подтверждение отправки формы.' },
  { n: '04', icon: 'folder', title: 'Соберите документы', description: 'Перечень зависит от страны, истории проживания и семейной ситуации.' },
  { n: '05', icon: 'calendar', title: 'Подготовьтесь к медосмотру и интервью', description: 'Следуйте инструкциям назначенного консульства и авторизованной клиники.' },
];

const iconPaths = {
  home: <><path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9M9 20v-6h6v6"/></>,
  check: <><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16.5 8"/></>,
  camera: <><path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11H3V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/></>,
  clipboard: <><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M8 10h8M8 14h8M8 18h5"/></>,
  award: <><circle cx="12" cy="8" r="5"/><path d="m8.5 12-1 9 4.5-2.5 4.5 2.5-1-9"/></>,
  news: <><path d="M5 4h12a2 2 0 0 1 2 2v14H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><path d="M7 8h8M7 12h8M7 16h5M17 4v3h3"/></>,
  arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
  shield: <><path d="M12 3 20 6v5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-3Z"/><path d="m8.5 12 2.2 2.2 4.8-4.8"/></>,
  globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></>,
  file: <><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/></>,
  folder: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></>,
  search: <><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></>,
  form: <><path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6M9 16h3"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></>,
  user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  spark: <><path d="m12 2 1.7 6.3L20 10l-6.3 1.7L12 18l-1.7-6.3L4 10l6.3-1.7L12 2Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3M12 14v3"/></>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M4 6v16M8 7h8M8 11h8"/></>,
};

function Icon({ name, size = 20, className = '' }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name] || iconPaths.spark}</svg>;
}

function SectionHeader({ eyebrow, title, description, aside }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{aside ? <div className="heading-aside">{aside}</div> : null}</div>;
}

export default function HomePage() {
  const [section, setSection] = useState('home');
  const [session, setSession] = useState(null);
  const [telegramUser, setTelegramUser] = useState(null);
  const [telegramAuthStatus, setTelegramAuthStatus] = useState('checking');
  const [displayName, setDisplayName] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [news, setNews] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [checkedTasks, setCheckedTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [country, setCountry] = useState('');
  const [birthCountry, setBirthCountry] = useState('');
  const [education, setEducation] = useState('');
  const [eligibilityMessage, setEligibilityMessage] = useState('');
  const [photoResult, setPhotoResult] = useState('');
  const [photoMeta, setPhotoMeta] = useState(null);

  useEffect(() => {
    if (!supabase) {
      setTelegramAuthStatus('error');
      setAuthMessage('Не настроено подключение к Supabase.');
      return undefined;
    }

    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) setSession(nextSession || null);
    });

    async function bootTelegramAuth() {
      const telegramApp = window.Telegram?.WebApp;
      telegramApp?.ready?.();
      telegramApp?.expand?.();
      const initData = telegramApp?.initData || '';

      if (!initData) {
        setTelegramAuthStatus('not_telegram');
        setAuthMessage('Для входа откройте DV Navigator через кнопку меню в @DVNavigatorAppBot.');
        const { data } = await supabase.auth.getSession();
        if (active && data?.session && data.session.user?.user_metadata?.auth_provider !== 'telegram') {
          await supabase.auth.signOut();
        }
        return;
      }

      setTelegramAuthStatus('authenticating');
      setAuthMessage('Проверяем подлинность аккаунта Telegram…');
      const result = await signInWithTelegram(supabase);
      if (!active) return;
      if (!result.ok) {
        setTelegramAuthStatus('error');
        setAuthMessage(result.error || 'Не удалось войти через Telegram.');
        return;
      }
      setTelegramUser(result.telegram);
      setSession(result.session);
      setTelegramAuthStatus('authenticated');
      setAuthMessage('Вы вошли через Telegram.');
    }

    supabase.auth.getSession().then(({ data }) => {
      if (active && data?.session?.user?.user_metadata?.auth_provider === 'telegram') setSession(data.session);
    });
    bootTelegramAuth();

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function loginWithTelegram() {
    if (!supabase) return setAuthMessage('Supabase не подключён.');
    setLoading(true);
    setTelegramAuthStatus('authenticating');
    const result = await signInWithTelegram(supabase);
    setLoading(false);
    if (!result.ok) {
      setTelegramAuthStatus(result.outsideTelegram ? 'not_telegram' : 'error');
      setAuthMessage(result.error);
      return;
    }
    setTelegramUser(result.telegram);
    setSession(result.session);
    setTelegramAuthStatus('authenticated');
    setAuthMessage('Вход через Telegram выполнен.');
  }

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;
    async function loadPublicData() {
      const [newsResult, programResult] = await Promise.all([
        supabase.from('news_articles').select('id,title,category,summary,body,cycle,source_name,source_url,published_at,last_verified_at').eq('status', 'published').order('published_at', { ascending: false }).limit(8),
        supabase.from('dv_programs').select('id,cycle,status,status_label,summary,official_url,last_verified_at').eq('is_published', true).order('cycle', { ascending: false }),
      ]);
      if (!active) return;
      if (!newsResult.error) setNews(newsResult.data || []);
      if (!programResult.error) setPrograms(programResult.data || []);
    }
    loadPublicData();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setCheckedTasks([]);
      return undefined;
    }
    let active = true;
    async function loadUserData() {
      const [profileResult, checklistResult] = await Promise.all([
        supabase.from('user_profiles').select('display_name').eq('id', session.user.id).maybeSingle(),
        supabase.from('user_checklist_items').select('task_key').eq('user_id', session.user.id).eq('cycle', 'current'),
      ]);
      if (!active) return;
      if (!profileResult.error && profileResult.data) setDisplayName(profileResult.data.display_name || '');
      if (!checklistResult.error) setCheckedTasks((checklistResult.data || []).map(item => item.task_key));
    }
    loadUserData();
    return () => { active = false; };
  }, [session?.user?.id]);

  const completedCount = checkedTasks.length;
  const progress = Math.round((completedCount / tasks.length) * 100);
  const greeting = displayName.trim() || session?.user?.user_metadata?.name || telegramUser?.first_name || 'друг';
  const currentProgram = programs[0] || null;
  const filteredNews = useMemo(() => news, [news]);

  async function saveProfile(event) {
    event.preventDefault();
    if (!supabase || !session?.user?.id) return;
    setLoading(true);
    const { error } = await supabase.from('user_profiles').upsert({ id: session.user.id, display_name: displayName.trim(), updated_at: new Date().toISOString() });
    setLoading(false);
    setAuthMessage(error ? `Не удалось сохранить профиль: ${error.message}` : 'Имя сохранено в облаке.');
  }

  async function toggleTask(taskId) {
    const wasChecked = checkedTasks.includes(taskId);
    const next = wasChecked ? checkedTasks.filter(id => id !== taskId) : [...checkedTasks, taskId];
    setCheckedTasks(next);
    if (!supabase || !session?.user?.id) return;
    if (wasChecked) {
      const { error } = await supabase.from('user_checklist_items').delete().eq('user_id', session.user.id).eq('cycle', 'current').eq('task_key', taskId);
      if (error) setAuthMessage(`Не удалось обновить прогресс: ${error.message}`);
    } else {
      const { error } = await supabase.from('user_checklist_items').upsert({ user_id: session.user.id, cycle: 'current', task_key: taskId, is_done: true, updated_at: new Date().toISOString() }, { onConflict: 'user_id,cycle,task_key' });
      if (error) setAuthMessage(`Не удалось сохранить прогресс: ${error.message}`);
    }
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setTelegramUser(null);
    setTelegramAuthStatus('signed_out');
    setAuthMessage('Вы вышли из аккаунта Telegram. Чтобы войти снова, откройте приложение через бота.');
  }

  function inspectPhoto(file) {
    setPhotoResult('');
    setPhotoMeta(null);
    if (!file) return;
    const meta = { name: file.name, size: file.size, type: file.type };
    setPhotoMeta(meta);
    const issues = [];
    if (!['image/jpeg', 'image/jpg'].includes(file.type)) issues.push('Файл не в формате JPEG.');
    if (file.size > 240 * 1024) issues.push('Файл больше 240 KB.');
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      if (image.width !== 600 || image.height !== 600) issues.push(`Размер изображения ${image.width} × ${image.height}; ожидается 600 × 600.`);
      URL.revokeObjectURL(objectUrl);
      setPhotoResult(issues.length ? issues.join(' ') : 'Технические параметры файла соответствуют проверяемым условиям. Это не гарантирует соответствие всем требованиям Госдепартамента.');
    };
    image.onerror = () => { URL.revokeObjectURL(objectUrl); setPhotoResult('Не удалось прочитать изображение. Выберите другой файл.'); };
    image.src = objectUrl;
  }

  function runEligibilityCheck() {
    if (!birthCountry.trim() || !education) {
      setEligibilityMessage('Заполните страну рождения и сведения об образовании, чтобы перейти к предварительной проверке.');
      return;
    }
    setEligibilityMessage('Данные собраны. Страна допуска и квалификация должны быть сверены с официальными требованиями именно выбранного цикла. Этот инструмент не выносит автоматического юридического заключения.');
  }

  const statusTone = currentProgram?.status === 'visa_issuance_paused' ? 'warning' : currentProgram?.status === 'registration_open' ? 'positive' : 'neutral';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand-lockup" href="#home" onClick={(event) => { event.preventDefault(); setSection('home'); }}>
          <span className="brand-mark">DV<span>.</span></span>
          <span className="brand-copy"><strong>DV Navigator</strong><small>GREEN CARD COMPANION</small></span>
        </a>

        <div className="sidebar-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="side-nav" aria-label="Основная навигация">
          {navItems.map(item => (
            <button key={item.id} className={`nav-item ${section === item.id ? 'active' : ''}`} onClick={() => setSection(item.id)}>
              <Icon name={item.icon} size={19}/><span>{item.label}</span>{section === item.id && <span className="nav-active-indicator"/>}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span className="sidebar-note-icon"><Icon name="shield" size={17}/></span>
            <strong>Информация с опорой на источники</strong>
            <p>Мы объясняем правила, но не являемся государственным сервисом или юридическим представителем.</p>
            <a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html" target="_blank" rel="noreferrer">Официальный сайт Госдепартамента <Icon name="arrow" size={13}/></a>
          </div>
          <button className={`sidebar-account ${section === 'profile' ? 'active' : ''}`} onClick={() => setSection('profile')}>
            <span className="account-avatar"><Icon name="user" size={17}/></span>
            <span><strong>Мой профиль</strong><small>{session ? 'Telegram подключён' : 'Войти через Telegram'}</small></span>
            <span className="account-chevron">↗</span>
          </button>
          <a className="admin-link" href="/admin">Администрирование <span>↗</span></a>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-context"><span className="topbar-context-label">DV NAVIGATOR</span><span className="topbar-context-divider">/</span><span>{navItems.find(item => item.id === section)?.label || 'Мой профиль'}</span></div>
          <div className="topbar-spacer"/>
          <div className="topbar-status"><span className={`status-dot ${supabaseConfigured ? 'online' : ''}`}/>{supabaseConfigured ? 'Синхронизация включена' : 'Предварительный просмотр'}</div>
          <button className="profile-chip" onClick={() => setSection('profile')} aria-label="Открыть профиль"><span className="avatar">{greeting.slice(0, 1).toUpperCase()}</span><span>{session ? greeting : 'Мой профиль'}</span><span className="profile-chevron">⌄</span></button>
        </header>

        <div className="content-wrap">
          {section === 'home' && <>
            <section className="hero-panel">
              <div className="hero-copy">
                <div className="hero-kicker"><span/> ЛИЧНОЕ ПРОСТРАНСТВО УЧАСТНИКА DV</div>
                <h1>Ваш следующий шаг<br/><em>начинается с ясности.</em></h1>
                <p>Проверяйте требования, готовьте данные и держите важные этапы программы под контролем — спокойно и последовательно.</p>
                <div className="hero-actions">
                  <button className="button-primary" onClick={() => setSection('eligibility')}>Проверить участие <Icon name="arrow" size={16}/></button>
                  <button className="button-ghost" onClick={() => setSection('preparation')}>Мой план подготовки</button>
                </div>
                <div className="hero-trust"><Icon name="shield" size={15}/> Независимый информационный помощник</div>
              </div>
              <div className="hero-visual" aria-hidden="true">
                <div className="visual-orbit orbit-a"/><div className="visual-orbit orbit-b"/><div className="visual-orbit orbit-c"/>
                <div className="visual-spark spark-a"><Icon name="spark" size={19}/></div>
                <div className="visual-spark spark-b">✦</div>
                <div className="journey-card">
                  <div className="journey-card-top"><span>YOUR DV JOURNEY</span><span className="journey-card-dot"/></div>
                  <div className="journey-progress-wrap"><div className="journey-progress-ring" style={{ background: `conic-gradient(#4b8b67 0deg, #4b8b67 ${progress * 3.6}deg, #e6ece4 ${progress * 3.6}deg, #e6ece4 360deg)` }}><div><strong>{progress}%</strong><small>готовность</small></div></div><div className="journey-progress-copy"><strong>Подготовка</strong><span>{completedCount} из {tasks.length} шагов</span><small>Каждый этап — ближе к уверенной подаче</small></div></div>
                  <div className="journey-card-bottom"><span><i/> Персональный план</span><span>01 / 05</span></div>
                </div>
                <div className="floating-stamp"><Icon name="check" size={17}/><span><b>По шагам</b><small>без лишней суеты</small></span></div>
              </div>
              <div className="hero-decor"/>
            </section>

            <section className="cycle-card">
              <div className="cycle-icon"><Icon name="globe" size={22}/></div>
              <div className="cycle-main"><span className="section-label">СТАТУС ПРОГРАММЫ</span><h2>{currentProgram?.cycle || 'Diversity Visa Program'}</h2><p>{currentProgram?.summary || 'Здесь появятся только обновления, опубликованные администратором со ссылкой на официальный источник.'}</p>{currentProgram?.official_url && <a href={currentProgram.official_url} target="_blank" rel="noreferrer">Первоисточник <Icon name="arrow" size={13}/></a>}</div>
              <div className="cycle-status"><span className={`status-badge ${statusTone}`}>{currentProgram?.status_label || 'Официальный статус не опубликован'}</span><small>{currentProgram?.last_verified_at ? `Последняя проверка · ${new Date(currentProgram.last_verified_at).toLocaleDateString('ru-RU')}` : 'Дата проверки пока не указана'}</small></div>
            </section>

            <section className="content-section">
              <div className="section-title-row"><div><span className="section-label">ВАШИ ИНСТРУМЕНТЫ</span><h2>Всё необходимое — в одном месте</h2><p>Выберите, с чего хотите начать сегодня.</p></div><span className="section-counter">01 — 04</span></div>
              <div className="tool-grid">
                <button className="tool-card tool-card-featured" onClick={() => setSection('eligibility')}><span className="tool-card-top"><span className="tool-icon icon-green"><Icon name="check" size={21}/></span><span className="tool-index">01</span></span><strong>Проверка участия</strong><p>Предварительная оценка страны допуска и квалификационных требований.</p><span className="tool-card-link">Начать проверку <Icon name="arrow" size={15}/></span></button>
                <button className="tool-card" onClick={() => setSection('photo')}><span className="tool-card-top"><span className="tool-icon icon-sand"><Icon name="camera" size={21}/></span><span className="tool-index">02</span></span><strong>Проверка фотографии</strong><p>Технические параметры изображения и предупреждения о возможных ошибках.</p><span className="tool-card-link">Проверить фото <Icon name="arrow" size={15}/></span></button>
                <button className="tool-card" onClick={() => setSection('preparation')}><span className="tool-card-top"><span className="tool-icon icon-lilac"><Icon name="clipboard" size={21}/></span><span className="tool-index">03</span></span><strong>Подготовка заявки</strong><p>Персональный чек-лист, сохранение прогресса и понятные следующие шаги.</p><span className="tool-card-link">Открыть план <Icon name="arrow" size={15}/></span></button>
                <button className="tool-card" onClick={() => setSection('winner')}><span className="tool-card-top"><span className="tool-icon icon-blue"><Icon name="award" size={21}/></span><span className="tool-index">04</span></span><strong>Winner Center</strong><p>Навигация после отбора: DS-260, документы, медосмотр и интервью.</p><span className="tool-card-link">Изучить этапы <Icon name="arrow" size={15}/></span></button>
              </div>
            </section>

            <section className="dashboard-lower">
              <div className="panel-card progress-panel">
                <div className="panel-head"><div><span className="section-label">МОЙ ПРОГРЕСС</span><h2>План подготовки</h2></div><span className="panel-icon"><Icon name="clipboard" size={18}/></span></div>
                <div className="progress-summary"><strong>{completedCount}<small> / {tasks.length} шагов</small></strong><span>{progress}%</span></div>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }}/></div>
                <p className="panel-description">{session ? 'Ваш прогресс сохраняется в облачном профиле.' : 'Откройте Mini App через Telegram, чтобы сохранять прогресс.'}</p>
                <button className="panel-action" onClick={() => setSection('preparation')}>Продолжить подготовку <Icon name="arrow" size={15}/></button>
              </div>
              <div className="panel-card updates-panel">
                <div className="panel-head"><div><span className="section-label">ИНФОРМАЦИЯ И ОБНОВЛЕНИЯ</span><h2>Последние новости</h2></div><button className="text-link" onClick={() => setSection('news')}>Все новости <Icon name="arrow" size={14}/></button></div>
                {filteredNews.length ? filteredNews.slice(0, 3).map(item => <article className="news-row" key={item.id}><span className="news-row-marker"><Icon name="file" size={15}/></span><div><span className="news-row-meta">{item.category}{item.cycle ? ` · ${item.cycle}` : ''}</span><strong>{item.title}</strong><small>{item.published_at ? new Date(item.published_at).toLocaleDateString('ru-RU') : 'Дата не указана'}</small></div><Icon name="arrow" size={15}/></article>) : <div className="news-empty"><Icon name="news" size={22}/><p>Опубликованные материалы появятся здесь после добавления через административную панель.</p></div>}
              </div>
            </section>
            <div className="disclaimer-strip"><Icon name="shield" size={17}/><p><strong>Важно:</strong> DV Navigator — независимый информационный продукт. Он не связан с Госдепартаментом США, не подаёт заявки от вашего имени и не гарантирует отбор или выдачу визы.</p></div>
          </>}

          {section === 'eligibility' && <section className="page-panel">
            <SectionHeader eyebrow="ПРЕДВАРИТЕЛЬНАЯ ОЦЕНКА" title="Проверка участия" description="Соберите основные сведения и узнайте, какие требования нужно сверить для выбранного цикла DV." aside={<span className="heading-status"><Icon name="clock" size={15}/> Информационный инструмент</span>}/>
            <div className="two-column-layout eligibility-layout">
              <div className="form-card form-card-spacious">
                <div className="form-card-heading"><span className="form-step">01</span><div><strong>Основные сведения</strong><small>Заполните данные для предварительного разбора</small></div></div>
                <label>Страна рождения<input value={birthCountry} onChange={e => setBirthCountry(e.target.value)} placeholder="Например, Казахстан" autoComplete="country-name"/></label>
                <label>Гражданство <span className="label-muted">(не определяет страну допуска само по себе)</span><input value={country} onChange={e => setCountry(e.target.value)} placeholder="Например, США"/></label>
                <label>Образование или профессиональный опыт<select value={education} onChange={e => setEducation(e.target.value)}><option value="">Выберите вариант</option><option value="secondary">Полное среднее образование</option><option value="higher">Высшее образование</option><option value="work">Хочу проверить квалификацию через опыт работы</option><option value="other">Другое / не уверен(а)</option></select></label>
                <div className="form-hint"><Icon name="info" size={17}/><p>Страна допуска обычно связана со страной рождения. В отдельных обстоятельствах правила допускают использование страны рождения супруга или родителей — это нужно проверять по официальным инструкциям.</p></div>
                <button className="button-primary form-submit" onClick={runEligibilityCheck}>Сформировать список проверок <Icon name="arrow" size={16}/></button>
                {eligibilityMessage && <div className="result-panel"><Icon name="shield" size={18}/><p>{eligibilityMessage}</p></div>}
              </div>
              <aside className="side-info-card"><span className="side-info-icon"><Icon name="book" size={21}/></span><span className="section-label">ПЕРВОИСТОЧНИК</span><h3>Проверяйте правила для своего цикла</h3><p>Требования, список стран допуска и квалификационные условия могут отличаться в зависимости от программного года.</p><a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-confirm-your-qualifications.html" target="_blank" rel="noreferrer">Официальные квалификационные требования <Icon name="arrow" size={14}/></a></aside>
            </div>
          </section>}

          {section === 'photo' && <section className="page-panel">
            <SectionHeader eyebrow="ТЕХНИЧЕСКАЯ ПРОВЕРКА" title="Проверка фотографии" description="Проверьте свойства файла до использования. Изображение обрабатывается в браузере и не отправляется на сервер."/>
            <div className="upload-layout"><div className="upload-card"><div className="upload-card-icon"><Icon name="camera" size={27}/></div><h2>Загрузите фотографию</h2><p>Выберите JPEG-файл. Проверка охватывает только технические параметры, а не все требования к содержанию изображения.</p><label className="upload-button"><Icon name="plus" size={16}/> Выбрать фото<input type="file" accept="image/jpeg,image/jpg" onChange={e => inspectPhoto(e.target.files?.[0])}/></label>{photoMeta && <div className="file-meta"><strong>{photoMeta.name}</strong><span>{Math.round(photoMeta.size / 1024)} KB · {photoMeta.type || 'неизвестный формат'}</span></div>}{photoResult && <div className={`result-panel ${photoResult.startsWith('Технические параметры') ? 'result-success' : 'result-warning'}`}><Icon name={photoResult.startsWith('Технические параметры') ? 'check' : 'info'} size={18}/><p>{photoResult}</p></div>}</div><aside className="side-info-card photo-spec-card"><span className="section-label">ТЕХНИЧЕСКИЕ ПАРАМЕТРЫ В ЭТОМ ИНСТРУМЕНТЕ</span><div className="spec-row"><span>Формат</span><strong>JPEG</strong></div><div className="spec-row"><span>Размер изображения</span><strong>600 × 600 px</strong></div><div className="spec-row"><span>Максимальный файл</span><strong>240 KB</strong></div><div className="form-hint"><Icon name="shield" size={17}/><p>Даже успешная техническая проверка не гарантирует, что фотография соответствует всем официальным требованиям. Сверяйте правила конкретного цикла.</p></div><a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html" target="_blank" rel="noreferrer">Официальные требования к фотографиям <Icon name="arrow" size={14}/></a></aside></div>
          </section>}

          {section === 'preparation' && <section className="page-panel">
            <SectionHeader eyebrow="ПЛАН ДЕЙСТВИЙ" title="Подготовка к заявке" description="Отмечайте завершённые шаги. После входа через Telegram прогресс синхронизируется с вашим профилем." aside={<span className="heading-status"><Icon name="lock" size={15}/> Личный чек-лист</span>}/>
            <div className="checklist-layout"><div className="checklist-card"><div className="checklist-overview"><div><span className="section-label">МОЙ ПЛАН</span><h2>Ваши следующие шаги</h2><p>Двигайтесь последовательно и сверяйте каждый пункт с официальными инструкциями.</p></div><div className="checklist-score"><strong>{progress}%</strong><span>готово</span></div></div><div className="progress-track progress-track-large"><div className="progress-fill" style={{ width: `${progress}%` }}/></div><div className="checklist-count">{completedCount} из {tasks.length} задач выполнено</div>{tasks.map((task, index) => <label className={`check-row ${checkedTasks.includes(task.id) ? 'checked' : ''}`} key={task.id}><input type="checkbox" checked={checkedTasks.includes(task.id)} onChange={() => toggleTask(task.id)}/><span className="check-custom"><Icon name="check" size={14}/></span><span className="check-copy"><strong>{task.title}</strong><small>{task.detail}</small></span><span className="task-tag">{task.tag}</span></label>)}{!session && <div className="form-hint"><Icon name="info" size={17}/><p>Откройте Mini App через Telegram, чтобы сохранять выполненные пункты в облачном профиле.</p></div>}</div><aside className="side-info-card"><span className="side-info-icon"><Icon name="calendar" size={21}/></span><span className="section-label">ВАЖНО ПОМНИТЬ</span><h3>Не отправляйте анкету наспех</h3><p>Перед подачей проверьте spelling имён, состав семьи, фотографии и соответствие данных документам.</p><a href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer">Официальный портал подачи <Icon name="arrow" size={14}/></a></aside></div>
          </section>}

          {section === 'winner' && <section className="page-panel">
            <SectionHeader eyebrow="WINNER CENTER" title="После отбора" description="Отбор — не гарантия выдачи визы. Этот раздел помогает ориентироваться в последовательности действий и ссылках на официальные инструкции."/>
            <div className="winner-intro"><div><span className="section-label">ВАШ МАРШРУТ ПОСЛЕ ОТБОРА</span><h2>Пять основных этапов</h2><p>Детали и сроки зависят от вашего дела, программного года и консульских инструкций.</p></div><span className="winner-intro-icon"><Icon name="award" size={28}/></span></div>
            <div className="winner-timeline">{winnerSteps.map(item => <article className="winner-step" key={item.n}><span className="winner-step-number">{item.n}</span><span className="winner-step-icon"><Icon name={item.icon} size={19}/></span><div><h3>{item.title}</h3><p>{item.description}</p></div><Icon name="arrow" size={17} className="winner-step-arrow"/></article>)}</div>
            <div className="winner-warning"><Icon name="shield" size={20}/><div><strong>Проверяйте инструкции назначенного консульства</strong><p>Место интервью не одинаково для всех участников. Следуйте персональным уведомлениям и актуальным правилам консульского учреждения.</p></div></div>
            <a className="button-primary winner-official-link" href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer">Открыть Entrant Status Check <Icon name="arrow" size={16}/></a>
          </section>}

          {section === 'news' && <section className="page-panel">
            <SectionHeader eyebrow="ПРОВЕРЕННЫЕ ОБНОВЛЕНИЯ" title="Новости программы DV" description="Публикации из административной панели. У каждой новости должен быть первоисточник и дата проверки."/>
            {filteredNews.length ? <div className="news-list">{filteredNews.map(item => <article className="news-card" key={item.id}><div className="news-card-top"><span className="news-category">{item.category}</span><span>{item.cycle || 'Diversity Visa'}</span>{item.published_at && <span>{new Date(item.published_at).toLocaleDateString('ru-RU')}</span>}</div><h2>{item.title}</h2><p>{item.summary}</p><details><summary>Читать подробнее <Icon name="arrow" size={13}/></summary><p className="news-body">{item.body}</p>{item.source_url && <a href={item.source_url} target="_blank" rel="noreferrer">{item.source_name || 'Первоисточник'} <Icon name="arrow" size={13}/></a>}</details></article>)}</div> : <div className="empty-state"><span className="empty-state-icon"><Icon name="news" size={24}/></span><h2>Пока нет опубликованных материалов</h2><p>Новые подтверждённые обновления появятся здесь после публикации через административную панель.</p></div>}
          </section>}

          {section === 'profile' && <section className="page-panel">
            <SectionHeader eyebrow="ЛИЧНЫЙ КАБИНЕТ" title="Мой профиль" description="Вход и синхронизация выполняются через Telegram. Для использования приложения не требуется отдельная почтовая служба."/>
            <div className="profile-layout"><div className="profile-card"><div className="telegram-connection-card"><div className="telegram-connection-heading"><span className="telegram-connection-mark"><Icon name="user" size={19}/></span><div><strong>Telegram</strong><small>{session ? `${telegramUser?.first_name || session.user.user_metadata?.name || 'Пользователь'}${telegramUser?.username || session.user.user_metadata?.telegram_username ? ` · @${telegramUser?.username || session.user.user_metadata.telegram_username}` : ''}` : 'Авторизация через Telegram'}</small></div><span className={`telegram-state ${telegramAuthStatus === 'authenticated' ? 'linked' : telegramAuthStatus === 'authenticating' || telegramAuthStatus === 'checking' ? 'linking' : telegramAuthStatus === 'error' ? 'error' : ''}`}>{telegramAuthStatus === 'authenticated' ? 'Выполнен вход' : telegramAuthStatus === 'authenticating' || telegramAuthStatus === 'checking' ? 'Проверяем' : telegramAuthStatus === 'not_telegram' ? 'Откройте Telegram' : telegramAuthStatus === 'signed_out' ? 'Вы вышли' : 'Требуется вход'}</span></div><p>{authMessage || (session ? 'Профиль защищён серверной проверкой подписи Telegram.' : 'Откройте приложение через кнопку меню в @DVNavigatorAppBot. Данные запуска проверяются на сервере.')}</p>{session?.user?.user_metadata?.telegram_id && <p className="telegram-id-line">Telegram ID: <b>{session.user.user_metadata.telegram_id}</b></p>}</div>{session ? <><div className="profile-person"><span className="profile-person-avatar">{greeting.slice(0, 1).toUpperCase()}</span><div><strong>{telegramUser?.first_name || session.user.user_metadata?.name || greeting}</strong><small>{telegramUser?.username ? `@${telegramUser.username}` : session.user.user_metadata?.telegram_username ? `@${session.user.user_metadata.telegram_username}` : 'Аккаунт Telegram подключён'}</small></div><span className="profile-verified"><Icon name="check" size={14}/> Подтверждён</span></div><form className="profile-form" onSubmit={saveProfile}><label>Отображаемое имя<input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Как к вам обращаться"/></label><button className="button-primary" disabled={loading}>{loading ? 'Сохранение…' : 'Сохранить профиль'} <Icon name="arrow" size={15}/></button></form><button className="danger-link" onClick={signOut}>Выйти из аккаунта</button></> : <div className="telegram-login-panel">{telegramAuthStatus === 'not_telegram' ? <><p>Авторизация доступна при открытии Mini App внутри Telegram.</p><a className="button-primary" href="https://t.me/DVNavigatorAppBot">Открыть @DVNavigatorAppBot <Icon name="arrow" size={15}/></a></> : <><p>Подтвердите вход своим Telegram-аккаунтом. Никаких писем и кодов не требуется.</p><button className="button-primary" onClick={loginWithTelegram} disabled={loading || !supabaseConfigured}>{loading ? 'Проверяем…' : 'Войти через Telegram'} <Icon name="arrow" size={15}/></button></>}{!supabaseConfigured && <p className="inline-message">Подключение Supabase не настроено.</p>}</div>}{authMessage && session && <p className="inline-message">{authMessage}</p>}</div><aside className="profile-side-note"><span className="side-info-icon"><Icon name="lock" size={20}/></span><strong>Ваши данные под защитой</strong><p>Используются Telegram ID и имя профиля. Не загружайте сканы паспорта, confirmation number и другие чувствительные документы.</p><span className="profile-side-meta">НЕЗАВИСИМЫЙ ИНФОРМАЦИОННЫЙ СЕРВИС</span></aside></div>
          </section>}
        </div>

        <footer className="footer"><span>© {new Date().getFullYear()} DV Navigator</span><span>Независимый информационный сервис · Не аффилирован с Госдепартаментом США</span><a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html" target="_blank" rel="noreferrer">Официальный источник <Icon name="arrow" size={12}/></a></footer>
      </main>

      <nav className="mobile-nav" aria-label="Основная навигация">
        {navItems.map(item => <button key={item.id} className={section === item.id ? 'active' : ''} onClick={() => setSection(item.id)}><Icon name={item.icon} size={18}/><small>{item.short}</small></button>)}
      </nav>
    </div>
  );
}
