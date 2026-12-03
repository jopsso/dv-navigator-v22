'use client';

import { useEffect, useMemo, useState } from 'react';
import { Icon } from './AppUi';
import { inspectDocumentFile, DV_DOCUMENT_MAX_BYTES } from '../../lib/dv-document-checker.mjs';

const PASSPORT_STEPS = [
  { id: 'identity', title: 'Имя и фамилия совпадают с анкетой DS-260', detail: 'Проверьте написание латиницей, порядок имён и возможные изменения фамилии.' },
  { id: 'birth', title: 'Дата и место рождения указаны без расхождений', detail: 'Сверьте данные паспорта со свидетельством о рождении и анкетой.' },
  { id: 'mrz', title: 'Обе строки машиносчитываемой зоны (MRZ) читаемы', detail: 'Внизу биографической страницы не должно быть повреждений или закрывающих символы отметок.' },
  { id: 'condition', title: 'Биографическая страница не повреждена', detail: 'Проверьте фотографию, ламинацию, страницы с данными и защитные элементы визуально.' },
  { id: 'blank-pages', title: 'Проверены инструкции консульства о страницах и оригинале', detail: 'Точный порядок предъявления и дополнительные требования зависят от поста.' },
  { id: 'details', title: 'Проверены действительность и личные данные каждого паспорта', detail: 'Сделайте такую же сверку для каждого члена семьи, если документы нужны им тоже.' },
];

const PASSPORT_STORAGE_PREFIX = 'dv-passport-readiness-v1:';
const PASSPORT_GUIDANCE_URL = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-prepare-supporting-documents.html';
const PASSPORT_RECIPROCITY_URL = 'https://travel.state.gov/content/travel/en/us-visas/Visa-Reciprocity-and-Civil-Documents-by-Country.html';

function readChecklist(key) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter((id) => PASSPORT_STEPS.some((step) => step.id === id)) : [];
  } catch {
    return [];
  }
}

export function getPassportReadinessSnapshot(userId = '', cycle = 'DV-2027') {
  if (!userId || typeof window === 'undefined') {
    return { state: 'not-started', checkedCount: 0, total: PASSPORT_STEPS.length };
  }

  const checked = readChecklist(PASSPORT_STORAGE_PREFIX + userId + ':' + cycle);
  return {
    state: checked.length === 0 ? 'not-started' : checked.length === PASSPORT_STEPS.length ? 'complete' : 'in-progress',
    checkedCount: checked.length,
    total: PASSPORT_STEPS.length,
  };
}

