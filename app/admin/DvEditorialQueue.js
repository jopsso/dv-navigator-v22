'use client';

import { useEffect, useMemo, useState } from 'react';
import { canTransitionEditorial, isOfficialGovernmentSource, isWithinEditorialDateRange, sortEditorialArticles, summarizeEditorialQueue } from '../../lib/dv-editorial.mjs';

const STATUS_LABELS = { needs_review: 'На проверке', verified: 'Проверено', ready_to_publish: 'Готово к публикации', published: 'Опубликовано' };
const PRIORITY_LABELS = { critical: 'Critical', high: 'High', normal: 'Normal' };
const EVENT_LABELS = {
  created: 'Материал добавлен',
  revision_archived: 'Предыдущая редакция отправлена в архив',
  priority_changed: 'Изменён приоритет',
  editorial_status_changed: 'Изменён редакционный этап',
  publication_status_changed: 'Изменён статус публикации',
  published: 'Материал опубликован',
  unpublished: 'Материал снят с публикации',
  content_updated: 'Обновлено содержание',
};

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
}
function describeEvent(event) {
  const changes = [];
  if (event.old_priority !== event.new_priority && event.new_priority) changes.push('Приоритет: ' + (PRIORITY_LABELS[event.old_priority] || event.old_priority || '—') + ' → ' + PRIORITY_LABELS[event.new_priority]);
  if (event.old_editorial_status !== event.new_editorial_status && event.new_editorial_status) changes.push('Этап: ' + (STATUS_LABELS[event.old_editorial_status] || event.old_editorial_status || '—') + ' → ' + STATUS_LABELS[event.new_editorial_status]);
  if (event.old_publication_status !== event.new_publication_status && event.new_publication_status) changes.push('Публикация: ' + (event.old_publication_status || '—') + ' → ' + event.new_publication_status);
  return changes.join(' · ');
}

