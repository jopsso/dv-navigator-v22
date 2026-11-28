import { NextResponse } from 'next/server';
import { requireAdminRequest, noStore } from '../../../../lib/admin-api-auth';
import { runDvSourceMonitor } from '../../../../lib/dv-source-monitor.mjs';
import { buildDvOfficialSourceCatalog } from '../../../../lib/dv-official-source-catalog.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(request) {
  const auth = await requireAdminRequest(request);
  if (auth.error) return auth.error;

  const sourcesResult = await auth.admin.from('dv_source_monitor_sources')
    .select('source_key,name,url,description,is_active,last_checked_at,last_http_status,last_error,last_changed_at')
    .eq('is_active', true)
    .order('source_key', { ascending: true });

  const activeSourceKeys = (sourcesResult.data || []).map(source => source.source_key);
  const [runsResult, eventsResult] = await Promise.all([
    auth.admin.from('dv_source_monitor_runs')
      .select('id,triggered_by,status,started_at,finished_at,checked_count,changed_count,error_count,summary')
      .order('started_at', { ascending: false })
      .limit(8),
    activeSourceKeys.length
      ? auth.admin.from('dv_source_monitor_events')
        .select('id,source_key,title,summary,detected_at,news_article_id')
        .in('source_key', activeSourceKeys)
        .order('detected_at', { ascending: false })
        .limit(8)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const error = sourcesResult.error || runsResult.error || eventsResult.error;
  if (error) {
    console.error('DV source monitor dashboard query failed:', error.message);
    return NextResponse.json(
      { ok: false, error: 'Не удалось загрузить мониторинг. Выполните миграцию DV_SOURCE_MONITOR.sql в Supabase.' },
      { status: 503, headers: noStore },
    );
  }

  const sources = sourcesResult.data || [];
  const sourceCatalog = buildDvOfficialSourceCatalog(sources);
  return NextResponse.json({
    ok: true,
    monitor: {
      sources,
      sourceCatalog,
      runs: runsResult.data || [],
      events: eventsResult.data || [],
    },
  }, { headers: noStore });
}

export async function POST(request) {
  const auth = await requireAdminRequest(request);
  if (auth.error) return auth.error;

  try {
    const result = await runDvSourceMonitor(auth.admin, { trigger: 'manual' });
    return NextResponse.json({ ok: true, result }, { headers: noStore });
  } catch (error) {
    console.error('Manual DV source monitor failed:', error?.message || error);
    return NextResponse.json(
      { ok: false, error: 'Не удалось завершить проверку. Проверьте статус источников и журнал запуска.' },
      { status: 500, headers: noStore },
    );
  }
}
