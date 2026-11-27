import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../../lib/telegram-stars-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(request) {
  const token = readBearerToken(request);
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Требуется авторизация администратора.' }, { status: 401, headers: noStore });
  }

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch (error) {
    console.error('Admin analytics configuration error:', error?.message || error);
    return NextResponse.json({ ok: false, error: 'Сервер аналитики не настроен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return NextResponse.json({ ok: false, error: 'Сессия недействительна. Откройте приложение через Telegram заново.' }, { status: 401, headers: noStore });
  }

  const { data: adminRow, error: adminError } = await admin
    .from('admin_users')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (adminError || !adminRow) {
    return NextResponse.json({ ok: false, error: 'Доступ к аналитике есть только у администратора.' }, { status: 403, headers: noStore });
  }

  const { data, error } = await admin.rpc('get_dv_admin_analytics');
  if (error || !data) {
    console.error('Admin analytics query failed:', error?.message || 'empty response');
    return NextResponse.json({ ok: false, error: 'Не удалось получить аналитику. Проверьте, что миграция ADMIN_ANALYTICS.sql выполнена в Supabase.' }, { status: 503, headers: noStore });
  }

  return NextResponse.json({ ok: true, analytics: data }, { headers: noStore });
}
