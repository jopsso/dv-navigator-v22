import { NextResponse } from 'next/server';
import { createSupabaseAdmin, readBearerToken } from '../../../../lib/telegram-stars-server';
import { deriveDvAccess } from '../../../../lib/access-control.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store, max-age=0' };

// Premium copy is returned only after a server-side entitlement check.
const guides = [
  {
    id: 'documents', number: '01', category: 'ДОКУМЕНТЫ',
    title: 'Система подготовки документов',
    summary: 'Разделите документы на личные, семейные, образовательные и относящиеся к истории проживания. Для каждого документа фиксируйте оригинал, перевод и источник выдачи.',
    steps: [
      'Сверьте написание имён и дат во всех документах.',
      'Отдельно отметьте документы, требующие официального перевода.',
      'Сверяйте требования по reciprocity schedule и инструкциям консульства.',
      'Не отправляйте оригиналы или копии через сторонние формы приложения.',
    ],
    sourceUrl: 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/reciprocity-by-country.html',
    sourceLabel: 'Официальная таблица документов по странам',
  },
  {
    id: 'ds260', number: '02', category: 'DS-260',
    title: 'Подготовка сведений к DS-260',
    summary: 'До открытия формы соберите непротиворечивую хронологию адресов, учёбы, работы, семейных событий и поездок.',
    steps: [
      'Подготовьте варианты написания имён, включая предыдущие фамилии.',
      'Составьте адресную и рабочую хронологию без необъяснённых разрывов.',
      'Сверьте даты с паспортами и официальными документами.',
      'Сохраняйте подтверждение отправки DS-260 отдельно и безопасно.',
    ],
    sourceUrl: 'https://ceac.state.gov/IV/Login.aspx',
    sourceLabel: 'Официальная система CEAC',
  },
  {
    id: 'interview', number: '03', category: 'ИНТЕРВЬЮ',
    title: 'Организация папки интервью',
    summary: 'Подготовьте понятную последовательность оригиналов и переводов, соответствующую инструкциям назначенного консульства.',
    steps: [
      'Сверьте appointment letter и персональные инструкции консульства.',
      'Проверьте требования к копиям, переводам и фотографиям.',
      'Уточните порядок оплаты визового сбора и форму его подтверждения.',
      'Не покупайте билеты и не принимайте необратимые решения до выдачи визы.',
    ],
    sourceUrl: 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/visa-interview.html',
    sourceLabel: 'Официальная подготовка к интервью',
  },
  {
    id: 'medical', number: '04', category: 'МЕДОСМОТР',
    title: 'Подготовка к медосмотру',
    summary: 'Осмотр проводится врачом, назначенным консульством. Не используйте приложение для медицинских решений.',
    steps: [
      'Записывайтесь только к врачу из списка консульства.',
      'Уточните, какие прививочные документы и медицинские записи взять.',
      'Следуйте инструкциям клиники по срокам и способу передачи результатов.',
      'Не вскрывайте запечатанный конверт, если клиника выдала именно его.',
    ],
    sourceUrl: 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/panel-physicians.html',
    sourceLabel: 'Список panel physicians',
  },
];

export async function GET(request) {
  const token = readBearerToken(request);
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Требуется авторизация.' }, { status: 401, headers: noStore });
  }

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch (error) {
    console.error('Premium library configuration error:', error?.message || error);
    return NextResponse.json({ ok: false, error: 'Сервер доступа Premium не настроен.' }, { status: 503, headers: noStore });
  }

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const userId = authData?.user?.id;
  if (authError || !userId) {
    return NextResponse.json({ ok: false, error: 'Сессия недействительна. Откройте Mini App заново.' }, { status: 401, headers: noStore });
  }

  const [adminResult, entitlementResult] = await Promise.all([
    admin.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle(),
    admin.from('dv_user_entitlements').select('tier,starts_at,expires_at').eq('user_id', userId).gt('expires_at', new Date().toISOString()),
  ]);

  if (adminResult.error || entitlementResult.error) {
    console.error('Premium library access lookup failed:', adminResult.error?.message || entitlementResult.error?.message);
    return NextResponse.json({ ok: false, error: 'Не удалось проверить тариф. Попробуйте обновить страницу.' }, { status: 503, headers: noStore });
  }

  const access = deriveDvAccess(entitlementResult.data || [], Boolean(adminResult.data), Date.now());
  if (!access.premium) {
    return NextResponse.json({ ok: false, error: 'Материалы доступны с активным Premium или Winner Plus.' }, { status: 403, headers: noStore });
  }

  return NextResponse.json({ ok: true, guides }, { headers: noStore });
}
