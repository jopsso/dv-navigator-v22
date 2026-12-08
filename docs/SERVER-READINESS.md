# DV Navigator — серверная готовность

## Что защищено кодом

- Все пользовательские API используют проверку Telegram initData HMAC-SHA256 и не принимают user_id из клиентского тела как личность пользователя.
- Telegram Stars: валюта XTR, пустой provider_token, проверка суммы/плана/плательщика, отдельный быстрый answerPreCheckoutQuery; тариф активируется только после successful_payment.
- payments.telegram_payment_charge_id уникален; повторная обработка одного update не активирует тариф повторно.
- Возврат Stars доступен только server-to-server с ADMIN_SETUP_SECRET. Неопределённый ответ Telegram оставляет платёж в processing для ручной сверки — повторная отправка refund не выполняется автоматически.
- DS-5501/паспортные черновики остаются в Telegram SecureStorage/DeviceStorage, затем только в локальном browser storage; скан паспорта не отправляется на сервер.
- Подготовка фото выполняется в браузерном Canvas. Фото Vision-аудита передаётся только в памяти запроса к Gemini; в Supabase Storage не загружается.
- Очередь DV имеет priority 0 для активных платных тарифов и 1 для бесплатных, защищена DB lease и повторными попытками. Worker начинает не более 25 Telegram sendMessage-запросов в секунду.

## Обязательная активация планировщика

Миграция создаёт функции/таблицы, но не включает расписание сама по себе.

1. Добавить CRON_SECRET в Vercel Production Environment Variables. Использовать случайную строку не менее 32 байт.
2. Задеплоить проект с /api/cron/dv-alerts.
3. Открыть supabase/operations/schedule-dv-alert-worker.sql, заменить placeholder в vault.create_secret тем же значением и выполнить SQL в Supabase SQL Editor.
4. Проверить задание:
   select jobid, jobname, schedule, active from cron.job where jobname = 'dvn-alert-worker-every-minute';
5. После тестовой кампании проверить статусы:
   select priority, status, count(*) from public.dv_cycle_alert_deliveries group by priority, status order by priority, status;

## Ручное создание кампании

POST /api/admin/dv-alerts с заголовком x-admin-setup-secret: ADMIN_SETUP_SECRET и JSON:
{
  "cycle": "DV-2027",
  "messageRu": "Текст на русском",
  "messageEn": "English text",
  "linkUrl": "https://dv-navigator-v22.vercel.app"
}
Для одного цикла создаётся одна кампания. Повторный запуск с тем же cycle намеренно отклоняется, чтобы не создать дубликаты рассылки.

## Административный возврат Stars

POST /api/admin/refund-stars с тем же заголовком x-admin-setup-secret:
{
  "telegramUserId": 123456789,
  "telegramPaymentChargeId": "CHARGE_ID_FROM_PAYMENT_ROW",
  "reason": "Refund approved by support"
}
Перед вызовом подтвердить Telegram ID, charge ID и решение поддержки. Статус manual_reconciliation_required означает, что Telegram мог обработать возврат, но ответ потерялся; не повторять запрос до ручной проверки у Telegram.

## Ограничения

- Обычная очередь ограничена 25 исходящими сообщениями/сек — ниже стандартного лимита Telegram с запасом.
- Worker обрабатывает до 300 адресатов за один запуск; расписание выполняется раз в минуту. Ориентир 1–3 минуты достижим только для VIP-когорты до примерно 900 доставок при штатном ответе Telegram. Более крупные когорты потребуют нескольких циклов, а доставка зависит от доступности Telegram и пользовательских настроек чата.
- Платная рассылка Telegram (allow_paid_broadcast) не включается автоматически.
- Canvas используется без WASM; это всё равно локальная браузерная обработка, но не следует заявлять о WASM-реализации.
- Абсолютный zero-network при полном запуске приложения невозможен: Mini App загружает код/данные по сети, а Vision-аудит отправляется в Gemini. Гарантия относится к скану паспорта и локальному оптимизатору, не ко всем сетевым запросам приложения.