export default function DvEditorialQueue({ supabaseClient, articles = [], userId, onRefresh, onEdit, onSchemaReady }) {
  const [schemaReady, setSchemaReady] = useState(false);
  const [schemaError, setSchemaError] = useState('');
  const [checkingSchema, setCheckingSchema] = useState(false);
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [filterCycle, setFilterCycle] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [historyByArticle, setHistoryByArticle] = useState({});
  const [historyLoadingId, setHistoryLoadingId] = useState('');

  async function checkSchema() {
    if (!supabaseClient) return;
    setCheckingSchema(true);
    const { error } = await supabaseClient.from('news_articles').select('id,priority,editorial_status').limit(1);
    const ready = !error;
    setSchemaReady(ready);
    setSchemaError(error?.message || '');
    onSchemaReady?.(ready);
    setCheckingSchema(false);
  }

  useEffect(() => {
    let active = true;
    async function verifySchema() {
      if (!supabaseClient) return;
      const { error } = await supabaseClient.from('news_articles').select('id,priority,editorial_status').limit(1);
      if (!active) return;
      const ready = !error;
      setSchemaReady(ready);
      setSchemaError(error?.message || '');
      onSchemaReady?.(ready);
    }
    verifySchema();
    return () => { active = false; };
  }, [supabaseClient, onSchemaReady]);

  const activeArticles = useMemo(() => articles.filter(article => article.status !== 'archived'), [articles]);
  const summary = useMemo(() => summarizeEditorialQueue(activeArticles), [activeArticles]);
  const cycles = useMemo(() => [...new Set(activeArticles.map(article => article.cycle).filter(Boolean))].sort().reverse(), [activeArticles]);
  const visibleArticles = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase('ru-RU');
    const filtered = activeArticles.filter(article => {
      const stage = article.status === 'published' ? 'published' : (article.editorial_status || 'needs_review');
      if (filterStatus !== 'all' && stage !== filterStatus) return false;
      if (filterPriority !== 'all' && article.priority !== filterPriority) return false;
      if (filterCycle !== 'all' && article.cycle !== filterCycle) return false;
      if (!isWithinEditorialDateRange(article, dateFrom, dateTo)) return false;
      if (normalized) {
        const haystack = [article.title, article.summary, article.body, article.source_name, article.cycle].filter(Boolean).join(' ').toLocaleLowerCase('ru-RU');
        if (!haystack.includes(normalized)) return false;
      }
      return true;
    });
    return sortEditorialArticles(filtered);
  }, [activeArticles, filterStatus, filterPriority, filterCycle, dateFrom, dateTo, search]);

  async function updateArticle(article, patch, successMessage) {
    if (!supabaseClient || busyId) return false;
    setBusyId(article.id);
    setNotice('');
    const { error } = await supabaseClient.from('news_articles').update({
      ...patch,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    }).eq('id', article.id);
    setBusyId('');
    if (error) {
      setNotice('Не удалось изменить материал: ' + error.message);
      return false;
    }
    setNotice(successMessage);
    if (onRefresh) await onRefresh();
    return true;
  }

  async function changePriority(article, priority) {
    if (!['critical', 'high', 'normal'].includes(priority) || priority === article.priority) return;
    await updateArticle(article, { priority }, 'Приоритет обновлён: ' + PRIORITY_LABELS[priority] + '.');
  }

  async function advanceStage(article, target) {
    if (!canTransitionEditorial(article, target)) {
      setNotice('Переход недоступен. Проверьте текущий этап, ручную сверку и ссылку на официальный источник.');
      return;
    }
    if (target === 'verified') {
      if (!window.confirm('Подтверждаете, что открыли официальный источник .gov и лично сверили с ним эту новость?')) return;
      await updateArticle(article, { editorial_status: 'verified', last_verified_at: new Date().toISOString() }, 'Источник сверен. Материал переведён в статус «Проверено».');
      return;
    }
    if (target === 'ready_to_publish') {
      if (!window.confirm('Перевести проверенный материал в очередь «Готово к публикации»? Публикация пока не произойдёт.')) return;
      await updateArticle(article, { editorial_status: 'ready_to_publish' }, 'Материал добавлен в очередь публикации. Он ещё не опубликован.');
      return;
    }
    if (target === 'published') {
      if (!window.confirm('Опубликовать материал сейчас? Он станет доступен пользователям в ленте DV Navigator.')) return;
      const now = new Date().toISOString();
      await updateArticle(article, { status: 'published', editorial_status: 'published', published_at: now }, 'Материал опубликован.');
    }
  }

  async function returnToReview(article) {
    if (!canTransitionEditorial(article, 'needs_review')) return;
    if (!window.confirm('Вернуть материал на повторную проверку? Текущая отметка сверки будет сброшена.')) return;
    await updateArticle(article, { editorial_status: 'needs_review', last_verified_at: null }, 'Материал возвращён на проверку. Сверку нужно выполнить заново.');
  }

  async function unpublish(article) {
    if (article.status !== 'published') return;
    if (!window.confirm('Снять новость с публикации? Она станет черновиком и исчезнет из публичной ленты.')) return;
    await updateArticle(article, { status: 'draft', editorial_status: 'needs_review', published_at: null, last_verified_at: null }, 'Материал снят с публикации и возвращён на проверку.');
  }

  async function toggleHistory(article) {
    if (expandedId === article.id) { setExpandedId(''); return; }
    setExpandedId(article.id);
    if (historyByArticle[article.id]) return;
    setHistoryLoadingId(article.id);
    const { data, error } = await supabaseClient.from('news_article_events')
      .select('id,action,old_priority,new_priority,old_editorial_status,new_editorial_status,old_publication_status,new_publication_status,actor_label,created_at')
      .eq('article_id', article.id).order('created_at', { ascending: false }).limit(20);
    setHistoryLoadingId('');
    if (error) {
      setHistoryByArticle(current => ({ ...current, [article.id]: { error: error.message, rows: [] } }));
      return;
    }
    setHistoryByArticle(current => ({ ...current, [article.id]: { error: '', rows: data || [] } }));
  }

  return (
    <section className="dv-editorial-queue">
      <div className="dv-editorial-queue-heading">
        <div>
          <span className="dv-editorial-eyebrow">DV EDITORIAL DESK</span>
          <h2>Редакционная очередь</h2>
          <p>Приоритеты и этапы проверки отделены от статуса публикации. Переход к публикации требует ручной сверки официального источника.</p>
        </div>
        <button type="button" className="secondary-button" onClick={checkSchema} disabled={checkingSchema}>{checkingSchema ? 'Проверяем…' : '↻ Проверить схему'}</button>
      </div>

      {!schemaReady ? (
        <div className="dv-editorial-migration" role="status">
          <strong>Нужна миграция базы данных</strong>
          <p>Выполните файл <code>supabase/DV_EDITORIAL_QUEUE.sql</code> в Supabase → SQL Editor. Текущие новости и публикации не изменяются до установки этой схемы.</p>
          {schemaError && <small>Ответ Supabase: {schemaError}</small>}
        </div>
      ) : (
        <>
          <div className="dv-editorial-metrics">
            <div><span>Всего активных</span><strong>{summary.total}</strong></div>
            <div><span>На проверке</span><strong>{summary.needs_review}</strong></div>
            <div><span>Проверено</span><strong>{summary.verified}</strong></div>
            <div><span>К публикации</span><strong>{summary.ready_to_publish}</strong></div>
            <div><span>Опубликовано</span><strong>{summary.published}</strong></div>
          </div>
          <div className="dv-editorial-priority-summary">
            <span>Критические: <b>{summary.critical}</b></span>
            <span>Высокий приоритет: <b>{summary.high}</b></span>
            <span>Сортировка: Critical → High → Normal</span>
          </div>
          <div className="dv-editorial-filters">
            <label>Поиск<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Заголовок, текст или источник" /></label>
            <label>Этап<select value={filterStatus} onChange={event => setFilterStatus(event.target.value)}>
              <option value="all">Все этапы</option><option value="needs_review">На проверке</option><option value="verified">Проверено</option><option value="ready_to_publish">Готово к публикации</option><option value="published">Опубликовано</option>
            </select></label>
            <label>Приоритет<select value={filterPriority} onChange={event => setFilterPriority(event.target.value)}>
              <option value="all">Все приоритеты</option><option value="critical">Critical</option><option value="high">High</option><option value="normal">Normal</option>
            </select></label>
            <label>Цикл<select value={filterCycle} onChange={event => setFilterCycle(event.target.value)}>
              <option value="all">Все циклы</option>{cycles.map(cycle => <option value={cycle} key={cycle}>{cycle}</option>)}
            </select></label>
            <label>Обновлено с<input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} /></label>
            <label>Обновлено по<input type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} /></label>
          </div>
          {notice && <p className="dv-editorial-notice" role="status">{notice}</p>}
          <div className="dv-editorial-list">
            {visibleArticles.map(article => {
              const stage = article.status === 'published' ? 'published' : (article.editorial_status || 'needs_review');
              const sourceIsOfficial = isOfficialGovernmentSource(article.source_url);
              const target = article.status === 'published' ? null : stage === 'needs_review' ? 'verified' : stage === 'verified' ? 'ready_to_publish' : stage === 'ready_to_publish' ? 'published' : null;
              const actionLabel = target === 'verified' ? 'Подтвердить сверку' : target === 'ready_to_publish' ? 'В очередь публикации' : target === 'published' ? 'Опубликовать' : '';
              return (
                <article className="dv-editorial-card" key={article.id}>
                  <div className="dv-editorial-card-top">
                    <div className="dv-editorial-card-title">
                      <div className="dv-editorial-badges">
                        <span className={'dv-editorial-priority priority-' + (article.priority || 'normal')}>{PRIORITY_LABELS[article.priority] || 'Normal'}</span>
                        <span className={'dv-editorial-stage stage-' + stage}>{STATUS_LABELS[stage] || 'На проверке'}</span>
                      </div>
                      <h3>{article.title}</h3>
                      <p>{article.cycle || 'Без цикла'} · {article.category || 'Без категории'} · Обновлено {formatDate(article.updated_at || article.created_at)}</p>
                    </div>
                    <label className="dv-editorial-priority-control">Приоритет
                      <select value={article.priority || 'normal'} disabled={busyId === article.id} onChange={event => changePriority(article, event.target.value)}>
                        <option value="critical">Critical</option><option value="high">High</option><option value="normal">Normal</option>
                      </select>
                    </label>
                  </div>
                  {article.summary && <p className="dv-editorial-summary">{article.summary}</p>}
                  <div className="dv-editorial-source-row">
                    {sourceIsOfficial ? <a href={article.source_url} target="_blank" rel="noreferrer">Открыть .gov источник ↗</a> : <span className="dv-editorial-source-warning">Нет корректной HTTPS-ссылки на домен .gov</span>}
                    <small>{article.last_verified_at ? 'Сверено: ' + formatDate(article.last_verified_at) : 'Источник ещё не подтверждён'}</small>
                  </div>
                  <div className="dv-editorial-card-actions">
                    {target && <button type="button" className={target === 'published' ? 'primary-button' : 'secondary-button'} disabled={busyId === article.id || (target !== 'verified' && !sourceIsOfficial)} onClick={() => advanceStage(article, target)}>{busyId === article.id ? 'Сохраняем…' : actionLabel}</button>}
                    {article.status === 'published' && <button type="button" className="secondary-button" disabled={busyId === article.id} onClick={() => unpublish(article)}>Снять с публикации</button>}
                    {article.status === 'draft' && (stage === 'verified' || stage === 'ready_to_publish') && <button type="button" className="secondary-button" disabled={busyId === article.id} onClick={() => returnToReview(article)}>Вернуть на проверку</button>}
                    <button type="button" className="secondary-button" onClick={() => onEdit?.(article)}>Редактировать</button>
                    <button type="button" className="secondary-button" onClick={() => toggleHistory(article)}>{expandedId === article.id ? 'Скрыть историю' : 'История'}</button>
                  </div>
                  {expandedId === article.id && <div className="dv-editorial-history">
                    <h4>История действий</h4>
                    {historyLoadingId === article.id ? <p>Загружаем историю…</p> : historyByArticle[article.id]?.error
                      ? <p className="dv-editorial-history-error">Не удалось загрузить историю: {historyByArticle[article.id].error}</p>
                      : (historyByArticle[article.id]?.rows || []).length
                        ? historyByArticle[article.id].rows.map(event => <div className="dv-editorial-history-event" key={event.id}>
                          <div><strong>{EVENT_LABELS[event.action] || event.action}</strong>{describeEvent(event) && <small>{describeEvent(event)}</small>}</div>
                          <div className="dv-editorial-history-meta"><b>{event.actor_label || 'Администратор'}</b><small>{formatDate(event.created_at)}</small></div>
                        </div>)
                        : <p>Записей пока нет. Новые действия будут фиксироваться автоматически.</p>}
                  </div>}
                </article>
              );
            })}
            {!visibleArticles.length && <p className="dv-editorial-empty">По выбранным фильтрам материалы не найдены.</p>}
          </div>
          <p className="dv-editorial-footnote">Публикация выполняется только вручную. База данных проверяет отметку сверки и HTTPS-ссылку на .gov перед редакционными этапами. Изменения статусов и приоритетов автоматически попадают в историю.</p>
        </>
      )}
    </section>
  );
}
