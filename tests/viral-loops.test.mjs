import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read("../supabase/migrations/20261208020000_viral_loops_rich_messages.sql");
const webhook = read("../app/api/telegram/webhook/route.ts");
const setupBot = read("../app/api/admin/setup-bot/route.ts");
const inviteApi = read("../app/api/viral/prepare-invite/route.ts");
const storyApi = read("../app/api/viral/story-card/route.ts");
const rewardApi = read("../app/api/viral/story-reward/route.ts");
const inviteQuiz = read("../app/api/referral/quiz/complete/route.ts");
const familyTab = read("../src/components/FamilyTab.tsx");
const imageProcessor = read("../src/lib/image-processor.ts");
const authRoute = read("../app/api/auth/route.ts");
const restoreScript = read("../scripts/restore-source.mjs");

test("spouse loop creates an idempotent spouse slot and uses fam_ deep link", () => {
  assert.match(migration, /dvn_ensure_spouse_slot/);
  assert.match(migration, /dvn_accept_spouse_invite/);
  assert.match(inviteApi, /fam_\$\{verified\.user\.id\}/);
  assert.match(inviteApi, /ensureSpouseSlot\(verified\.user\.id\)/);
  assert.match(inviteApi, /savePreparedInlineMessage/);
  assert.match(familyTab, /shareMessage\(json\.preparedId/);
});

test("referral credits are granted only after server-timed quiz completion", () => {
  assert.match(migration, /now\(\) < v_started_at \+ interval '15 seconds'/);
  assert.match(migration, /referral_quiz_completed_at is null/);
  assert.match(migration, /for update/);
  assert.match(migration, /referral_count = referral_count \+ 1/);
  assert.match(inviteQuiz, /dvn_complete_referral_quiz/);
  assert.match(familyTab, /WAIT_15_SECONDS/);
  assert.match(familyTab, /referral\/quiz\/complete/);
});

test("Story loop uses native shareToStory with bot link and one-time +3 reward", () => {
  assert.match(familyTab, /shareToStory/);
  assert.match(familyTab, /widget_link/);
  assert.match(familyTab, /DVNavigatorAppBot/);
  assert.match(imageProcessor, /@\$\{botUsername\}/);
  assert.match(storyApi, /dvn_mark_story_share_prepared/);
  assert.match(migration, /ai_credits_left = ai_credits_left \+ 3/);
  assert.match(migration, /story_share_rewarded_at is null/);
  assert.match(rewardApi, /dvn_claim_story_share_reward/);
});

test("Guest Mode is configured, verified, and handled using guest_message", () => {
  assert.match(setupBot, /setMySettings/);
  assert.match(setupBot, /supports_guest_queries: true/);
  assert.match(setupBot, /getMe/);
  assert.match(setupBot, /supports_guest_queries\?/);
  assert.match(setupBot, /guest_message/);
  assert.match(webhook, /update\.guest_message/);
  assert.match(webhook, /answerGuestQuery/);
  assert.match(webhook, /startapp=guest/);
});

test("chat checklist uses Rich Messages and edits the original message in place", () => {
  assert.match(webhook, /sendRichMessage/);
  assert.match(webhook, /editMessageText/);
  assert.match(webhook, /rich_message: \{ html:/);
  assert.match(webhook, /tg-button-row/);
  assert.match(webhook, /callback_query/);
  assert.match(webhook, /toggleTelegramChecklistStep/);
  assert.doesNotMatch(webhook, /sendWidget/);
  assert.doesNotMatch(webhook, /answerWidgetQuery/);
});

test("untrusted request header cannot override the signed Telegram start parameter", () => {
  assert.match(authRoute, /startParam: verified\.startParam/);
  assert.doesNotMatch(authRoute, /x-dv-start-param/);
});

test("build restore applies the additive viral patch after the PR156 baseline", () => {
  assert.ok(restoreScript.includes("viral-override-"));
  assert.ok(restoreScript.includes('Buffer.from(encoded, "base64")'));
  assert.ok(restoreScript.includes('execFileSync("git", ["apply", "--whitespace=nowarn", "-"]'));
});
