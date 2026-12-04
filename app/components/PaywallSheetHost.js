'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useGlobal, usePaywall, triggerHaptic } from '../GlobalProvider';
import { cancelPendingStarsOrder } from '../../lib/stars-payments-client.mjs';
import './paywall-sheet.css';

const TRIGGER_COPY = {
  photo_export: { title: 'Скачайте готовое фото 600×600', subtitle: 'Без загрузки паспорта · Доступ действует весь сезон DV-2027' },
  ai_limit: { title: 'Продолжите диалог с AI-помощником', subtitle: 'Ответы со ссылками на правила Госдепартамента США' },
  library_lock: { title: 'Откройте пошаговые гайды DV-2027', subtitle: 'Включая инструкцию по оплате сбора $1 из РФ и СНГ' },
  profile: { title: 'Выберите доступ на сезон DV-2027', subtitle: 'Разовый платёж в Stars · Без подписки и автосписаний' },
};

function SheetFrame({ labelledBy, onClose, children, busy }) {
  return (
    <div className="dv-paywall-overlay" role="presentation" onClick={() => { if (!busy) onClose(); }}>
      <section className="dv-paywall-sheet" role="dialog" aria-modal="true" aria-labelledby={labelledBy} onClick={(event) => event.stopPropagation()}>
        <div className="dv-paywall-grabber" aria-hidden="true" />
        <button className="dv-paywall-close" type="button" aria-label="Закрыть" disabled={busy} onClick={onClose}>×</button>
        {children}
      </section>
    </div>
  );
}

function TermsConsent({ accepted, onChange }) {
  return (
    <label className="dv-paywall-terms t-caption">
      <input type="checkbox" checked={accepted} onChange={(event) => { triggerHaptic(); onChange(event.target.checked); }} />
      <span>Принимаю <a href="/terms" target="_blank" rel="noreferrer">условия использования</a> и <a href="/privacy" target="_blank" rel="noreferrer">политику конфиденциальности</a></span>
    </label>
  );
}

function Benefit({ children }) {
  return <li className="t-sub"><span aria-hidden="true">✓</span><span>{children}</span></li>;
}

function BenefitList({ children }) {
  return <ul className="dv-paywall-benefits">{children}</ul>;
}

