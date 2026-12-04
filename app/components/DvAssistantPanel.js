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
  const { hasPremiumAccess, isTelegramMiniApp, openMainPaywall, currentPlanId, aiQuotaSnapshot: sharedQuotaSnapshot, updateAiQuotaSnapshot, aiQuotaSnapshot } = useGlobal();
  const selectedCycle = selectedCycleProp || cycle;
  const activeQuotaSnapshot = quotaSnapshot || sharedQuotaSnapshot;
  const planQuotaDefaults = { free: 2, solo_season: 7, family_season: 20, winner_60d: 30, agency_pack_25: 50 };
  const dailyLimit = Number(activeQuotaSnapshot?.dailyLimit) || (isTelegramMiniApp
    ? planQuotaDefaults[currentPlanId] || (hasPremiumAccess ? 20 : 2)
    : hasPremiumAccess ? 20 : 2);
  const quotaTypeDefault = isTelegramMiniApp
    ? currentPlanId === 'solo_season' ? 'lifetime_bonus' : hasPremiumAccess ? 'daily' : 'lifetime'
    : hasPremiumAccess ? 'daily' : 'lifetime';
  const [quotaBlocked, setQuotaBlocked] = useState(activeQuotaSnapshot?.remaining === 0);
  const [quotaUpgradeRequired, setQuotaUpgradeRequired] = useState(activeQuotaSnapshot?.remaining === 0 && ['free', 'solo_season'].includes(currentPlanId));
  const [quotaResetAt, setQuotaResetAt] = useState(activeQuotaSnapshot?.resetsAt || null);
  const [quotaRemaining, setQuotaRemaining] = useState(
    typeof activeQuotaSnapshot?.remaining === 'number' ? activeQuotaSnapshot.remaining : null
  );
  const [quotaPackageRemaining, setQuotaPackageRemaining] = useState(
    typeof activeQuotaSnapshot?.packageRemaining === 'number' ? activeQuotaSnapshot.packageRemaining : null
  );
  const [quotaDailyLimit, setQuotaDailyLimit] = useState(dailyLimit);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const threadRef = useRef(null);
  const composerInputRef = useRef(null);

  const quotaType = activeQuotaSnapshot?.quotaType || quotaTypeDefault;
  const questionWord = (value) => value === 1 ? 'вопрос' : value >= 2 && value <= 4 ? 'вопроса' : 'вопросов';
  const remainingLabel = !isTelegramMiniApp
    ? quotaRemaining !== null
      ? 'Осталось ' + quotaRemaining + ' из ' + quotaDailyLimit + ' вопросов'
      : 'До ' + dailyLimit + ' вопросов в сутки'
    : quotaRemaining !== null
    ? quotaType === 'daily'
      ? 'Осталось ' + quotaRemaining + ' из ' + quotaDailyLimit + ' вопросов сегодня'
      : quotaType === 'lifetime_bonus'
        ? 'Пакет: ' + (quotaPackageRemaining ?? Math.max(0, quotaRemaining - 2)) + ' из 5 вопросов · ещё 2 бесплатных'
        : quotaRemaining === 1 ? 'Остался 1 бесплатный вопрос' : 'Осталось ' + quotaRemaining + ' бесплатных ' + questionWord(quotaRemaining)
    : quotaType === 'daily'
      ? 'До ' + dailyLimit + ' вопросов в сутки'
      : quotaType === 'lifetime_bonus'
        ? '5 вопросов пакета + 2 бесплатных'
        : '2 бесплатных вопроса';

  useEffect(() => {
    const preparedPrompt = new URLSearchParams(window.location.search).get('prompt');
    if (preparedPrompt) setQuestion(preparedPrompt.slice(0, 1800));
  }, []);

  useEffect(() => {
    const snapshotLimit = Number(activeQuotaSnapshot?.dailyLimit);
    if (
      typeof activeQuotaSnapshot?.remaining === 'number' &&
      snapshotLimit === dailyLimit
    ) {
      const nextRemaining = Math.max(0, activeQuotaSnapshot.remaining);
      setQuotaRemaining(nextRemaining);
      setQuotaPackageRemaining(
        typeof activeQuotaSnapshot.packageRemaining === 'number' ? activeQuotaSnapshot.packageRemaining : null
      );
      setQuotaDailyLimit(snapshotLimit);
      setQuotaResetAt(activeQuotaSnapshot.resetsAt || null);
      setQuotaBlocked(nextRemaining === 0);
      setQuotaUpgradeRequired(nextRemaining === 0 && ['free', 'solo_season'].includes(currentPlanId));
      return;
    }
    if (activeQuotaSnapshot) {
      setQuotaRemaining(null);
      setQuotaPackageRemaining(null);
      setQuotaDailyLimit(dailyLimit);
    }
  }, [activeQuotaSnapshot, dailyLimit, currentPlanId]);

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
        if (response.status === 402 || response.status === 429 || payload?.code === 'AI_QUOTA_EXCEEDED') {
          const receivedLimit = Number(payload?.dailyLimit) || dailyLimit;
          const upgradeRequired = Boolean(payload?.upgradeRequired) && !hasPremiumAccess;
          setQuotaUpgradeRequired(upgradeRequired);
          if (upgradeRequired && isTelegramMiniApp) {
            openMainPaywall({
              trigger: 'ai_limit',
              onPaid: () => submitQuestion(undefined, text),
            });
          }
          setQuotaBlocked(upgradeRequired);
          setQuotaResetAt(payload?.resetsAt || null);
          setQuotaRemaining(0);
          setQuotaPackageRemaining(0);
          setQuotaDailyLimit(receivedLimit);
          updateAiQuotaSnapshot?.({
            ...(activeQuotaSnapshot || {}),
            remaining: 0,
            dailyLimit: receivedLimit,
            quotaType: payload?.quotaType || quotaType,
            packageRemaining: 0,
            resetsAt: payload?.resetsAt || null,
            checkedAt: new Date().toISOString(),
            planId: currentPlanId,
          });
          onQuotaUpdate?.({
            remaining: 0,
            dailyLimit: receivedLimit,
            quotaType: payload?.quotaType || quotaType,
            packageRemaining: 0,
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
        setQuotaPackageRemaining(typeof payload.packageRemaining === 'number' ? payload.packageRemaining : null);
        setQuotaBlocked(payload.remaining === 0);
        setQuotaUpgradeRequired(payload.remaining === 0 && ['free', 'solo_season'].includes(payload.planId || currentPlanId));
        setQuotaDailyLimit(receivedLimit);
        updateAiQuotaSnapshot?.({
          ...(activeQuotaSnapshot || {}),
          remaining: payload.remaining,
          dailyLimit: receivedLimit,
          quotaType: payload.quotaType || quotaType,
          packageRemaining: typeof payload.packageRemaining === 'number' ? payload.packageRemaining : null,
          resetsAt: payload.resetsAt || null,
          checkedAt: new Date().toISOString(),
          planId: payload.planId || currentPlanId,
        });
        onQuotaUpdate?.({
          remaining: payload.remaining,
          dailyLimit: receivedLimit,
          quotaType: payload.quotaType || quotaType,
          packageRemaining: typeof payload.packageRemaining === 'number' ? payload.packageRemaining : null,
          accessTier: payload.accessTier || (hasPremiumAccess ? 'premium' : 'free'),
          upgradeRequired: false,
          resetsAt: payload.resetsAt || null,
          checkedAt: new Date().toISOString(),
        });
      }

      setQuotaBlocked(payload.remaining === 0);
      setQuotaUpgradeRequired(payload.remaining === 0 && ['free', 'solo_season'].includes(payload.planId || currentPlanId));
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
                  disabled={!session?.access_token || busy || quotaBlocked || quotaRemaining === 0}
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

      {(quotaBlocked || quotaRemaining === 0) && (
        <div className="dv-assistant-quota-wall">
          <div className="dv-assistant-quota-wall-copy">
            <strong>{currentPlanId === 'solo_season' ? 'Пакет вопросов исчерпан' : quotaType === 'daily' ? 'Лимит на сегодня закончился' : 'Бесплатные вопросы закончились'}</strong>
            <p>{quotaUpgradeRequired
              ? 'Откройте больше вопросов к AI-помощнику, семейную проверку фото и доступ к руководствам DV-2027.'
              : 'Лимит обновится автоматически. До этого момента новые вопросы временно недоступны.'}</p>
            {quotaResetAt && <small>Сброс квоты: {new Date(quotaResetAt).toLocaleString('ru-RU')}.</small>}
          </div>
          {quotaUpgradeRequired && isTelegramMiniApp ? (
            <button
              type="button"
              className="dv-assistant-paywall-trigger"
              onClick={() => openMainPaywall({
                trigger: 'ai_limit',
                onPaid: () => submitQuestion(undefined, question),
              })}
            >
              Открыть тарифы и продолжить диалог
            </button>
          ) : quotaUpgradeRequired ? (
            <QuickPurchasePanel
              title="Продолжить с Premium"
              description="20 вопросов AI-помощнику в сутки, семейная проверка фото и полная Библиотека руководств."
              products={[{ productKey: 'premium_30d', title: 'Семейный и полный доступ', price: 399, buttonLabel: 'Открыть Premium · 399 ⭐', featured: true }]}
            />
          ) : null}
        </div>
      )}

      {!(quotaBlocked || quotaRemaining === 0) && (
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
              disabled={!session?.access_token || busy}
            />
            <button
              className={question.trim() ? 'is-ready' : ''}
              type="submit"
              aria-label="Отправить вопрос"
              disabled={!session?.access_token || busy || !question.trim() || quotaBlocked || quotaRemaining === 0}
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
            <small aria-live="polite">{remainingLabel}</small>
            {error && <p className="dv-assistant-error" role="alert">{error}</p>}
          </div>
        </form>
      )}
      {error && (quotaBlocked || quotaRemaining === 0) && <p className="dv-assistant-error" role="alert">{error}</p>}
    </section>
  );
}
