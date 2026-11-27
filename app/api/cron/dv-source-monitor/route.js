import { NextResponse } from 'next/server';
import { createSupabaseAdmin, safeEqual } from '../../../../lib/telegram-stars-server';
import { runDvSourceMonitor } from '../../../../lib/dv-source-monitor.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(request) {
  const expectedSecret = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization') || '';
  const suppliedSecret = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || '';

  if (!expectedSecret || !safeEqual(suppliedSecret, expectedSecret)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }

  try {
    const admin = createSupabaseAdmin();
    const result = await runDvSourceMonitor(admin, { trigger: 'scheduled' });
    return NextResponse.json({ ok: true, result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Scheduled DV source monitor failed:', error?.message || error);
    return NextResponse.json(
      { ok: false, error: 'Мониторинг не завершён. Проверьте настройки базы данных и журнал запуска.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
