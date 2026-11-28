import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  normalizeOfficialHtml,
  normalizeOfficialResponse,
  isAllowedOfficialSource,
  hashOfficialText,
  runDvSourceMonitor,
} from '../lib/dv-source-monitor.mjs';
import { DV_OFFICIAL_SOURCES, buildDvOfficialSourceCatalog } from '../lib/dv-official-source-catalog.mjs';

const html = '<html><head><style>.x{color:red}</style><script>dynamicValue()</script></head><body><header>Global nav</header><main><h1>Diversity Visa</h1><p>Registration period and official instructions.</p><p>Updated content&nbsp;2026</p></main><footer>Footer</footer></html>';
const first = normalizeOfficialHtml(html);
assert.match(first, /Diversity Visa/);
assert.match(first, /Registration period/);
assert.doesNotMatch(first, /dynamicValue|Global nav|Footer|color:red/);
assert.equal(first, normalizeOfficialHtml(html), 'normalized page text must be deterministic');
assert.notEqual(hashOfficialText(first), hashOfficialText(first + ' revised'), 'content changes must produce a different digest');

assert.equal(isAllowedOfficialSource('https://travel.state.gov/content/example.html'), true);
assert.equal(isAllowedOfficialSource('https://travel.state.gov/en/newsroom.html'), true);
assert.equal(isAllowedOfficialSource('https://dvprogram.state.gov/'), true);
assert.equal(isAllowedOfficialSource('https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm%5D=DV'), true);
assert.equal(isAllowedOfficialSource('https://www.federalregister.gov/documents/2026/01/01/2026-00001/test'), false);
assert.equal(isAllowedOfficialSource('https://evil.www.federalregister.gov/api/v1/documents.json'), false);
assert.equal(isAllowedOfficialSource('https://travel.state.gov.evil.example/page'), false);
assert.equal(isAllowedOfficialSource('http://travel.state.gov/page'), false);
assert.equal(isAllowedOfficialSource('https://example.gov/page'), false);

const federalJson = JSON.stringify({
  count: 1,
  results: [{
    document_number: '2026-00001',
    publication_date: '2026-01-05',
    type: 'Notice',
    title: 'Diversity Visa Program notice',
    abstract: 'The Department of State publishes a notice for the Diversity Visa Program.',
    html_url: 'https://www.federalregister.gov/documents/2026/01/05/2026-00001/example',
    pdf_url: 'https://www.govinfo.gov/content/pkg/FR-2026-01-05/pdf/2026-00001.pdf',
  }],
});
const federalText = normalizeOfficialResponse(
  federalJson,
  'application/json; charset=utf-8',
  'https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm%5D=Diversity%20Visa'
);
assert.match(federalText, /2026-00001/);
assert.match(federalText, /Publication date \(Federal Register\): 2026-01-05/);
assert.match(federalText, /Official PDF: https:\/\/www.govinfo.gov/);
assert.match(federalText, /Department of State/);
assert.equal(
  normalizeOfficialResponse(
    JSON.stringify({ count: 0, results: [] }),
    'application/json',
    'https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm\]=Diversity%20Visa'
  ).includes('No matching documents'),
  false,
  'malformed API URLs must not be used by tests'
);

const emptyFederalText = normalizeOfficialResponse(
  JSON.stringify({ count: 0, results: [] }),
  'application/json',
  'https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm%5D=Diversity%20Visa'
);
assert.match(emptyFederalText, /No matching documents/);

assert.equal(DV_OFFICIAL_SOURCES.length, 7, 'catalog must include all seven verified official sources');
assert.equal(DV_OFFICIAL_SOURCES.filter(source => source.monitoring === 'automated').length, 1);
assert.equal(DV_OFFICIAL_SOURCES.filter(source => source.monitoring === 'manual').length, 6);
const issuanceGuidance = DV_OFFICIAL_SOURCES.find(source => source.sourceKey === 'dv-issuance-guidance');
assert.equal(issuanceGuidance?.officialPublishedAt, '2026-08-31');
assert.equal(issuanceGuidance?.priority, 'critical');
assert.equal(buildDvOfficialSourceCatalog([{ source_key: 'federal-register-dv', is_active: true }])[0].monitoringStatus, 'active');
assert.equal(buildDvOfficialSourceCatalog([])[0].monitoringStatus, 'not_configured');
assert.equal(buildDvOfficialSourceCatalog([]).find(source => source.sourceKey === 'visa-bulletin')?.monitoringStatus, 'manual');

