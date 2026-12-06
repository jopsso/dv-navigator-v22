import Script from 'next/script';
import { GlobalProvider } from './GlobalProvider';
import './globals.css';
import './tailwind.css';

export const metadata = {
  title: 'DV Navigator',
  description: 'DV Navigator — preparation workspace',
  applicationName: 'DV Navigator',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0A192F',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta name="color-scheme" content="dark light" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body>
        <GlobalProvider>{children}</GlobalProvider>
        <Script src="https://telegram.org/js/telegram-web-app.js?65" strategy="beforeInteractive" />
      </body>
    </html>
  );
}
