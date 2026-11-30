'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from './AppUi';
import { useGlobal } from '../GlobalProvider';
import QuickPurchasePanel from './QuickPurchasePanel';

function sourceFreshness(source) {
  const date = source.lastVerifiedAt
    ? new Date(source.lastVerifiedAt).toLocaleDateString('ru-RU')
    : '';
  if (source.monitoring === 'live-fetch') return date ? 'Загружено при подготовке ответа · ' + date : 'Загружено непосредственно перед ответом';
  if (source.monitoring === 'manual-legal-review') return date ? 'Судебный документ · ручная проверка ' + date : 'Судебный документ · ручная проверка';
  if (source.monitoring === 'automatic') return date ? 'Автоматический мониторинг · ' + date : 'Автоматический официальный мониторинг';
  if (source.monitoring === 'editorial-review') return date ? 'Публикация проверена редактором · ' + date : 'Публикация проверена редактором';
  return date ? 'Проверено ' + date : 'Официальная справочная страница · ручная сверка';
}

const STARTER_QUESTIONS = [
  'Какие документы обычно готовят после отбора?',
  'Когда требуется справка о несудимости?',
  'Как проверять актуальность Visa Bulletin?',
];

export default function DvAssistantPanel({ session, cycle = 'DV-2027', onQuotaUpdate }) {
  const { hasPremiumAccess } = useGlobal();
  const dailyLimit = hasPremiumAccess ? 20 : 2;
  const [quotaBlocked, setQuotaBlocked] = useState(false);
  const [quotaResetAt, setQuotaResetAt] = useState(null);
  const [question, setQuestion] = useState('');
  const [selectedCycle, setSelectedCycle] = useState(cycle);
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const remainingLabel = hasPremiumAccess
    ? 'До 20 вопросов в сутки по активному платному доступу.'
    : '2 бесплатных вопроса в сутки. Для 20 вопросов в день откройте Premium.';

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
      if (!response.ok || !payload?.ok) {
        if (response.status === 429) {
          const upgradeRequired = Boolean(payload?.upgradeRequired) && !hasPremiumAccess;
          setQuotaBlocked(upgradeRequired);
          setQuotaResetAt(payload?.resetsAt || null);
          onQuotaUpdate?.({
            remaining: 0,
            dailyLimit: Number(payload?.dailyLimit) || dailyLimit,
            accessTier: payload?.accessTier || (hasPremiumAccess ? 'premium' : 'free'),
            upgradeRequired,
            resetsAt: payload?.resetsAt || null,
            checkedAt: new Date().toISOString(),
          });
        }
        throw new Error(payload?.error || 'Помощник временно недоступен. Повторите попытку позже.');
      }
      setQuotaBlocked(false);
      setQuotaResetAt(payload?.resetsAt || null);
      if (typeof payload.remaining === 'number') onQuotaUpdate?.({
        remaining: payload.remaining,
        dailyLimit: Number(payload.dailyLimit) || dailyLimit,
        accessTier: payload.accessTier || (hasPremiumAccess ? 'premium' : 'free'),
        upgradeRequired: false,
        resetsAt: payload.resetsAt || null,
        checkedAt: new Date().toISOString(),
      });
      setMessages(current => [...current.slice(0, -1), {
        role: 'assistant',
        text: payload.answer,
        sources: payload.sources || [],
        remaining: payload.remaining,
        dailyLimit: Number(payload.dailyLimit) || dailyLimit,
      }]);
    } catch (requestError) {
      setMessages(current => current.slice(0, -1));
      setError(requestError?.message || 'Не удалось получить ответ.');
      setQuestion(text);
    } finally {
      setBusy(false);
    }
  }

  const endOfThreadRef = useRef(null);

  useEffect(() => {
    endOfThreadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  return (
    <section className="dv-assistant-panel dv-assistant-panel--modern">
      <header className="dv-assistant-topbar">
        <div className="dv-assistant-topbar-identity">
          <span className="dv-assistant-mark"><Icon name="spark" size={21}/></span>
          <span><strong>DV Navigator AI</strong><small>Помощник по программе Diversity Visa · {selectedCycle}</small></span>
        </div>
        <span className="dv-assistant-source-badge"><Icon name="shield" size={12}/> ОФИЦИАЛЬНЫЕ ИСТОЧНИКИ</span>
      </header>
      <div className="dv-assistant-trust"><Icon name="shield" size={16}/><span>Сверяйте важные решения с официальными инструкциями. Ответ помощника носит информационный характер и не заменяет консультацию адвоката.</span></div>
      {!session?.access_token && <div className="dv-assistant-login">
        <Icon name="lock" size={18}/><p>Войдите через Telegram, чтобы задавать вопросы и использовать личную квоту.</p>
        <a href="https://t.me/DVNavigatorAppBot">Открыть бота DV Navigator <Icon name="arrow" size={13}/></a>
      </div>}
      <div className="dv-assistant-thread" aria-live="polite" aria-relevant="additions text">
        {messages.length === 0 && <div className="dv-assistant-welcome">
          <span className="dv-assistant-welcome-kicker">НАЧНИТЕ ДИАЛОГ</span>
          <strong>Что нужно прояснить?</strong>
          <p>Напишите вопрос о допуске, документах, DS-260 или интервью. В ответе будут ссылки на использованные источники.</p>
          <div className="dv-assistant-starters">
            {STARTER_QUESTIONS.map((item) => <button type="button" key={item} disabled={!session?.access_token || busy} onClick={() => setQuestion(item)}>{item}<Icon name="arrow" size={13}/></button>)}
          </div>
        </div>}
        {messages.map((message, index) => <article className={'dv-assistant-message is-' + message.role} key={index}>
          <span className="dv-assistant-message-role">{message.role === 'user' ? 'ВЫ' : 'DV NAVIGATOR AI'}</span>
          <p>{message.text}</p>
          {message.sources?.length > 0 && <div className="dv-assistant-sources">
            <strong>Источники ответа</strong>
            {message.sources.map((source) => <a href={source.url} target="_blank" rel="noreferrer noopener" key={source.citation}>
              <span className="dv-assistant-source-number">[{source.citation}]</span>
              <span className="dv-assistant-source-copy">{source.title}<small>{sourceFreshness(source)}</small></span>
              <Icon name="arrow" size={13}/>
            </a>)}
          </div>}
          {typeof message.remaining === 'number' && <small className="dv-assistant-remaining">Осталось сегодня: {message.remaining} из {message.dailyLimit || dailyLimit} вопросов</small>}
        </article>)}
        <div ref={endOfThreadRef}/>
      </div>
      {quotaBlocked && !hasPremiumAccess && <div className="dv-assistant-quota-wall">
        <div className="dv-assistant-quota-wall-copy">
          <strong>Бесплатные вопросы на сегодня закончились</strong>
          <p>В бесплатном доступе доступны 2 вопроса в сутки. Premium открывает 20 вопросов каждый день.</p>
          {quotaResetAt && <small>Лимит обновится {new Date(quotaResetAt).toLocaleString('ru-RU')} (UTC).</small>}
        </div>
        <QuickPurchasePanel title="Продолжить с Premium" description="20 вопросов AI-помощнику в сутки, семейная проверка фото и полная Библиотека руководств." products={[{ productKey: 'premium_30d', title: 'Семейный и полный доступ', price: 399, buttonLabel: 'Открыть Premium · 399 ⭐', featured: true }]}/>
      </div>}
      {(!quotaBlocked || hasPremiumAccess) && <form className="dv-assistant-form dv-assistant-composer" onSubmit={submitQuestion}>
        <div className="dv-assistant-composer-top">
          <label className="dv-assistant-cycle-control">ЦИКЛ
            <select value={selectedCycle} onChange={(event) => setSelectedCycle(event.target.value)} disabled={busy}>
              <option>DV-2026</option><option>DV-2027</option><option>DV-2028</option>
            </select>
          </label>
          <small>{remainingLabel}</small>
        </div>
        <label className="dv-assistant-question">ВАШ ВОПРОС
          <textarea value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={1800} rows={3} placeholder="Например: какие документы нужно взять на интервью?" disabled={!session?.access_token || busy}/>
        </label>
        <div className="dv-assistant-form-footer">
          <span className="dv-assistant-privacy-note"><Icon name="lock" size={13}/> Не отправляйте номера паспортов и другие секретные данные.</span>
          <button type="submit" className="button-primary" disabled={!session?.access_token || busy || !question.trim()}>{busy ? 'Готовим ответ…' : 'Отправить вопрос'} <Icon name="arrow" size={15}/></button>
        </div>
        {error && <p className="dv-assistant-error" role="alert">{error}</p>}
      </form>}
      {error && quotaBlocked && <p className="dv-assistant-error" role="alert">{error}</p>}
    </section>
  );
}
