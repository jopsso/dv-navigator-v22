'use client';

import { usePathname, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useEffect } from 'react';
import { triggerHaptic, usePaywall } from '../GlobalProvider';
import './single-page-shell.css';

const PaywallSheetHost = dynamic(() => import('./PaywallSheetHost'), {
  ssr: false,
  loading: () => null,
});

const LEGACY_SECTION_ROUTES = new Set([
  'tools',
  'preparation',
  'library',
  'profile',
  'eligibility',
  'photo',
  'documents',
  'assistant',
  'winner',
  'premium',
  'news',
]);

export default function NativeShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { paywallRequest } = usePaywall();
  const currentRoute = pathname.split('/')[1] || '';

  useEffect(() => {
    if (pathname !== '/') return;
    const requested = new URLSearchParams(window.location.search).get('section');
    if (requested && LEGACY_SECTION_ROUTES.has(requested)) {
      router.replace('/' + requested);
    }
  }, [pathname, router]);

  const shellClassName = 'app-shell native-app-shell'
    + (paywallRequest ? ' is-paywall-open' : '')
    + (currentRoute === 'assistant' ? ' assistant-app-shell' : '')
    + (currentRoute === 'documents' ? ' documents-app-shell' : '');

  const contentClassName = 'content-wrap single-page-content '
    + (!currentRoute
      ? 'single-page-home-content'
      : ['eligibility', 'photo', 'winner'].includes(currentRoute)
        ? 'has-fixed-action-bar'
        : 'single-page-standard-content');

  return (
    <>
      <div className={shellClassName + ' single-page-shell'}>
        <main className="main-area single-page-main">
          <div className={contentClassName}>
            {currentRoute ? (
              <div className="single-page-backbar">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    router.replace('/');
                  }}
                  aria-label="Вернуться на Readiness Dashboard"
                >
                  <span aria-hidden="true">←</span>
                  <span>На дашборд</span>
                </button>
              </div>
            ) : null}
            {children}
          </div>
        </main>
      </div>
      {paywallRequest ? <PaywallSheetHost /> : null}
    </>
  );
}
