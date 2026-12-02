'use client';

import { useEffect, useState } from 'react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { Icon } from './AppUi';

export default function QuickPurchasePanel({
  title = 'Откройте доступ',
  description = 'Платный инструмент помогает подготовить готовый результат.',
  products = [],
  onPaid,
  termsBeforeProducts = false,
}) {
  const { session, refreshAccessData, premiumTermsAccepted, setPremiumTermsAccepted } = useGlobal();
  const [busyKey, setBusyKey] = useState('');
  const [message, setMessage] = useState('');
  const [telegramContextChecked, setTelegramContextChecked] = useState(false);
  const [isTelegramContext, setIsTelegramContext] = useState(false);
  useEffect(() => {
    setIsTelegramContext(Boolean(window.Telegram?.WebApp?.initData));
    setTelegramContextChecked(true);
  }, []);
  const paymentsUiEnabled = process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true';

  async function buyPremiumProduct(productKey) {
    triggerHaptic();
    if (!telegramContextChecked || !isTelegramContext) {
      setMessage('Откройте DV Navigator внутри Telegram, чтобы оплатить через Stars.');
      return;
    }
    if (!session?.access_token) {
      setMessage('Откройте Mini App через Telegram и войдите в аккаунт.');
      return;
    }
    if (!premiumTermsAccepted) {
      setMessage('Подтвердите согласие с условиями и политикой конфиденциальности.');
      return;
    }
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
      telegramApp.openInvoice(payload.invoiceUrl, (status) => {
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
    <label className="quick-purchase-terms">
      <input
        type="checkbox"
        checked={premiumTermsAccepted}
        onChange={(event) => {
          triggerHaptic();
          setPremiumTermsAccepted?.(event.target.checked);
          if (event.target.checked) setMessage('');
        }}
      />
      <span>
        Подтверждаю, что ознакомился(ась) с <a href="/terms" target="_blank" rel="noreferrer">условиями</a> и <a href="/privacy" target="_blank" rel="noreferrer">политикой конфиденциальности</a>.
      </span>
    </label>
  ) : (
    <p className="quick-purchase-note">Согласие с условиями и политикой конфиденциальности подтверждено для текущего аккаунта.</p>
  );

  return (
    <section className="quick-purchase-panel" aria-label={title}>
      <div className="quick-purchase-heading">
        <span className="quick-purchase-mark"><Icon name="lock" size={19} /></span>
        <div>
          <span className="quick-purchase-eyebrow">DV NAVIGATOR · ДОСТУП</span>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>

      {termsBeforeProducts && termsControl}

      <div className="quick-purchase-products">
        {products.map((product) => (
          <article className={'quick-purchase-product' + (product.featured ? ' is-featured' : '')} key={product.productKey}>
            <div className="quick-purchase-product-copy">
              <strong>{product.title}</strong>
              {product.description && <small>{product.description}</small>}
            </div>
            <button
              type="button"
              className="quick-purchase-button"
              onClick={() => buyPremiumProduct(product.productKey)}
              disabled={!telegramContextChecked || !isTelegramContext || !session?.access_token || !paymentsUiEnabled || !premiumTermsAccepted || Boolean(busyKey)}
            >
              {busyKey === product.productKey ? 'Создаём счёт…' : product.buttonLabel || (product.price + ' ⭐')}
            </button>
          </article>
        ))}
      </div>

      {!termsBeforeProducts && termsControl}

      {telegramContextChecked && !isTelegramContext && <p className="quick-purchase-note">Для оплаты откройте приложение через Telegram.</p>}
      {session?.access_token && !paymentsUiEnabled && <p className="quick-purchase-note">Оплата Telegram Stars временно отключена.</p>}
      {message && <p className="quick-purchase-message" role="status">{message}</p>}
    </section>
  );
}
