'use client';

import { useEffect, useState } from 'react';
import { Icon } from './AppUi';
import { inspectDocumentFile, DV_DOCUMENT_MAX_BYTES } from '../../lib/dv-document-checker.mjs';

const CHECKLIST = [
  { id: 'passport', title: 'Паспорта заявителя и каждого члена семьи', detail: 'Проверьте срок действия и требования именно вашего этапа. Для интервью возьмите оригиналы.', applicability: 'Для каждого заявителя' },
  { id: 'birth', title: 'Полные свидетельства о рождении', detail: 'Сверьте форму документа, имена родителей и страновые правила выдачи.', applicability: 'Для каждого заявителя' },
  { id: 'police', title: 'Справки о несудимости', detail: 'Нужны только в случаях, перечисленных Госдепартаментом. Требования зависят от возраста, срока проживания и обстоятельств.', applicability: 'По ситуации' },
  { id: 'marriage', title: 'Свидетельства о браке и его расторжении', detail: 'Подготовьте документы о текущем и предыдущих браках, если применимо.', applicability: 'По ситуации' },
  { id: 'court', title: 'Судебные и тюремные документы', detail: 'Требуются при наличии соответствующих арестов, обвинений или приговоров.', applicability: 'По ситуации' },
  { id: 'military', title: 'Военные документы', detail: 'Проверьте требования к военной службе и освобождению от неё для вашей страны.', applicability: 'По ситуации' },
  { id: 'education', title: 'Подтверждение образования или опыта работы', detail: 'Основной заявитель должен подтвердить квалификацию по правилам DV.', applicability: 'Основной заявитель' },
  { id: 'translations', title: 'Переводы и заверенные копии', detail: 'Проверьте, какие документы нуждаются в переводе и какие формы заверения принимает консульство.', applicability: 'По требованиям страны' },
  { id: 'ds260', title: 'Подтверждение отправки DS-260', detail: 'Сохраните confirmation page отдельно и не передавайте её посторонним.', applicability: 'Для каждого заявителя' },
  { id: 'interview', title: 'Уведомление о собеседовании и инструкции посольства', detail: 'Проверьте список документов и дополнительные требования назначенного консульства.', applicability: 'После назначения интервью' },
];

const OFFICIAL_DOCS_URL = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-prepare-supporting-documents.html';
const RECIPROCITY_URL = 'https://travel.state.gov/content/travel/en/us-visas/Visa-Reciprocity-and-Civil-Documents-by-Country.html';
const INTERVIEW_URL = 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-interview/diversity-visa-applicant-interview.html';

export default function DocumentReadinessChecker({ cycle = 'DV-2027', userId = '' }) {
  const storageKey = userId ? \`dv-document-checklist:\${userId}:\${cycle}\` : '';
  const [checked, setChecked] = useState([]);
  const [loadedKey, setLoadedKey] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const [fileResult, setFileResult] = useState(null);

  useEffect(() => {
    if (!storageKey) {
      setChecked([]);
      setLoadedKey('');
      return;
    }
    try {
      const parsed = JSON.parse(window.localStorage.getItem(storageKey) || '[]');
      setChecked(Array.isArray(parsed) ? parsed.filter(id => CHECKLIST.some(task => task.id === id)) : []);
    } catch {
      setChecked([]);
    }
    setLoadedKey(storageKey);
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey || loadedKey !== storageKey) return;
    try { window.localStorage.setItem(storageKey, JSON.stringify(checked)); } catch {}
  }, [checked, storageKey, loadedKey]);

  function toggle(id) {
    setChecked(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  }

  async function inspectFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFileBusy(true);
    setFileResult(null);
    const result = await inspectDocumentFile(file);
    setFileResult(result);
    setFileBusy(false);
  }

  const progress = Math.round((checked.length / CHECKLIST.length) * 100);

  return (
    <div className="document-readiness-layout">
      <section className="document-checker-card">
        <div className="document-checker-heading">
          <span className="document-checker-icon"><Icon name="lock" size={22}/></span>
          <div><span className="section-label">ЛОКАЛЬНАЯ ПРОВЕРКА ФАЙЛА</span><h2>Проверить формат документа</h2><p>Файл не отправляется на сервер и не сохраняется в приложении. Проверяется только его заголовок и размер.</p></div>
        </div>
        <label className="document-file-picker">
          <Icon name="file" size={18}/><span>{fileBusy ? 'Проверяем файл…' : 'Выбрать PDF, JPG или PNG'}</span>
          <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={inspectFile} disabled={fileBusy}/>
        </label>
        <small className="document-file-limit">Максимальный размер — {Math.round(DV_DOCUMENT_MAX_BYTES / (1024 * 1024))} МБ. Поддерживаются PDF, JPEG и PNG.</small>
        {fileResult && <div className={fileResult.ok ? 'document-file-result is-pass' : 'document-file-result is-warning'} role="status">
          <strong><Icon name={fileResult.ok ? 'check' : 'alert'} size={16}/> {fileResult.ok ? \`\${fileResult.format} · базовая проверка пройдена\` : 'Файл не прошёл проверку'}</strong>
          <p>{fileResult.message}</p>
          {fileResult.ok && <small>{(fileResult.sizeBytes / (1024 * 1024)).toFixed(2)} МБ. {fileResult.limitation}</small>}
        </div>}
      </section>

      <section className="document-checklist-card">
        <div className="document-checklist-heading"><div><span className="section-label">{cycle} · ДОКУМЕНТЫ</span><h2>Личный список подготовки</h2><p>Отмечайте только те пункты, которые относятся к вашему делу.</p></div><strong>{checked.length}/{CHECKLIST.length}</strong></div>
        <div className="document-checklist-progress" role="progressbar" aria-label="Прогресс списка документов" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100"><span style={{ width: progress + '%' }}/></div>
        <div className="document-checklist-items">
          {CHECKLIST.map(item => <label className={checked.includes(item.id) ? 'document-checklist-item is-checked' : 'document-checklist-item'} key={item.id}>
            <input type="checkbox" checked={checked.includes(item.id)} onChange={() => toggle(item.id)}/>
            <span className="document-checklist-mark"><Icon name="check" size={13}/></span>
            <span><strong>{item.title}</strong><small>{item.detail}</small></span>
            <em>{item.applicability}</em>
          </label>)}
        </div>
        {!userId && <p className="document-local-note">Войдите через Telegram, чтобы сохранять личный список на этом устройстве для своего профиля.</p>}
        <div className="document-official-links">
          <a href={OFFICIAL_DOCS_URL} target="_blank" rel="noreferrer">Перечень supporting documents <Icon name="arrow" size={13}/></a>
          <a href={RECIPROCITY_URL} target="_blank" rel="noreferrer">Требования по странам <Icon name="arrow" size={13}/></a>
          <a href={INTERVIEW_URL} target="_blank" rel="noreferrer">Что взять на интервью <Icon name="arrow" size={13}/></a>
        </div>
      </section>
      <div className="document-security-note"><Icon name="shield" size={18}/><p><strong>Важно:</strong> эта проверка не подтверждает подлинность или достаточность документов. Не загружайте сюда паспорта, свидетельства и справки для хранения. Окончательный список определяется официальными инструкциями Госдепартамента и конкретного консульства.</p></div>
    </div>
  );
}
