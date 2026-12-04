'use client';

import Link from 'next/link';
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

function ExternalLinkIcon() {
  return (
    <svg
      className="dv-assistant-external-icon"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 4h6v6" />
      <path d="m20 4-9 9" />
      <path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6" />
    </svg>
  );
}

function SendArrowIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </svg>
  );
}

function resizeComposer(element) {
  if (!element) return;
  element.style.height = '40px';
  const nextHeight = Math.min(110, Math.max(40, element.scrollHeight));
  element.style.height = nextHeight + 'px';
  element.style.overflowY = element.scrollHeight > 110 ? 'auto' : 'hidden';
}

export default function DvAssistantPanel({
  session,
  cycle = 'DV-2027',
  selectedCycle: selectedCycleProp,
  onCycleChange,
  onQuotaUpdate,
  quotaSnapshot = null,
}) {
  const { hasPremiumAccess, isTelegramMiniApp, openMainPaywall, currentPlanId } = useGlobal();
  const selectedCycle = selectedCycleProp || cycle;
  const planDefaultLimit = currentPlanId === 'solo_season' ? 7
    : currentPlanId === 'winner_60d' ? 30
      : currentPlanId === 'agency_pack_25' ? 50
        : hasPremiumAccess ? 20 : 2;
  const snapshotMatchesPlan = quotaSnapshot?.planId === currentPlanId
    && Number.isFinite(Number(quotaSnapshot?.dailyLimit));
  const dailyLimit = snapshotMatchesPlan ? Number(quotaSnapshot.dailyLimit) : planDefaultLimit;
  const [quotaBlocked, setQuotaBlocked] = useState(false);
  const [quotaResetAt, setQuotaResetAt] = useState(null);
  const [quotaRemaining, setQuotaRemaining] = useState(
    typeof quotaSnapshot?.remaining === 'number' ? quotaSnapshot.remaining : null
  );
  const [quotaDailyLimit, setQuotaDailyLimit] = useState(
    Number(quotaSnapshot?.dailyLimit) || dailyLimit
  );
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const threadRef = useRef(null);
  const composerInputRef = useRef(null);

  const freeQuestionsLeft = quotaRemaining === null ? 2 : quotaRemaining;
  const soloFreeLeft = Math.max(0, Number(quotaSnapshot?.freeRemaining || 0));
  const remainingLabel = currentPlanId === 'free'
    ? freeQuestionsLeft === 1 ? 'Остался 1 бесплатный вопрос' : 'Осталось ' + freeQuestionsLeft + ' бесплатных вопросов'
    : currentPlanId === 'solo_season' && quotaSnapshot?.quotaType === 'daily'
      ? 'Осталось ' + (quotaRemaining ?? dailyLimit) + ' из ' + dailyLimit + ' вопросов сегодня'
      : currentPlanId === 'solo_season'
        ? soloFreeLeft > 0
          ? soloFreeLeft === 1 ? 'Остался 1 бесплатный вопрос · затем пакет из 5' : 'Осталось ' + soloFreeLeft + ' бесплатных вопроса · затем пакет из 5'
          : 'Осталось ' + Math.max(0, Number(quotaSnapshot?.packageRemaining ?? quotaRemaining ?? 5)) + ' из 5 вопросов пакета'
        : quotaRemaining !== null
        ? 'Осталось ' + quotaRemaining + ' из ' + quotaDailyLimit + ' вопросов сегодня'
        : 'До ' + dailyLimit + ' вопросов сегодня';

  useEffect(() => {
    const preparedPrompt = new URLSearchParams(window.location.search).get('prompt');
    if (preparedPrompt) setQuestion(preparedPrompt.slice(0, 1800));
  }, []);

  useEffect(() => {
    const snapshotLimit = Number(quotaSnapshot?.dailyLimit);
    if (
      typeof quotaSnapshot?.remaining === 'number' &&
      quotaSnapshot?.planId === currentPlanId &&
      Number.isFinite(snapshotLimit)
    ) {
      const remaining = Math.max(0, quotaSnapshot.remaining);
      setQuotaRemaining(remaining);
      setQuotaDailyLimit(snapshotLimit);
      setQuotaBlocked(remaining === 0);
      setQuotaResetAt(quotaSnapshot.resetsAt || null);
      return;
    }
    if (quotaSnapshot) {
      setQuotaRemaining(null);
      setQuotaDailyLimit(dailyLimit);
      setQuotaBlocked(false);
      setQuotaResetAt(null);
    }
  }, [quotaSnapshot, dailyLimit, currentPlanId]);

  useEffect(() => {
    resizeComposer(composerInputRef.current);
  }, [question]);

  useEffect(() => {
    const thread = threadRef.current;
    if (!thread) return;
    thread.scrollTo({ top: thread.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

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
        if (response.status === 402 && payload?.code === 'AI_QUOTA_EXCEEDED') {
          const receivedLimit = Number(payload?.dailyLimit) || dailyLimit;
          const upgradeRequired = Boolean(payload?.upgradeRequired) && !hasPremiumAccess;
          if (upgradeRequired && isTelegramMiniApp) {
            openMainPaywall({
              trigger: 'ai_limit',
              onPaid: () => submitQuestion(undefined, text),
            });
          }
          setQuotaBlocked(true);
          setQuotaResetAt(payload?.resetsAt || null);
          setQuotaRemaining(0);
          setQuotaDailyLimit(receivedLimit);
          onQuotaUpdate?.({
            remaining: 0,
            dailyLimit: receivedLimit,
            packageRemaining: 0,
            freeRemaining: 0,
            planId: payload?.planId || currentPlanId,
            quotaType: payload?.quotaType || quotaSnapshot?.quotaType || 'lifetime',
            accessTier: payload?.accessTier || (hasPremiumAccess ? 'premium' : 'free'),
            upgradeRequired,
            resetsAt: payload?.resetsAt || null,
            checkedAt: new Date().toISOString(),
          });
          if (upgradeRequired && isTelegramMiniApp) {
            setMessages(current => current.slice(0, -2));
            setQuestion(text);
            return;
          }
        }
        throw new Error(payload?.error || 'Помощник временно недоступен. Повторите попытку позже.');
      }

      const receivedLimit = Number(payload.dailyLimit) || dailyLimit;
      if (typeof payload.remaining === 'number') {
        setQuotaRemaining(payload.remaining);
        setQuotaDailyLimit(receivedLimit);
        onQuotaUpdate?.({
          remaining: payload.remaining,
          dailyLimit: receivedLimit,
          packageRemaining: typeof payload.packageRemaining === 'number' ? payload.packageRemaining : null,
          freeRemaining: typeof payload.freeRemaining === 'number' ? payload.freeRemaining : 0,
          planId: payload.planId || currentPlanId,
          quotaType: payload.quotaType || quotaSnapshot?.quotaType || 'lifetime',
          accessTier: payload.accessTier || (hasPremiumAccess ? 'premium' : 'free'),
          upgradeRequired: false,
          packageRemaining: typeof payload.packageRemaining === 'number' ? payload.packageRemaining : null,
          freeRemaining: typeof payload.freeRemaining === 'number' ? payload.freeRemaining : 0,
          planId: payload.planId || currentPlanId,
          quotaType: payload.quotaType || quotaSnapshot?.quotaType || 'lifetime',
          resetsAt: payload.resetsAt || null,
          checkedAt: new Date().toISOString(),
        });
      }

      setQuotaBlocked(false);
      setQuotaResetAt(payload?.resetsAt || null);
      setMessages(current => [
        ...current.slice(0, -1),
        {
          role: 'assistant',
          text: payload.answer,
          sources: payload.sources || [],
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

  function startNewChat() {
    if (busy) return;
    setMessages([]);
    setQuestion('');
    setError('');
    setQuotaBlocked(false);
    setQuotaResetAt(null);
    composerInputRef.current?.blur();
  }

  return (
    <section className="dv-assistant-panel dv-assistant-panel--modern" aria-label="AI-помощник">
      <div className="dv-assistant-navigation">
        <Link className="dv-assistant-back-link" href="/tools">
          <span aria-hidden="true">‹</span>
          Сервисы
        </Link>
        <div className="dv-assistant-header-actions">
          <label className="dv-assistant-cycle-control">
            <select
              aria-label="Цикл программы"
              value={selectedCycle}
              onChange={event => onCycleChange?.(event.target.value)}
              disabled={busy}
            >
              <option value="DV-2026">DV-2026</option>
              <option value="DV-2027">DV-2027</option>
              <option value="DV-2028">DV-2028</option>
            </select>
          </label>
          {messages.length > 0 && (
            <button
              className="dv-assistant-new-chat"
              type="button"
              aria-label="Новый чат"
              title="Новый чат"
              disabled={busy}
              onClick={startNewChat}
            >
              <Icon name="plus" size={16} />
              <span>Новый чат</span>
            </button>
          )}
        </div>
      </div>

      <header className="dv-assistant-page-heading">
        <h2>AI-помощник</h2>
        <p>Ответы с опорой на инструкции Госдепартамента</p>
      </header>

      {messages.length === 0 && (
        <div className="dv-assistant-trust">
          <Icon name="shield" size={16} />
          <span>
            Ответы основаны на официальных источниках. Перед важными решениями сверяйтесь с инструкциями ведомств. Помощник не заменяет консультацию адвоката.
          </span>
        </div>
      )}

      {!session?.access_token && (
        <div className="dv-assistant-login">
          <Icon name="lock" size={18} />
          <p>Войдите через Telegram, чтобы задавать вопросы и использовать личную квоту.</p>
          <a href="https://t.me/DVNavigatorAppBot" target="_blank" rel="noreferrer noopener">
            Открыть бота DV Navigator <Icon name="arrow" size={13} />
          </a>
        </div>
      )}

      <div className="dv-assistant-thread" ref={threadRef} aria-live="polite" aria-relevant="additions text">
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
                  disabled={!session?.access_token || busy || (quotaBlocked && quotaRemaining === 0)}
                  onClick={() => handleStarterQuestion(item)}
                >
                  <span>{item}</span>
                  <Icon name="chevron-right" size={15} />
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message, index) => (
          <article className={'dv-assistant-message is-' + message.role} key={index}>
            {message.role === 'assistant' && (
              <span className="dv-assistant-message-role">DV NAVIGATOR AI</span>
            )}
            <p>{message.text}</p>
            {message.sources?.length > 0 && (
              <div className="dv-assistant-sources">
                <strong>Источники ответа</strong>
                <div className="dv-assistant-source-list">
                  {message.sources.map(source => (
                    <a
                      className="dv-assistant-source-row"
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      key={source.citation || source.url || source.title}
                      aria-label={'Открыть источник: ' + source.title}
                    >
                      <span className="dv-assistant-source-number">[{source.citation}]</span>
                      <span className="dv-assistant-source-copy">
                        {source.title}
                        <small>{sourceFreshness(source)}</small>
                      </span>
                      <ExternalLinkIcon />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </article>
        ))}
      </div>

      {quotaBlocked && (isTelegramMiniApp || !hasPremiumAccess) && (
        <div className="dv-assistant-quota-wall">
          <div className="dv-assistant-quota-wall-copy">
            <strong>{currentPlanId === 'solo_season'
              ? 'Пакет из 5 вопросов исчерпан'
              : currentPlanId === 'free'
                ? 'Бесплатные вопросы закончились'
                : 'Суточная квота AI-помощника исчерпана'}</strong>
            <p>{currentPlanId === 'free' || currentPlanId === 'solo_season'
              ? 'Откройте вопросы к AI-помощнику, пакетную подготовку фото для семьи и полную библиотеку правил DV-2027.'
              : 'Квота восстановится автоматически после окончания текущего 24-часового окна.'}</p>
            {quotaResetAt && <small>Следующее обновление: {new Date(quotaResetAt).toLocaleString('ru-RU')}.</small>}
          </div>
          {(currentPlanId === 'free' || currentPlanId === 'solo_season') && (
            isTelegramMiniApp ? (
              <button
                type="button"
                className="dv-assistant-paywall-trigger"
                onClick={() => openMainPaywall({
                  trigger: 'ai_limit',
                  onPaid: () => submitQuestion(undefined, question),
                })}
              >
                Выбрать тариф ›
              </button>
            ) : (
              <QuickPurchasePanel
                title="Продолжить с Premium"
                description="20 вопросов AI-помощнику в сутки, семейная подготовка фото и полная Библиотека."
                products={[{ productKey: 'premium_30d', title: 'Семейный и полный доступ', price: 399, buttonLabel: 'Открыть Premium · 399 ⭐', featured: true }]}
              />
            )
          )}
        </div>
      )}

      {isTelegramMiniApp && <div className="dv-assistant-quota-indicator" aria-live="polite">{remainingLabel}</div>}
      <form className="dv-assistant-form dv-assistant-composer" onSubmit={submitQuestion}>
          <div className="dv-assistant-composer-main">
            <textarea
              ref={composerInputRef}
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
              placeholder="Задайте вопрос по DV..."
              disabled={!session?.access_token || busy || (quotaBlocked && quotaRemaining === 0)}
            />
            <button
              className={question.trim() ? 'is-ready' : ''}
              type="submit"
              aria-label="Отправить вопрос"
              disabled={!session?.access_token || busy || !question.trim() || (quotaBlocked && quotaRemaining === 0)}
            >
              {busy ? <Icon name="clock" size={18} /> : <SendArrowIcon />}
            </button>
          </div>
          <div className="dv-assistant-composer-bottom">
            <span className="dv-assistant-caution-note">
              <Icon name="lock" size={12} />
              Не вводите паспортные данные
            </span>
            <span className="dv-assistant-composer-separator" aria-hidden="true">·</span>
            <small>{isTelegramMiniApp ? 'Не передавайте личные данные' : remainingLabel}</small>
            {error && <p className="dv-assistant-error" role="alert">{error}</p>}
          </div>
      </form>
    </section>
  );
}
