import { NextResponse } from 'next/server';
import { requireAdminRequest, noStore } from '../../../../lib/admin-api-auth';
import { runDvSourceMonitor } from '../../../../lib/dv-source-monitor.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(request) {
  const auth = await requireAdminRequest(request);
  if (auth.error) return auth.error;

  const [sourcesResult, runsResult, eventsResult] = await Promise.all([
    auth.admin.from('dv_source_monitor_sources')
      .select('source_key,name,url,description,is_active,last_checked_at,last_http_status,last_error,last_changed_at')
      .order('source_key', { ascending: true }),
    auth.admin.from('dv_source_monitor_runs')
      .select('id,triggered_by,status,started_at,finished_at,checked_count,changed_count,error_count,blocked_count')
      .order('started_at', { ascending: false })
      .limit(8),
    auth.admin.from('dv_source_monitor_events')
      .select('id,source_key,title,summary,detected_at,news_article_id')
      .order('detected_at', { ascending: false })
      .limit(8),
  ]);

  const error = sourcesResult.error || runsResult.error || eventsResult.error;
  if (error) {
    console.error('DV source monitor dashboard query failed:', error.message);
    return NextResponse.json(
      { ok: false, error: 'Не удалось загрузить мониторинг. Выполните миграцию DV_SOURCE_MONITOR.sql в Supabase.' },
      { status: 503, headers: noStore },
    );
  }

  return NextResponse.json({
    ok: true,
    monitor: {
      sources: sourcesResult.data || [],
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