const monitorSource = fs.readFileSync('lib/dv-source-monitor.mjs', 'utf8');
const sql = fs.readFileSync('supabase/DV_SOURCE_MONITOR.sql', 'utf8');
const alternateSql = fs.readFileSync('supabase/DV_SOURCE_MONITOR_ALTERNATE_SOURCES.sql', 'utf8');
const disableBlockedSql = fs.readFileSync('supabase/DV_SOURCE_MONITOR_DISABLE_403.sql', 'utf8');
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
assert.match(adminApi, /buildDvOfficialSourceCatalog/);
assert.match(adminApi, /sourceCatalog/);
assert.match(adminPanel, /Проверить сейчас/);
assert.match(adminPanel, /Ручная проверка/);
assert.match(adminPanel, /автоматическая публикация отключена/);
assert.match(adminPanel, /Дата публикации на официальной странице/);
assert.match(monitorSource, /\.eq\('is_active', true\)/, 'only active sources may be checked');
assert.match(monitorSource, /Publication date \(Federal Register\)/, 'publication date must be explicit in saved snapshots');
assert.match(alternateSql, /federal-register-dv/);
assert.ok(alternateSql.includes('www.federalregister.gov/api/v1/documents.json'));
assert.match(adminApi, /error_count,summary/);
assert.match(monitorSource, /summary = \{ sources: results, blocked_count: blockedCount \}/);
assert.doesNotMatch(monitorSource, /blocked_count:\s*blockedCount,\s*summary,/);
assert.match(adminPanel, /Автоисточников/);
assert.doesNotMatch(adminPanel, /HTTP 403|Недоступны \(403\)/, 'manual references must not be misrepresented as active blocked checks');
assert.match(adminApi, /\.eq\('is_active', true\)/, 'the admin monitor query must include active auto sources only');
assert.match(adminApi, /\.in\('source_key', activeSourceKeys\)/, 'old events from disabled sources must be hidden');
for (const sourceKey of ['dv-program', 'dv-instructions', 'visa-bulletin', 'edv-status-check', 'travel-visa-newsroom', 'dv-issuance-guidance']) {
  assert.match(disableBlockedSql, new RegExp("'" + sourceKey + "'"), sourceKey + ' is intentionally excluded from server-side polling');
}
assert.match(disableBlockedSql, /set is_active = false/);
assert.match(disableBlockedSql, /historical events/i, 'migration must preserve historical event records');
assert.match(adminPage, /<DvSourceMonitorPanel/);
assert.ok(config.crons.some(item => item.path === '/api/cron/dv-source-monitor' && item.schedule === '0 10 * * *'));

const sourceUpdates = [];
const runUpdates = [];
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
            return Promise.resolve({
              data: table === 'dv_source_monitor_sources'
                ? [{ source_key: 'test-source', name: 'Test source', url: 'https://travel.state.gov/test', etag: null, last_modified: null }]
                : [],
              error: null,
            }).then(resolve, reject);
          },
        };
        return query;
      },
      update(values) {
        if (table === 'dv_source_monitor_sources') sourceUpdates.push(values);
        if (table === 'dv_source_monitor_runs') runUpdates.push(values);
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
assert.equal(blockedRun.status, 'failed', 'a run with no accessible sources must be marked as failed');
assert.equal(blockedRun.error_count, 0, 'HTTP 403 must not be counted as an unexpected technical error');
assert.equal(blockedRun.blocked_count, 1, 'HTTP 403 must increment the blocked-source count');
assert.equal(blockedRun.changed_count, 0);
assert.equal(rpcCalls, 0, 'a 403 response must never be sent to change detection');
assert.equal(sourceUpdates[0]?.last_http_status, 403, 'preserve the HTTP status for the admin dashboard');
assert.match(sourceUpdates[0]?.last_error || '', /HTTP 403/);
assert.equal(runUpdates.some(values => values.summary?.blocked_count === 1), true, 'persist the blocked-source count in the existing summary JSON');

console.log('PASS: official-source allowlist and normalized text hashing');
console.log('PASS: Federal Register snapshots retain document number, official publication date and source URL');
console.log('PASS: seven-source catalogue distinguishes server polling from manual primary-source checks');
console.log('PASS: current DV issuance guidance remains a critical manually verified source, not an auto-published fact');
console.log('PASS: HTTP 403 is recorded as an access block, never as a detected content change');
console.log('PASS: scheduled endpoint requires CRON_SECRET');
console.log('PASS: detected changes become unpublished news drafts');
console.log('PASS: admin API and manual run controls are protected');
console.log('PASS: daily Vercel schedule is configured');
console.log('All DV source monitor smoke tests passed.');
