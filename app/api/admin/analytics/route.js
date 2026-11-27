import { NextResponse } from 'next/server';
import { requireAdminRequest, noStore } from '../../../../lib/admin-api-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAdminRequest(request);
  if (auth.error) return auth.error;

  const { data, error } = await auth.admin.rpc('get_dv_admin_analytics');
  if (error || !data) {
    console.error('Admin analytics query failed:', error?.message || 'empty response');
    return NextResponse.json({ ok: false, error: 'Не удалось получить аналитику. Проверьте миграцию ADMIN_ANALYTICS.sql в Supabase.' }, { status: 503, headers: noStore });
  }

  return NextResponse.json({ ok: true, analytics: data }, { headers: noStore });
}
