import Link from 'next/link';

export const metadata = {
  title: 'Поддержка платежей — DV Navigator',
  description: 'Как проверить заказ Telegram Stars, обратиться за помощью и запросить возврат.',
};

function getSupportUrl() {
  const username = String(process.env.SUPPORT_TELEGRAM_USERNAME || '').trim().replace(/^@/, '');
  return /^[A-Za-z0-9_]{5,32}$/.test(username) ? 'https://t.me/' + username : null;
}

export default function PaymentSupportPage() {
  const supportUrl = getSupportUrl();
  const paymentsEnabled = process.env.TELEGRAM_STARS_ENABLED === 'true'
    && process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true';

  return (
    <main className="terms-page-wrap">
      <article className="terms-page-card">
        <div className="eyebrow">DV NAVIGATOR · ПОМОЩЬ</div>
        <h1>Поддержка платежей</h1>
        <p className="terms-updated">Инструкция по заказам Telegram Stars (XTR)</p>

        {!paymentsEnabled && (
          <div className="terms-page-note">
            Создание новых счетов Telegram Stars сейчас выключено. Эта страница предназначена для вопросов по уже существующим заказам и доступу.
          </div>
        )}

        <h2>1. Если доступ не появился после оплаты</h2>
        <ol>
          <li>Закройте и снова откройте DV Navigator через официальный Telegram-бот.</li>
          <li>Перейдите в Premium и нажмите «Обновить» в блоке «История покупок».</li>
          <li>Проверьте, отображается ли заказ и какой у него статус.</li>
          <li>Если заказ оплачен, но доступ не активен, свяжитесь с оператором по опубликованному контакту.</li>
        </ol>

        <h2>2. Что указать в обращении</h2>
        <ul>
          <li>Короткий идентификатор заказа из Premium → История покупок (8 символов после знака #).</li>
          <li>Название пакета, сумму в Stars и примерное время оплаты.</li>
          <li>Статус заказа, который отображается в истории покупок.</li>
          <li>Краткое описание проблемы. Скриншот квитанции Telegram можно приложить только после скрытия личных данных.</li>
        </ul>

        <h2>3. Запрос возврата</h2>
        <p>Запросы проверяются оператором по конкретному заказу. При одобрении возврат выполняется через предусмотренный Telegram механизм возврата Stars; после подтверждённого возврата соответствующий доступ может быть прекращён. Запрос не гарантирует одобрение или моментальное завершение операции.</p>

        <h2>4. Контакт поддержки</h2>
        {supportUrl ? (
          <div className="privacy-contact-card">
            <strong>Официальный контакт поддержки</strong>
            <a href={supportUrl} target="_blank" rel="noreferrer">Написать оператору в Telegram</a>
            <p>В сообщении укажите только короткий номер заказа и описание проблемы.</p>
          </div>
        ) : (
          <div className="terms-page-note">
            Прямой контакт оператора пока не опубликован в настройках сервиса. Откройте @DVNavigatorAppBot и отправьте команду /paysupport, чтобы проверить актуальный статус канала. Не переводите Stars и не отправляйте данные неизвестным аккаунтам.
          </div>
        )}
        <p>Никогда не отправляйте пароли, коды входа, bot token, секретные ключи, номера паспортов, полный Entrant Confirmation Number или полные копии иммиграционных документов.</p>

        <div className="terms-page-footer">
          <Link href="/">← Вернуться в DV Navigator</Link>
          <Link href="/terms">Условия цифрового доступа →</Link>
          <Link href="/privacy">Политика конфиденциальности</Link>
        </div>
      </article>
    </main>
  );
}
