'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../../lib/supabase';
import { fetchAdminWithSession } from '../../../lib/admin-client-session';
import './refunds.css';

const number = value => new Intl.NumberFormat('ru-RU').format(Number(value || 0));
const dateTime = value => value ? new Date(value).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const date = value => value ? new Date(value).toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' }) : '—';
const tierLabel = tier => tier === 'winner_plus' ? 'Winner Plus' : tier === 'photo_pass' ? 'Photo Pass' : 'Premium';
const isActive = item => Boolean(item?.expires_at && new Date(item.expires_at).getTime() > Date.now());
const statusLabel = status => status === 'paid' ? 'Оплачен' : status === 'refunded' ? 'Возвращён' : status;

function customerLabel(customer = {}) {
  const username = customer.username ? `@${customer.username}` : '';
  return [customer.display_name, username].filter(Boolean).join(' · ') || 'Пользователь Telegram';
}

export default function RefundCenterPage() {
  const [access, setAccess] = useState('checking');
  const [session, setSession] = useState(null);
  const [tab, setTab] = useState('access');
  const [entitlements, setEntitlements] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [actions, setActions] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Проверяем права администратора…');
  const [dialog, setDialog] = useState(null);

  const loadData = useCallback(async () => {
    if (!supabase) {
      setAccess('error');
      setMessage('Supabase не настроен.');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const result = await fetchAdminWithSession(supabase, '/api/admin/subscriptions', { method: 'GET' });
      if (!result.session?.access_token) {
        setSession(null);
        setAccess('denied');
        setMessage(result.authError || 'Откройте Refund Center через Telegram Mini App под аккаунтом администратора.');
        return;
      }
      setSession(result.session);
      if (!result.response) {
        setAccess('error');
        setMessage('Не удалось получить ответ сервера Refund Center.');
        return;
      }
      const payload = await result.response.json().catch(() => ({}));
      if (!result.response.ok || !payload.ok) {
        setAccess(result.response.status === 403 ? 'denied' : 'error');
        setMessage(payload.error || 'Не удалось загрузить Refund Center.');
        setEntitlements([]);
        setCustomers([]);
        setOrders([]);
        setActions([]);
        return;
      }
      setEntitlements(payload.entitlements || []);
      setCustomers(payload.customers || []);
      setOrders(payload.orders || []);
      setActions(payload.actions || []);
      setAccess('allowed');
      setMessage('Данные покупателей и платежей обновлены.');
    } catch {
      setAccess('error');
      setMessage('Не удалось связаться с сервером управления подписками.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeCount = useMemo(() => entitlements.filter(isActive).length, [entitlements]);
    const refundedStars = useMemo(() => orders.filter(order => order.status === 'refunded').reduce((sum, order) => sum + Number(order.amount_stars || 0), 0), [orders]);
  const query = search.trim().toLowerCase();
  const filteredEntitlements = useMemo(() => entitlements.filter(item => {
    if (!query) return true;
    const customer = item.customer || {};
    return [customer.display_name, customer.username, customer.telegram_id, item.user_id, item.tier]
      .some(value => String(value || '').toLowerCase().includes(query));
  }), [entitlements, query]);
  const filteredOrders = useMemo(() => orders.filter(item => {
    if (!query) return true;
    const customer = item.customer || {};
    return [customer.display_name, customer.username, customer.telegram_id, item.product_key, item.id, item.status]
      .some(value => String(value || '').toLowerCase().includes(query));
  }), [orders, query]);
  const filteredCustomers = useMemo(() => customers.filter(item => {
    if (!query) return true;
    const customer = item.customer || {};
    return [customer.display_name, customer.username, customer.telegram_id, item.user_id]
      .some(value => String(value || '').toLowerCase().includes(query));
  }), [customers, query]);

  function openAccessDialog(item, action) {
    setDialog({ kind: action, item, days: '30', reason: '' });
  }

  function openRefundDialog(item) {
    setDialog({ kind: 'refund', item, days: '0', reason: 'Возврат по запросу покупателя' });
  }

  function openCustomerGrantDialog(customerItem, tier) {
    setDialog({
      kind: 'extend',
      item: { user_id: customerItem.user_id, tier, customer: customerItem.customer },
      days: tier === 'photo_pass' ? '7' : '30',
      reason: 'Ручная выдача доступа администратором',
    });
  }

  async function submitDialog(event) {
    event.preventDefault();
    if (!dialog) return;
    const reason = dialog.reason.trim();
    if (reason.length < 5 || reason.length > 500) {
      setMessage('Укажите причину длиной от 5 до 500 символов.');
      return;
    }
    setBusy(true);
    setMessage(dialog.kind === 'refund' ? 'Отправляем запрос на возврат в Telegram…' : 'Обновляем срок доступа…');
    try {
      const isRefund = dialog.kind === 'refund';
      const result = await fetchAdminWithSession(
        supabase,
        isRefund ? '/api/telegram/stars/refund' : '/api/admin/subscriptions',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(isRefund ? {
            orderId: dialog.item.id,
            reason,
          } : {
            userId: dialog.item.user_id,
            tier: dialog.item.tier,
            action: dialog.kind,
            days: dialog.kind === 'extend' ? Number(dialog.days) : 0,
            reason,
          }),
        },
      );
      if (result.session) setSession(result.session);
      if (!result.response) {
        setMessage(result.authError || 'Не удалось получить ответ сервера.');
        return;
      }
      const response = result.response;
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) {
        setMessage(payload.error || 'Операция не выполнена.');
        return;
      }
      if (isRefund && payload.auditRecorded === false) {
        setMessage('Telegram подтвердил возврат, но запись аудита не сохранилась. Проверьте журнал вручную.');
      } else if (isRefund) {
        setMessage('Возврат подтверждён Telegram. Локальный заказ и доступ синхронизированы.');
      } else if (dialog.kind === 'extend') {
        setMessage(`Доступ ${tierLabel(dialog.item.tier)} продлён на ${Number(dialog.days)} дней. Изменение записано в журнал.`);
      } else {
        setMessage(`Доступ ${tierLabel(dialog.item.tier)} отключён. Возврат Stars не выполнялся.`);
      }
      setDialog(null);
      await loadData();
    } catch {
      setMessage('Сетевая ошибка. Обновите страницу и проверьте состояние заказа перед повтором.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="rc-page">
    <header className="rc-header">
      <div>
        <span className="rc-eyebrow">DV NAVIGATOR · ADMIN</span>
        <h1>Refund Center</h1>
        <p>Покупатели, сроки доступа, возвраты Telegram Stars и журнал действий администраторов.</p>
      </div>
      <nav className="rc-header-links" aria-label="Разделы администратора">
        <Link href="/admin">Админ-панель</Link>
        <Link href="/admin/analytics">Аналитика</Link>
        <Link href="/admin/payments">Тарифы и платежи</Link>
        <button type="button" onClick={loadData} disabled={loading}>{loading ? 'Обновляем…' : 'Обновить'}</button>
      </nav>
    </header>

    {(loading || access !== 'allowed') && <div className={`rc-message ${access === 'error' || access === 'denied' ? 'is-error' : ''}`}>{message}</div>}

    {access === 'allowed' && <>
      <section className="rc-stat-grid">
        <article><span>Записей доступа</span><strong>{number(entitlements.length)}</strong><small>Активные и истёкшие</small></article>
        <article><span>Активные доступы</span><strong>{number(activeCount)}</strong><small>На момент загрузки страницы</small></article>
        <article><span>Оплаченные заказы</span><strong>{number(orders.filter(order => order.status === 'paid').length)}</strong><small>Доступные для возврата, если charge ID сохранён</small></article>
        <article><span>Возвращено</span><strong>{number(refundedStars)} ⭐</strong><small>По загруженным последним 250 заказам</small></article>
      </section>

      <section className="rc-workspace">
        <div className="rc-toolbar">
          <div className="rc-tabs" role="tablist" aria-label="Refund Center">
            <button type="button" className={tab === 'customers' ? 'active' : ''} onClick={() => setTab('customers')}>Пользователи</button>
            <button type="button" className={tab === 'access' ? 'active' : ''} onClick={() => setTab('access')}>Подписки и доступы</button>
            <button type="button" className={tab === 'refunds' ? 'active' : ''} onClick={() => setTab('refunds')}>Возвраты и платежи</button>
            <button type="button" className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>Журнал действий</button>
          </div>
          <label className="rc-search"><span>Поиск</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Имя, @username, Telegram ID…"/></label>
        </div>

        {tab === 'customers' && <div className="rc-list">
          {filteredCustomers.length ? filteredCustomers.map(item => {
            const current = item.entitlements || [];
            const photoPass = current.find(entry => entry.tier === 'photo_pass');
            const premium = current.find(entry => entry.tier === 'premium');
            const winner = current.find(entry => entry.tier === 'winner_plus');
            return <article className="rc-user-card rc-customer-card" key={item.user_id}>
              <div className="rc-user-main">
                <div className="rc-avatar">{String(item.customer?.display_name || 'U').slice(0, 1).toUpperCase()}</div>
                <div className="rc-user-details">
                  <strong>{customerLabel(item.customer)}</strong>
                  <small>Telegram ID: {item.customer?.telegram_id || '—'} · User ID: {item.user_id.slice(0, 8)}…</small>
                  <div className="rc-user-meta">
                    {photoPass && <span className={`rc-state ${isActive(photoPass) ? 'active' : 'expired'}`}>Photo Pass: {isActive(photoPass) ? `до ${date(photoPass.expires_at)}` : 'не активен'}</span>}
                    {premium && <span className={`rc-state ${isActive(premium) ? 'active' : 'expired'}`}>Premium: {isActive(premium) ? `до ${date(premium.expires_at)}` : 'не активен'}</span>}
                    {winner && <span className={`rc-tier winner`}>Winner Plus: {isActive(winner) ? `до ${date(winner.expires_at)}` : 'не активен'}</span>}
                    {!photoPass && !premium && !winner && <span className="rc-state expired">Нет платного доступа</span>}
                  </div>
                </div>
              </div>
              <div className="rc-user-actions rc-customer-grants">
                <button type="button" className="rc-secondary" onClick={() => openCustomerGrantDialog(item, 'photo_pass')}>+7 дней Photo Pass</button>
                <button type="button" className="rc-primary" onClick={() => openCustomerGrantDialog(item, 'premium')}>+30 дней Premium</button>
                <button type="button" className="rc-secondary" onClick={() => openCustomerGrantDialog(item, 'winner_plus')}>+30 дней Winner Plus</button>
              </div>
            </article>;
          }) : <div className="rc-empty">Пользователи с привязанным Telegram не найдены в последних 500 аккаунтах.</div>}
          <p className="rc-footnote">Ручная выдача добавляет срок выбранного тарифа к действующему доступу или начинает новый срок после истечения. Это бесплатная административная операция, она не создаёт платёж.</p>
        </div>}

        {tab === 'access' && <div className="rc-list">
          {filteredEntitlements.length ? filteredEntitlements.map(item => <article className="rc-user-card" key={`${item.user_id}-${item.tier}`}>
            <div className="rc-user-main">
              <div className="rc-avatar">{String(item.customer?.display_name || 'U').slice(0, 1).toUpperCase()}</div>
              <div className="rc-user-details">
                <strong>{customerLabel(item.customer)}</strong>
                <small>Telegram ID: {item.customer?.telegram_id || 'не привязан'} · User ID: {item.user_id.slice(0, 8)}…</small>
                <div className="rc-user-meta"><span className={`rc-tier ${item.tier === 'winner_plus' ? 'winner' : ''}`}>{tierLabel(item.tier)}</span><span className={`rc-state ${isActive(item) ? 'active' : 'expired'}`}>{isActive(item) ? 'Активен' : 'Истёк / отключён'}</span></div>
              </div>
            </div>
            <div className="rc-expiry"><small>Доступ с</small><b>{date(item.starts_at)}</b><small>Действует до</small><b>{date(item.expires_at)}</b></div>
            <div className="rc-user-actions">
              <button type="button" className="rc-primary" onClick={() => openAccessDialog(item, 'extend')}>Продлить</button>
              <button type="button" className="rc-danger" onClick={() => openAccessDialog(item, 'revoke')} disabled={!isActive(item)}>Отключить</button>
            </div>
          </article>) : <div className="rc-empty">Подписок по этому запросу не найдено.</div>}
          <p className="rc-footnote">Ручное продление выдаёт бесплатный срок доступа и не создаёт платёж. Отключение доступа не возвращает Stars. Все ручные действия сохраняются в журнале.</p>
        </div>}

        {tab === 'refunds' && <div className="rc-table-wrap">
          {filteredOrders.length ? <table className="rc-table"><thead><tr><th>Покупатель</th><th>Продукт</th><th>Дата оплаты</th><th>Сумма</th><th>Статус</th><th>Действие</th></tr></thead><tbody>
            {filteredOrders.map(order => <tr key={order.id}>
              <td><strong>{customerLabel(order.customer)}</strong><small>{order.customer?.telegram_id || order.telegram_id || '—'}</small></td>
              <td>{tierLabel(order.tier)}<small>{order.product_key}</small></td>
              <td>{dateTime(order.paid_at || order.created_at)}</td>
              <td>{number(order.amount_stars)} ⭐</td>
              <td><span className={`rc-status rc-status-${order.status}`}>{statusLabel(order.status)}</span></td>
              <td>{order.status === 'paid' && order.can_refund ? <button type="button" className="rc-danger" onClick={() => openRefundDialog(order)}>Оформить возврат</button> : order.status === 'paid' ? 'Нет charge ID' : '—'}</td>
            </tr>)}
          </tbody></table> : <div className="rc-empty">Оплаченных или возвращённых заказов пока нет.</div>}
          <p className="rc-footnote">Возврат отправляется в Telegram через refundStarPayment. После подтверждения Telegram система помечает заказ как возвращённый и отзывает доступ, если он был выдан именно этим заказом. Возврат необратим со стороны приложения.</p>
        </div>}

        {tab === 'audit' && <div className="rc-table-wrap">
          {actions.length ? <table className="rc-table"><thead><tr><th>Дата</th><th>Покупатель</th><th>Тариф</th><th>Действие</th><th>Изменение</th><th>Причина</th></tr></thead><tbody>
            {actions.filter(item => {
              if (!query) return true;
              return [item.customer?.display_name, item.customer?.username, item.customer?.telegram_id, item.action, item.reason, item.tier].some(value => String(value || '').toLowerCase().includes(query));
            }).map(item => <tr key={item.id}><td>{dateTime(item.created_at)}</td><td>{customerLabel(item.customer)}<small>{item.customer?.telegram_id || '—'}</small></td><td>{tierLabel(item.tier)}</td><td><span className={`rc-audit-action action-${item.action}`}>{item.action === 'extend' ? 'Продление' : item.action === 'revoke' ? 'Отключение' : 'Возврат'}</span></td><td>{item.action === 'extend' ? `+${item.days_added} дней` : item.action === 'revoke' ? 'Доступ отключён' : 'Stars возвращены'}</td><td className="rc-reason">{item.reason}</td></tr>)}
          </tbody></table> : <div className="rc-empty">Журнал пока пуст. Он начнёт заполняться после ручных действий и возвратов через этот раздел.</div>}
        </div>}
      </section>
      <p className="rc-message" role="status">{message}</p>
    </>}

    {dialog && <div className="rc-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setDialog(null); }}>
      <form className="rc-modal" onSubmit={submitDialog}>
        <span className="rc-eyebrow">ПОДТВЕРЖДЕНИЕ ДЕЙСТВИЯ</span>
        <h2>{dialog.kind === 'extend' ? 'Выдать / продлить доступ' : dialog.kind === 'revoke' ? 'Отключить доступ' : 'Вернуть Telegram Stars'}</h2>
        <p>{dialog.kind === 'refund'
          ? `Будет отправлен реальный возврат ${number(dialog.item.amount_stars)} ⭐ пользователю ${customerLabel(dialog.item.customer)}. Подтвердите только после обращения покупателя.`
          : `${tierLabel(dialog.item.tier)} · ${customerLabel(dialog.item.customer)}. ${dialog.kind === 'revoke' ? 'Доступ будет немедленно отключён. Деньги автоматически не возвращаются.' : 'Срок будет добавлен к текущей дате окончания, если доступ ещё активен.'}`}</p>
        {dialog.kind === 'extend' && <label>Добавить дней<input type="number" min="1" max="365" step="1" value={dialog.days} onChange={event => setDialog(current => ({ ...current, days: event.target.value }))} required/></label>}
        <label>Причина действия<textarea value={dialog.reason} onChange={event => setDialog(current => ({ ...current, reason: event.target.value }))} minLength={5} maxLength={500} rows={3} required placeholder="Например: компенсация после обращения в поддержку"/></label>
        <div className="rc-modal-actions"><button type="button" className="rc-secondary" disabled={busy} onClick={() => setDialog(null)}>Отмена</button><button type="submit" className={dialog.kind === 'revoke' || dialog.kind === 'refund' ? 'rc-danger' : 'rc-primary'} disabled={busy}>{busy ? 'Обрабатываем…' : dialog.kind === 'refund' ? 'Подтвердить возврат' : dialog.kind === 'revoke' ? 'Отключить доступ' : 'Продлить доступ'}</button></div>
      </form>
    </div>}
  </main>;
}
