'use client';

import { useEffect, useState } from 'react';
import { supabase, supabaseConfigured } from '../../lib/supabase';

const EMPTY_ARTICLE = { title: '', category: 'Официальные изменения', summary: '', body: '', cycle: 'DV-2027', source_name: 'U.S. Department of State', source_url: '', status: 'draft' };
const EMPTY_PROGRAM = { cycle: 'DV-2027', status: 'unknown', status_label: 'Требует официального подтверждения', summary: '', official_url: '', is_published: false };

export default function AdminPage() {
  const [session, setSession] = useState(null);
  const [allowed, setAllowed] = useState(false);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('news');
  const [articles, setArticles] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [articleForm, setArticleForm] = useState({ ...EMPTY_ARTICLE });
  const [programForm, setProgramForm] = useState({ ...EMPTY_PROGRAM });
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;
    supabase.auth.getSession().then(({ data }) => { if (active) setSession(data.session || null); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next || null));
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) { setAllowed(false); return; }
    let active = true;
    supabase.rpc('is_dv_admin').then(({ data, error }) => {
      if (!active) return;
      setAllowed(Boolean(data) && !error);
      if (error) setMessage(`Не удалось проверить права администратора: ${error.message}`);
      if (!data && !error) setMessage('Аккаунт вошёл, но права администратора ещё не выданы. Выполните SQL-инструкцию из файла MAKE_ADMIN.sql в проекте Supabase.');
    });
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => { if (allowed) loadData(); }, [allowed]);

  async function loadData() {
    if (!supabase) return;
    setBusy(true);
    const [newsResult, programResult] = await Promise.all([
      supabase.from('news_articles').select('*').order('updated_at', { ascending: false }).limit(100),
      supabase.from('dv_programs').select('*').order('cycle', { ascending: false }),
    ]);
    if (!newsResult.error) setArticles(newsResult.data || []);
    else setMessage(`Ошибка загрузки новостей: ${newsResult.error.message}`);
    if (!programResult.error) setPrograms(programResult.data || []);
    else setMessage(`Ошибка загрузки статусов DV: ${programResult.error.message}`);
    setBusy(false);
  }

  async function signIn(event) {
    event.preventDefault();
    if (!supabase || !email.trim()) return;
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: `${window.location.origin}/admin`, shouldCreateUser: true } });
    setBusy(false);
    setMessage(error ? error.message : 'Ссылка для входа отправлена на email. Откройте её на этом устройстве.');
  }

  async function saveArticle(event) {
    event.preventDefault();
    if (!supabase || !session?.user?.id) return;
    if (articleForm.status === 'published' && !articleForm.source_url.trim()) return setMessage('Перед публикацией добавьте ссылку на первоисточник.');
    setBusy(true);
    const now = new Date().toISOString();
    const payload = { ...articleForm, cycle: articleForm.cycle.trim() || null, source_name: articleForm.source_name.trim() || null, source_url: articleForm.source_url.trim() || null, published_at: articleForm.status === 'published' ? now : null, last_verified_at: articleForm.status === 'published' ? now : null, updated_by: session.user.id };
    const query = editingId ? supabase.from('news_articles').update(payload).eq('id', editingId) : supabase.from('news_articles').insert({ ...payload, created_by: session.user.id });
    const { error } = await query;
    setBusy(false);
    if (error) return setMessage(`Не удалось сохранить новость: ${error.message}`);
    setMessage('Новость сохранена.');
    setArticleForm({ ...EMPTY_ARTICLE }); setEditingId(null); await loadData();
  }

  function editArticle(article) {
    setArticleForm({ title: article.title || '', category: article.category || '', summary: article.summary || '', body: article.body || '', cycle: article.cycle || '', source_name: article.source_name || '', source_url: article.source_url || '', status: article.status || 'draft' });
    setEditingId(article.id); setTab('news'); window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function saveProgram(event) {
    event.preventDefault();
    if (!supabase || !session?.user?.id) return;
    setBusy(true);
    const payload = { ...programForm, updated_by: session.user.id, last_verified_at: programForm.is_published ? new Date().toISOString() : null };
    const { error } = await supabase.from('dv_programs').upsert(payload, { onConflict: 'cycle' });
    setBusy(false);
    if (error) return setMessage(`Не удалось сохранить статус: ${error.message}`);
    setMessage('Статус программы сохранён.'); setProgramForm({ ...EMPTY_PROGRAM }); await loadData();
  }

  async function deleteArticle(id) {
    if (!supabase || !window.confirm('Удалить эту новость?')) return;
    const { error } = await supabase.from('news_articles').delete().eq('id', id);
    setMessage(error ? error.message : 'Новость удалена.');
    await loadData();
  }

  async function signOut() { await supabase?.auth.signOut(); setAllowed(false); setMessage('Вы вышли из аккаунта.'); }

  return (
    <main className="admin-shell">
      <header className="admin-top"><a href="/" className="admin-brand"><span className="brand-mark">DV</span><span><b>DV Navigator</b><small>ADMINISTRATION</small></span></a><a href="/" className="admin-back">← Вернуться в приложение</a></header>
      <div className="admin-content">
        <div className="eyebrow">УПРАВЛЕНИЕ ПЛАТФОРМОЙ</div><h1 className="admin-title">Административная панель</h1><p className="admin-intro">Новости, программные статусы и публикации. Права доступа проверяются серверной базой Supabase.</p>
        {!supabaseConfigured && <div className="admin-alert">Сначала подключите новый проект Supabase через переменные окружения.</div>}
        {!session && <form className="admin-login" onSubmit={signIn}><h2>Вход администратора</h2><p>Введите email, привязанный к вашему аккаунту. Мы отправим одноразовую ссылку для входа.</p><label>Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></label><button className="primary-button" disabled={!supabaseConfigured || busy}>{busy ? 'Отправляем…' : 'Отправить ссылку'}</button></form>}
        {session && !allowed && <div className="admin-alert"><b>{session.user.email}</b><p>{message || 'Проверяем права администратора…'}</p><button className="secondary-button" onClick={signOut}>Выйти</button></div>}
        {session && allowed && <>
          <div className="admin-userbar"><span>Вы вошли как <b>{session.user.email}</b></span><div><button className="secondary-button" onClick={loadData} disabled={busy}>↻ Обновить</button><button className="secondary-button" onClick={signOut}>Выйти</button></div></div>
          <div className="admin-tabs"><button className={tab === 'news' ? 'active' : ''} onClick={() => setTab('news')}>Новости</button><button className={tab === 'programs' ? 'active' : ''} onClick={() => setTab('programs')}>Статусы DV</button></div>
          {tab === 'news' && <div className="admin-layout"><form className="admin-form" onSubmit={saveArticle}><h2>{editingId ? 'Редактировать новость' : 'Новая новость'}</h2><label>Заголовок<input required maxLength={180} value={articleForm.title} onChange={e => setArticleForm(v => ({ ...v, title: e.target.value }))}/></label><div className="admin-two"><label>Категория<input required value={articleForm.category} onChange={e => setArticleForm(v => ({ ...v, category: e.target.value }))}/></label><label>Цикл DV<input value={articleForm.cycle} onChange={e => setArticleForm(v => ({ ...v, cycle: e.target.value }))}/></label></div><label>Краткое описание<textarea required rows="3" value={articleForm.summary} onChange={e => setArticleForm(v => ({ ...v, summary: e.target.value }))}/></label><label>Текст новости<textarea required rows="7" value={articleForm.body} onChange={e => setArticleForm(v => ({ ...v, body: e.target.value }))}/></label><div className="admin-two"><label>Источник<input value={articleForm.source_name} onChange={e => setArticleForm(v => ({ ...v, source_name: e.target.value }))}/></label><label>Ссылка на источник<input type="url" value={articleForm.source_url} onChange={e => setArticleForm(v => ({ ...v, source_url: e.target.value }))}/></label></div><label>Статус<select value={articleForm.status} onChange={e => setArticleForm(v => ({ ...v, status: e.target.value }))}><option value="draft">Черновик</option><option value="published">Опубликовано</option><option value="archived">Архив</option></select></label><div className="admin-actions"><button className="primary-button" disabled={busy}>{busy ? 'Сохранение…' : editingId ? 'Сохранить изменения' : 'Создать новость'}</button><button type="button" className="secondary-button" onClick={() => { setArticleForm({ ...EMPTY_ARTICLE }); setEditingId(null); }}>Очистить</button></div></form><section className="admin-list"><h2>Материалы ({articles.length})</h2>{articles.map(article => <article className="admin-item" key={article.id}><div><span className={`state-badge state-${article.status}`}>{article.status}</span><strong>{article.title}</strong><small>{article.cycle || 'Без цикла'} · {article.category}</small></div><div className="admin-item-actions"><button onClick={() => editArticle(article)}>Изменить</button><button onClick={() => deleteArticle(article.id)}>Удалить</button></div></article>)}{!articles.length && <p className="muted">Новостей пока нет.</p>}</section></div>}
          {tab === 'programs' && <div className="admin-layout"><form className="admin-form" onSubmit={saveProgram}><h2>Статус программы</h2><label>Цикл DV<input required value={programForm.cycle} onChange={e => setProgramForm(v => ({ ...v, cycle: e.target.value }))}/></label><label>Ключ статуса<select value={programForm.status} onChange={e => setProgramForm(v => ({ ...v, status: e.target.value }))}><option value="unknown">Не подтверждён</option><option value="registration_open">Регистрация открыта</option><option value="registration_closed">Регистрация завершена</option><option value="results_available">Результаты доступны</option><option value="visa_issuance_paused">Выдача виз приостановлена</option></select></label><label>Отображаемая подпись<input required value={programForm.status_label} onChange={e => setProgramForm(v => ({ ...v, status_label: e.target.value }))}/></label><label>Краткое пояснение<textarea rows="4" value={programForm.summary} onChange={e => setProgramForm(v => ({ ...v, summary: e.target.value }))}/></label><label>Официальный источник<input type="url" value={programForm.official_url} onChange={e => setProgramForm(v => ({ ...v, official_url: e.target.value }))}/></label><label className="checkbox-label"><input type="checkbox" checked={programForm.is_published} onChange={e => setProgramForm(v => ({ ...v, is_published: e.target.checked }))}/> Показывать пользователям</label><button className="primary-button" disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить статус'}</button></form><section className="admin-list"><h2>Добавленные циклы ({programs.length})</h2>{programs.map(program => <article className="admin-item" key={program.id}><div><strong>{program.cycle}</strong><small>{program.status_label} · {program.is_published ? 'Опубликован' : 'Скрыт'}</small></div><button onClick={() => { setProgramForm({ cycle: program.cycle, status: program.status, status_label: program.status_label, summary: program.summary || '', official_url: program.official_url || '', is_published: program.is_published }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Изменить</button></article>)}</section></div>}
        </>}
        {message && <p className="admin-message">{message}</p>}
      </div>
    </main>
  );
}
