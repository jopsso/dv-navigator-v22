'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase, supabaseConfigured } from '../../lib/supabase';
import { signInWithTelegram } from '../../lib/telegram-auth';
import { COUNTRIES } from '../../lib/countries.mjs';
import DvSourceMonitorPanel from './DvSourceMonitorPanel';
import DvReportImporter from './DvReportImporter';
import DvEditorialQueue from './DvEditorialQueue';

const VALID_COUNTRY_CODES = new Set(COUNTRIES.map(country => country.code));

const EMPTY_ARTICLE = { title: '', category: 'Официальные изменения', summary: '', body: '', cycle: 'DV-2027', source_name: 'U.S. Department of State', source_url: '', sourceVerified: false, status: 'draft' };
const EMPTY_PROGRAM = { cycle: 'DV-2027', status: 'unknown', status_label: 'Требует официального подтверждения', summary: '', official_url: '', sourceVerified: false, is_published: false };
const DV_CYCLE_OPTIONS = ['DV-2027', 'DV-2028'];
const isOfficialGovernmentSource = value => {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' && url.hostname.toLowerCase().endsWith('.gov');
  } catch {
    return false;
  }
};

export default function AdminPage() {
  const [session, setSession] = useState(null);
  const [allowed, setAllowed] = useState(false);
  const [telegramStatus, setTelegramStatus] = useState('checking');
  const [telegramUser, setTelegramUser] = useState(null);
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('news');
  const [articles, setArticles] = useState([]);
  const [editorialSchemaReady, setEditorialSchemaReady] = useState(false);
  const [programs, setPrograms] = useState([]);
  const [countryLists, setCountryLists] = useState([]);
  const [countryListForm, setCountryListForm] = useState({ cycle: 'DV-2027', excludedCodes: '', sourceUrl: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html', notes: '', isVerified: false });
  const [articleForm, setArticleForm] = useState({ ...EMPTY_ARTICLE });
  const [programForm, setProgramForm] = useState({ ...EMPTY_PROGRAM });
  const [editingId, setEditingId] = useState(null);
  const [editRequest, setEditRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const articleFormRef = useRef(null);
  const articleTitleInputRef = useRef(null);

  useEffect(() => {
    if (!editingId) return undefined;
    const frame = window.requestAnimationFrame(() => {
      articleFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      articleTitleInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingId, editRequest]);

  useEffect(() => {
    if (!supabase) {
      setTelegramStatus('error');
      setMessage('Supabase не подключён.');
      return undefined;
    }
    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      if (active) setSession(next || null);
    });

    async function bootAdminAuth() {
      const telegramApp = window.Telegram?.WebApp;
      telegramApp?.ready?.();
      telegramApp?.expand?.();
      if (!telegramApp?.initData) {
        setTelegramStatus('not_telegram');
        setMessage('Откройте Admin Panel внутри Telegram: @DVNavigatorAppBot → «Открыть DV Navigator» → Администрирование.');
        const { data } = await supabase.auth.getSession();
        if (active && data?.session && data.session.user?.user_metadata?.auth_provider !== 'telegram') {
          await supabase.auth.signOut();
        }
        return;
      }

      setTelegramStatus('authenticating');
      setMessage('Проверяем аккаунт Telegram…');
      const result = await signInWithTelegram(supabase);
      if (!active) return;
      if (!result.ok) {
        setTelegramStatus('error');
        setMessage(result.error || 'Не удалось войти через Telegram.');
        return;
      }
      setTelegramUser(result.telegram);
      setSession(result.session);
      setTelegramStatus('authenticated');
      setMessage('Вход через Telegram выполнен. Проверяем права администратора…');
    }

    bootAdminAuth();
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) { setAllowed(false); return; }
    let active = true;
    supabase.rpc('is_dv_admin').then(({ data, error }) => {
      if (!active) return;
      setAllowed(Boolean(data) && !error);
      if (error) setMessage(`Не удалось проверить права администратора: ${error.message}`);
      if (!data && !error) setMessage('Telegram-вход выполнен, но этому Telegram ID ещё не выданы права администратора. Выполните MAKE_ADMIN_TELEGRAM.sql в Supabase.');
    });
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => { if (allowed) loadData(); }, [allowed]);

  async function loadData() {
    if (!supabase) return;
    setBusy(true);
    const [newsResult, programResult, countryResult] = await Promise.all([
      supabase.from('news_articles').select('*').order('updated_at', { ascending: false }).limit(100),
      supabase.from('dv_programs').select('*').order('cycle', { ascending: false }),
      supabase.from('dv_cycle_country_lists').select('*').order('cycle', { ascending: false }),
    ]);
    if (!newsResult.error) setArticles(newsResult.data || []);
    else setMessage(`Ошибка загрузки новостей: ${newsResult.error.message}`);
    if (!programResult.error) setPrograms(programResult.data || []);
    else setMessage(`Ошибка загрузки статусов DV: ${programResult.error.message}`);
    if (!countryResult.error) setCountryLists(countryResult.data || []);
    else setMessage(`Ошибка загрузки списков стран: ${countryResult.error.message}. Выполните миграцию ELIGIBILITY_CHECKER.sql.`);
    setBusy(false);
  }

  async function saveArticle(event) {
    event.preventDefault();
    if (!supabase || !session?.user?.id) return;
    const sourceUrl = articleForm.source_url.trim();
    if (articleForm.status === 'published' && !sourceUrl) return setMessage('Перед публикацией добавьте ссылку на официальный первоисточник.');
    if (articleForm.status === 'published' && !isOfficialGovernmentSource(sourceUrl)) return setMessage('Для публикации используйте HTTPS-ссылку на официальный государственный домен .gov.');
    if (articleForm.status === 'published' && !articleForm.sourceVerified) return setMessage('Перед публикацией подтвердите, что вы лично сверили материал с официальным источником.');
    setBusy(true);
    const now = new Date().toISOString();
    const existing = editingId ? articles.find(item => item.id === editingId) : null;

    // Keep an immutable archived copy before changing an existing item.
    if (existing) {
      const revision = {
        title: existing.title,
        category: existing.category,
        summary: existing.summary || '',
        body: existing.body || '',
        cycle: existing.cycle || null,
        source_name: existing.source_name || null,
        source_url: existing.source_url || null,
        status: 'archived',
        published_at: existing.published_at || null,
        last_verified_at: existing.last_verified_at || null,
        ...(editorialSchemaReady ? {
          priority: existing.priority || 'normal',
          editorial_status: existing.editorial_status || (existing.status === 'published' ? 'published' : 'needs_review'),
        } : {}),
        created_by: existing.created_by || session.user.id,
        updated_by: session.user.id,
      };
      const { error: revisionError } = await supabase.from('news_articles').insert(revision);
      if (revisionError) {
        setBusy(false);
        return setMessage(`Не удалось сохранить предыдущую редакцию в архив: ${revisionError.message}. Текущая новость не изменена.`);
      }
    }

    const payload = {
      title: articleForm.title.trim(),
      category: articleForm.category.trim(),
      summary: articleForm.summary.trim(),
      body: articleForm.body.trim(),
      cycle: articleForm.cycle.trim() || null,
      source_name: articleForm.source_name.trim() || null,
      source_url: sourceUrl || null,
      status: articleForm.status,
      published_at: articleForm.status === 'published'
        ? (existing?.status === 'published' ? existing.published_at || now : now)
        : null,
      last_verified_at: articleForm.status === 'published' && articleForm.sourceVerified ? now : null,
      ...(editorialSchemaReady ? {
        priority: existing?.priority || 'normal',
        editorial_status: articleForm.status === 'published' ? 'published' : 'needs_review',
      } : {}),
      updated_by: session.user.id,
      updated_at: now,
    };
    const query = editingId
      ? supabase.from('news_articles').update(payload).eq('id', editingId)
      : supabase.from('news_articles').insert({ ...payload, created_by: session.user.id });
    const { error } = await query;
    setBusy(false);
    if (error) return setMessage(`Не удалось сохранить новость: ${error.message}`);
    setMessage(existing ? 'Новость обновлена. Предыдущая редакция сохранена в архиве.' : 'Новость сохранена.');
    setArticleForm({ ...EMPTY_ARTICLE }); setEditingId(null); await loadData();
  }

  function editArticle(article) {
    setArticleForm({
      title: article.title || '',
      category: article.category || '',
      summary: article.summary || '',
      body: article.body || '',
      cycle: article.cycle || '',
      source_name: article.source_name || '',
      source_url: article.source_url || '',
      sourceVerified: false,
      status: article.status || 'draft',
    });
    setEditingId(article.id); setTab('news'); setEditRequest(value => value + 1);
  }

  async function saveProgram(event) {
    event.preventDefault();
    if (!supabase || !session?.user?.id) return;
    const sourceUrl = String(programForm.official_url || '').trim();
    if (programForm.is_published && !sourceUrl) return setMessage('Перед публикацией статуса добавьте официальный первоисточник.');
    if (programForm.is_published && !isOfficialGovernmentSource(sourceUrl)) return setMessage('Для опубликованного статуса используйте HTTPS-ссылку на государственный домен .gov.');
    if (programForm.is_published && !programForm.sourceVerified) return setMessage('Подтвердите ручную сверку статуса с официальной публикацией.');
    setBusy(true);
    const now = new Date().toISOString();
    const existing = programs.find(item => item.cycle === programForm.cycle);
    const changed = !existing
      || existing.status !== programForm.status
      || existing.status_label !== programForm.status_label
      || existing.summary !== programForm.summary
      || existing.official_url !== sourceUrl
      || existing.is_published !== Boolean(programForm.is_published);
    const payload = {
      cycle: programForm.cycle.trim(),
      status: programForm.status,
      status_label: programForm.status_label.trim(),
      summary: programForm.summary.trim(),
      official_url: sourceUrl || null,
      is_published: Boolean(programForm.is_published),
      updated_by: session.user.id,
      last_verified_at: programForm.is_published && programForm.sourceVerified ? now : null,
      updated_at: now,
    };
    const { error } = await supabase.from('dv_programs').upsert(payload, { onConflict: 'cycle' });
    if (error) {
      setBusy(false);
      return setMessage(`Не удалось сохранить статус: ${error.message}`);
    }

    // A verified, changed program status becomes a dated item in the public update feed.
    if (changed && payload.is_published && payload.last_verified_at) {
      const { error: feedError } = await supabase.from('news_articles').insert({
        title: `Статус программы ${payload.cycle}: ${payload.status_label}`,
        category: 'Официальный статус программы',
        summary: payload.summary || 'Опубликовано подтверждённое обновление статуса программы Diversity Visa.',
        body: payload.summary || payload.status_label,
        cycle: payload.cycle,
        source_name: 'U.S. Department of State',
        source_url: payload.official_url,
        status: 'published',
        published_at: now,
        last_verified_at: now,
        created_by: session.user.id,
        updated_by: session.user.id,
      });
      if (feedError) {
        setBusy(false);
        setMessage(`Статус цикла сохранён и опубликован, но запись в ленту не добавлена: ${feedError.message}`);
        await loadData();
        return;
      }
    }
    setBusy(false);
    setMessage(changed && payload.is_published ? 'Статус сохранён. Обновление добавлено в официальную ленту.' : 'Статус программы сохранён.');
    setProgramForm({ ...EMPTY_PROGRAM }); await loadData();
  }

  async function saveCountryList(event) {
    event.preventDefault();
    if (!supabase || !session?.user?.id) return;
    const codes = [...new Set(countryListForm.excludedCodes.split(/[\s,;]+/).map(code => code.trim().toUpperCase()).filter(Boolean))];
    const invalidCodes = codes.filter(code => !/^[A-Z]{2}$/.test(code) || !VALID_COUNTRY_CODES.has(code));
    if (invalidCodes.length) return setMessage(`Неизвестные или некорректные коды стран: ${invalidCodes.join(', ')}. Используйте существующие двухбуквенные коды из списка ISO 3166-1 alpha-2.`);
    if (countryListForm.isVerified && codes.length === 0) return setMessage('Нельзя подтвердить пустой список исключений. Сначала проверьте официальный перечень для этого цикла.');
    if (countryListForm.isVerified && !countryListForm.sourceUrl.trim().startsWith('https://travel.state.gov/')) {
      return setMessage('Для подтверждённого списка укажите первоисточник на travel.state.gov.');
    }
    if (countryListForm.isVerified && !window.confirm(`Подтверждаете, что полный список исключённых стран для ${countryListForm.cycle} сверен с официальными инструкциями именно этого цикла?`)) return;
    setBusy(true);
    const payload = {
      cycle: countryListForm.cycle,
      excluded_country_codes: codes,
      is_verified: countryListForm.isVerified,
      source_url: countryListForm.sourceUrl.trim() || null,
      notes: countryListForm.notes.trim() || null,
      last_verified_at: countryListForm.isVerified ? new Date().toISOString() : null,
      updated_by: session.user.id,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('dv_cycle_country_lists').upsert(payload, { onConflict: 'cycle' });
    setBusy(false);
    if (error) return setMessage(`Не удалось сохранить список стран: ${error.message}`);
    setMessage(`Список стран для ${countryListForm.cycle} сохранён.`);
    await loadData();
  }

  function editCountryList(item) {
    setCountryListForm({
      cycle: item.cycle,
      excludedCodes: (item.excluded_country_codes || []).join(', '),
      sourceUrl: item.source_url || '',
      notes: item.notes || '',
      isVerified: Boolean(item.is_verified),
    });
    setTab('countries');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteArticle(id) {
    if (!supabase || !window.confirm('Удалить эту новость?')) return;
    const { error } = await supabase.from('news_articles').delete().eq('id', id);
    setMessage(error ? error.message : 'Новость удалена.');
    await loadData();
  }

  async function signInAgain() {
    if (!supabase) return;
    setBusy(true);
    const result = await signInWithTelegram(supabase);
    setBusy(false);
    if (!result.ok) { setMessage(result.error); return; }
    setTelegramUser(result.telegram);
    setSession(result.session);
    setTelegramStatus('authenticated');
    setMessage('Вход через Telegram выполнен.');
  }

  async function signOut() { await supabase?.auth.signOut(); setAllowed(false); setMessage('Вы вышли из аккаунта Telegram.'); }

  return (
    <main className="admin-shell">
      <header className="admin-top"><a href="/" className="admin-brand"><span className="brand-mark">DV</span><span><b>DV Navigator</b><small>ADMINISTRATION</small></span></a><a href="/" className="admin-back">← Вернуться в приложение</a></header>
      <div className="admin-content">
        <div className="eyebrow">УПРАВЛЕНИЕ ПЛАТФОРМОЙ</div><h1 className="admin-title">Административная панель</h1><p className="admin-intro">Новости, программные статусы и публикации. Права доступа проверяются серверной базой Supabase.</p>
        {!supabaseConfigured && <div className="admin-alert">Сначала подключите новый проект Supabase через переменные окружения.</div>}
        {!session && <div className="admin-login"><h2>Вход администратора</h2><p>{telegramStatus === 'not_telegram' ? 'Для безопасного входа откройте Mini App в Telegram через кнопку меню бота.' : telegramStatus === 'authenticating' || telegramStatus === 'checking' ? 'Подтверждаем ваш Telegram-профиль…' : 'Войдите через Telegram. Email и почта не нужны.'}</p>{telegramStatus === 'not_telegram' ? <a className="primary-link" href="https://t.me/DVNavigatorAppBot">Открыть @DVNavigatorAppBot ↗</a> : <button className="primary-button" onClick={signInAgain} disabled={!supabaseConfigured || busy}>{busy ? 'Проверяем…' : 'Повторить вход через Telegram'}</button>}</div>}
        {session && !allowed && <div className="admin-alert"><b>{session.user.user_metadata?.name || telegramUser?.first_name || 'Пользователь Telegram'}</b><p>{message || 'Проверяем права администратора…'}</p>{session.user.user_metadata?.telegram_id && <><p>Ваш Telegram ID: <b>{session.user.user_metadata.telegram_id}</b></p><p>Чтобы выдать себе права администратора, откройте файл <b>MAKE_ADMIN_TELEGRAM.sql</b>, замените в нём YOUR_TELEGRAM_ID на этот номер и выполните запрос в Supabase → SQL Editor.</p></>}<button className="secondary-button" onClick={async () => { const { data } = await supabase.rpc('is_dv_admin'); setAllowed(Boolean(data)); if (data) { setMessage('Права администратора подтверждены.'); } else { setMessage('Права пока не найдены. Проверьте, что SQL выполнен для правильного Telegram ID.'); } }}>Проверить права</button><button className="secondary-button" onClick={signOut}>Выйти</button></div>}
        {session && allowed && <>
          <div className="admin-userbar"><span>Вы вошли как <b>{session.user.user_metadata?.name || telegramUser?.first_name || 'Пользователь Telegram'}</b> · Telegram ID: {session.user.user_metadata?.telegram_id || '—'}</span><div><a className="secondary-button" href="/admin/analytics">Аналитика ↗</a><a className="secondary-button" href="/admin/payments">Тарифы и платежи ↗</a><a className="secondary-button" href="/admin/refunds">Refund Center ↗</a><button className="secondary-button" onClick={loadData} disabled={busy}>↻ Обновить</button><button className="secondary-button" onClick={signOut}>Выйти</button></div></div>
          <div className="admin-tabs"><button className={tab === 'news' ? 'active' : ''} onClick={() => setTab('news')}>Новости</button><button className={tab === 'programs' ? 'active' : ''} onClick={() => setTab('programs')}>Статусы DV</button><button className={tab === 'countries' ? 'active' : ''} onClick={() => setTab('countries')}>Страны допуска</button></div>
          {tab === 'news' && <><DvSourceMonitorPanel accessToken={session?.access_token || ''} onRefresh={loadData} /><DvReportImporter supabaseClient={supabase} userId={session.user.id} existingArticles={articles} onImported={loadData} editorialSchemaReady={editorialSchemaReady} /><DvEditorialQueue supabaseClient={supabase} articles={articles} userId={session.user.id} onRefresh={loadData} onEdit={editArticle} onSchemaReady={setEditorialSchemaReady} /><div className="admin-layout"><form ref={articleFormRef} className={editingId ? "admin-form admin-form-editing" : "admin-form"} onSubmit={saveArticle}><h2>{editingId ? 'Редактировать новость' : 'Новая новость'}</h2>{editingId && <p className="admin-editing-banner" role="status">Вы редактируете существующий материал. После сохранения предыдущая редакция останется в архиве.</p>}<label>Заголовок<input ref={articleTitleInputRef} required maxLength={180} value={articleForm.title} onChange={e => setArticleForm(v => ({ ...v, title: e.target.value }))}/></label><div className="admin-two"><label>Категория<input required value={articleForm.category} onChange={e => setArticleForm(v => ({ ...v, category: e.target.value }))}/></label><label>Цикл DV<select value={articleForm.cycle || ''} onChange={e => setArticleForm(v => ({ ...v, cycle: e.target.value }))}><option value="">Без привязки к циклу</option>{articleForm.cycle && !DV_CYCLE_OPTIONS.includes(articleForm.cycle) && <option value={articleForm.cycle}>{articleForm.cycle} (текущий)</option>}{DV_CYCLE_OPTIONS.map(cycle => <option key={cycle} value={cycle}>{cycle}</option>)}</select></label></div><label>Краткое описание<textarea required rows="3" value={articleForm.summary} onChange={e => setArticleForm(v => ({ ...v, summary: e.target.value }))}/></label><label>Текст новости<textarea required rows="7" value={articleForm.body} onChange={e => setArticleForm(v => ({ ...v, body: e.target.value }))}/></label><div className="admin-two"><label>Источник<input value={articleForm.source_name} onChange={e => setArticleForm(v => ({ ...v, source_name: e.target.value }))}/></label><label>Ссылка на источник<input type="url" value={articleForm.source_url} onChange={e => setArticleForm(v => ({ ...v, source_url: e.target.value }))}/></label></div><label>Статус<select value={articleForm.status} onChange={e => setArticleForm(v => ({ ...v, status: e.target.value }))}><option value="draft">Черновик</option><option value="published">Опубликовано</option><option value="archived">Архив</option></select></label><label className="checkbox-label verification-checkbox"><input type="checkbox" checked={articleForm.sourceVerified} onChange={e => setArticleForm(v => ({ ...v, sourceVerified: e.target.checked }))}/> Я лично сверил(а) текст с указанной официальной публикацией</label><p className="admin-field-note">Публикация доступна только после подтверждения источника. Предыдущая редакция сохраняется в архиве при каждом изменении.</p><div className="admin-actions"><button className="primary-button" disabled={busy}>{busy ? 'Сохранение…' : editingId ? 'Сохранить изменения' : 'Создать новость'}</button><button type="button" className="secondary-button" onClick={() => { setArticleForm({ ...EMPTY_ARTICLE }); setEditingId(null); }}>{editingId ? 'Отменить редактирование' : 'Очистить'}</button></div></form></div></>}
          {tab === 'programs' && <div className="admin-layout"><form className="admin-form" onSubmit={saveProgram}><h2>Статус программы</h2><label>Цикл DV<select required value={programForm.cycle || ''} onChange={e => setProgramForm(v => ({ ...v, cycle: e.target.value }))}><option value="">Выберите цикл DV</option>{programForm.cycle && !DV_CYCLE_OPTIONS.includes(programForm.cycle) && <option value={programForm.cycle}>{programForm.cycle} (текущий)</option>}{DV_CYCLE_OPTIONS.map(cycle => <option key={cycle} value={cycle}>{cycle}</option>)}</select></label><label>Ключ статуса<select value={programForm.status} onChange={e => setProgramForm(v => ({ ...v, status: e.target.value }))}><option value="unknown">Не подтверждён</option><option value="registration_open">Регистрация открыта</option><option value="registration_closed">Регистрация завершена</option><option value="results_available">Результаты доступны</option><option value="visa_issuance_paused">Выдача виз приостановлена</option></select></label><label>Отображаемая подпись<input required value={programForm.status_label} onChange={e => setProgramForm(v => ({ ...v, status_label: e.target.value }))}/></label><label>Краткое пояснение<textarea rows="4" value={programForm.summary} onChange={e => setProgramForm(v => ({ ...v, summary: e.target.value }))}/></label><label>Официальный источник<input type="url" value={programForm.official_url} onChange={e => setProgramForm(v => ({ ...v, official_url: e.target.value }))}/></label><label className="checkbox-label"><input type="checkbox" checked={programForm.is_published} onChange={e => setProgramForm(v => ({ ...v, is_published: e.target.checked }))}/> Показывать пользователям</label><label className="checkbox-label verification-checkbox"><input type="checkbox" checked={programForm.sourceVerified} onChange={e => setProgramForm(v => ({ ...v, sourceVerified: e.target.checked }))}/> Я лично проверил(а) этот статус по официальному источнику</label><p className="admin-field-note">Публикуемый статус должен иметь HTTPS-первоисточник на домене .gov. Подтверждённое изменение автоматически попадёт в ленту обновлений.</p><button className="primary-button" disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить статус'}</button></form><section className="admin-list"><h2>Добавленные циклы ({programs.length})</h2>{programs.map(program => <article className="admin-item" key={program.id}><div><strong>{program.cycle}</strong><small>{program.status_label} · {program.is_published ? 'Опубликован' : 'Скрыт'} · {program.last_verified_at ? `Проверено ${new Date(program.last_verified_at).toLocaleDateString('ru-RU')}` : 'Не подтверждён'}</small></div><button onClick={() => { setProgramForm({ cycle: program.cycle, status: program.status, status_label: program.status_label, summary: program.summary || '', official_url: program.official_url || '', sourceVerified: false, is_published: program.is_published }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Изменить</button></article>)}</section></div>}
          {tab === 'countries' && <div className="admin-layout"><form className="admin-form" onSubmit={saveCountryList}><h2>Список стран допуска</h2><p className="muted">Внесите полный перечень стран, natives которых не допускаются к выбранному циклу. Если список ещё не сверен целиком, не включайте подтверждение — пользовательский Checker покажет «Требуется проверка».</p><label>Цикл DV<select value={countryListForm.cycle} onChange={e => setCountryListForm({ cycle: e.target.value, excludedCodes: '', sourceUrl: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html', notes: '', isVerified: false })}><option value="DV-2027">DV-2027</option><option value="DV-2028">DV-2028</option></select></label><label>Коды исключённых стран (ISO alpha-2)<textarea rows="5" value={countryListForm.excludedCodes} onChange={e => setCountryListForm(v => ({ ...v, excludedCodes: e.target.value }))} placeholder="Двухбуквенные коды, через запятую или с новой строки"/><small className="muted">Указывайте только коды стран из официального списка исключений для этого конкретного цикла.</small></label><label>Официальная ссылка<input required type="url" value={countryListForm.sourceUrl} onChange={e => setCountryListForm(v => ({ ...v, sourceUrl: e.target.value }))}/></label><label>Заметка администратора<textarea rows="3" value={countryListForm.notes} onChange={e => setCountryListForm(v => ({ ...v, notes: e.target.value }))} placeholder="Например, дата проверки и особенности территорий"/></label><label className="checkbox-label"><input type="checkbox" checked={countryListForm.isVerified} onChange={e => setCountryListForm(v => ({ ...v, isVerified: e.target.checked }))}/> Полный список сверён с официальными инструкциями этого цикла</label><div className="admin-alert">Важно: если поставить отметку подтверждения при неполном списке, страны, которые не внесены в список исключений, будут трактоваться Checker как предварительно допустимые. Не подтверждайте список, пока не проверили его полностью.</div><div className="admin-actions"><button className="primary-button" disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить список стран'}</button><button type="button" className="secondary-button" onClick={() => setCountryListForm({ cycle: 'DV-2027', excludedCodes: '', sourceUrl: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html', notes: '', isVerified: false })}>Очистить форму</button></div></form><section className="admin-list"><h2>Списки по циклам ({countryLists.length})</h2>{countryLists.map(item => <article className="admin-item" key={item.cycle}><div><strong>{item.cycle}</strong><small>{item.is_verified ? 'Проверен' : 'Не подтверждён'} · Исключений: {(item.excluded_country_codes || []).length}</small>{item.last_verified_at && <small>Проверен: {new Date(item.last_verified_at).toLocaleDateString('ru-RU')}</small>}</div><button type="button" onClick={() => editCountryList(item)}>Изменить</button></article>)}{!countryLists.length && <p className="muted">Списки циклов не найдены. Проверьте миграцию Eligibility Checker.</p>}</section></div>}
        </>}
        {message && <p className="admin-message">{message}</p>}
      </div>
    </main>
  );
}