function MainPaywallSheet({
  trigger, selectedPlanId, setSelectedPlanId, currentPlanId, hasPremiumAccess,
  isAdmin, canBuySolo, canBuyFamily, onBuy, onOpenAgency, onClose,
  accepted, onTermsChange, busyPlan, feedback, paymentsEnabled, sessionReady, accessLoading,
}) {
  const copy = TRIGGER_COPY[trigger] || TRIGGER_COPY.photo_export;
  const familyIncluded = (hasPremiumAccess && currentPlanId !== 'solo_season') || isAdmin;
  const selectedCanBuy = selectedPlanId === 'solo_season' ? canBuySolo : canBuyFamily;
  const selectedPrice = selectedPlanId === 'solo_season' ? 249 : 399;
  const ctaLabel = familyIncluded ? 'Полный доступ активен' : 'Оплатить ' + selectedPrice + ' ⭐';
  const disabled = !paymentsEnabled || !accepted || !sessionReady || accessLoading || !selectedCanBuy || Boolean(busyPlan);

  return (
    <SheetFrame labelledBy="dv-main-paywall-title" onClose={onClose} busy={Boolean(busyPlan)}>
      <header className="dv-paywall-heading">
        <h2 id="dv-main-paywall-title" className="t-h1">{copy.title}</h2>
        <p>{copy.subtitle}</p>
      </header>
      <div className="dv-paywall-plan-stack" role="radiogroup" aria-label="Выберите тариф">
        <div
          role="radio"
          tabIndex={canBuySolo && !busyPlan ? 0 : -1}
          aria-checked={selectedPlanId === 'solo_season' && canBuySolo}
          aria-disabled={!canBuySolo || Boolean(busyPlan)}
          className={'dv-paywall-plan-card dv-paywall-solo' + (selectedPlanId === 'solo_season' && canBuySolo ? ' is-selected' : '') + (!canBuySolo ? ' is-unavailable' : '')}
          onClick={() => { if (!canBuySolo || busyPlan) return; triggerHaptic(); setSelectedPlanId('solo_season'); }}
          onKeyDown={(event) => {
            if ((event.key === 'Enter' || event.key === ' ') && canBuySolo && !busyPlan) {
              event.preventDefault();
              triggerHaptic();
              setSelectedPlanId('solo_season');
            }
          }}
        >
          <span className="dv-paywall-plan-top">
            <span className="dv-paywall-plan-title t-title-sm">1 Заявитель</span>
            {currentPlanId === 'solo_season'
              ? <span className="dv-paywall-current t-badge">Текущий план</span>
              : hasPremiumAccess || isAdmin
                ? <span className="dv-paywall-current t-badge">Включено</span>
                : <strong className="dv-paywall-price t-h2 t-num">249 ⭐</strong>}
          </span>
          <span className="dv-paywall-plan-caption t-caption">Весь сезон DV-2027 · 1 человек</span>
          <BenefitList>
            <Benefit>Безлимитный экспорт JPEG-фото 600×600 px для 1 человека</Benefit>
            <Benefit><strong>5 дополнительных вопросов</strong> к AI-помощнику</Benefit>
            <Benefit>Все 4 гайда по подаче, включая оплату сбора $1</Benefit>
          </BenefitList>
        </div>

        <div
          role="radio"
          tabIndex={canBuyFamily && !busyPlan ? 0 : -1}
          aria-checked={selectedPlanId === 'family_season' || familyIncluded}
          aria-disabled={!canBuyFamily || Boolean(busyPlan)}
          className={'dv-paywall-plan-card dv-paywall-family' + (selectedPlanId === 'family_season' || familyIncluded ? ' is-selected' : '') + (!canBuyFamily ? ' is-unavailable' : '')}
          onClick={() => { if (!canBuyFamily || busyPlan) return; triggerHaptic(); setSelectedPlanId('family_season'); }}
          onKeyDown={(event) => {
            if ((event.key === 'Enter' || event.key === ' ') && canBuyFamily && !busyPlan) {
              event.preventDefault();
              triggerHaptic();
              setSelectedPlanId('family_season');
            }
          }}
        >
          <span className="dv-paywall-hit t-badge">Ранний старт · Хит</span>
          <span className="dv-paywall-plan-top">
            <span className="dv-paywall-plan-title t-title-sm">Семья + AI</span>
            <span className="dv-paywall-price-group">
              {familyIncluded
                ? <span className="dv-paywall-current t-badge">{isAdmin ? 'Полный доступ' : 'Доступ активен'}</span>
                : <><s className="t-sub t-num">499 ⭐</s><strong className="dv-paywall-price dv-paywall-family-price t-h2 t-num">399 ⭐</strong></>}
            </span>
          </span>
          <span className="dv-paywall-plan-caption t-caption">Весь сезон DV-2027 · до 8 человек</span>
          <p className="dv-paywall-family-note t-callout">Муж и жена подают 2 отдельные анкеты и удваивают шанс на выигрыш</p>
          <BenefitList>
            <Benefit>Пакетный экспорт фото до <strong>8 членов семьи</strong> на весь сезон</Benefit>
            <Benefit><strong>20 вопросов</strong> к AI-помощнику каждые сутки</Benefit>
            <Benefit><strong>Полная Библиотека</strong> — все 8 руководств, включая этап после отбора</Benefit>
          </BenefitList>
        </div>
      </div>

      <div className="dv-paywall-actions">
        <TermsConsent accepted={accepted} onChange={onTermsChange} />
        <button type="button" className="dv-paywall-primary t-title-lg" disabled={disabled} onClick={() => onBuy(selectedPlanId)}>
          {busyPlan ? <><span className="dv-paywall-spinner" />Открываем счёт...</> : ctaLabel}
        </button>
        <p className="dv-paywall-trust t-caption">Разовый платёж в Telegram Stars · Без автопродления</p>
        {feedback && <p className="dv-paywall-feedback t-caption" role="status">{feedback}</p>}
        {!paymentsEnabled && <p className="dv-paywall-feedback" role="status">Оплата через Telegram Stars временно недоступна.</p>}
        <div className="dv-paywall-divider" />
        <button type="button" className="dv-paywall-agency-link" onClick={onOpenAgency}>Оформляете заявки клиентам? Пакет «Агентство 25» ›</button>
      </div>
    </SheetFrame>
  );
}

