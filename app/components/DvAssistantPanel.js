'use client';

import { useState } from 'react';
import { Icon } from './AppUi';

const STARTER_QUESTIONS = [
  'Какие документы обычно готовят после отбора?',
  'Когда требуется справка о несудимости?',
  'Как проверять актуальность Visa Bulletin?',
];

export default function DvAssistantPanel({ session, cycle = 'DV-2027' }) {
  const [question, setQuestion] = useState('');
  const [selectedCycle, setSelectedCycle] = useState(cycle);
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const remainingLabel = 'Лимит — до 15 вопросов в сутки на аккаунт. История чата не сохраняется на сервере.';

  async function submitQuestion(event) {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    if (!session?.access_token) {
      setError('Чтобы пользоваться помощником, откройте Mini App через @DVNavigatorAppBot и войдите в аккаунт.');
      return;
    }
    setQuestion('');
    setError('');
    setMessages(current => [...current, { role: 'user', text }, { role: 'assistant', text: 'Подбираем официальные источники…', loading: true }]);
    setBusy(true);
    try {
      const response = await fetch('/api/ai-assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token,
        },
        body: JSON.stringify({ question: text, cycle: selectedCycle }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || 'Помощник временно недоступен. Повторите попытку позже.');
      setMessages(current => [...current.slice(0, -1), {
        role: 'assistant',
        text: payload.answer,
        sources: payload.sources || [],
        remaining: payload.remaining,
      }]);
    } catch (requestError) {
      setMessages(current => current.slice(0, -1));
      setError(requestError?.message || 'Не удалось получить ответ.');
      setQuestion(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dv-assistant-panel">
      <div className="dv-assistant-heading">
        <span className="dv-assistant-mark"><Icon name="spark" size={24}/></span>
        <div><span className="section-label">DV NAVIGATOR · AI ASSISTANT</span><h2>Помощник по официальным правилам</h2><p>Ответы на основе официальных страниц Госдепартамента и опубликованных проверенных материалов.</p></div>
      </div>
      <div className="dv-assistant-trust"><Icon name="shield-check" size={17}/><span>Помощник не принимает решения по делу и не заменяет инструкции посольства или консультацию адвоката.</span></div>
      {!session?.access_token && <div className="dv-assistant-login"><Icon name="lock" size={18}/><p>Войдите через Telegram, чтобы задавать вопросы и использовать личную квоту.</p><a href="https://t.me/DVNavigatorAppBot">Открыть бота DV Navigator <Icon name="arrow" size={13}/></a></div>}
      <div className="dv-assistant-messages" aria-live="polite">
        {messages.length === 0 && <div className="dv-assistant-welcome"><strong>С чего начнём?</strong><p>Уточните вопрос и программный цикл. Я приложу ссылки на использованные официальные источники.</p><div className="dv-assistant-starters">{STARTER_QUESTIONS.map(item => <button type="button" key={item} disabled={!session?.access_token || busy} onClick={() => setQuestion(item)}>{item}</button>)}</div></div>}
        {messages.map((message, index) => <article className={'dv-assistant-message is-' + message.role} key={index}>
          <span className="dv-assistant-message-role">{message.role === 'user' ? 'ВАШ ВОПРОС' : 'DV NAVIGATOR AI'}</span>
          <p>{message.text}</p>
          {message.sources?.length > 0 && <div className="dv-assistant-sources"><strong>Источники ответа</strong>{message.sources.map(source => <a href={source.url} target="_blank" rel="noreferrer" key={source.citation}><span>[{source.citation}]</span><span>{source.title}<small>{source.lastVerifiedAt ? 'Проверено ' + new Date(source.lastVerifiedAt).toLocaleDateString('ru-RU') : source.monitoring === 'automatic' ? 'Автоматический официальный мониторинг' : source.monitoring === 'editorial-review' ? 'Публикация проверена редактором' : 'Официальная справочная страница · ручная сверка'}</small></span><Icon name="arrow" size={13}/></a>)}</div>}
        </article>)}
      </div>
      <form className="dv-assistant-form" onSubmit={submitQuestion}>
        <label>Программный цикл<select value={selectedCycle} onChange={event => setSelectedCycle(event.target.value)} disabled={busy}><option>DV-2026</option><option>DV-2027</option><option>DV-2028</option></select></label>
        <label>Ваш вопрос<textarea value={question} onChange={event => setQuestion(event.target.value)} maxLength={1800} rows={3} placeholder="Например: какие документы подготовить к интервью?" disabled={!session?.access_token || busy}/></label>
        <div className="dv-assistant-form-footer"><small>{remainingLabel}</small><button type="submit" className="button-primary" disabled={!session?.access_token || busy || !question.trim()}>{busy ? 'Готовим ответ…' : 'Задать вопрос'} <Icon name="arrow" size={15}/></button></div>
        {error && <p className="dv-assistant-error" role="alert">{error}</p>}
      </form>
      <div className="dv-assistant-privacy"><Icon name="lock" size={15}/><span>Не отправляйте номера дела, confirmation number, паспортные данные, адреса, даты рождения или фотографии документов. Текст вопроса не сохраняется DV Navigator; для ответа он передаётся AI-провайдеру. Чат не сохраняется после закрытия раздела.</span></div>
    </section>
  );
}
