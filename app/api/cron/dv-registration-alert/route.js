import { ACTIVE_PROGRAM_CYCLE } from '../../../../lib/dv-program-cycle.mjs';
import { callTelegram, createSupabaseAdmin, safeEqual } from '../../../../lib/telegram-stars-server.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const DELIVERY_TABLE = 'dv_cycle_alert_deliveries';
const MAX_SENDS_PER_RUN = 8;
const MAX_ATTEMPTS = 5;

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' },
  });
}

export async function POST(request) {
  const expected = process.env.DV_ALERT_CRON_SECRET;
  const authorization = request.headers.get('authorization') || '';
  if (!expected || !safeEqual(authorization, 'Bearer ' + expected)) {
    return json({ ok: false, error: 'Unauthorized' }, 401);
  }

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return json({ ok: false, error: 'Telegram alert service is not configured' }, 503);
  }

  const { data: program, error: programError } = await admin
    .from('dv_programs')
    .select('cycle,status,status_label,summary,official_url,is_published,last_verified_at')
    .eq('cycle', ACTIVE_PROGRAM_CYCLE)
    .eq('status', 'registration_open')
    .eq('is_published', true)
    .not('last_verified_at', 'is', null)
    .gte('last_verified_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .maybeSingle();

  if (programError) return json({ ok: false, error: 'Unable to verify published program status' }, 500);
  if (!program) return json({ ok: true, skipped: true, reason: 'DV-2027 opening has not been officially confirmed and published' });

  const { data: profiles, error: profilesError } = await admin
    .from('user_profiles')
    .select('id')
    .eq('dv_alerts_enabled', true)
    .limit(5000);
  if (profilesError) return json({ ok: false, error: 'Unable to load alert subscriptions' }, 500);

  const userIds = (profiles || []).map(item => item.id).filter(Boolean);
  if (!userIds.length) return json({ ok: true, sent: 0, pending: 0, reason: 'No active subscribers' });

  const { data: accounts, error: accountsError } = await admin
    .from('telegram_accounts')
    .select('user_id,telegram_id')
    .in('user_id', userIds);
  if (accountsError) return json({ ok: false, error: 'Unable to load linked Telegram accounts' }, 500);

  const recipientByUser = new Map((accounts || [])
    .filter(item => item.user_id && item.telegram_id)
    .map(item => [item.user_id, String(item.telegram_id)]));

  const rows = [...recipientByUser.entries()].map(([userId, telegramId]) => ({
    cycle: ACTIVE_PROGRAM_CYCLE,
    user_id: userId,
    telegram_id: telegramId,
    status: 'pending',
  }));

  if (!rows.length) return json({ ok: true, sent: 0, pending: 0, reason: 'No linked Telegram accounts for opted-in users' });

  const { error: queueError } = await admin
    .from(DELIVERY_TABLE)
    .upsert(rows, { onConflict: 'cycle,user_id', ignoreDuplicates: true });
  if (queueError) return json({ ok: false, error: 'Unable to queue alert deliveries' }, 500);

  const staleClaimBefore = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  await admin.from(DELIVERY_TABLE)
    .update({ status: 'pending', claimed_at: null, updated_at: new Date().toISOString() })
    .eq('cycle', ACTIVE_PROGRAM_CYCLE)
    .eq('status', 'sending')
    .lt('claimed_at', staleClaimBefore)
    .lt('attempts', MAX_ATTEMPTS);

  const { data: deliveries, error: deliveryError } = await admin
    .from(DELIVERY_TABLE)
    .select('cycle,user_id,telegram_id,status,attempts')
    .eq('cycle', ACTIVE_PROGRAM_CYCLE)
    .in('status', ['pending', 'failed'])
    .lt('attempts', MAX_ATTEMPTS)
    .order('created_at', { ascending: true })
    .limit(MAX_SENDS_PER_RUN);

  if (deliveryError) return json({ ok: false, error: 'Unable to load queued deliveries' }, 500);

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const delivery of deliveries || []) {
    const { data: stillSubscribed, error: subscriptionError } = await admin
      .from('user_profiles')
      .select('dv_alerts_enabled')
      .eq('id', delivery.user_id)
      .maybeSingle();

    if (subscriptionError) {
      skipped += 1;
      continue;
    }
    if (stillSubscribed?.dv_alerts_enabled !== true) {
      await admin.from(DELIVERY_TABLE)
        .update({ status: 'failed', attempts: MAX_ATTEMPTS, claimed_at: null, last_error: 'Subscription disabled by user', updated_at: new Date().toISOString() })
        .eq('cycle', ACTIVE_PROGRAM_CYCLE)
        .eq('user_id', delivery.user_id);
      skipped += 1;
      continue;
    }

    const nextAttempt = Number(delivery.attempts || 0) + 1;
    const { data: claimed, error: claimError } = await admin
      .from(DELIVERY_TABLE)
      .update({
        status: 'sending',
        attempts: nextAttempt,
        claimed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        last_error: null,
      })
      .eq('cycle', ACTIVE_PROGRAM_CYCLE)
      .eq('user_id', delivery.user_id)
      .eq('status', delivery.status)
      .eq('attempts', delivery.attempts)
      .select('user_id,telegram_id')
      .maybeSingle();

    if (claimError || !claimed) {
      skipped += 1;
      continue;
    }

    try {
      await callTelegram('sendMessage', {
        chat_id: claimed.telegram_id,
        text: [
          'Госдепартамент официально подтвердил открытие регистрации DV-2027.',
          'Проверьте условия и подайте анкету только через официальный сайт dvprogram.state.gov.',
          'Не отправляйте паспортные данные посредникам и проверяйте адрес сайта перед оплатой регистрационного сбора.',
        ].join('\n\n'),
        reply_markup: {
          inline_keyboard: [[
            { text: 'Официальная регистрация', url: 'https://dvprogram.state.gov/' },
            { text: 'Открыть DV Navigator', web_app: { url: 'https://dv-navigator-v22.vercel.app' } },
          ]],
        },
      }, { timeoutMs: 2500 });
      await admin.from(DELIVERY_TABLE)
        .update({ status: 'sent', sent_at: new Date().toISOString(), claimed_at: null, last_error: null, updated_at: new Date().toISOString() })
        .eq('cycle', ACTIVE_PROGRAM_CYCLE)
        .eq('user_id', delivery.user_id);
      sent += 1;
    } catch (error) {
      const message = String(error?.message || 'Telegram delivery failed').slice(0, 450);
      const permanentlyUnavailable = /bot was blocked|chat not found|user is deactivated|bot can't initiate/i.test(message);
      await admin.from(DELIVERY_TABLE)
        .update({
          status: 'failed',
          claimed_at: null,
          attempts: permanentlyUnavailable ? MAX_ATTEMPTS : nextAttempt,
          last_error: message,
          updated_at: new Date().toISOString(),
        })
        .eq('cycle', ACTIVE_PROGRAM_CYCLE)
        .eq('user_id', delivery.user_id);
      failed += 1;
    }
  }

  const { count: pendingCount } = await admin.from(DELIVERY_TABLE)
    .select('user_id', { count: 'exact', head: true })
    .eq('cycle', ACTIVE_PROGRAM_CYCLE)
    .in('status', ['pending', 'failed'])
    .lt('attempts', MAX_ATTEMPTS);

  return json({
    ok: true,
    cycle: ACTIVE_PROGRAM_CYCLE,
    sent,
    failed,
    skipped,
    pending: pendingCount || 0,
    batchLimit: MAX_SENDS_PER_RUN,
  });
}
