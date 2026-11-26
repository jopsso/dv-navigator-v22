import Link from 'next/link';

export const metadata = {
  title: 'Поддержка платежей — DV Navigator',
  description: 'Информация о помощи с платежами Telegram Stars в DV Navigator.',
};

export default function PaymentSupportPage() {
  return (
    <main className="terms-page-wrap">
      <article className="terms-page-card">
        <div className="eyebrow">DV NAVIGATOR · ПОМОЩЬ</div>
        <h1>Поддержка платежей</h1>
        <p>Если доступ не появился после оплаты Telegram Stars, закройте и снова откройте Mini App, затем перейдите в Premium и нажмите «Обновить» в истории покупок.</p>
        <h2>Что указать при обращении</h2>
        <ul>
          <li>Короткий идентификатор заказа из Premium → История покупок.</li>
          <li>Примерное время оплаты и название приобретённого пакета.</li>
          <li>Скриншот квитанции Telegram, если он есть. Скройте персональные данные.</li>
        </ul>
        <p>Никогда не отправляйте пароли, bot token, секретные ключи, паспортные данные или confirmation number.</p>
        <div className="terms-page-note">Контакт оператора поддержки должен быть добавлен владельцем сервиса до включения реальных продаж.</div>
        <div className="terms-page-footer"><Link href="/">← Вернуться в DV Navigator</Link><Link href="/terms">Условия цифрового доступа →</Link></div>
      </article>
    </main>
  );
}
