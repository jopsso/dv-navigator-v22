import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('client-only formatting runs after hydration, never from a body inline script', () => {
  const layout = read('../app/layout.tsx');
  const renderer = read('../src/components/InlineMarkdownRenderer.tsx');
  const patch = read('../scripts/patch-inline-markdown.mjs');
  assert.match(layout, /<InlineMarkdownRenderer\s*\/>/);
  assert.doesNotMatch(layout, /dangerouslySetInnerHTML|dvn-inline-markdown-renderer/);
  assert.match(renderer, /useEffect\(/);
  assert.match(renderer, /new MutationObserver/);
  assert.match(patch, /post-hydration InlineMarkdownRenderer/);
  const restore = read('../scripts/restore-source.mjs');
  assert.match(restore, /prelaunch-fixes-\\d\{2,3\}\\.b64/);
  assert.match(restore, /legacy security-followup payload duplicates/);
  assert.match(restore, /tests\/p0-audit-fixes\.test\.mjs/);
  assert.doesNotMatch(patch, /writeFileSync/);
});

test('Telegram and theme state are deterministic for the first server/client render', () => {
  const hook = read('../src/hooks/useTelegram.ts');
  assert.match(hook, /useState<ThemeMode>\('dark'\)/);
  assert.match(hook, /useState<TelegramWebApp \| undefined>\(undefined\)/);
  assert.match(hook, /setWaObj\(wa\)/);
  assert.match(hook, /setTheme\(resolveInitialTheme\(\)\)/);
  assert.doesNotMatch(hook, /const waObj = typeof window !== 'undefined'/);
});

test('/admin serves the protected Admin Control Center', () => {
  const route = read('../app/admin/page.tsx');
  assert.match(route, /import AdminConsole/);
  assert.match(route, /return <AdminConsole \/>/);
  assert.ok(existsSync(new URL('../app/admin/setup/page.tsx', import.meta.url)));
  assert.ok(existsSync(new URL('../app/admin/reset-password/page.tsx', import.meta.url)));
});

test('fresh clones run source restoration before tests and CI gates test, typecheck, and build', () => {
  const pkg = JSON.parse(read('../package.json'));
  assert.match(pkg.scripts.pretest, /restore-source\.mjs/);
  assert.match(pkg.scripts.pretest, /patch-inline-markdown\.mjs/);
  assert.match(pkg.scripts.pretypecheck, /restore-source\.mjs/);
  assert.equal(pkg.devDependencies.postcss, '8.5.34');
  const workflow = read('../.github/workflows/ci.yml');
  assert.match(workflow, /npm install/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /npm run typecheck/);
  assert.match(workflow, /npm run build/);
  assert.doesNotMatch(workflow, /vercel deploy|VERCEL_TOKEN/);
  assert.match(workflow, /actions\/checkout@[0-9a-f]{40}/);
  assert.match(workflow, /actions\/setup-node@[0-9a-f]{40}/);
});

test('legacy cron job is removed from the repeatable schedule script', () => {
  const schedule = read('../supabase/operations/schedule-dv-alert-worker.sql');
  assert.match(schedule, /dv-2027-registration-alert/);
  assert.match(schedule, /dvn-alert-worker-every-minute/);
  const worker = read('../app/api/cron/dv-alerts/route.ts');
  assert.match(worker, /DV_ALERT_CRON_SECRET/);
  assert.match(worker, /timingSafeEqual/);
});

test('foreign-key indexes are versioned in the source migration', () => {
  const migration = read('../supabase/migrations/20261210153755_prelaunch_foreign_key_indexes.sql');
  assert.match(migration, /dv_cycle_alert_deliveries_user_id_idx/);
  assert.match(migration, /dv_user_entitlements_plan_id_idx/);
  assert.match(migration, /users_referred_by_idx/);
});
