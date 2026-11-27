'use client';

import { useMemo, useState } from 'react';
import {
  isDuplicateDvReportRecord,
  parseDvReport,
  validateDvReportRecord,
} from '../../lib/dv-report-import.mjs';

function reviewItems(items, existingArticles) {
  return items.map(item => {
    const sameReport = items
      .filter(other => other.id !== item.id)
      .map(other => ({ ...other.record, status: 'draft' }));
    return {
      ...item,
      errors: validateDvReportRecord(item.record),
      duplicate: isDuplicateDvReportRecord(item.record, [...existingArticles, ...sameReport]),
    };
  });
}

export default function DvReportImporter({ supabaseClient, userId, existingArticles = [], onImported, editorialSchemaReady = false }) {
  const [report, setReport] = useState('');
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const readyCount = useMemo(
    () => items.filter(item => selected.includes(item.id) && !item.errors.length && !item.duplicate && item.sourceReviewed).length,
    [items, selected]
  );

  function parseReport() {
    const records = parseDvReport(report);
    if (!records.length) {
      setItems([]);
      setSelected([]);
      setNotice('Не удалось найти карточки новостей. Проверьте, что отчёт содержит поля «Заголовок», «Краткое описание», «Текст новости» и «Ссылка на источник».');
      return;
    }

    const nextItems = reviewItems(records.map((record, index) => ({
      id: index,
      record,
      errors: [],
      duplicate: false,
      sourceReviewed: false,
    })), existingArticles);

    setItems(nextItems);
    setSelected(nextItems
      .filter(item => !item.errors.length && !item.duplicate)
      .map(item => item.id));
    setNotice('Найдено карточек: ' + nextItems.length + '. Отредактируйте данные и проверьте каждую перед импортом.');
  }

  function updateRecord(id, field, value) {
    setItems(current => reviewItems(current.map(item => {
      if (item.id !== id) return item;
      const nextValue = field === 'cycle' && !String(value).trim() ? null : value;
      return { ...item, record: { ...item.record, [field]: nextValue }, sourceReviewed: false };
    }), existingArticles));
  }

  function toggleItem(id, checked) {
    setSelected(current => checked
      ? [...current.filter(value => value !== id), id]
      : current.filter(value => value !== id));
  }

  async function importSelected() {
    if (!supabaseClient || !userId || busy || readyCount === 0) return;
    const chosen = items.filter(item =>
      selected.includes(item.id) &&
      !item.errors.length &&
      !item.duplicate &&
      item.sourceReviewed
    );
    if (!chosen.length) return;

    setBusy(true);
    setNotice('');
    const now = new Date().toISOString();
    const payload = chosen.map(({ record, sourceReviewed }) => ({
      title: record.title.trim(),
      category: record.category?.trim() || 'Официальные изменения',
      summary: record.summary.trim(),
      body: record.body.trim(),
      cycle: record.cycle?.trim() || null,
      source_name: record.source_name?.trim() || 'U.S. Department of State',
      source_url: record.source_url.trim(),
      status: 'draft',
      published_at: null,
      last_verified_at: sourceReviewed ? now : null,
      ...(editorialSchemaReady ? {
        priority: 'normal',
        editorial_status: sourceReviewed ? 'verified' : 'needs_review',
      } : {}),
      created_by: userId,
      updated_by: userId,
      updated_at: now,
    }));

    try {
      const { error } = await supabaseClient.from('news_articles').insert(payload);
      if (error) throw error;
      setNotice('Импортировано черновиков: ' + payload.length + '. Публикация не выполнялась.');
      setReport('');
      setItems([]);
      setSelected([]);
      if (onImported) await onImported();
    } catch (error) {
      setNotice('Не удалось импортировать отчёт: ' + (error?.message || 'ошибка Supabase'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dv-report-importer">
      <div className="dv-report-importer-heading">
        <div>
          <span className="dv-report-importer-eyebrow">AI NEWS IMPORTER</span>
          <h2>Импорт отчёта ChatGPT</h2>
          <p>Вставьте ежедневный отчёт. Приложение разберёт карточки, проверит обязательные поля и возможные дубликаты. Все импортированные материалы сохраняются только как черновики.</p>
        </div>
        <span className="dv-report-importer-safe">Только Draft</span>
      </div>

      <label className="dv-report-importer-label" htmlFor="dv-report-import-text">
        Ежедневный отчёт
        <textarea
          id="dv-report-import-text"
          value={report}
          onChange={event => setReport(event.target.value)}
          placeholder={'Вставьте сюда отчёт из чата DV Navigator — Daily Official Intelligence Monitor…'}
          rows={9}
          disabled={busy}
        />
      </label>

      <div className="dv-report-importer-actions">
        <button type="button" className="secondary-button" onClick={parseReport} disabled={busy || !report.trim()}>
          Разобрать отчёт
        </button>
        <button type="button" className="primary-button" onClick={importSelected} disabled={busy || readyCount === 0}>
          {busy ? 'Импортируем…' : 'Импортировать черновики (' + readyCount + ')'}
        </button>
        <button type="button" className="secondary-button" onClick={() => { setReport(''); setItems([]); setSelected([]); setNotice(''); }} disabled={busy}>
          Очистить
        </button>
      </div>

      {notice && <p className="dv-report-importer-notice" role="status">{notice}</p>}

      {items.length > 0 && (
        <div className="dv-report-importer-preview">
          <h3>Редактор новостей перед импортом</h3>
          <p className="dv-report-importer-editor-intro">Исправьте формулировки, цикл и ссылку здесь. Изменения проверяются сразу; карточки с ошибками или дубликатами нельзя импортировать.</p>
          {items.map(item => {
            const sourceCanOpen = /^https:\/\//i.test(item.record.source_url || '');
            return (
              <article className="dv-report-importer-item" key={item.id}>
                <div className="dv-report-importer-item-top">
                  <label className="dv-report-importer-select">
                    <input
                      type="checkbox"
                      checked={selected.includes(item.id)}
                      disabled={busy || item.errors.length > 0 || item.duplicate}
                      onChange={event => toggleItem(item.id, event.target.checked)}
                    />
                    <strong>Импортировать эту новость</strong>
                  </label>
                  {item.duplicate
                    ? <span className="dv-report-importer-flag is-duplicate">Возможный дубликат</span>
                    : item.errors.length
                      ? <span className="dv-report-importer-flag is-invalid">Нужно исправить</span>
                      : item.sourceReviewed
                      ? <span className="dv-report-importer-flag is-ready">Источник сверен</span>
                      : <span className="dv-report-importer-flag is-review">Нужна сверка</span>}
                </div>

                <div className="dv-report-importer-editor">
                  <label>
                    Заголовок
                    <input
                      type="text"
                      maxLength={180}
                      value={item.record.title || ''}
                      onChange={event => updateRecord(item.id, 'title', event.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <div className="dv-report-importer-editor-row">
                    <label>
                      Категория
                      <input
                        type="text"
                        value={item.record.category || ''}
                        onChange={event => updateRecord(item.id, 'category', event.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <label>
                      Цикл DV
                      <input
                        type="text"
                        value={item.record.cycle || ''}
                        placeholder="Например, DV-2028"
                        onChange={event => updateRecord(item.id, 'cycle', event.target.value)}
                        disabled={busy}
                      />
                    </label>
                  </div>
                  <label>
                    Краткое описание
                    <textarea
                      rows={3}
                      value={item.record.summary || ''}
                      onChange={event => updateRecord(item.id, 'summary', event.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <label>
                    Полный текст новости
                    <textarea
                      rows={6}
                      value={item.record.body || ''}
                      onChange={event => updateRecord(item.id, 'body', event.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <div className="dv-report-importer-editor-row">
                    <label>
                      Название источника
                      <input
                        type="text"
                        value={item.record.source_name || ''}
                        onChange={event => updateRecord(item.id, 'source_name', event.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <label>
                      Ссылка на источник
                      <input
                        type="url"
                        value={item.record.source_url || ''}
                        placeholder="https://…gov/…"
                        onChange={event => updateRecord(item.id, 'source_url', event.target.value)}
                        disabled={busy}
                      />
                    </label>
                  </div>
                  {sourceCanOpen && (
                    <a className="dv-report-importer-source-link" href={item.record.source_url} target="_blank" rel="noreferrer">
                      Открыть официальный источник ↗
                    </a>
                  )}
                  <label className="dv-report-importer-source-check">
                    <input
                      type="checkbox"
                      checked={Boolean(item.sourceReviewed)}
                      disabled={busy || item.errors.length > 0 || item.duplicate || !sourceCanOpen}
                      onChange={event => setItems(current => current.map(entry =>
                        entry.id === item.id ? { ...entry, sourceReviewed: event.target.checked } : entry
                      ))}
                    />
                    Я открыл ссылку выше и сверил текст новости с первоисточником
                  </label>
                </div>

                {item.errors.length > 0 && (
                  <ul className="dv-report-importer-errors">
                    {item.errors.map(error => <li key={error}>{error}</li>)}
                  </ul>
                )}
                {item.duplicate && <p className="dv-report-importer-warning">В базе или в этом отчёте уже есть материал с таким заголовком или ссылкой для этого цикла. Повторный импорт заблокирован.</p>}
                {!item.errors.length && !item.duplicate && (
                  <p className="dv-report-importer-review-note">
                    {item.sourceReviewed
                      ? 'Ручная сверка отмечена. При импорте запись останется черновиком.'
                      : 'Откройте первоисточник выше и подтвердите сверку, чтобы разрешить импорт.'}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      <p className="dv-report-importer-footnote">Проверка формата проверяет HTTPS и домен .gov, но не содержание страницы. Перед импортом вручную откройте источник и подтвердите сверку. Эта отметка фиксируется как last_verified_at; публикация не выполняется, материал всегда сохраняется как Draft.</p>
    </section>
  );
}
