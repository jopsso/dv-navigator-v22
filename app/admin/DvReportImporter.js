'use client';

import { useMemo, useState } from 'react';
import {
  isDuplicateDvReportRecord,
  parseDvReport,
  validateDvReportRecord,
} from '../../lib/dv-report-import.mjs';

export default function DvReportImporter({ supabaseClient, userId, existingArticles = [], onImported }) {
  const [report, setReport] = useState('');
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const readyCount = useMemo(
    () => items.filter(item => selected.includes(item.id) && !item.errors.length && !item.duplicate).length,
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

    const nextItems = records.map((record, index) => ({
      id: index,
      record,
      errors: validateDvReportRecord(record),
      duplicate: isDuplicateDvReportRecord(record, existingArticles),
    }));
    setItems(nextItems);
    setSelected(nextItems
      .filter(item => !item.errors.length && !item.duplicate)
      .map(item => item.id));
    setNotice('Найдено карточек: ' + nextItems.length + '. Проверьте каждую перед импортом.');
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
      !item.duplicate
    );
    if (!chosen.length) return;

    setBusy(true);
    setNotice('');
    const now = new Date().toISOString();
    const payload = chosen.map(({ record }) => ({
      title: record.title.trim(),
      category: record.category?.trim() || 'Официальные изменения',
      summary: record.summary.trim(),
      body: record.body.trim(),
      cycle: record.cycle?.trim() || null,
      source_name: record.source_name?.trim() || 'U.S. Department of State',
      source_url: record.source_url.trim(),
      status: 'draft',
      published_at: null,
      last_verified_at: null,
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
          <h3>Предварительный просмотр</h3>
          {items.map(item => (
            <article className="dv-report-importer-item" key={item.id}>
              <div className="dv-report-importer-item-top">
                <label>
                  <input
                    type="checkbox"
                    checked={selected.includes(item.id)}
                    disabled={busy || item.errors.length > 0 || item.duplicate}
                    onChange={event => toggleItem(item.id, event.target.checked)}
                  />
                  <strong>{item.record.title || 'Без заголовка'}</strong>
                </label>
                {item.duplicate
                  ? <span className="dv-report-importer-flag is-duplicate">Возможный дубликат</span>
                  : item.errors.length
                    ? <span className="dv-report-importer-flag is-invalid">Не готово</span>
                    : <span className="dv-report-importer-flag is-ready">Готово к импорту</span>}
              </div>
              <p>{item.record.summary || 'Нет краткого описания.'}</p>
              <div className="dv-report-importer-meta">
                <span>{item.record.cycle || 'Все циклы'}</span>
                <span>{item.record.category || 'Официальные изменения'}</span>
                {item.record.source_url && (
                  <a href={item.record.source_url} target="_blank" rel="noreferrer">Открыть источник ↗</a>
                )}
              </div>
              {item.errors.length > 0 && (
                <ul className="dv-report-importer-errors">
                  {item.errors.map(error => <li key={error}>{error}</li>)}
                </ul>
              )}
              {item.duplicate && <p className="dv-report-importer-warning">В базе уже есть материал с таким заголовком или ссылкой для этого цикла. Повторный импорт заблокирован.</p>}
              <details>
                <summary>Показать полный текст</summary>
                <div className="dv-report-importer-body">{item.record.body || 'Текст новости отсутствует.'}</div>
              </details>
            </article>
          ))}
        </div>
      )}

      <p className="dv-report-importer-footnote">Импортёр не подтверждает юридическую достоверность текста. Перед публикацией откройте первоисточник, сверьте содержание и подтвердите проверку в форме новости.</p>
    </section>
  );
}
