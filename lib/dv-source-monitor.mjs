import { createHash } from 'node:crypto';

const MAX_EXCERPT_LENGTH = 6000;
const REQUEST_TIMEOUT_MS = 12000;

export function normalizeOfficialHtml(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|header|footer|nav)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100000);
}

export function isAllowedOfficialSource(value) {
  try {
    const url = new URL(String(value || ''));
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' &&
      !url.username && !url.password &&
      (host === 'travel.state.gov' || host === 'dvprogram.state.gov');
  } catch {
    return false;
  }
}

export function hashOfficialText(value) {
  return createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function shortenError(error) {
  return String(error?.message || error || 'Неизвестная ошибка').replace(/\s+/g, ' ').slice(0, 700);
}

export async function runDvSourceMonitor(admin, options = {}) {
  const trigger = options.trigger === 'scheduled' ? 'scheduled' : 'manual';
  const fetchImpl = options.fetchImpl || fetch;
  const startedAt = new Date().toISOString();

  const { data: run, error: runInsertError } = await admin
    .from('dv_source_monitor_runs')
    .insert({ triggered_by: trigger, status: 'running', started_at: startedAt })
    .select('id')
    .single();

  if (runInsertError || !run?.id) {
    throw new Error('Не удалось создать запись запуска мониторинга: ' + (runInsertError?.message || 'нет ID'));
  }

  let checkedCount = 0;
  let changedCount = 0;
  let errorCount = 0;
  const results = [];

  try {
    const { data: sources, error: sourceError } = await admin
      .from('dv_source_monitor_sources')
      .select('source_key,name,url,etag,last_modified')
      .eq('is_active', true)
      .order('source_key', { ascending: true });

    if (sourceError) throw new Error('Не удалось получить список источников: ' + sourceError.message);
    if (!sources?.length) throw new Error('Список источников пуст. Проверьте миграцию DV_SOURCE_MONITOR.sql.');

    for (const source of sources) {
      const checkedAt = new Date().toISOString();
      let httpStatus = null;
      try {
        if (!isAllowedOfficialSource(source.url)) {
          throw new Error('Источник не входит в разрешённый список официальных доменов.');
        }

        const headers = {
          Accept: 'text/html,application/xhtml+xml;q=0.9',
          'User-Agent': 'DVNavigator-Official-Source-Monitor/1.0',
        };
        if (source.etag) headers['If-None-Match'] = source.etag;
        if (source.last_modified) headers['If-Modified-Since'] = source.last_modified;

        const response = await fetchImpl(source.url, {
          method: 'GET',
          headers,
          redirect: 'follow',
          cache: 'no-store',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (!isAllowedOfficialSource(response.url || source.url)) {
          throw new Error('Официальная страница перенаправила запрос на неразрешённый домен.');
        }

        httpStatus = response.status;
        const etag = response.headers.get('etag');
        const lastModified = response.headers.get('last-modified');

        if (response.status === 304) {
          const { data, error } = await admin.rpc('record_dv_source_monitor_check', {
            p_source_key: source.source_key,
            p_http_status: 304,
            p_page_hash: null,
            p_etag: etag,
            p_last_modified: lastModified,
            p_content_excerpt: null,
            p_run_id: run.id,
          });
          if (error) throw new Error('Не удалось сохранить результат проверки: ' + error.message);
          checkedCount += 1;
          results.push({ source_key: source.source_key, status: 'unchanged', first_seen: false, changed: false, http_status: 304, record: data });
          continue;
        }

        if (!response.ok) throw new Error('Официальный сайт ответил HTTP ' + response.status + '.');
        const contentType = response.headers.get('content-type') || '';
        if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
          throw new Error('Источник вернул неожиданный тип содержимого: ' + contentType.slice(0, 100));
        }

        const html = await response.text();
        if (html.length > 5000000) throw new Error('Ответ страницы превышает безопасный лимит 5 МБ.');
        const pageText = normalizeOfficialHtml(html);
        if (pageText.length < 120) throw new Error('Не удалось извлечь достаточно текста для сравнения.');
        const pageHash = hashOfficialText(pageText);

        const { data, error } = await admin.rpc('record_dv_source_monitor_check', {
          p_source_key: source.source_key,
          p_http_status: response.status,
          p_page_hash: pageHash,
          p_etag: etag,
          p_last_modified: lastModified,
          p_content_excerpt: pageText.slice(0, MAX_EXCERPT_LENGTH),
          p_run_id: run.id,
        });
        if (error) throw new Error('Не удалось сохранить результат проверки: ' + error.message);

        checkedCount += 1;
        if (data?.changed) changedCount += 1;
        results.push({
          source_key: source.source_key,
          status: data?.changed ? 'changed' : data?.first_seen ? 'baseline' : 'unchanged',
          first_seen: Boolean(data?.first_seen),
          changed: Boolean(data?.changed),
          http_status: response.status,
          news_article_id: data?.news_article_id || null,
        });
      } catch (error) {
        errorCount += 1;
        const message = shortenError(error);
        const { error: updateError } = await admin
          .from('dv_source_monitor_sources')
          .update({ last_checked_at: checkedAt, last_http_status: httpStatus, last_error: message, updated_at: checkedAt })
          .eq('source_key', source.source_key);
        results.push({ source_key: source.source_key, status: 'error', error: message });
        if (updateError) console.error('Could not save source monitor error:', updateError.message);
      }
    }

    const finishedAt = new Date().toISOString();
    const status = errorCount === 0 ? 'success' : checkedCount > 0 ? 'partial' : 'failed';
    const summary = { sources: results };
    const { error: finishError } = await admin
      .from('dv_source_monitor_runs')
      .update({
        status,
        finished_at: finishedAt,
        checked_count: checkedCount,
        changed_count: changedCount,
        error_count: errorCount,
        summary,
      })
      .eq('id', run.id);

    if (finishError) throw new Error('Не удалось завершить запись запуска мониторинга: ' + finishError.message);
    return { run_id: run.id, status, checked_count: checkedCount, changed_count: changedCount, error_count: errorCount, results };
  } catch (error) {
    await admin
      .from('dv_source_monitor_runs')
      .update({
        status: 'failed',
        finished_at: new Date().toISOString(),
        checked_count: checkedCount,
        changed_count: changedCount,
        error_count: Math.max(1, errorCount),
        summary: { error: shortenError(error), sources: results },
      })
      .eq('id', run.id);
    throw error;
  }
}
