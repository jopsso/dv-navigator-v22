import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../../lib/telegram-stars-server';
import { validateEntitlementAction } from '../../../../lib/refund-center.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0' };

async function requireAdmin(request) {
  const bearer = readBearerToken(request);
  if (!bearer) return { error: NextResponse.json({ ok: false, error: 'Требуется вход администратора.' }, { status: 401, headers: noStore }) };

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch (error) {
    console.error('Refund Center configuration error:', error?.message || error);
    return { error: NextResponse.json({ ok: false, error: 'Сервер управления подписками не настроен.' }, { status: 503, headers: noStore }) };
  }

  const { data: authData, error: authError } = await admin.auth.getUser(bearer);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return { error: NextResponse.json({ ok: false, error: 'Сессия недействительна. Откройте Mini App заново.' }, { status: 401, headers: noStore }) };
  }

  const { data: adminRow, error: adminError } = await admin.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle();
  if (adminError || !adminRow) {
    return { error: NextResponse.json({ ok: false, error: 'Доступ разрешён только администраторам.' }, { status: 403, headers: noStore }) };
  }
  return { admin, actorUserId: userId };
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { admin } = auth;

  const [entitlementsResult, ordersResult, actionsResult, accountsResult] = await Promise.all([
    admin.from('dv_user_entitlements')
      .select('user_id,tier,starts_at,expires_at,last_order_id,updated_at')
      .order('updated_at', { ascending: false })
      .limit(250),
    admin.from('dv_payment_orders')
      .select('id,user_id,telegram_id,product_key,tier,amount_stars,status,created_at,paid_at,refunded_at,telegram_payment_charge_id')
      .in('status', ['paid', 'refunded'])
      .order('created_at', { ascending: false })
      .limit(250),
    admin.from('dv_admin_subscription_actions')
      .select('id,actor_user_id,target_user_id,tier,action,days_added,reason,order_id,old_expires_at,new_expires_at,created_at')
      .order('created_at', { ascending: false })
      .limit(100),
    admin.from('telegram_accounts')
      .select('user_id,telegram_id,username,first_name,last_name,linked_at')
      .order('linked_at', { ascending: false })
      .limit(500),
  ]);

  const firstError = entitlementsResult.error || ordersResult.error || actionsResult.error || accountsResult.error;
  if (firstError) {
    console.error('Refund Center data query failed:', firstError.message);
    return NextResponse.json({ ok: false, error: 'Не удалось загрузить данные. Проверьте миграцию REFUND_CENTER.sql.' }, { status: 503, headers: noStore });
  }

  const entitlements = entitlementsResult.data || [];
  const orders = ordersResult.data || [];
  const actions = actionsResult.data || [];
  const telegramAccounts = accountsResult.data || [];
  const ids = [...new Set([
    ...entitlements.map(row => row.user_id),
    ...orders.map(row => row.user_id),
    ...actions.map(row => row.target_user_id),
    ...telegramAccounts.map(row => row.user_id),
  ].filter(Boolean))];

  let profiles = [];
  if (ids.length) {
    const profilesResult = await admin.from('user_profiles').select('id,display_name').in('id', ids);
    if (profilesResult.error) {
      console.error('Refund Center profile lookup failed:', profilesResult.error.message);
      return NextResponse.json({ ok: false, error: 'Не удалось загрузить сведения покупателей. Проверьте миграцию профилей.' }, { status: 503, headers: noStore });
    }
    profiles = profilesResult.data || [];
  }

  const profileMap = new Map(profiles.map(row => [row.id, row]));
  const telegramMap = new Map(telegramAccounts.map(row => [row.user_id, row]));
  const attachCustomer = row => {
    const profile = profileMap.get(row.user_id) || {};
    const telegram = telegramMap.get(row.user_id) || {};
    return {
      ...row,
      customer: {
        display_name: profile.display_name || telegram.first_name || 'Пользователь Telegram',
        username: telegram.username || null,
        telegram_id: telegram.telegram_id || row.telegram_id || null,
        linked: Boolean(telegram.telegram_id),
      },
    };
  };

  return NextResponse.json({
    ok: true,
    customers: telegramAccounts.map(account => ({
      user_id: account.user_id,
      customer: attachCustomer({ user_id: account.user_id }).customer,
      entitlements: entitlements.filter(item => item.user_id === account.user_id),
    })),
    entitlements: entitlements.map(attachCustomer),
    orders: orders.map(row => {
      const { telegram_payment_charge_id: chargeId, ...safeOrder } = row;
      return { ...attachCustomer(safeOrder), can_refund: Boolean(chargeId && row.status === 'paid') };
    }),
    actions: actions.map(row => ({ ...row, customer: attachCustomer({ user_id: row.target_user_id }).customer })),
    generated_at: new Date().toISOString(),
  }, { headers: noStore });
}

export async function POST(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { admin, actorUserId } = auth;

  let body;
  try { body = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: 'Некорректный JSON.' }, { status: 400, headers: noStore }); }

  const validation = validateEntitlementAction(body || {});
  if (!validation.ok) return NextResponse.json({ ok: false, error: validation.error }, { status: 400, headers: noStore });
  const { userId, tier, action, reason, days } = validation.value;

  const { data, error } = await admin.rpc('admin_adjust_dv_entitlement', {
    p_target_user_id: userId,
    p_tier: tier,
    p_action: action,
    p_days: days,
    p_reason: reason,
    p_actor_user_id: actorUserId,
  });

  if (error || !data?.ok) {
    console.error('Admin entitlement action failed:', error?.message || 'RPC returned no success');
    return NextResponse.json({ ok: false, error: error?.message || 'Не удалось изменить доступ.' }, { status: 409, headers: noStore });
  }
  return NextResponse.json({ ok: true, result: data }, { headers: noStore });
}
