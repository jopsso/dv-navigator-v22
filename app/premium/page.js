'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { Icon } from '../components/AppUi';
import { cancelPendingStarsOrder } from '../../lib/stars-payments-client.mjs';

function NativeSpinner({ text }) {
  return (
    <div className="loading-view fade-scale-in">
      <div className="native-spinner" />
      {text && <span>{text}</span>}
    </div>
  );
}

function productTitle(products, productKey) {
  return products.find((product) => product.product_key === productKey)?.title
    || (productKey === 'winner_plus_30d' ? 'Winner Plus' : productKey === 'photo_pass_7d' ? '1 Готовое DV-фото' : 'DV Navigator Premium');
}

export default function PremiumPage() {
  const router = useRouter();
  const {
    session,
    premiumTermsAccepted,
    setPremiumTermsAccepted,
    hasPhotoPassAccess,
    hasPremiumAccess,
    hasWinnerPlusAccess,
    premiumEntitlements,
    accessLoading,
    refreshAccessData,
  } = useGlobal();

  const [premiumProducts, setPremiumProducts] = useState([]);
  const [premiumOrders, setPremiumOrders] = useState([]);
  const [premiumLoading, setPremiumLoading] = useState(false);
  const [premiumBusyKey, setPremiumBusyKey] = useState('');
  const [premiumMessage, setPremiumMessage] = useState('');
  const premiumRequestRef = useRef(0);

  const paymentsUiEnabled = process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true';

  const latestEntitlementExpiry = useMemo(
    () => premiumEntitlements
      .filter((item) => item.expires_at && new Date(item.expires_at).getTime() > Date.now())
      .sort((a, b) => new Date(b.expires_at) - new Date(a.expires_at))[0]?.expires_at,
    [premiumEntitlements],
  );

  const refreshPremiumData = useCallback(async () => {
    const requestId = ++premiumRequestRef.current;
    const userId = session?.user?.id;

    if (!supabase || !userId) {
      setPremiumProducts([]);
      setPremiumOrders([]);
      setPremiumLoading(false);
      return;
    }

    setPremiumLoading(true);
    setPremiumMessage('');

    try {
      const [productsResult, ordersResult] = await Promise.all([
        supabase.from('dv_products')
          .select('product_key,title,description,tier,price_stars,duration_days,features,active,sort_order')
          .eq('active', true)
          .order('sort_order', { ascending: true }),
        supabase.from('dv_payment_orders')
          .select('id,product_key,amount_stars,status,created_at,paid_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(10),
      ]);

      if (requestId !== premiumRequestRef.current) return;
      if (!productsResult.error) setPremiumProducts(productsResult.data || []);
      else setPremiumMessage('Не удалось загрузить каталог тарифов.');
      if (!ordersResult.error) setPremiumOrders(ordersResult.data || []);
      else setPremiumMessage('Не удалось загрузить историю платежей.');
    } catch (error) {
      if (requestId === premiumRequestRef.current) {
        setPremiumMessage(error?.message || 'Не удалось загрузить данные тарифов.');
      }
    } finally {
      if (requestId === premiumRequestRef.current) setPremiumLoading(false);
    }
  }, [session?.user?.id]);

  useEffect(() => {
    refreshPremiumData();
    return () => {
      premiumRequestRef.current += 1;
    };
  }, [refreshPremiumData]);

  async function buyPremiumProduct(productKey) {
    triggerHaptic();

    if (!paymentsUiEnabled) {
      setPremiumMessage('Покупки через Telegram Stars сейчас отключены.');
      return;
    }
    if (!session?.access_token) {
      setPremiumMessage('Войдите через Telegram.');
      return;
    }
    if (!premiumTermsAccepted) {
      setPremiumMessage('Подтвердите условия цифрового доступа.');
      return;
    }

    const telegramApp = window.Telegram?.WebApp;
    if (!telegramApp?.openInvoice) {
      setPremiumMessage('Оплата доступна только внутри Telegram Mini App.');
      return;
    }

    setPremiumBusyKey(productKey);
    setPremiumMessage('Создаём счёт Telegram Stars…');

    try {
      const response = await fetch('/api/telegram/stars/invoice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token,
        },
        cache: 'no-store',
        body: JSON.stringify({ productKey, termsAccepted: true }),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok || !payload?.ok || !payload?.invoiceUrl) {
        setPremiumMessage(payload?.error || 'Не удалось создать счёт.');
        setPremiumBusyKey('');
        return;
      }

      setPremiumMessage('Завершите оплату в окне Telegram.');
      telegramApp.openInvoice(payload.invoiceUrl, async (status) => {
        if ((status === 'cancelled' || status === 'failed') && payload.orderId) {
          await cancelPendingStarsOrder(payload.orderId, session.access_token);
        }
        if (status === 'paid') {
          setPremiumMessage('Проверяем подтверждение и активируем доступ…');
          window.setTimeout(() => {
            refreshPremiumData();
            refreshAccessData?.();
          }, 1200);
          window.setTimeout(() => {
            refreshPremiumData();
            refreshAccessData?.();
          }, 4000);
        } else if (status === 'cancelled') {
          setPremiumMessage('Оплата отменена.');
        } else if (status === 'failed') {
          setPremiumMessage('Telegram не завершил платёж.');
        } else {
          setPremiumMessage('Статус заказа можно проверить в истории.');
        }
        setPremiumBusyKey('');
      });
    } catch (error) {
      setPremiumMessage(error?.message || 'Ошибка сети.');
      setPremiumBusyKey('');
    }
  }

  const handleNav = (id) => {
    triggerHaptic();
    router.push(id ? '/' + id : '/');
  };

  return (
    <div className="fullscreen-wizard native-premium-center">
      <div className="wizard-header-native">
        <h2>Управление доступом</h2>
        <p>Тарифы, подписки и история платежей</p>
      </div>

      <div className="wizard-step-container fade-slide-up">
        {hasPhotoPassAccess && (
          <div className="result-banner success native-subscription-banner" style={{ padding: '16px', marginBottom: '24px' }}>
            <div className="result-icon"><Icon name="check" size={20} /></div>
            <div className="result-content">
              <h3>Подписка активна</h3>
              <p>
                {hasWinnerPlusAccess ? 'Winner Plus' : hasPremiumAccess ? 'DV Premium' : 'Photo Pass'}
                {latestEntitlementExpiry ? ' · действует до ' + new Date(latestEntitlementExpiry).toLocaleDateString('ru-RU') : ''}
              </p>
            </div>
          </div>
        )}

        {accessLoading && <NativeSpinner text="Проверяем ваш доступ…" />}
        {!session && (
          <div className="native-info-box warning native-premium-login">
            <Icon name="user" size={22} />
            <p>Войдите через Telegram, чтобы загрузить доступные тарифы, статус подписки и историю платежей.</p>
          </div>
        )}
        {session && premiumLoading && <NativeSpinner text="Загружаем тарифы и историю платежей…" />}

        {session && !premiumLoading && premiumProducts.length > 0 && (
          <div className="native-product-list fade-slide-up">
            {premiumProducts.map((product, index) => {
              const entitled = product.tier === 'winner_plus'
                ? hasWinnerPlusAccess
                : product.tier === 'premium'
                  ? hasPremiumAccess
                  : product.tier === 'photo_pass'
                    ? hasPhotoPassAccess
                    : false;
              const label = entitled
                ? 'Доступ активен'
                : !paymentsUiEnabled
                  ? 'Покупки временно отключены'
                  : premiumBusyKey === product.product_key
                    ? 'Создаём счёт…'
                    : 'Купить за Stars';

              return (
                <article className={'native-product-card' + (index === 1 ? ' featured' : '')} key={product.product_key}>
                  <div className="native-product-header">
                    <div>
                      <h3 className="native-product-title">{product.title}</h3>
                      <p className="native-product-duration">{product.duration_days} дней доступа</p>
                    </div>
                    <span className={'list-icon' + (product.tier === 'winner_plus' ? ' premium-icon' : '')}>
                      <Icon name={product.tier === 'winner_plus' ? 'award' : product.tier === 'photo_pass' ? 'camera' : 'spark'} size={21} />
                    </span>
                  </div>
                  <p className="native-product-desc">{product.description}</p>
                  <div className="native-product-price">
                    <strong>{product.price_stars}</strong>
                    <span>Telegram Stars</span>
                  </div>
                  <ul className="native-feature-list">
                    {(Array.isArray(product.features) ? product.features : []).map((feature, featureIndex) => (
                      <li key={featureIndex}><Icon name="check" size={16} /><span>{feature}</span></li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="btn-primary native-product-action"
                    disabled={!session || !paymentsUiEnabled || entitled || premiumBusyKey === product.product_key || accessLoading}
                    onClick={() => buyPremiumProduct(product.product_key)}
                  >
                    {label}
                  </button>
                </article>
              );
            })}
          </div>
        )}

        {session && !premiumLoading && premiumProducts.length === 0 && (
          <div className="native-guide-empty" role="status">
            <Icon name="award" size={30} />
            <strong>Активных тарифов пока нет</strong>
            <p>Информация о доступе обновится после загрузки каталога.</p>
          </div>
        )}

        {session && premiumProducts.length > 0 && !paymentsUiEnabled && (
          <div className="native-info-box warning native-payments-notice" role="status">
            <Icon name="info" size={22} />
            <p>Покупки через Telegram Stars сейчас отключены. Цены показаны справочно; оформить новый заказ пока нельзя.</p>
          </div>
        )}

        <label className="native-checkbox-label native-premium-terms premium-terms-check">
          <input
            type="checkbox"
            checked={premiumTermsAccepted}
            onChange={(event) => {
              triggerHaptic();
              setPremiumTermsAccepted(event.target.checked);
            }}
          />
          <span>
            <b>Условия использования</b>
            <small>
              Я ознакомился(ась) с условиями цифрового доступа: <a href="/terms" target="_blank" rel="noreferrer">Условия</a>
              {' · '}<a href="/privacy" target="_blank" rel="noreferrer">Конфиденциальность</a>.
            </small>
          </span>
        </label>

        {premiumMessage && <p className="native-premium-message" role="status">{premiumMessage}</p>}

        <div className="native-transactions-section">
          <div className="native-transactions-heading">
            <h3>История платежей</h3>
            <span>Последние 10 операций</span>
          </div>
          {premiumOrders.length > 0 ? (
            <div className="native-list-group native-transactions-list">
              {premiumOrders.map((order) => {
                const status = order.status === 'paid'
                  ? { label: 'Оплачен', className: 'paid' }
                  : order.status === 'pending'
                    ? { label: 'Ожидание', className: 'pending' }
                    : order.status === 'refunded'
                      ? { label: 'Возврат', className: 'refunded' }
                      : { label: 'Ошибка', className: 'failed' };

                return (
                  <div className="transaction-list-item" key={order.id}>
                    <div className="transaction-details">
                      <strong>{productTitle(premiumProducts, order.product_key)}</strong>
                      <span>{new Date(order.created_at).toLocaleDateString('ru-RU')} · Заказ #{String(order.id).slice(0, 8)}</span>
                    </div>
                    <div className="transaction-amount">
                      <strong>{order.amount_stars} ⭐</strong>
                      <span className={'tx-badge ' + status.className}>{status.label}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="native-transactions-empty">
              <Icon name="file" size={22} />
              <span>{session ? 'Платежей пока нет.' : 'История появится после входа через Telegram.'}</span>
            </div>
          )}
        </div>
      </div>

      <div className="bottom-action-bar">
        <button type="button" className="btn-secondary" onClick={() => handleNav('')}>На главную</button>
      </div>
    </div>
  );
}
