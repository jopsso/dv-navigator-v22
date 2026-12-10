import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("all user-facing API routes bind identity to signed Telegram initData", () => {
  const routes = [
    "app/api/auth/route.ts",
    "app/api/chat/route.ts",
    "app/api/family/[id]/route.ts",
    "app/api/photo-audit/route.ts",
    "app/api/photo-export/route.ts",
    "app/api/profile/route.ts",
    "app/api/stars/invoice/route.ts",
    "app/api/referral/quiz/start/route.ts",
    "app/api/referral/quiz/complete/route.ts",
    "app/api/viral/prepare-invite/route.ts",
    "app/api/viral/story-card/route.ts",
    "app/api/viral/story-reward/route.ts",
    "app/api/viral/track/route.ts",
  ];
  for (const route of routes) {
    assert.match(read(route), /resolveVerifiedTelegramUser/, route + " must verify Telegram initData");
  }
  const auth = read("src/server/request-auth.ts");
  assert.match(auth, /x-telegram-init-data/);
  assert.match(auth, /verifyTelegramInitData/);
  assert.doesNotMatch(auth, /body\.user_id|body\.tg_id/);
});

test("initData validator enforces HMAC, timing-safe comparison, freshness and unambiguous fields", () => {
  const source = read("src/server/telegram-auth.ts");
  assert.match(source, /createHmac\('sha256', 'WebAppData'\)/);
  assert.match(source, /timingSafeEqual/);
  assert.match(source, /seenKeys/);
  assert.match(source, /initData\.length > 16_384/);
  assert.match(source, /Number\.isSafeInteger\(authDate\)/);
  assert.match(source, /Number\.isSafeInteger\(user\.id\)/);
  assert.match(source, /nowSec - authDate > 86_400/);
});

test("Stars checkout is XTR with an explicit empty provider token", () => {
  const invoice = read("app/api/stars/invoice/route.ts");
  assert.match(invoice, /provider_token:\s*""/);
  assert.match(invoice, /currency:\s*"XTR"/);
  assert.match(invoice, /verified\.user\.id/);

  const webhook = read("app/api/telegram/webhook/route.ts");
  assert.match(webhook, /AbortSignal\.timeout\(2500\)/);
  assert.match(webhook, /elapsedMs > 1500/);
  assert.match(webhook, /answerPreCheckout\(String\(q\.id\), valid/);
  assert.match(webhook, /payment\.currency==="XTR"/);
  assert.match(webhook, /Number\(payment\.total_amount\)===plan\.stars/);
  assert.match(webhook, /Number\.isSafeInteger\(targetId\)/);
  assert.match(webhook, /targetId===fromId/);
  assert.match(webhook, /recordPaymentAndActivateTier/);
  assert.match(webhook, /telegramPaymentChargeId:String\(payment\.telegram_payment_charge_id\)/);
  assert.match(webhook, /\/paysupport/);
});

test("refund endpoint is admin-only and never retries ambiguous Telegram outcomes", () => {
  const route = read("app/api/admin/refund-stars/route.ts");
  assert.match(route, /requireAdminMutation/);
  assert.doesNotMatch(route, /x-admin-setup-secret|ADMIN_SETUP_SECRET/);
  const adminAuth = read("src/server/admin-auth.ts");
  assert.match(adminAuth, /timingSafeEqual/);
  assert.match(route, /dvn_prepare_stars_refund/);
  assert.match(route, /refundStarPayment/);
  assert.match(route, /manual_reconciliation_required/);
  assert.match(route, /dvn_finalize_stars_refund/);
  assert.match(route, /dvn_cancel_stars_refund/);
  const migration = read("supabase/migrations/20261208110000_stars_refunds_and_priority_alert_queue.sql");
  assert.match(migration, /refund_status in \('paid', 'processing', 'refunded'\)/);
  assert.match(migration, /telegram_payment_charge_id = p_charge_id/);
  assert.match(migration, /grant execute on function public\.dvn_prepare_stars_refund/);
  assert.match(migration, /grant execute on function public\.dvn_finalize_stars_refund/);
});

test("passport and DS-5501 persistence are local; photo Vision audit does not use Supabase Storage", () => {
  const processor = read("src/lib/image-processor.ts");
  assert.match(processor, /createElement\(['"]canvas['"]\)/);
  assert.doesNotMatch(processor, /\bfetch\s*\(|XMLHttpRequest|sendBeacon/);
  const audit = read("app/api/photo-audit/route.ts");
  assert.match(audit, /imageBase64/);
  assert.match(audit, /auditDvPhoto/);
  assert.doesNotMatch(audit, /storage\.from|\.upload\(/);
  const hook = read("src/hooks/useTelegram.ts");
  assert.match(hook, /SecureStorage\.setItem/);
  assert.match(hook, /DeviceStorage\.setItem/);
  assert.match(hook, /SecureStorage\.getItem/);
  assert.match(hook, /DeviceStorage\.getItem/);
  assert.match(hook, /dvn_draft_/);
  const studio = read("src/components/StudioTab.tsx");
  assert.match(studio, /saveLocalSecure\(['"]ds5501_vault['"]/);
  assert.match(studio, /saveLocalSecure\(['"]passport_draft['"]/);
});

test("VIP alert delivery is a separate paid-first queue with bounded rate and retries", () => {
  const migration = read("supabase/migrations/20261208110000_stars_refunds_and_priority_alert_queue.sql");
  assert.match(migration, /priority in \(0, 1\)/);
  assert.match(migration, /then 0 else 1 end/);
  assert.match(migration, /select min\(d\.priority\) as priority/);
  assert.match(migration, /d\.priority = g\.priority/);
  assert.match(migration, /for update of d skip locked/);
  assert.match(migration, /dvn_acquire_dv_alert_worker_lock/);
  assert.match(migration, /dvn_claim_dv_cycle_alert_batch/);
  const worker = read("app/api/cron/dv-alerts/route.ts");
  assert.match(worker, /DV_ALERT_CRON_SECRET/);
  assert.match(worker, /timingSafeEqual/);
  assert.match(worker, /dvn_acquire_dv_alert_worker_lock/);
  assert.match(worker, /p_limit: 300/);
  assert.match(worker, /nextStartAt = slot \+ 40/);
  assert.match(worker, /AbortSignal\.timeout\(3500\)/);
  assert.doesNotMatch(worker, /allow_paid_broadcast/);
  const enqueue = read("app/api/admin/dv-alerts/route.ts");
  assert.match(enqueue, /ADMIN_SETUP_SECRET/);
  assert.match(enqueue, /dvn_enqueue_dv_cycle_alert/);
});

test("AI responses expose final text only and provider logs omit raw error payloads", () => {
  const ai = read("src/server/gemini.ts");
  assert.doesNotMatch(ai, /includeThoughts:\s*true/);
  assert.match(ai, /response\.text/);
  assert.match(ai, /AI provider fallback triggered/);
  assert.match(ai, /AI provider fallback unavailable/);
  assert.doesNotMatch(ai, /console\.(warn|error)\([^)]*(groqErr|fallbackError)/);
});

test("worker operations require a secret and the deployed schedule remains an explicit operator action", () => {
  const ops = read("supabase/operations/schedule-dv-alert-worker.sql");
  assert.match(ops, /dv_registration_alert_secret/);
  assert.match(ops, /cron\.schedule/);
  assert.match(ops, /\* \* \* \* \*/);
  assert.match(ops, /dvn-alert-worker-every-minute/);
});
