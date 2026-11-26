'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { signInWithTelegram } from '../lib/telegram-auth';

const navItems = [
  { id: 'home', label: 'Главная', icon: '⌂' },
  { id: 'eligibility', label: 'Проверка участия', icon: '✓' },
  { id: 'photo', label: 'Проверка фото', icon: '◎' },
  { id: 'preparation', label: 'Подготовка', icon: '▤' },
  { id: 'winner', label: 'Победителям', icon: '✦' },
  { id: 'news', label: 'Новости DV', icon: '◷' },
];

const tasks = [
  { id: 'eligibility', title: 'Проверить предварительное соответствие', detail: 'Страна допуска, образование и условия программы' },
  { id: 'passport', title: 'Проверить паспортные требования', detail: 'Уточнить требования именно для нужного цикла DV' },
  { id: 'photo', title: 'Подготовить фотографию', detail: 'Размер, формат, фон и кадрирование' },
  { id: 'family', title: 'Подготовить сведения о семье', detail: 'Супруг или супруга и дети, если применимо' },
  { id: 'official', title: 'Сверить информацию с официальным сайтом', detail: 'Перед отправкой заявки проверить действующие инструкции' },
];

function Icon({ children }) { return <span className="icon" aria-hidden="true">{children}</span>; }

export default function HomePage() {
  const [section, setSection] = useState('home');
  const [session, setSession] = useState(null);
  const [telegramUser, setTelegramUser] = useState(null);
  const [telegramAuthStatus, setTelegramAuthStatus] = useState('checking');
  const [profile, setProfile] = useState(null);
  const [displayName, setDisplayName] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [news, setNews] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [checkedTasks, setCheckedTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [country, setCountry] = useState('');
  const [birthCountry, setBirthCountry] = useState('');
  const [education, setEducation] = useState('');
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
      if (active && data?.session?.user?.user_metadata?.auth_provider === 'telegram') {
        setSession(data.session);
      }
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
    if (!supabase) return;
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
      setProfile(null);
      setCheckedTasks([]);
      return;
    }
    let active = true;
    async function loadUserData() {
      const [profileResult, checklistResult] = await Promise.all([
        supabase.from('user_profiles').select('display_name').eq('id', session.user.id).maybeSingle(),
        supabase.from('user_checklist_items').select('task_key').eq('user_id', session.user.id).eq('cycle', 'current'),
      ]);
      if (!active) return;
      if (!profileResult.error && profileResult.data) {
        setProfile(profileResult.data);
        setDisplayName(profileResult.data.display_name || '');
      }
      if (!checklistResult.error) setCheckedTasks((checklistResult.data || []).map(item => item.task_key));
    }
    loadUserData();
    return () => { active = false; };
  }, [session?.user?.id]);

  const completedCount = checkedTasks.length;
  const progress = Math.round((completedCount / tasks.length) * 100);
  const greeting = displayName.trim() || session?.user?.user_metadata?.name || telegramUser?.first_name || 'друг';
  const currentProgram = programs[0] || null;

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
      await supabase.from('user_checklist_items').delete().eq('user_id', session.user.id).eq('cycle', 'current').eq('task_key', taskId);
    } else {
      const { error } = await supabase.from('user_checklist_items').upsert({ user_id: session.user.id, cycle: 'current', task_key: taskId, is_done: true, updated_at: new Date().toISOString() }, { onConflict: 'user_id,cycle,task_key' });
      if (error) setAuthMessage(`Не удалось сохранить прогресс: ${error.message}`);
    }
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setTelegramUser(null);
    setTelegramAuthStatus('signed_out');
    setAuthMessage('Вы вышли из аккаунта Telegram. Чтобы войти снова, нажмите кнопку ниже.');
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

  const filteredNews = useMemo(() => news, [news]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark">DV</div>
          <div><div className="brand-name">DV Navigator</div><div className="brand-subtitle">GREEN CARD COMPANION</div></div>
        </div>
        <div className="sidebar-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="side-nav" aria-label="Основная навигация">
          {navItems.map(item => <button key={item.id} className={`nav-item ${section === item.id ? 'active' : ''}`} onClick={() => setSection(item.id)}><Icon>{item.icon}</Icon><span>{item.label}</span></button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="trust-card"><div className="trust-icon">✓</div><strong>Проверяйте первоисточник</strong><p>DV Navigator помогает разобраться, но не является государственным сервисом.</p><a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html" target="_blank" rel="noreferrer">Официальный сайт Госдепартамента ↗</a></div>
          <a className="admin-link" href="/admin">Администрирование <span>↗</span></a>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="mobile-brand"><div className="brand-mark small">DV</div><span>DV Navigator</span></div>
          <div className="topbar-spacer" />
          <div className="topbar-status"><span className={`status-dot ${supabaseConfigured ? 'online' : ''}`} />{supabaseConfigured ? 'Облачное подключение настроено' : 'Режим предварительного просмотра'}</div>
          <button className="profile-chip" onClick={() => setSection('profile')}><span className="avatar">{greeting.slice(0, 1).toUpperCase()}</span><span>{session ? greeting : 'Мой профиль'}</span></button>
        </header>

        <div className="content-wrap">
          {section === 'home' && <>
            <div className="eyebrow">ВАШ ЛИЧНЫЙ НАВИГАТОР ПО DV</div>
            <section className="welcome-row"><div><h1>Путь к Green Card<br/><span>начинается с ясности.</span></h1><p className="lead">Разберитесь в требованиях, подготовьте данные и следите за подтверждёнными обновлениями — в одном месте.</p></div><div className="welcome-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-card"><div className="art-kicker">YOUR NEXT STEP</div><div className="art-check">✓</div><strong>Подготовка<br/>без хаоса</strong><span>Шаг за шагом</span></div><div className="art-spark">✦</div></div></section>
            <section className="program-banner"><div className="program-banner-copy"><span className="section-kicker">СТАТУС ПРОГРАММЫ</span><h2>{currentProgram?.cycle || 'Diversity Visa Program'}</h2><p>{currentProgram?.summary || 'Здесь будут отображаться только опубликованные и проверенные обновления программы.'}</p>{currentProgram?.official_url && <a href={currentProgram.official_url} target="_blank" rel="noreferrer">Открыть официальный источник ↗</a>}</div><div className="program-status"><span className="status-pill">{currentProgram?.status_label || 'Следим за официальными сообщениями'}</span><small>{currentProgram?.last_verified_at ? `Проверено: ${new Date(currentProgram.last_verified_at).toLocaleDateString('ru-RU')}` : 'Статус обновляется администратором'}</small></div></section>
            <div className="section-heading"><div><span className="section-kicker">НАЧНИТЕ ЗДЕСЬ</span><h2>Ваши инструменты</h2></div><span className="section-aside">Всё необходимое — по шагам</span></div>
            <section className="tool-grid">
              <button className="tool-card" onClick={() => setSection('eligibility')}><span className="tool-icon green">✓</span><span className="tool-title">Проверка участия</span><span className="tool-desc">Предварительно оцените требования к стране допуска и квалификации.</span><span className="tool-arrow">Перейти <b>↗</b></span></button>
              <button className="tool-card" onClick={() => setSection('photo')}><span className="tool-icon sand">◎</span><span className="tool-title">Photo Checker</span><span className="tool-desc">Проверьте формат, размер и разрешение фотографии.</span><span className="tool-arrow">Проверить фото <b>↗</b></span></button>
              <button className="tool-card" onClick={() => setSection('preparation')}><span className="tool-icon lilac">▤</span><span className="tool-title">Подготовка заявки</span><span className="tool-desc">Соберите нужные сведения и отмечайте выполненные шаги.</span><span className="tool-arrow">Открыть чек-лист <b>↗</b></span></button>
              <button className="tool-card" onClick={() => setSection('winner')}><span className="tool-icon blue">✦</span><span className="tool-title">Winner Center</span><span className="tool-desc">План действий после отбора: DS-260, документы и интервью.</span><span className="tool-arrow">Узнать больше <b>↗</b></span></button>
            </section>
            <section className="bottom-grid"><div className="progress-card"><div className="section-heading compact"><div><span className="section-kicker">ВАШ ПРОГРЕСС</span><h2>Подготовка к участию</h2></div><span className="progress-number">{progress}%</span></div><div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }}/></div><p>{session ? `${completedCount} из ${tasks.length} шагов отмечено` : 'Войдите, чтобы сохранять прогресс между устройствами.'}</p><button className="text-action" onClick={() => setSection('preparation')}>Продолжить подготовку <b>→</b></button></div><div className="news-preview"><div className="section-heading compact"><div><span className="section-kicker">ОБНОВЛЕНИЯ</span><h2>Последние новости</h2></div><button className="subtle-link" onClick={() => setSection('news')}>Все новости →</button></div>{filteredNews.length ? filteredNews.slice(0, 2).map(item => <article className="mini-news" key={item.id}><span>{item.category} {item.cycle ? `· ${item.cycle}` : ''}</span><strong>{item.title}</strong><small>{item.published_at ? new Date(item.published_at).toLocaleDateString('ru-RU') : ''}</small></article>) : <p className="empty-note">Опубликованные новости появятся здесь после добавления через административную панель.</p>}</div></section>
          </>}

          {section === 'eligibility' && <section className="page-panel"><div className="eyebrow">ПРЕДВАРИТЕЛЬНАЯ ОЦЕНКА</div><h1 className="page-title">Проверка участия</h1><p className="page-intro">Ответьте на несколько вопросов. Результат носит информационный характер и не заменяет официальную проверку требований конкретного цикла.</p><div className="form-card"><label>В какой стране вы родились?<input value={birthCountry} onChange={e => setBirthCountry(e.target.value)} placeholder="Например, Казахстан"/></label><label>Ваше гражданство (не определяет страну допуска)<input value={country} onChange={e => setCountry(e.target.value)} placeholder="Например, США"/></label><label>Какое у вас образование?<select value={education} onChange={e => setEducation(e.target.value)}><option value="">Выберите вариант</option><option value="secondary">Полное среднее образование</option><option value="higher">Высшее образование</option><option value="work">Планирую проверить квалификацию через опыт работы</option><option value="other">Другое / не уверен(а)</option></select></label><div className="notice-box"><strong>Важно о стране допуска</strong><p>Обычно она определяется страной рождения, а не гражданством или местом проживания. Возможность использовать страну рождения супруга или родителей зависит от конкретных условий программы.</p></div><button className="primary-button" onClick={() => setAuthMessage('Ответы сохранены только в этой сессии. Для официального вывода необходимо сверить список стран допуска и требования выбранного цикла.')}>Показать предварительный результат</button>{authMessage && <p className="inline-message">{authMessage}</p>}</div><p className="source-line">Официальные требования: <a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-confirm-your-qualifications.html" target="_blank" rel="noreferrer">U.S. Department of State ↗</a></p></section>}

          {section === 'photo' && <section className="page-panel"><div className="eyebrow">ТЕХНИЧЕСКАЯ ПРОВЕРКА</div><h1 className="page-title">Photo Checker</h1><p className="page-intro">Проверьте технические параметры файла. Приложение не подтверждает, что фотография соответствует всем требованиям или будет принята Госдепартаментом.</p><div className="upload-card"><div className="upload-symbol">◎</div><h2>Загрузите фотографию</h2><p>Файл обрабатывается в браузере и не отправляется на сервер.</p><label className="upload-button">Выбрать фото<input type="file" accept="image/*" onChange={e => inspectPhoto(e.target.files?.[0])}/></label>{photoMeta && <div className="file-meta"><strong>{photoMeta.name}</strong><span>{Math.round(photoMeta.size / 1024)} KB · {photoMeta.type || 'неизвестный формат'}</span></div>}{photoResult && <div className="notice-box result-box"><strong>Результат технической проверки</strong><p>{photoResult}</p></div>}</div><p className="source-line">Требования и примеры: <a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html" target="_blank" rel="noreferrer">официальные требования к фото ↗</a></p></section>}

          {section === 'preparation' && <section className="page-panel"><div className="eyebrow">ПЛАН ДЕЙСТВИЙ</div><h1 className="page-title">Подготовка заявки</h1><p className="page-intro">Отмечайте выполненные шаги. После входа прогресс будет сохраняться в вашем аккаунте.</p><div className="checklist-card"><div className="checklist-top"><div><span className="section-kicker">МОЙ ЧЕК-ЛИСТ</span><h2>{completedCount} из {tasks.length} выполнено</h2></div><div className="progress-ring">{progress}%</div></div>{tasks.map(task => <label className={`check-row ${checkedTasks.includes(task.id) ? 'checked' : ''}`} key={task.id}><input type="checkbox" checked={checkedTasks.includes(task.id)} onChange={() => toggleTask(task.id)}/><span className="check-custom">✓</span><span className="check-copy"><strong>{task.title}</strong><small>{task.detail}</small></span></label>)}{!session && <div className="notice-box">Войдите в профиль, чтобы сохранять выполненные пункты в облаке.</div>}</div></section>}

          {section === 'winner' && <section className="page-panel"><div className="eyebrow">WINNER CENTER</div><h1 className="page-title">После отбора</h1><p className="page-intro">Отбор в программе DV — не гарантия выдачи визы. В этом разделе собраны основные этапы, которые победителю нужно изучить по официальным инструкциям.</p><div className="winner-list">{[{n:'01',t:'Проверьте результат',d:'Используйте только Entrant Status Check на официальном сайте.'},{n:'02',t:'Изучите инструкции для выбранного цикла',d:'Сроки и порядок действий могут меняться от года к году.'},{n:'03',t:'Подготовьте DS-260',d:'Сверьте ответы с документами и сохраните подтверждение отправки.'},{n:'04',t:'Соберите документы',d:'Перечень зависит от страны, истории проживания и семейной ситуации.'},{n:'05',t:'Медицинский осмотр и интервью',d:'Следуйте инструкциям назначенного консульства и авторизованной клиники.'}].map(item => <div className="winner-row" key={item.n}><span>{item.n}</span><div><strong>{item.t}</strong><p>{item.d}</p></div></div>)}</div><div className="notice-box"><strong>Проверяйте консульские инструкции</strong><p>Место интервью не фиксировано для всех участников. Оно зависит от индивидуального дела и актуальных указаний Госдепартамента.</p></div><a className="primary-link" href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer">Официальный портал DV ↗</a></section>}

          {section === 'news' && <section className="page-panel"><div className="eyebrow">ПРОВЕРЕННЫЕ ОБНОВЛЕНИЯ</div><h1 className="page-title">Новости DV</h1><p className="page-intro">Здесь отображаются материалы, опубликованные администратором и снабжённые ссылкой на источник.</p>{filteredNews.length ? <div className="news-list">{filteredNews.map(item => <article className="news-card" key={item.id}><div className="news-meta">{item.category} {item.cycle ? `· ${item.cycle}` : ''} {item.published_at ? `· ${new Date(item.published_at).toLocaleDateString('ru-RU')}` : ''}</div><h2>{item.title}</h2><p>{item.summary}</p><details><summary>Читать подробнее</summary><p className="news-body">{item.body}</p>{item.source_url && <a href={item.source_url} target="_blank" rel="noreferrer">{item.source_name || 'Первоисточник'} ↗</a>}</details></article>)}</div> : <div className="empty-state"><div>◷</div><h2>Пока нет опубликованных материалов</h2><p>Новые подтверждённые обновления появятся здесь.</p></div>}</section>}

          {section === 'profile' && <section className="page-panel"><div className="eyebrow">ЛИЧНЫЙ КАБИНЕТ</div><h1 className="page-title">Мой профиль</h1><p className="page-intro">Вход и синхронизация выполняются через Telegram. Email и платная почтовая служба не нужны.</p><div className="telegram-connection-card"><div className="telegram-connection-heading"><span className="telegram-connection-mark">✈</span><div><strong>Telegram</strong><small>{session ? `${telegramUser?.first_name || session.user.user_metadata?.name || 'Пользователь'}${telegramUser?.username || session.user.user_metadata?.telegram_username ? ` · @${telegramUser?.username || session.user.user_metadata?.telegram_username}` : ''}` : 'Авторизация через Telegram'}</small></div><span className={`telegram-state ${telegramAuthStatus === 'authenticated' ? 'linked' : telegramAuthStatus === 'authenticating' || telegramAuthStatus === 'checking' ? 'linking' : telegramAuthStatus === 'error' ? 'error' : ''}`}>{telegramAuthStatus === 'authenticated' ? 'Выполнен вход' : telegramAuthStatus === 'authenticating' || telegramAuthStatus === 'checking' ? 'Проверяем' : telegramAuthStatus === 'not_telegram' ? 'Откройте Telegram' : telegramAuthStatus === 'signed_out' ? 'Вы вышли' : 'Требуется вход'}</span></div><p>{authMessage || (session ? 'Ваш профиль защищён проверкой подписи Telegram на сервере.' : 'Откройте это приложение через кнопку меню в @DVNavigatorAppBot. Данные запуска проверяются на сервере.')}</p>{session?.user?.user_metadata?.telegram_id && <p className="telegram-id-line">Telegram ID: <b>{session.user.user_metadata.telegram_id}</b></p>}</div><div className="profile-card">{session ? <><div className="signed-in"><div className="avatar large">{greeting.slice(0, 1).toUpperCase()}</div><div><strong>{telegramUser?.first_name || session.user.user_metadata?.name || greeting}</strong><small>{telegramUser?.username ? `@${telegramUser.username}` : session.user.user_metadata?.telegram_username ? `@${session.user.user_metadata.telegram_username}` : 'Аккаунт Telegram подключён'}</small></div></div><form onSubmit={saveProfile}><label>Отображаемое имя<input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Как к вам обращаться"/></label><button className="primary-button" disabled={loading}>{loading ? 'Сохранение…' : 'Сохранить профиль'}</button></form><button className="danger-link" onClick={signOut}>Выйти из аккаунта</button></> : <div className="telegram-login-panel">{telegramAuthStatus === 'not_telegram' ? <><p>Авторизация доступна при открытии Mini App внутри Telegram.</p><a className="primary-link" href="https://t.me/DVNavigatorAppBot">Открыть @DVNavigatorAppBot ↗</a></> : <><p>Подтвердите вход своим Telegram-аккаунтом. Никаких писем и кодов не требуется.</p><button className="primary-button" onClick={loginWithTelegram} disabled={loading || !supabaseConfigured}>{loading ? 'Проверяем…' : 'Войти через Telegram'}</button></>}{!supabaseConfigured && <p className="inline-message">Подключение Supabase не настроено.</p>}</div>}{authMessage && <p className="inline-message">{authMessage}</p>}</div><div className="privacy-note">Используется Telegram ID и имя профиля для входа и синхронизации. Не загружайте сканы паспорта, confirmation number и другие чувствительные документы. DV Navigator не является государственным сервисом или юридическим представителем.</div></section>}
        </div>
        <footer className="footer"><span>© {new Date().getFullYear()} DV Navigator</span><span>Независимый информационный сервис · Не аффилирован с Госдепартаментом США</span><a href="https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html" target="_blank" rel="noreferrer">Официальный источник ↗</a></footer>
      </main>

      <nav className="mobile-nav" aria-label="Навигация">
        {navItems.slice(0, 5).map(item => <button key={item.id} className={section === item.id ? 'active' : ''} onClick={() => setSection(item.id)}><span>{item.icon}</span><small>{item.label.replace('Проверка участия','Проверка').replace('Победителям','Побед.')}</small></button>)}
      </nav>
    </div>
  );
}
