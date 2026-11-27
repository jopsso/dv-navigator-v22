import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  normalizeOfficialHtml,
  isAllowedOfficialSource,
  hashOfficialText,
  runDvSourceMonitor,
} from '../lib/dv-source-monitor.mjs';

const html = '<html><head><style>.x{color:red}</style><script>dynamicValue()</script></head><body><header>Global nav</header><main><h1>Diversity Visa</h1><p>Registration period and official instructions.</p><p>Updated content&nbsp;2026</p></main><footer>Footer</footer></body></html>';
const first = normalizeOfficialHtml(html);
assert.match(first, /Diversity Visa/);
assert.match(first, /Registration period/);
assert.doesNotMatch(first, /dynamicValue|Global nav|Footer|color:red/);
assert.equal(first, normalizeOfficialHtml(html), 'normalized page text must be deterministic');
assert.notEqual(hashOfficialText(first), hashOfficialText(first + ' revised'), 'content changes must produce a different digest');

assert.equal(isAllowedOfficialSource('https://travel.state.gov/content/example.html'), true);
assert.equal(isAllowedOfficialSource('https://dvprogram.state.gov/'), true);
assert.equal(isAllowedOfficialSource('https://travel.state.gov.evil.example/page'), false);
assert.equal(isAllowedOfficialSource('http://travel.state.gov/page'), false);
assert.equal(isAllowedOfficialSource('https://example.gov/page'), false);

const sql = fs.readFileSync('supabase/DV_SOURCE_MONITOR.sql', 'utf8');
const cron = fs.readFileSync('app/api/cron/dv-source-monitor/route.js', 'utf8');
const adminApi = fs.readFileSync('app/api/admin/dv-source-monitor/route.js', 'utf8');
const adminPanel = fs.readFileSync('app/admin/DvSourceMonitorPanel.js', 'utf8');
const adminPage = fs.readFileSync('app/admin/page.js', 'utf8');
const config = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));

assert.match(sql, /unique \(source_key, content_hash\)/, 'same source revision must not create duplicate alerts');
assert.match(sql, /'draft'/, 'automatically detected changes must remain drafts');
assert.match(sql, /grant execute on function public\.record_dv_source_monitor_check[\s\S]*to service_role/i);
assert.match(cron, /process\.env\.CRON_SECRET/);
assert.match(cron, /safeEqual/);
assert.match(adminApi, /requireAdminRequest/);
assert.match(adminPanel, /Проверить сейчас/);
assert.match(adminPanel, /автоматической публикации нет/);
assert.match(adminPage, /<DvSourceMonitorPanel/);
assert.ok(config.crons.some(item => item.path === '/api/cron/dv-source-monitor' && item.schedule === '0 10 * * *'));

const sourceUpdates = [];
let rpcCalls = 0;
const fakeAdmin = {
  from(table) {
    return {
      insert() {
        return {
          select() {
            return { single: async () => ({ data: { id: 'run-403-test' }, error: null }) };
          },
        };
      },
      select() {
        const query = {
          eq() { return this; },
          order() { return this; },
          then(resolve, reject) {
            return Promise.resolve(table === 'dv_source_monitor_sources'
              ? [{ source_key: 'test-source', name: 'Test source', url: 'https://travel.state.gov/test', etag: null, last_modified: null }]
              : []).then(resolve, reject);
          },
        };
        return query;
      },
      update(values) {
        if (table === 'dv_source_monitor_sources') sourceUpdates.push(values);
        return { eq: async () => ({ error: null }) };
      },
    };
  },
  async rpc() {
    rpcCalls += 1;
    return { data: { changed: true }, error: null };
  },
};

const blockedRun = await runDvSourceMonitor(fakeAdmin, {
  fetchImpl: async () => new Response('Forbidden', { status: 403, headers: { 'content-type': 'text/html' } }),
});
assert.equal(blockedRun.status, 'failed', 'a blocked source must not be marked as a successful check');
assert.equal(blockedRun.error_count, 1);
assert.equal(blockedRun.changed_count, 0);
assert.equal(rpcCalls, 0, 'a 403 response must never be sent to change detection');
assert.equal(sourceUpdates[0]?.last_http_status, 403, 'preserve the HTTP status for the admin dashboard');
assert.match(sourceUpdates[0]?.last_error || '', /HTTP 403/);

console.log('PASS: official-source allowlist and normalized text hashing');
console.log('PASS: HTTP 403 is recorded as an access block, never as a detected content change');
console.log('PASS: scheduled endpoint requires CRON_SECRET');
console.log('PASS: detected changes become unpublished news drafts');
console.log('PASS: admin API and manual run controls are protected');
console.log('PASS: daily Vercel schedule is configured');
console.log('All DV source monitor smoke tests passed.');
