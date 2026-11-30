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
  const endOfThreadRef = useRef(null);

  const remainingLabel = hasPremiumAccess
    ? 'Premium · до 20 вопросов в сутки'
    : '2 бесплатных вопроса в сутки';

  async function submitQuestion(event, preparedQuestion) {
    event?.preventDefault();
    const text = (typeof preparedQuestion === 'string' ? preparedQuestion : question).trim();

    if (!text || busy) return;
    if (!session?.access_token) {
      setError('Чтобы пользоваться помощником, откройте Mini App через @DVNavigatorAppBot и войдите в аккаунт.');
      return;
    }

    setQuestion('');
    setError('');
    setMessages(current => [
      ...current,
      { role: 'user', text },
      { role: 'assistant', text: 'Подбираем официальные источники…', loading: true },
    ]);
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
      if (typeof payload.remaining === 'number') {
        onQuotaUpdate?.({
          remaining: payload.remaining,
          dailyLimit: Number(payload.dailyLimit) || dailyLimit,
          accessTier: payload.accessTier || (hasPremiumAccess ? 'premium' : 'free'),
          upgradeRequired: false,
          resetsAt: payload.resetsAt || null,
          checkedAt: new Date().toISOString(),
        });
      }
      setMessages(current => [
        ...current.slice(0, -1),
        {
          role: 'assistant',
          text: payload.answer,
          sources: payload.sources || [],
          remaining: payload.remaining,
          dailyLimit: Number(payload.dailyLimit) || dailyLimit,
        },
      ]);
    } catch (requestError) {
      setMessages(current => current.slice(0, -1));
      setError(requestError?.message || 'Не удалось получить ответ.');
      setQuestion(text);
    } finally {
      setBusy(false);
    }
  }

  function handleStarterQuestion(item) {
    if (!busy) void submitQuestion(undefined, item);
  }

  useEffect(() => {
    endOfThreadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  return (
    <section className="dv-assistant-panel dv-assistant-panel--modern">
      <div className="dv-assistant-trust">
        <Icon name="shield" size={16}/>
        <span>Ответы основаны на официальных источниках. Перед важными решениями сверяйтесь с инструкциями ведомств; помощник не заменяет консультацию адвоката.</span>
      </div>

      {!session?.access_token && (
        <div className="dv-assistant-login">
          <Icon name="lock" size={18}/>
          <p>Войдите через Telegram, чтобы задавать вопросы и использовать личную квоту.</p>
          <a href="https://t.me/DVNavigatorAppBot" target="_blank" rel="noreferrer noopener">
            Открыть бота DV Navigator <Icon name="arrow" size={13}/>
          </a>
        </div>
      )}

      <div className="dv-assistant-thread" aria-live="polite" aria-relevant="additions text">
        {messages.length === 0 && (
          <div className="dv-assistant-welcome">
            <span className="dv-assistant-welcome-kicker">НАЧНИТЕ ДИАЛОГ</span>
            <strong>Что нужно прояснить?</strong>
            <p>Спросите о документах, DS-260, интервью или сроках. В ответе появятся ссылки на использованные источники.</p>
            <div className="dv-assistant-starters" aria-label="Примеры вопросов">
              {STARTER_QUESTIONS.map(item => (
                <button
                  type="button"
                  key={item}
                  disabled={!session?.access_token || busy}
                  onClick={() => handleStarterQuestion(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message, index) => (
          <article className={'dv-assistant-message is-' + message.role} key={index}>
            <span className="dv-assistant-message-role">{message.role === 'user' ? 'ВЫ' : 'DV NAVIGATOR AI'}</span>
            <p>{message.text}</p>
            {message.sources?.length > 0 && (
              <div className="dv-assistant-sources">
                <strong>Источники ответа</strong>
                {message.sources.map(source => (
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    key={source.citation || source.url || source.title}
                  >
                    <span className="dv-assistant-source-number">[{source.citation}]</span>
                    <span className="dv-assistant-source-copy">
                      {source.title}
                      <small>{sourceFreshness(source)}</small>
                    </span>
                    <Icon name="arrow" size={13}/>
                  </a>
                ))}
              </div>
            )}
            {typeof message.remaining === 'number' && (
              <small className="dv-assistant-remaining">Осталось сегодня: {message.remaining} из {message.dailyLimit || dailyLimit} вопросов</small>
            )}
          </article>
        ))}
        <div ref={endOfThreadRef}/>
      </div>

      {quotaBlocked && !hasPremiumAccess && (
        <div className="dv-assistant-quota-wall">
          <div className="dv-assistant-quota-wall-copy">
            <strong>Бесплатные вопросы на сегодня закончились</strong>
            <p>В бесплатном доступе доступны 2 вопроса в сутки. Premium открывает 20 вопросов каждый день.</p>
            {quotaResetAt && <small>Лимит обновится {new Date(quotaResetAt).toLocaleString('ru-RU')} (UTC).</small>}
          </div>
          <QuickPurchasePanel
            title="Продолжить с Premium"
            description="20 вопросов AI-помощнику в сутки, семейная проверка фото и полная Библиотека руководств."
            products={[{ productKey: 'premium_30d', title: 'Семейный и полный доступ', price: 399, buttonLabel: 'Открыть Premium · 399 ⭐', featured: true }]}
          />
        </div>
      )}

      {(!quotaBlocked || hasPremiumAccess) && (
        <form className="dv-assistant-form dv-assistant-composer" onSubmit={submitQuestion}>
          <div className="dv-assistant-composer-top">
            <label className="dv-assistant-cycle-control">
              <span>ЦИКЛ</span>
              <select value={selectedCycle} onChange={event => setSelectedCycle(event.target.value)} disabled={busy}>
                <option value="DV-2026">DV-2026</option>
                <option value="DV-2027">DV-2027</option>
                <option value="DV-2028">DV-2028</option>
              </select>
            </label>
            <small>{remainingLabel}</small>
          </div>
          <div className="dv-assistant-composer-main">
            <textarea
              value={question}
              onChange={event => setQuestion(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={1800}
              rows={1}
              aria-label="Ваш вопрос AI-помощнику"
              placeholder="Спросите о документах, интервью или сроках…"
              disabled={!session?.access_token || busy}
            />
            <button
              type="submit"
              aria-label="Отправить вопрос"
              disabled={!session?.access_token || busy || !question.trim()}
            >
              {busy ? <Icon name="clock" size={19}/> : <Icon name="arrow" size={19}/>}
            </button>
          </div>
          <div className="dv-assistant-composer-bottom">
            <span className="dv-assistant-caution-note"><Icon name="lock" size={12}/> Не отправляйте номера паспортов и другие секретные данные.</span>
            {error && <p className="dv-assistant-error" role="alert">{error}</p>}
          </div>
        </form>
      )}
      {error && quotaBlocked && !hasPremiumAccess && <p className="dv-assistant-error" role="alert">{error}</p>}
    </section>
  );
}