function AgencyPaywallSheet({
  onBack, onClose, onBuy, accepted, onTermsChange, busyPlan, feedback,
  paymentsEnabled, sessionReady, accessLoading, canBuyAgency,
  isAgencyAddon = false, agencyExpiresAt = null,
}) {
  const agencyExpiryLabel = agencyExpiresAt
    ? new Date(agencyExpiresAt).toLocaleDateString('ru-RU')
    : '';
  return (
    <SheetFrame labelledBy="dv-agency-paywall-title" onClose={onClose} busy={Boolean(busyPlan)}>
      <button type="button" className="dv-paywall-back" onClick={onBack} disabled={Boolean(busyPlan)}>‹ Назад</button>
      <div className="dv-paywall-agency-eyebrow t-overline">ДЛЯ ВИЗОВЫХ ЦЕНТРОВ И АГЕНТСТВ</div>
      <div className="dv-paywall-agency-title-row">
        <div>
          <h2 id="dv-agency-paywall-title" className="t-h1">{isAgencyAddon ? 'Дополнительный пакет 25 мест' : 'Пакет «Агентство 25»'}</h2>
          <p className="t-sub">{isAgencyAddon ? 'До окончания текущего доступа' + (agencyExpiryLabel ? ' · до ' + agencyExpiryLabel : '') : '30 дней доступа'}</p>
        </div>
        <strong className="t-h2 t-num">2 499 ⭐</strong>
      </div>
      <div className="dv-paywall-included-card">
        <BenefitList>
          <Benefit><strong>{isAgencyAddon ? '+25 клиентских мест' : '25 заявителей на 30 дней'}</strong> — {isAgencyAddon ? 'расширение вместимости текущего пакета без продления срока доступа' : 'мультипрофильная проверка и экспорт фото 600×600 px без привязки к семье (≈100 ⭐ за клиента)'}</Benefit>
          <Benefit><strong>50 вопросов в сутки</strong> к AI-помощнику с агентской квотой</Benefit>
          <Benefit><strong>Полная Библиотека</strong> — все 8 руководств и правил цикла DV-2027</Benefit>
          <Benefit><strong>{isAgencyAddon ? 'Срок и AI-квота не продлеваются' : 'Следующий пакет:'}</strong> {isAgencyAddon ? 'добавленные места действуют до даты окончания текущего Agency 25' : 'повторную покупку можно оформить после использования всех активных клиентских мест'}</Benefit>
        </BenefitList>
      </div>
      <div className="dv-paywall-actions">
        <TermsConsent accepted={accepted} onChange={onTermsChange} />
        <button type="button" className="dv-paywall-primary t-title-lg" disabled={!paymentsEnabled || !accepted || !sessionReady || accessLoading || !canBuyAgency || Boolean(busyPlan)} onClick={() => onBuy('agency_pack_25')}>
          {busyPlan ? <><span className="dv-paywall-spinner" />Открываем счёт...</> : canBuyAgency ? (isAgencyAddon ? 'Докупить пакет 25 мест · 2 499 ⭐' : 'Оплатить 2 499 ⭐') : 'Этот тариф доступен после заполнения мест'}
        </button>
        <p className="dv-paywall-trust">{isAgencyAddon ? 'Дополнительные места до окончания текущего доступа · Без автопродления' : 'Разовый пакет на 30 дней · Без автопродления'}</p>
        {feedback && <p className="dv-paywall-feedback" role="status">{feedback}</p>}
        {!paymentsEnabled && <p className="dv-paywall-feedback" role="status">Оплата через Telegram Stars временно недоступна.</p>}
      </div>
    </SheetFrame>
  );
}

