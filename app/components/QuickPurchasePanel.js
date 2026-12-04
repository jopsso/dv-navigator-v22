'use client';

import { useEffect, useState } from 'react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { Icon } from './AppUi';
import { cancelPendingStarsOrder } from '../../lib/stars-payments-client.mjs';

export default function QuickPurchasePanel({
  title = 'Откройте доступ',
  description = 'Платный инструмент помогает подготовить готовый результат.',
  products = [],
  onPaid,
  termsBeforeProducts = false,
  termsBeforeButton = false,
  hideHeading = false,
  hideAcceptedTermsNote = false,
  circularTerms = false,
}) {
  const { session, refreshAccessData, premiumTermsAccepted, setPremiumTermsAccepted } = useGlobal();
  const [busyKey, setBusyKey] = useState('');
  const [message, setMessage] = useState('');
  const [telegramContextChecked, setTelegramContextChecked] = useState(false);
  const [isTelegramContext, setIsTelegramContext] = useState(false);
  const [termsAttention, setTermsAttention] = useState(false);
  useEffect(() => {
    setIsTelegramContext(Boolean(window.Telegram?.WebApp?.initData));
    setTelegramContextChecked(true);
  }, []);
  const paymentsUiEnabled = process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true';

  async function buyPremiumProduct(productKey) {
    if (!telegramContextChecked || !isTelegramContext) {
      setMessage('Для оплаты откройте мини-приложение через меню бота в Telegram.');
      return;
    }
    if (!session?.access_token) {
      setMessage('Откройте Mini App через Telegram и войдите в аккаунт.');
      return;
    }
    if (!premiumTermsAccepted) {
      setTermsAttention(true);
      window.setTimeout(() => setTermsAttention(false), 460);
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('warning');
      setMessage('Отметьте согласие с условиями перед оплатой.');
      return;
    }
    triggerHaptic();
    if (!paymentsUiEnabled) {
      setMessage('Покупки через Telegram Stars сейчас отключены.');
      return;
    }

    const telegramApp = window.Telegram?.WebApp;
    if (!telegramApp?.openInvoice) {
      setMessage('Оплата доступна только внутри Telegram Mini App.');
      return;
    }

    setBusyKey(productKey);
    setMessage('Создаём защищённый счёт Telegram Stars…');
    try {
      const response = await fetch('/api/telegram/stars/invoice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token,
        },
        body: JSON.stringify({ productKey, termsAccepted: true }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok || !payload?.invoiceUrl) {
        throw new Error(payload?.error || 'Не удалось создать счёт.');
      }

      setMessage('Завершите оплату в окне Telegram.');
      telegramApp.openInvoice(payload.invoiceUrl, async (status) => {
        if ((status === 'cancelled' || status === 'failed') && payload.orderId) {
          await cancelPendingStarsOrder(payload.orderId, session.access_token);
        }
        if (status === 'paid') {
          setMessage('Оплата подтверждена Telegram. Обновляем ваш доступ…');
          window.setTimeout(() => refreshAccessData?.(), 1200);
          window.setTimeout(() => refreshAccessData?.(), 4000);
          onPaid?.(productKey);
        } else if (status === 'cancelled') {
          setMessage('Оплата отменена. Счёт не списан.');
        } else if (status === 'failed') {
          setMessage('Telegram не завершил платёж. Попробуйте ещё раз.');
        } else {
          setMessage('Статус заказа можно проверить в истории покупок.');
        }
        setBusyKey('');
      });
    } catch (error) {
      setMessage(error?.message || 'Ошибка сети. Повторите попытку.');
      setBusyKey('');
    }
  }

  const termsControl = !premiumTermsAccepted ? (
    <label className={'quick-purchase-terms' + (termsAttention ? ' is-attention' : '')}>
      <input
        type="checkbox"
        checked={premiumTermsAccepted}
        onChange={(event) => {
          triggerHaptic();
          setPremiumTermsAccepted?.(event.target.checked);
          if (event.target.checked) {
            setMessage('');
            setTermsAttention(false);
          }
        }}
      />
      {circularTerms && <span className="quick-purchase-checkbox" aria-hidden="true" />}
      <span>
        Принимаю <a href="/terms" target="_blank" rel="noreferrer">условия использования</a> и <a href="/privacy" target="_blank" rel="noreferrer">политику конфиденциальности</a>.
      </span>
    </label>
  ) : (
    hideAcceptedTermsNote ? null : <p className="quick-purchase-note">Согласие с условиями и политикой конфиденциальности подтверждено для текущего аккаунта.</p>
  );

  return (
    <section className="quick-purchase-panel" aria-label={title}>
      {!hideHeading && (
        <div className="quick-purchase-heading">
          <span className="quick-purchase-mark"><Icon name="lock" size={19} /></span>
          <div>
            <span className="quick-purchase-eyebrow">DV NAVIGATOR · ДОСТУП</span>
            <h3>{title}</h3>
            {description && <p>{description}</p>}
          </div>
        </div>
      )}

      {termsBeforeProducts && termsControl}

      <div className="quick-purchase-products">
        {products.map((product, index) => (
          <article className={'quick-purchase-product' + (product.featured ? ' is-featured' : '')} key={product.productKey}>
            <div className="quick-purchase-product-copy">
              <strong>{product.title}</strong>
              {product.description && <small>{product.description}</small>}
            </div>
            {termsBeforeButton && index === 0 && termsControl}
            <button
              type="button"
              className={'quick-purchase-button' + (!premiumTermsAccepted ? ' is-terms-required' : '')}
              onClick={() => buyPremiumProduct(product.productKey)}
              disabled={!telegramContextChecked || !isTelegramContext || !session?.access_token || !paymentsUiEnabled || (!termsBeforeButton && !premiumTermsAccepted) || Boolean(busyKey)}
            >
              {busyKey === product.productKey ? 'Создаём счёт…' : product.buttonLabel || (product.price + ' ⭐')}
            </button>
          </article>
        ))}
      </div>

      {!termsBeforeProducts && !termsBeforeButton && termsControl}

      {telegramContextChecked && !isTelegramContext && <p className="quick-purchase-note">Для оплаты откройте мини-приложение через меню бота в Telegram.</p>}
      {session?.access_token && !paymentsUiEnabled && <p className="quick-purchase-note">Оплата Telegram Stars временно отключена.</p>}
      {message && <p className="quick-purchase-message" role="status">{message}</p>}
    </section>
  );
}
