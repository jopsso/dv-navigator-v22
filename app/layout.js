import Script from 'next/script';
import './globals.css';
import './design-system.css';

export const metadata = {
  title: 'DV Navigator — ваш помощник по Diversity Visa',
  description: 'Понятные инструкции, подготовка к Diversity Visa и проверенные официальные источники.',
  applicationName: 'DV Navigator',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#f2f4f8',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ru">
      <head>
      </head>
      <body>
        {children}
        <Script src="https://telegram.org/js/telegram-web-app.js?65" strategy="beforeInteractive" />
      </body>
    </html>
  );
}