export default function PassportReadinessChecker({ userId = '', cycle = 'DV-2027' }) {
  const storageKey = userId ? PASSPORT_STORAGE_PREFIX + userId + ':' + cycle : '';
  const [checked, setChecked] = useState([]);
  const [loadedKey, setLoadedKey] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const [fileResult, setFileResult] = useState(null);

  useEffect(() => {
    if (!storageKey) {
      setChecked([]);
      setLoadedKey('');
      return;
    }
    setChecked(readChecklist(storageKey));
    setLoadedKey(storageKey);
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey || loadedKey !== storageKey) return;
    try { window.localStorage.setItem(storageKey, JSON.stringify(checked)); } catch {}
  }, [checked, storageKey, loadedKey]);

  const progress = Math.round((checked.length / PASSPORT_STEPS.length) * 100);
  const expiryStatus = useMemo(() => {
    if (!expiryDate) return null;
    const selected = new Date(expiryDate + 'T00:00:00');
    if (Number.isNaN(selected.getTime())) return { tone: 'warning', label: 'Проверьте дату', detail: 'Дата не распознана.' };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (selected < today) return { tone: 'danger', label: 'Срок действия истёк', detail: 'Паспорт с истёкшим сроком действия нельзя считать готовым к поездке. Уточните порядок замены и дальнейшие инструкции.' };
    const days = Math.ceil((selected.getTime() - today.getTime()) / 86400000);
    if (days <= 180) return { tone: 'warning', label: 'Срок действия скоро заканчивается', detail: 'Уточните требования к сроку действия паспорта для вашего типа визы, даты поездки и консульского поста. Сам по себе этот сигнал не означает автоматический отказ.' };
    return { tone: 'success', label: 'Дата окончания срока действия в будущем', detail: 'Это только календарная проверка. Она не подтверждает соответствие паспорта всем требованиям.' };
  }, [expiryDate]);

  function toggle(id) {
    setChecked((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  async function inspectPassportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFileBusy(true);
    setFileResult(null);
    try {
      const result = await inspectDocumentFile(file);
      setFileResult(result);
    } catch {
      setFileResult({ ok: false, message: 'Не удалось проверить файл на этом устройстве.' });
    } finally {
      setFileBusy(false);
    }
  }

  return (
    <div className="passport-checker-layout">
      <section className="passport-checker-hero">
        <div className="passport-checker-hero-icon"><Icon name="shield" size={23}/></div>
        <div>
          <span className="section-label">ПРЕДВАРИТЕЛЬНАЯ ПРОВЕРКА · {cycle}</span>
          <h2>Загранпаспорт готов к следующему этапу?</h2>
          <p>Сверьте ключевые данные, срок действия и состояние биографической страницы. Проверка выполняется по вашему чек-листу — паспорт не нужно отправлять в приложение.</p>
        </div>
        <span className="passport-local-badge"><i/> Локально</span>
      </section>

      <section className="passport-checker-card passport-expiry-card">
        <div className="passport-card-heading">
          <span className="passport-card-icon"><Icon name="calendar" size={19}/></span>
          <div><strong>Срок действия паспорта</strong><small>Укажите дату окончания действия, чтобы получить календарную подсказку</small></div>
        </div>
        <label className="passport-date-field">
          <span>Действителен до</span>
          <input type="date" value={expiryDate} onChange={(event) => setExpiryDate(event.target.value)}/>
        </label>
        {expiryStatus && <div className={'passport-expiry-result is-' + expiryStatus.tone} role="status">
          <strong>{expiryStatus.label}</strong><p>{expiryStatus.detail}</p>
        </div>}
      </section>

      <section className="passport-checker-card passport-file-card">
        <div className="passport-card-heading">
          <span className="passport-card-icon"><Icon name="file" size={19}/></span>
          <div><strong>Базовая проверка файла</strong><small>Необязательная проверка формата и размера биографической страницы</small></div>
        </div>
        <label className="passport-file-picker">
          <Icon name="upload" size={18}/><span>{fileBusy ? 'Проверяем файл…' : 'Выбрать PDF, JPG или PNG'}</span>
          <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={inspectPassportFile} disabled={fileBusy}/>
        </label>
        <small className="passport-file-limit">До {Math.round(DV_DOCUMENT_MAX_BYTES / (1024 * 1024))} МБ. Считывается только сигнатура файла. Файл не загружается и не сохраняется.</small>
        {fileResult && <div className={'passport-file-result ' + (fileResult.ok ? 'is-pass' : 'is-warning')} role="status">
          <strong><Icon name={fileResult.ok ? 'check' : 'info'} size={16}/> {fileResult.ok ? fileResult.format + ' · базовая проверка пройдена' : 'Проверка не пройдена'}</strong>
          <p>{fileResult.message}</p>
          {fileResult.ok && <small>{(fileResult.sizeBytes / (1024 * 1024)).toFixed(2)} МБ. {fileResult.limitation}</small>}
        </div>}
      </section>

      <section className="passport-checker-card passport-checklist-card">
        <div className="passport-checklist-heading">
          <div><span className="section-label">ВАШ ЧЕК-ЛИСТ</span><h2>Сверка данных паспорта</h2><p>Отмечайте пункты после самостоятельной проверки оригинала.</p></div>
          <strong>{checked.length}<small> / {PASSPORT_STEPS.length}</small></strong>
        </div>
        <div className="passport-checklist-progress" role="progressbar" aria-label="Прогресс проверки паспорта" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: progress + '%' }}/></div>
        <div className="passport-checklist-items">
          {PASSPORT_STEPS.map((step) => <label className={'passport-checklist-item' + (checked.includes(step.id) ? ' is-checked' : '')} key={step.id}>
            <input type="checkbox" checked={checked.includes(step.id)} onChange={() => toggle(step.id)}/>
            <span className="passport-checkmark"><Icon name="check" size={13}/></span>
            <span className="passport-checklist-copy"><strong>{step.title}</strong><small>{step.detail}</small></span>
          </label>)}
        </div>
        {!userId && <p className="passport-local-note">Чек-лист будет храниться только в этом сеансе. Войдите через Telegram, чтобы сохранять отметки отдельно для своего профиля на этом устройстве.</p>}
        {checked.length === PASSPORT_STEPS.length && <p className="passport-checklist-complete"><Icon name="check" size={16}/> Все пункты отмечены. Перед поездкой всё равно сверьтесь с персональными инструкциями консульства.</p>}
      </section>

      <div className="passport-security-note">
        <Icon name="lock" size={19}/>
        <p><strong>Границы проверки.</strong> Приложение не распознаёт данные паспорта, не подтверждает подлинность документа, не проверяет визовые отметки и не определяет право на визу. Отметки — ваш личный чек-лист; окончательные требования зависят от официальных инструкций.</p>
      </div>
      <nav className="passport-official-links" aria-label="Официальные источники">
        <a href={PASSPORT_GUIDANCE_URL} target="_blank" rel="noreferrer noopener">Инструкции Госдепартамента по документам <Icon name="arrow" size={14}/></a>
        <a href={PASSPORT_RECIPROCITY_URL} target="_blank" rel="noreferrer noopener">Требования и документы по странам <Icon name="arrow" size={14}/></a>
      </nav>
    </div>
  );
}
