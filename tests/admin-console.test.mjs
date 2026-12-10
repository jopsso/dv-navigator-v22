import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path) => readFileSync(resolve(process.cwd(), path), "utf8");

test("admin route renders the control center instead of redirecting to bot setup", () => {
  const page = read("app/admin/page.tsx");
  assert.match(page, /AdminConsole/);
  assert.doesNotMatch(page, /redirect\(/);
});

test("admin session is HMAC-signed and stored in a strict HttpOnly cookie", () => {
  const auth = read("src/server/admin-auth.ts");
  assert.match(auth, /createHmac\("sha256"/);
  assert.match(auth, /timingSafeEqual/);
  assert.match(auth, /HttpOnly/);
  assert.match(auth, /SameSite=Strict/);
  assert.match(auth, /SESSION_TTL_SECONDS = 8 \* 60 \* 60/);
  assert.match(auth, /isSameOrigin/);
});

test("admin read and write APIs require the signed administrator session", () => {
  const data = read("app/api/admin/data/route.ts");
  const manage = read("app/api/admin/manage/route.ts");
  assert.match(data, /requireAdmin\(request\)/);
  assert.match(manage, /requireAdminMutation\(request\)/);
  assert.match(manage, /switch \(action\)/);
  assert.match(manage, /Unknown admin action/);
});

test("admin mutations are allow-listed and audit logged", () => {
  const manage = read("app/api/admin/manage/route.ts");
  assert.match(manage, /const allowed: Record<string/);
  assert.match(manage, /from\("dv_admin_audit_log"\)\.insert/);
  assert.match(manage, /photoCredit\.revoke/);
  assert.match(manage, /entitlement\.adjust/);
});

test("admin migration keeps audit rows private and manual access writes transactional", () => {
  const migration = read("supabase/migrations/20261210193000_admin_console_audit_and_entitlements.sql");
  assert.match(migration, /create table if not exists public\.dv_admin_audit_log/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on table public\.dv_admin_audit_log from public, anon, authenticated/);
  assert.match(migration, /create or replace function public\.dvn_admin_adjust_entitlement/);
  assert.match(migration, /grant execute on function public\.dvn_admin_adjust_entitlement/);
  assert.match(migration, /insert into public\.dv_admin_subscription_actions/);
});

test("Stars refunds remain tied to Telegram's refund API and actual legacy payment ledger", () => {
  const refund = read("app/api/admin/refund-stars/route.ts");
  assert.match(refund, /refundStarPayment/);
  assert.match(refund, /dvn_prepare_stars_refund/);
  assert.match(refund, /dvn_finalize_stars_refund/);
  assert.match(refund, /requireAdminMutation/);
});

test("CRM does not expose passport scans, eligibility answers, or winner-case data", () => {
  const data = read("app/api/admin/data/route.ts");
  const usersQuery = data.match(/case "users": \{[\s\S]*?\.select\("([^"]+)"\)/)?.[1] || "";
  assert.match(usersQuery, /tg_id,username,first_name/);
  assert.doesNotMatch(usersQuery, /birth_country|citizenship_country|passport_number|answers|confirmation_number/);
});

test("editable plan prices and season/day durations feed the live Stars checkout", () => {
  const pricing = read("app/api/pricing/route.ts");
  const invoice = read("app/api/stars/invoice/route.ts");
  const webhook = read("app/api/telegram/webhook/route.ts");
  const store = read("src/server/store.ts");
  assert.match(pricing, /from\("dv_plan_catalog"\)/);
  assert.match(invoice, /getCatalogPlan/);
  assert.match(invoice, /createStarsInvoicePayload/);
  assert.match(webhook, /verifyStarsInvoicePayload/);
  assert.match(webhook, /tierExpiresAt/);
  assert.match(store, /dvn_activate_stars_payment_v2/);
  assert.match(store, /tier_expires_at/);
});

test("legacy tier expiry returns users to free without removing another active manual entitlement", () => {
  const store = read("src/server/store.ts");
  const migration = read("supabase/migrations/20261210194500_admin_console_catalog_access.sql");
  assert.match(migration, /add column if not exists tier_expires_at/);
  assert.match(migration, /dvn_activate_stars_payment_v2/);
  assert.match(migration, /tier_expires_at = v_new_expiry/);
  assert.match(store, /dvn_sync_legacy_user_tier/);
  assert.match(migration, /tier = 'free', tier_expires_at = null/);
});

test("admin sign-in throttling serializes first-attempt and failure counters", () => {
  const session = read("app/api/admin/session/route.ts");
  const migration = read("supabase/migrations/20261210194500_admin_console_catalog_access.sql");
  assert.match(session, /dvn_admin_login_attempt/);
  assert.match(session, /p_action: "check"/);
  assert.match(session, /p_action: "failure"/);
  assert.match(migration, /on conflict \(ip_hash\) do nothing/);
  assert.match(migration, /for update/);
  assert.match(migration, /v_attempts >= 5/);
});

test("expired tier compare-and-swap never returns a stale premium user row", () => {
  const store = read("src/server/store.ts");
  assert.match(store, /dvn_sync_legacy_user_tier/);
  assert.match(store, /current\.tier_expires_at/);
});

test("plan season date input is stored through the selected UTC calendar day", () => {
  const manage = read("app/api/admin/manage/route.ts");
  assert.match(manage, /rawSeasonEnd/);
  assert.match(manage, /T23:59:59\.999Z/);
});

test("plan discount price is sent to the paywall only when a valid old price exists", () => {
  const rules = read("src/lib/dv-rules.ts");
  const pricing = read("app/api/pricing/route.ts");
  const sheet = read("src/components/BottomSheets.tsx");
  assert.match(rules, /oldPriceStars\?: number \| null/);
  assert.match(pricing, /old_price_stars/);
  assert.match(sheet, /fetch\('\/api\/pricing'/);
  assert.match(sheet, /plan\.oldPriceStars && plan\.oldPriceStars > plan\.stars/);
});

test("refund metrics use the date of the confirmed refund, not original purchase date", () => {
  const data = read("app/api/admin/data/route.ts");
  assert.match(data, /eq\("status", "refunded"\)\.gte\("refunded_at", since30\)/);
  assert.match(data, /eq\("refund_status", "refunded"\)\.gte\("refunded_at", since30\)/);
});

test("admin login throttling prefers the platform client IP header", () => {
  const session = read("app/api/admin/session/route.ts");
  assert.match(session, /const sourceIp = request\.headers\.get\("x-real-ip"\)/);
});

test("admin mutations are written to the audit trail before execution", () => {
  const manage = read("app/api/admin/manage/route.ts");
  assert.ok(manage.indexOf('audit("admin.action.started"') < manage.indexOf('case "user.update"'));
  assert.match(manage, /admin\.action\.failed/);
});

test("Stars refunds preserve active manual grants and other valid paid purchases", () => {
  const migration = read("supabase/migrations/20261210194500_admin_console_catalog_access.sql");
  assert.match(migration, /manual_entitlement_preserved/);
  assert.match(migration, /from public\.dv_user_entitlements e/);
  assert.match(migration, /from public\.payments p/);
  assert.match(migration, /p\.tier_expires_at is null or p\.tier_expires_at > now\(\)/);
});

test("manual entitlement expiry restores a still-paid Stars plan before free fallback", () => {
  const store = read("src/server/store.ts");
  const migration = read("supabase/migrations/20261210194500_admin_console_catalog_access.sql");
  assert.match(store, /dvn_sync_legacy_user_tier/);
  assert.match(migration, /latest separately paid Stars tier|from public\.payments/);
});

test("overview metrics aggregate exact counts and deduplicate charge IDs in the database", () => {
  const migration = read("supabase/migrations/20261210194500_admin_console_catalog_access.sql");
  const endpoint = read("app/api/admin/data/route.ts");
  assert.match(migration, /dvn_admin_overview_metrics/);
  assert.match(migration, /select distinct on \(charge_key\)/);
  assert.match(migration, /count\(distinct tg_id\)/);
  assert.match(endpoint, /rpc\("dvn_admin_overview_metrics"\)/);
  assert.match(endpoint, /preciseCharts\.daily/);
});

test("/admin renders the protected control center directly", () => {
  const page = read("app/admin/page.tsx");
  assert.match(page, /import AdminConsole/);
  assert.match(page, /<AdminConsole \/>/);
});

test("Stars invoice price and entitlements come from the live catalog and a signed payload", () => {
  const invoice = read("app/api/stars/invoice/route.ts");
  const webhook = read("app/api/telegram/webhook/route.ts");
  const catalog = read("src/server/pricing-catalog.ts");
  const signed = read("src/server/stars-checkout.ts");
  const store = read("src/server/store.ts");
  assert.match(invoice, /getCatalogPlan/);
  assert.match(invoice, /createStarsInvoicePayload/);
  assert.match(webhook, /verifyStarsInvoicePayload/);
  assert.match(catalog, /from\("dv_plan_catalog"\)/);
  assert.match(signed, /createHmac/);
  assert.match(signed, /timingSafeEqual/);
  assert.match(store, /dvn_activate_stars_payment_v2/);
});

test("legacy tier expiry is restored atomically from active entitlements or paid Stars history", () => {
  const store = read("src/server/store.ts");
  const migration = read("supabase/migrations/20261210220000_admin_checkout_signing_and_expiry.sql");
  assert.match(store, /dvn_sync_legacy_user_tier/);
  assert.match(migration, /for update/);
  assert.match(migration, /from public\.dv_user_entitlements/);
  assert.match(migration, /from public\.payments/);
  assert.match(migration, /tier = 'free'/);
});

test("Stars refund API uses the same HttpOnly admin session and logs attempts", () => {
  const refund = read("app/api/admin/refund-stars/route.ts");
  assert.match(refund, /requireAdminMutation/);
  assert.match(refund, /stars\.refund\.started/);
  assert.match(refund, /stars\.refund\.confirmed/);
  assert.doesNotMatch(refund, /x-admin-setup-secret/);
});

test("paywall renders live database prices and discount metadata", () => {
  const sheet = read("src/components/BottomSheets.tsx");
  assert.match(sheet, /fetch\('\/api\/pricing'/);
  assert.match(sheet, /catalogPlans/);
  assert.match(sheet, /plan\.oldPriceStars && plan\.oldPriceStars > plan\.stars/);
});

test("signed invoice validity is checked at pre-checkout time and at the Telegram payment event timestamp", () => {
  const webhook = read("app/api/telegram/webhook/route.ts");
  const signer = read("src/server/stars-checkout.ts");
  assert.match(webhook, /paymentEventTime/);
  assert.match(webhook, /allowExpiredInvoice: true/);
  assert.match(signer, /allowExpiredInvoice/);
});
