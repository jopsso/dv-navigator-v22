import Script from 'next/script';
import { GlobalProvider } from './GlobalProvider';
import NativeShell from './components/NativeShell';
import './globals.css';
import './design-system.css';
import './monetization-native.css';

export const metadata = {
  title: 'DV Navigator — ваш помощник по Diversity Visa',
  description: 'Понятные инструкции, подготовка к Diversity Visa и проверенные официальные источники.',
  applicationName: 'DV Navigator',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#F2F2F7',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ru">
      <head>
        <meta name="color-scheme" content="light dark" />
      </head>
      <body>
        <GlobalProvider>
          <NativeShell>{children}</NativeShell>
        </GlobalProvider>
        <Script src="https://telegram.org/js/telegram-web-app.js?65" strategy="beforeInteractive" />
      </body>
    </html>
  );
}
