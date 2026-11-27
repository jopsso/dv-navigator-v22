'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../../lib/supabase';
import { signInWithTelegram } from '../../../lib/telegram-auth';
import './analytics.css';

const number = value => new Intl.NumberFormat('ru-RU').format(Number(value || 0));
const date = value => value ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? `${value}T12:00:00` : value).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' }) : '—';
const dateTime = value => value ? new Date(value).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const STATUS = {
  pending: 'Ожидает',
  paid: 'Оплачен',
  failed: 'Не завершён',
  refunded: 'Возвращён',
};

function MetricCard({ label, value, note, accent = '' }) {
  return <article className={`aa-metric ${accent}`}>
    <span>{label}</span>
    <strong>{value}</strong>
    {note && <small>{note}</small>}
  </article>;
}

export default function AdminAnalyticsPage() {
  const [access, setAccess] = useState('checking');
  const [session, setSession] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [message, setMessage] = useState('Проверяем права администратора…');
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState(null);

  const loadAnalytics = useCallback(async () => {
    if (!supabase) {
      setAccess('error');
      setMessage('Supabase не настроен.');
      setLoading(false);
      return;
    }

    setLoading(true);
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    let currentSession = sessionData?.session || null;

    // When this page is opened directly inside Telegram, restore the Telegram
    // Supabase session instead of requiring the user to visit /admin first.
    if (!sessionError && !currentSession?.access_token && window.Telegram?.WebApp?.initData) {
      const authResult = await signInWithTelegram(supabase);
      if (authResult.ok) currentSession = authResult.session;
      else {
        setAccess('denied');
        setMessage(authResult.error || 'Не удалось войти через Telegram.');
        setLoading(false);
        return;
      }
    }

    setSession(currentSession);

    if (sessionError || !currentSession?.access_token) {
      setAccess('denied');
      setMessage('Откройте Admin Analytics внутри Telegram под аккаунтом администратора.');
      setLoading(false);
      return;
    }

    try {
      const response = await fetch('/api/admin/analytics', {
        method: 'GET',
        headers: { Authorization: `Bearer ${currentSession.access_token}` },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) {
        setAccess(response.status === 401 || response.status === 403 ? 'denied' : 'error');
        setMessage(payload.error || 'Не удалось загрузить аналитику.');
        setAnalytics(null);
        return;
      }
      setAnalytics(payload.analytics);
      setAccess('allowed');
      setUpdatedAt(new Date());
      setMessage('Показатели обновлены.');
    } catch {
      setAccess('error');
      setMessage('Не удалось связаться с сервером аналитики. Проверьте соединение.');
      setAnalytics(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const maxDailyStars = useMemo(() => Math.max(1, ...(analytics?.daily_revenue || []).map(item => Number(item.stars || 0))), [analytics]);
  const payments = analytics?.payments || {};
  const users = analytics?.users || {};
  const entitlements = analytics?.entitlements || {};

  return <main className="aa-page">
    <header className="aa-header">
      <div>
        <span className="aa-eyebrow">DV NAVIGATOR · ADMIN</span>
        <h1>Admin Analytics</h1>
        <p>Пользователи, платные доступы и расчёты в Telegram Stars.</p>
      </div>
      <div className="aa-header-actions">
        <button type="button" onClick={loadAnalytics} disabled={loading}>{loading ? 'Обновляем…' : 'Обновить данные'}</button>
        <Link href="/admin/payments">Тарифы и платежи ↗</Link>
        <Link href="/admin">Админ-панель ↗</Link>
      </div>
    </header>

    {(loading || access !== 'allowed') && <div className={`aa-message ${access === 'error' || access === 'denied' ? 'is-error' : ''}`}>{message}</div>}

    {access === 'allowed' && analytics && <>
      <section className="aa-section">
        <div className="aa-section-heading"><div><span>АУДИТОРИЯ</span><h2>Пользователи</h2></div><small>Обновлено: {dateTime(updatedAt)}</small></div>
        <div className="aa-metric-grid aa-metric-grid-three">
          <MetricCard label="Всего профилей" value={number(users.total)} note="Созданные профили DV Navigator" />
          <MetricCard label="Новые за 30 дней" value={number(users.new_30d)} note="По дате создания профиля" />
          <MetricCard label="Связано с Telegram" value={number(users.telegram_linked)} note="Подтверждённые Telegram-профили" />
        </div>
      </section>

      <section className="aa-section">
        <div className="aa-section-heading"><div><span>ПОДПИСКИ И ДОСТУП</span><h2>Активные Premium-доступы</h2></div></div>
        <div className="aa-metric-grid aa-metric-grid-three">
          <MetricCard label="Всего активных" value={number(entitlements.active_total)} note="Доступ не истёк на момент запроса" accent="aa-metric-highlight" />
          <MetricCard label="Premium" value={number(entitlements.active_premium)} note="Активный уровень Premium" />
          <MetricCard label="Winner Plus" value={number(entitlements.active_winner_plus)} note="Активный уровень Winner Plus" />
        </div>
      </section>

      <section className="aa-section">
        <div className="aa-section-heading"><div><span>TELEGRAM STARS · XTR</span><h2>Платежи и выручка</h2></div><small>Внутренний учёт платежей, не сумма вывода в фиат</small></div>
        <div className="aa-metric-grid aa-metric-grid-four">
          <MetricCard label="Чистые полученные Stars" value={`${number(payments.net_stars)} ⭐`} note="Подтверждено, за вычетом возвратов" accent="aa-metric-highlight" />
          <MetricCard label="Валовые успешные платежи" value={`${number(payments.gross_paid_stars)} ⭐`} note="Включая впоследствии возвращённые" />
          <MetricCard label="Возвращено" value={`${number(payments.refunded_stars)} ⭐`} note={`${number(payments.refunded_orders)} возвратов`} />
          <MetricCard label="За последние 30 дней" value={`${number(payments.net_stars_30d)} ⭐`} note={`${number(payments.paid_orders_30d)} оплаченных заказов`} />
        </div>
        <div className="aa-metric-grid aa-metric-grid-four aa-metric-grid-compact">
          <MetricCard label="Все заказы" value={number(payments.total_orders)} />
          <MetricCard label="Успешные транзакции" value={number(payments.successful_transactions)} />
          <MetricCard label="Ожидают оплаты" value={number(payments.pending_orders)} />
          <MetricCard label="Уникальные покупатели" value={number(payments.unique_buyers)} note={`Конверсия от профилей: ${Number(payments.buyer_conversion_percent || 0).toLocaleString('ru-RU')}%`} />
        </div>
      </section>

      <section className="aa-section aa-chart-section">
        <div className="aa-section-heading"><div><span>ДИНАМИКА</span><h2>Чистые поступления за 30 дней</h2></div><strong>{number(payments.net_stars_30d)} ⭐</strong></div>
        <div className="aa-chart" role="img" aria-label="Ежедневные поступления Telegram Stars за последние 30 дней">
          {(analytics.daily_revenue || []).map(item => {
            const value = Number(item.stars || 0);
            const height = value !== 0 ? Math.max(5, Math.round((Math.abs(value) / maxDailyStars) * 100)) : 2;
            return <div className="aa-chart-column" key={item.day} title={`${date(item.day)}: ${number(value)} Stars`}>
              <div className={`aa-chart-bar ${value > 0 ? 'has-value' : value < 0 ? 'is-negative' : ''}`} style={{ height: `${height}%` }} />
              <span>{new Date(`${item.day}T12:00:00`).getDate() % 5 === 0 ? date(item.day) : ''}</span>
            </div>;
          })}
        </div>
        {!Number(payments.net_stars_30d) && <p className="aa-chart-empty">За последние 30 дней подтверждённых и не возвращённых платежей пока нет.</p>}
      </section>

      <section className="aa-split-grid">
        <div className="aa-section">
          <div className="aa-section-heading"><div><span>ПРОДУКТЫ</span><h2>Выручка по тарифам</h2></div></div>
          {(analytics.revenue_by_product || []).length ? <div className="aa-product-list">{analytics.revenue_by_product.map(item => <div className="aa-product-row" key={item.product_key}>
            <div><strong>{item.tier === 'winner_plus' ? 'Winner Plus' : 'Premium'}</strong><small>{item.product_key} · {number(item.successful_orders)} оплат</small></div>
            <b>{number(item.net_stars)} ⭐</b>
          </div>)}</div> : <p className="aa-empty">Пока нет завершённых покупок.</p>}
        </div>
        <div className="aa-section">
          <div className="aa-section-heading"><div><span>КОНВЕРСИЯ</span><h2>Покупатели</h2></div></div>
          <div className="aa-conversion-number">{Number(payments.buyer_conversion_percent || 0).toLocaleString('ru-RU')}<small>%</small></div>
          <p className="aa-muted">Доля профилей, совершивших хотя бы одну успешную покупку. Пользователь учитывается один раз.</p>
          <div className="aa-conversion-track"><div style={{ width: `${Math.min(100, Math.max(0, Number(payments.buyer_conversion_percent || 0)))}%` }} /></div>
        </div>
      </section>

      <section className="aa-section">
        <div className="aa-section-heading"><div><span>ЖУРНАЛ</span><h2>Последние заказы</h2></div><small>Последние 12 записей</small></div>
        {(analytics.recent_orders || []).length ? <div className="aa-table-wrap"><table className="aa-table"><thead><tr><th>Дата</th><th>Заказ</th><th>Продукт</th><th>Сумма</th><th>Статус</th></tr></thead><tbody>
          {analytics.recent_orders.map(order => <tr key={order.id}>
            <td>{dateTime(order.created_at)}</td>
            <td><code>{String(order.id).slice(0, 8)}</code></td>
            <td>{order.tier === 'winner_plus' ? 'Winner Plus' : 'Premium'}</td>
            <td>{number(order.amount_stars)} ⭐</td>
            <td><span className={`aa-status aa-status-${order.status}`}>{STATUS[order.status] || order.status}</span></td>
          </tr>)}
        </tbody></table></div> : <p className="aa-empty">Заказов пока нет.</p>}
      </section>
      <p className="aa-footnote">Данные берутся из журнала заказов и таблицы прав доступа Supabase. «Чистые полученные Stars» — оплаченные заказы за вычетом возвратов в журнале DV Navigator; это не баланс Telegram и не сумма, уже доступная к выводу.</p>
    </>}
  </main>;
}
