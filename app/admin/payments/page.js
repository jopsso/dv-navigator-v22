'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../../lib/supabase';
import './header-links.css';

const tierLabel = tier => tier === 'winner_plus' ? 'Winner Plus' : tier === 'photo_pass' ? 'Photo Pass' : 'Premium';

const STATUS_LABELS = {
  pending: 'Ожидает оплаты',
  paid: 'Оплачен',
  failed: 'Не завершён',
  refunded: 'Возвращён',
};

export default function AdminPaymentsPage() {
  const [session, setSession] = useState(null);
  const [access, setAccess] = useState('checking');
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState('');
  const [refundKey, setRefundKey] = useState('');
  const [message, setMessage] = useState('');

  const loadData = useCallback(async () => {
    if (!supabase) {
      setAccess('error');
      setMessage('Supabase не настроен.');
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data: sessionData } = await supabase.auth.getSession();
    const currentSession = sessionData?.session || null;
    setSession(currentSession);
    if (!currentSession) {
      setAccess('denied');
      setMessage('Откройте Admin Panel внутри Telegram и войдите в аккаунт администратора.');
      setLoading(false);
      return;
    }

    const { data: isAdmin, error: adminError } = await supabase.rpc('is_dv_admin');
    if (adminError || isAdmin !== true) {
      setAccess('denied');
      setMessage('У этого Telegram-аккаунта нет прав администратора.');
      setLoading(false);
      return;
    }
    setAccess('allowed');

    const [productsResult, ordersResult] = await Promise.all([
      supabase.from('dv_products')
        .select('product_key,title,description,tier,price_stars,duration_days,features,active,sort_order')
        .order('sort_order', { ascending: true }),
      supabase.from('dv_payment_orders')
        .select('id,telegram_id,product_key,tier,amount_stars,status,created_at,paid_at,refunded_at')
        .order('created_at', { ascending: false })
        .limit(50),
    ]);
    if (productsResult.error || ordersResult.error) {
      setMessage(`Не удалось загрузить платежные данные: ${(productsResult.error || ordersResult.error).message}`);
    } else {
      setProducts(productsResult.data || []);
      setOrders(ordersResult.data || []);
      setDrafts(Object.fromEntries((productsResult.data || []).map(item => [item.product_key, {
        price_stars: String(item.price_stars),
        active: Boolean(item.active),
        duration_days: String(item.duration_days),
      }])));
      setMessage('Данные тарифов и платежей загружены.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
    if (!supabase) return undefined;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession || null));
    return () => listener?.subscription?.unsubscribe();
  }, [loadData]);

  function updateDraft(productKey, field, value) {
    setDrafts(current => ({
      ...current,
      [productKey]: { ...current[productKey], [field]: value },
    }));
  }

  async function saveProduct(productKey) {
    const draft = drafts[productKey];
    const price = Number(draft?.price_stars);
    const duration = Number(draft?.duration_days);
    if (!Number.isInteger(price) || price < 1 || price > 250000) {
      setMessage('Цена должна быть целым числом от 1 до 250 000 Stars.');
      return;
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 365) {
      setMessage('Срок доступа должен быть от 1 до 365 дней.');
      return;
    }
    setSavingKey(productKey);
    const { error } = await supabase.from('dv_products').update({
      price_stars: price,
      duration_days: duration,
      active: Boolean(draft.active),
      updated_at: new Date().toISOString(),
    }).eq('product_key', productKey);
    setSavingKey('');
    setMessage(error ? `Не удалось сохранить тариф: ${error.message}` : 'Тариф сохранён. Новые счета будут использовать обновлённую цену.');
    if (!error) await loadData();
  }

  async function refundOrder(orderId) {
    if (!session?.access_token) {
      setMessage('Сессия администратора не найдена.');
      return;
    }
    if (!window.confirm('Оформить возврат Stars через Telegram и отозвать доступ?')) return;
    setRefundKey(orderId);
    setMessage('Отправляем запрос на возврат в Telegram…');
    try {
      const response = await fetch('/api/telegram/stars/refund', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ orderId }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) {
        setMessage(payload.error || 'Возврат не выполнен. Проверьте статус заказа и попробуйте позже.');
      } else {
        setMessage('Возврат подтверждён Telegram. Доступ отозван.');
        await loadData();
      }
    } catch {
      setMessage('Не удалось связаться с сервером возвратов. Проверьте соединение.');
    } finally {
      setRefundKey('');
    }
  }

  return (
    <main className="admin-payments-page">
      <header className="admin-payments-header">
        <div><span className="eyebrow">DV NAVIGATOR · ADMIN</span><h1>Тарифы и платежи</h1><p>Управление цифровыми пакетами Telegram Stars и просмотр истории заказов.</p></div>
        <div className="admin-payments-header-links"><Link href="/admin/analytics">Аналитика ↗</Link><Link href="/admin">← В административную панель</Link></div>
      </header>

      {loading && <div className="admin-payments-message">Проверяем права и загружаем данные…</div>}
      {!loading && access === 'denied' && <div className="admin-payments-message">{message}<p>Откройте приложение через Telegram под администраторским аккаунтом.</p></div>}
      {!loading && access === 'allowed' && <>
        <section className="admin-payments-section">
          <div className="admin-payments-section-heading"><div><span className="section-label">КАТАЛОГ</span><h2>Платные продукты</h2><p>Изменения применяются только к новым счетам. Уже созданные счета сохраняют исходную сумму.</p></div><button type="button" onClick={loadData} className="admin-payments-refresh">Обновить</button></div>
          <div className="admin-product-list">{products.map(product => {
            const draft = drafts[product.product_key] || {};
            return <article className="admin-product-row" key={product.product_key}>
              <div className="admin-product-info"><strong>{product.title}</strong><small>{product.product_key} · {tierLabel(product.tier)}</small><p>{product.description}</p></div>
              <label>Цена, Stars<input type="number" min="1" max="250000" step="1" value={draft.price_stars ?? ''} onChange={event => updateDraft(product.product_key, 'price_stars', event.target.value)}/></label>
              <label>Дней доступа<input type="number" min="1" max="365" step="1" value={draft.duration_days ?? ''} onChange={event => updateDraft(product.product_key, 'duration_days', event.target.value)}/></label>
              <label className="admin-product-active"><input type="checkbox" checked={Boolean(draft.active)} onChange={event => updateDraft(product.product_key, 'active', event.target.checked)}/> Продавать</label>
              <button type="button" onClick={() => saveProduct(product.product_key)} disabled={savingKey === product.product_key}>{savingKey === product.product_key ? 'Сохраняем…' : 'Сохранить'}</button>
            </article>;
          })}</div>
        </section>

        <section className="admin-payments-section">
          <div className="admin-payments-section-heading"><div><span className="section-label">LEDGER</span><h2>Последние заказы</h2><p>Показываются последние 50 записей. Суммы указаны в Telegram Stars.</p></div></div>
          {orders.length ? <div className="admin-orders-table-wrap"><table className="admin-orders-table"><thead><tr><th>Дата</th><th>Товар</th><th>Telegram ID</th><th>Сумма</th><th>Статус</th><th>Действие</th></tr></thead><tbody>{orders.map(order => <tr key={order.id}><td>{new Date(order.created_at).toLocaleString('ru-RU')}</td><td>{order.product_key}</td><td>{order.telegram_id}</td><td>{order.amount_stars} ⭐</td><td>{STATUS_LABELS[order.status] || order.status}</td><td>{order.status === 'paid' ? <button type="button" className="admin-refund-button" disabled={refundKey === order.id} onClick={() => refundOrder(order.id)}>{refundKey === order.id ? 'Возврат…' : 'Возврат'}</button> : '—'}</td></tr>)}</tbody></table></div> : <p className="admin-payments-empty">Покупок пока нет.</p>}
        </section>
      </>}
      {message && access === 'allowed' && <p className="admin-payments-message" role="status">{message}</p>}
      <footer className="admin-payments-footer"><Link href="/terms">Условия покупки</Link><Link href="/paysupport">Поддержка по платежам</Link></footer>
    </main>
  );
}
