'use client';

import { useCallback, useEffect, useState } from 'react';

function formatDate(value) {
  if (!value) return 'Пока не запускался';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
}

function statusLabel(status) {
  if (status === 'success') return 'Успешно';
  if (status === 'partial') return 'Частично';
  if (status === 'failed') return 'Ошибка';
  if (status === 'running') return 'Выполняется';
  if (status === 304) return 'Без изменений (304)';
  if (status === 403) return 'Автодоступ запрещён (403)';
  if (status === 429) return 'Лимит запросов (429)';
  if (status >= 200 && status < 300) return 'Доступен';
  return 'Ожидает проверки';
}

export default function DvSourceMonitorPanel({ accessToken, onRefresh }) {
  const [data, setData] = useState({ sources: [], runs: [], events: [] });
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
      setData(payload.monitor || { sources: [], runs: [], events: [] });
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
  const blockedCount = latestRun?.summary?.blocked_count ??
    latestRun?.summary?.sources?.filter(item => item.status === 'blocked').length ?? 0;

  return (
    <section className="dv-source-monitor-panel">
      <div className="dv-source-monitor-heading">
        <div>
          <span className="dv-source-monitor-eyebrow">АВТОМАТИЧЕСКИЙ КОНТРОЛЬ</span>
          <h2>Мониторинг официальных источников</h2>
          <p>Ежедневная проверка доступных официальных каналов и поисковой ленты Federal Register по Diversity Visa. Страницы Госдепартамента и E-DV, которые блокируют серверные запросы (HTTP 403), отмечаются отдельно и требуют ручной сверки. Federal Register требует проверки публикаций по PDF на GovInfo; он не заменяет Visa Bulletin и E-DV. Изменения попадают в новости как черновики — автоматической публикации нет.</p>
        </div>
        <button type="button" className="primary-button" onClick={runNow} disabled={running || loading}>
          {running ? 'Проверяем…' : 'Проверить сейчас'}
        </button>
      </div>

      <div className="dv-source-monitor-summary">
        <div><span>Последний запуск</span><strong>{formatDate(latestRun?.started_at)}</strong></div>
        <div><span>Результат</span><strong>{latestRun ? statusLabel(latestRun.status) : 'Ожидает первого запуска'}</strong></div>
        <div><span>Изменений найдено</span><strong>{latestRun?.changed_count ?? 0}</strong></div>
        <div><span>Недоступны (403)</span><strong>{blockedCount}</strong></div>
        <div><span>Технических ошибок</span><strong>{latestRun?.error_count ?? 0}</strong></div>
      </div>

      {error && <p className="dv-source-monitor-error">{error}</p>}
      {data.sources?.some(source => source.last_http_status === 403) && (
        <p className="dv-source-monitor-error">
          Часть официальных страниц отклонила автоматический запрос (HTTP 403). Они не были проверены по содержимому; это не подтверждение отсутствия или наличия изменений правил DV. Откройте эти источники вручную.
        </p>
      )}

      <div className="dv-source-monitor-sources">
        <h3>Источники под наблюдением</h3>
        {loading && !data.sources.length ? <p>Загружаем состояние источников…</p> : (
          data.sources.map(source => (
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
          ))
        )}
      </div>

      <div className="dv-source-monitor-events">
        <h3>Недавно обнаруженные изменения</h3>
        {data.events?.length ? data.events.map(event => (
          <div className="dv-source-monitor-event" key={event.id}>
            <div><strong>{event.title}</strong><small>{formatDate(event.detected_at)} · {event.source_key}</small></div>
            {event.news_article_id && <span>Черновик создан</span>}
          </div>
        )) : (
          <p>
            {blockedCount > 0
              ? 'Изменений среди доступных источников не обнаружено. Ещё ' + latestRun.blocked_count + ' источников получили HTTP 403 и не были проверены.'
              : latestRun?.status === 'success'
                ? 'Изменений среди успешно проверенных источников не обнаружено.'
                : 'Пока нет обнаруженных изменений. Первый успешный запуск сохранит исходные версии доступных источников.'}
          </p>
        )}
      </div>

      <p className="dv-source-monitor-footnote">Монитор обнаруживает изменения текста, но не определяет их юридический смысл. Материалы Federal Register проверяйте по официальному PDF на GovInfo; любые DV-изменения сверяйте с первоисточником вручную.</p>
    </section>
  );
}