function WinnerPaywallSheet({
  onClose, onBuy, accepted, onTermsChange, busyPlan, feedback,
  paymentsEnabled, sessionReady, accessLoading, canBuyWinner,
}) {
  return (
    <SheetFrame labelledBy="dv-winner-paywall-title" onClose={onClose} busy={Boolean(busyPlan)}>
      <div className="dv-paywall-winner-eyebrow t-overline">ЭТАП ПОСЛЕ ОТБОРА · DS-260 И ИНТЕРВЬЮ</div>
      <div className="dv-paywall-winner-title-row">
        <div><h2 id="dv-winner-paywall-title" className="t-h1">Winner Plus</h2><p className="t-sub">60 дней доступа</p></div>
        <strong className="t-h2 t-num">1 499 ⭐</strong>
      </div>
      <p className="dv-paywall-winner-description t-sub">Пошаговое сопровождение всей семьи от уведомления о выигрыше до визового интервью.</p>
      <div className="dv-paywall-included-card">
        <BenefitList>
          <Benefit><strong>Трекер анкеты DS-260</strong> — пошаговый контроль заполнения на главного заявителя и всех членов семьи (до 8 человек)</Benefit>
          <Benefit><strong>Конструктор пакета к интервью</strong> — персональный чек-лист справок о несудимости, гражданских документов и сертифицированных переводов</Benefit>
          <Benefit><strong>30 вопросов в сутки</strong> к AI-помощнику по сложным кейсам: смена страны интервью, дети, документы</Benefit>
          <Benefit><strong>Всё из тарифа «Семья + AI»</strong> включено на 60 дней</Benefit>
        </BenefitList>
      </div>
      <div className="dv-paywall-actions">
        <TermsConsent accepted={accepted} onChange={onTermsChange} />
        <button type="button" className="dv-paywall-primary t-title-lg" disabled={!paymentsEnabled || !accepted || !sessionReady || accessLoading || !canBuyWinner || Boolean(busyPlan)} onClick={() => onBuy('winner_60d')}>
          {busyPlan ? <><span className="dv-paywall-spinner" />Открываем счёт...</> : canBuyWinner ? 'Оплатить 1 499 ⭐' : 'Доступ уже активен'}
        </button>
        <p className="dv-paywall-trust">Разовый платёж в Telegram Stars · Без автопродления</p>
        {feedback && <p className="dv-paywall-feedback" role="status">{feedback}</p>}
        {!paymentsEnabled && <p className="dv-paywall-feedback" role="status">Оплата через Telegram Stars временно недоступна.</p>}
      </div>
    </SheetFrame>
  );
}

