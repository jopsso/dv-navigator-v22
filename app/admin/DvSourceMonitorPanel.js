'use client';

import { useCallback, useEffect, useState } from 'react';

function formatDate(value) {
  if (!value) return 'Пока не запускался';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatDateOnly(value) {
  if (!value) return '';
  const date = new Date(value + 'T00:00:00');
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ru-RU', { dateStyle: 'long' });
}

function statusLabel(status) {
  if (status === 'success') return 'Успешно';
  if (status === 'partial') return 'Частично';
  if (status === 'failed') return 'Ошибка';
  if (status === 'running') return 'Выполняется';
  if (status === 304) return 'Без изменений (304)';
  if (status === 429) return 'Лимит запросов (429)';
  if (status >= 200 && status < 300) return 'Доступен';
  return 'Ожидает проверки';
}

export default function DvSourceMonitorPanel({ accessToken, onRefresh }) {
  const [data, setData] = useState({ sources: [], sourceCatalog: [], runs: [], events: [] });
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const response = await fetch('/api/admin/dv-source-monitor', {
        method: 'GET',
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + accessToken },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(payload.error || 'Не удалось загрузить данные мониторинга.');
      setData(payload.monitor || { sources: [], sourceCatalog: [], runs: [], events: [] });
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Ошибка загрузки мониторинга.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => { load(); }, [load]);

  async function runNow() {
    if (!accessToken || running) return;
    setRunning(true);
    setError('');
    try {
      const response = await fetch('/api/admin/dv-source-monitor', {
        method: 'POST',
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + accessToken },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(payload.error || 'Проверка не завершена.');
      await load();
      if (onRefresh) await onRefresh();
    } catch (runError) {
      setError(runError.message || 'Не удалось запустить проверку.');
    } finally {
      setRunning(false);
    }
  }

  const latestRun = data.runs?.[0] || null;
  const sourceCatalog = data.sourceCatalog || [];
  const automatedCount = sourceCatalog.filter(source => source.monitoringStatus === 'active').length;
  const manualCount = sourceCatalog.filter(source => source.monitoring === 'manual').length;

  return (
    <section className="dv-source-monitor-panel">
      <div className="dv-source-monitor-heading">
        <div>
          <span className="dv-source-monitor-eyebrow">DV INTELLIGENCE · ОФИЦИАЛЬНЫЕ ИСТОЧНИКИ</span>
          <h2>Мониторинг и проверка первоисточников</h2>
          <p>Автоматически сравнивается лента Federal Register по Diversity Visa. Другие страницы Госдепартамента остаются официальными ссылками для ручной сверки: их серверные запросы ранее блокировались. Найденные изменения не публикуются автоматически.</p>
        </div>
        <button type="button" className="primary-button" onClick={runNow} disabled={running || loading}>
          {running ? 'Проверяем…' : 'Проверить сейчас'}
        </button>
      </div>

      <div className="dv-source-monitor-summary">
        <div><span>Последний запуск</span><strong>{formatDate(latestRun?.started_at)}</strong></div>
        <div><span>Результат</span><strong>{latestRun ? statusLabel(latestRun.status) : 'Ожидает первого запуска'}</strong></div>
        <div><span>Автоисточников</span><strong>{automatedCount}</strong></div>
        <div><span>Ручная сверка</span><strong>{manualCount}</strong></div>
        <div><span>Изменений найдено</span><strong>{latestRun?.changed_count ?? 0}</strong></div>
      </div>

      {error && <p className="dv-source-monitor-error">{error}</p>}

      <div className="dv-source-monitor-sources">
        <h3>Источники под автоматическим наблюдением</h3>
        {loading && !data.sources.length ? <p>Загружаем состояние источников…</p> : (
          data.sources.length ? data.sources.map(source => (
            <div className="dv-source-monitor-source" key={source.source_key}>
              <div>
                <strong>{source.name}</strong>
                <a href={source.url} target="_blank" rel="noreferrer">{source.url}</a>
                {source.description && <small>{source.description}</small>}
                {source.last_error && <small className="dv-source-monitor-error-text">{source.last_error}</small>}
              </div>
              <div className="dv-source-monitor-source-status">
                <strong>{statusLabel(source.last_http_status)}</strong>
                <small>{formatDate(source.last_checked_at)}</small>
              </div>
            </div>
          )) : <p>Нет активных автоматических источников. Ручные официальные ссылки перечислены ниже.</p>
        )}
      </div>

      <div className="dv-source-monitor-sources">
        <h3>Каталог официальных первоисточников</h3>
        <p>Ссылки ниже ведут на сайты правительства США. Метка «Ручная проверка» означает, что серверный мониторинг этой страницы не выполняется и её содержание нужно открыть напрямую.</p>
        {sourceCatalog.map(source => (
          <div className="dv-source-monitor-source" key={source.sourceKey}>
            <div>
              <strong>{source.name}</strong>
              <a href={source.url} target="_blank" rel="noreferrer">{source.url}</a>
              <small>{source.authority}</small>
              <small>{source.coverage}</small>
              {source.officialPublishedAt && (
                <small>Дата публикации на официальной странице: {formatDateOnly(source.officialPublishedAt)}</small>
              )}
              {source.limitation && <small>{source.limitation}</small>}
            </div>
            <div className="dv-source-monitor-source-status">
              <strong>{source.monitoringStatus === 'active' ? 'Автомониторинг' : source.monitoringStatus === 'not_configured' ? 'Не подключён' : 'Ручная проверка'}</strong>
              {source.priority === 'critical' && <small>Высокая важность · требуется повторная проверка перед публикацией</small>}
              {source.lastCheckedAt && <small>Последняя авто-проверка: {formatDate(source.lastCheckedAt)}</small>}
            </div>
          </div>
        ))}
      </div>

      {sourceCatalog.some(source => source.priority === 'critical') && (
        <div className="dv-source-monitor-events">
          <h3>Приоритетный официальный материал</h3>
          <p><strong>31 августа 2026 года:</strong> Госдепартамент опубликовал обновлённое разъяснение о приостановке выдачи Diversity Visas. В том же документе указано, что заявления могут подаваться и интервью могут проводиться, но выдача DV-виз приостановлена. Эта запись относится к источнику и дате публикации, а не является индивидуальной оценкой дела.</p>
          <p><a href={sourceCatalog.find(source => source.priority === 'critical')?.url} target="_blank" rel="noreferrer">Открыть официальное разъяснение Госдепартамента</a></p>
        </div>
      )}

      <div className="dv-source-monitor-events">
        <h3>Недавно обнаруженные изменения</h3>
        {data.events?.length ? data.events.map(event => (
          <div className="dv-source-monitor-event" key={event.id}>
            <div><strong>{event.title}</strong><small>{formatDate(event.detected_at)} · {event.source_key}</small></div>
            {event.news_article_id && <span>Черновик создан</span>}
          </div>
        )) : (
          <p>
            {latestRun?.status === 'success'
              ? 'Изменений в активном автоматическом источнике не обнаружено. Это не означает, что на страницах ручной проверки изменений нет.'
              : 'Пока нет обнаруженных изменений. Первый успешный запуск сохранит исходную версию активного источника.'}
          </p>
        )}
      </div>

      <p className="dv-source-monitor-footnote">Монитор обнаруживает изменение текста, но не определяет его юридический смысл. Для Federal Register сохраняется дата публикации и официальный документ. Любое существенное изменение проходит ручную сверку перед публикацией; автоматическая публикация отключена.</p>
    </section>
  );
}