export default function PaywallSheetHost() {
  const { paywallRequest } = usePaywall();
  const {
    closePaywall, session, refreshAccessData, currentPlanId,
    isAdmin, hasPremiumAccess, hasWinnerPlusAccess, premiumEntitlements, premiumTermsAccepted,
    setPremiumTermsAccepted, accessLoading,
  } = useGlobal();
  const [mounted, setMounted] = useState(false);
  const [sheetMode, setSheetMode] = useState('main');
  const [selectedPlanId, setSelectedPlanId] = useState('family_season');
  const [busyPlan, setBusyPlan] = useState('');
  const [feedback, setFeedback] = useState('');
  const completionRef = useRef(false);
  const paymentsEnabled = process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true';

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!paywallRequest) {
      setBusyPlan('');
      setFeedback('');
      completionRef.current = false;
      return;
    }
    setSheetMode(paywallRequest.kind === 'winner' ? 'winner' : paywallRequest.kind === 'agency' ? 'agency' : 'main');
    setSelectedPlanId('family_season');
    setBusyPlan('');
    setFeedback('');
    completionRef.current = false;
  }, [paywallRequest]);

  useEffect(() => {
    if (!paywallRequest) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busyPlan) closePaywall();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paywallRequest, busyPlan, closePaywall]);

  const hasInitData = typeof window !== 'undefined' && Boolean(window.Telegram?.WebApp?.initData);
  const sessionReady = Boolean(session?.access_token && hasInitData);
  const canBuySolo = currentPlanId === 'free' && !hasPremiumAccess && !isAdmin;
  const canBuyFamily = ['free', 'solo_season'].includes(currentPlanId) && !hasPremiumAccess && !isAdmin;
  const agencyEntitlement = premiumEntitlements.find((item) => item?.plan_id === 'agency_pack_25' && item?.status === 'active') || null;
  const agencyMaxProfiles = Math.max(0, Number(agencyEntitlement?.max_profiles) || 25);
  const agencyUsedProfiles = Math.max(0, Number(agencyEntitlement?.used_profiles_count) || 0);
  const isAgencyAddon = currentPlanId === 'agency_pack_25'
    && Boolean(agencyEntitlement)
    && agencyUsedProfiles >= agencyMaxProfiles;
  const canBuyAgency = !isAdmin && !hasWinnerPlusAccess
    && (currentPlanId !== 'agency_pack_25' || isAgencyAddon);
  const canBuyWinner = !isAdmin && !hasWinnerPlusAccess && currentPlanId !== 'agency_pack_25';

  async function buyPlan(planId) {
    if (!planId || busyPlan || !paymentsEnabled || !premiumTermsAccepted || !session?.access_token) return;
    const telegramApp = window.Telegram?.WebApp;
    const initData = telegramApp?.initData || '';
    if (!initData || typeof telegramApp?.openInvoice !== 'function') {
      setFeedback('Откройте Mini App через официальную кнопку бота в Telegram.');
      return;
    }

    setBusyPlan(planId);
    setFeedback('');
    completionRef.current = false;
    try {
      const response = await fetch('/api/payments/create-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ plan_id: planId, initData, termsAccepted: true }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok || !payload?.invoiceUrl) {
        setFeedback(payload?.error || 'Не удалось открыть счёт. Попробуйте ещё раз.');
        setBusyPlan('');
        return;
      }

      telegramApp.openInvoice(payload.invoiceUrl, async (status) => {
        if (status === 'cancelled' || status === 'failed') {
          if (payload.orderId) {
            try { await cancelPendingStarsOrder(payload.orderId, session.access_token); } catch {}
          }
          setBusyPlan('');
          setFeedback('');
          return;
        }
        if (status !== 'paid' || completionRef.current) {
          setBusyPlan('');
          setFeedback('');
          return;
        }

        completionRef.current = true;
        try { telegramApp.HapticFeedback?.notificationOccurred?.('success'); } catch {}
        setFeedback('Telegram подтвердил оплату. Активируем доступ…');

        let accessResult = { ok: false };
        for (let attempt = 0; attempt < 14; attempt += 1) {
          try { accessResult = await refreshAccessData?.() || { ok: false }; } catch {}
          if (accessResult.ok && accessResult.planId === planId) break;
          await new Promise((resolve) => window.setTimeout(resolve, 600));
        }

        if (!accessResult.ok || accessResult.planId !== planId) {
          setBusyPlan('');
          setFeedback('Платёж подтверждён. Доступ ещё синхронизируется — повторите обновление через несколько секунд.');
          completionRef.current = false;
          return;
        }

        const continueAction = paywallRequest?.onPaid;
        setBusyPlan('');
        closePaywall();
        try { await continueAction?.(); } catch {
          // The entitlement remains active; the user can continue the action manually.
        }
      });
    } catch (error) {
      setBusyPlan('');
      setFeedback(error?.message || 'Не удалось связаться с Telegram. Попробуйте ещё раз.');
    }
  }

  if (!mounted || !paywallRequest || !hasInitData) return null;

  const sharedProps = {
    accepted: premiumTermsAccepted,
    onTermsChange: setPremiumTermsAccepted,
    busyPlan,
    feedback,
    paymentsEnabled,
    sessionReady,
    accessLoading,
  };

  let sheet;
  if (sheetMode === 'agency') {
    sheet = <AgencyPaywallSheet {...sharedProps} onBack={() => setSheetMode('main')} onClose={() => closePaywall()} onBuy={buyPlan} canBuyAgency={canBuyAgency} isAgencyAddon={isAgencyAddon} agencyExpiresAt={agencyEntitlement?.expires_at || null} />;
  } else if (sheetMode === 'winner') {
    sheet = <WinnerPaywallSheet {...sharedProps} onClose={() => { if (!busyPlan) closePaywall(); }} onBuy={buyPlan} canBuyWinner={canBuyWinner} />;
  } else {
    sheet = (
      <MainPaywallSheet
        {...sharedProps}
        trigger={paywallRequest.trigger}
        selectedPlanId={selectedPlanId}
        setSelectedPlanId={setSelectedPlanId}
        currentPlanId={currentPlanId}
        hasPremiumAccess={hasPremiumAccess}
        isAdmin={isAdmin}
        canBuySolo={canBuySolo}
        canBuyFamily={canBuyFamily}
        onBuy={buyPlan}
        onClose={() => { if (!busyPlan) closePaywall(); }}
        onOpenAgency={() => { setFeedback(''); setSheetMode('agency'); }}
      />
    );
  }

  return createPortal(sheet, document.body);
}
