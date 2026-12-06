'use client';

import { usePathname, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useEffect } from 'react';
import { triggerHaptic, usePaywall } from '../GlobalProvider';
import { Icon } from './AppUi';
import './single-page-shell.css';
const PaywallSheetHost = dynamic(() => import('./PaywallSheetHost'), {
  ssr: false,
  loading: () => null,
});

const navItems = [
  { id: '', label: 'Главная', short: 'Главная', icon: 'home' },
  { id: 'tools', label: 'Сервисы', short: 'Сервисы', icon: 'check' },
  { id: 'preparation', label: 'Мой план', short: 'Мой план', icon: 'clipboard' },
  { id: 'library', label: 'Библиотека', short: 'Библиотека', icon: 'book' },
  { id: 'profile', label: 'Профиль', short: 'Профиль', icon: 'user' },
];

function PremiumNavIcon({ name, active }) {
  const common = { viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': true, focusable: false };
  if (name === 'home') return <svg {...common} fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{active ? <path d="M3 10.8 12 3l9 7.8V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /> : <path d="m3 10.8 9-7.8 9 7.8M5 9.5V20h5v-6h4v6h5V9.5" />}</svg>;
  if (name === 'check') return <svg {...common} fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{active ? <><rect x="3" y="3" width="18" height="18" rx="5" /><path d="m7.5 12 3 3 6-6" stroke="white" /></> : <><rect x="3" y="3" width="18" height="18" rx="5" /><path d="M8 8h8M8 12h3M8 16h5" /></>}</svg>;
  if (name === 'clipboard') return <svg {...common} fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{active ? <><rect x="4" y="4" width="16" height="18" rx="3" /><path d="M9 4V2h6v2M8 11h8M8 15h8" stroke="white" /></> : <><rect x="4" y="4" width="16" height="18" rx="3" /><path d="M9 4V2h6v2M8 11h8M8 15h8" /></>}</svg>;
  if (name === 'book') return <svg {...common} fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{active ? <><path d="M4 5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 1-2-2z" /><path d="M4 17a3 3 0 0 1 3-3h13" stroke="white" /></> : <><path d="M4 5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 1-2-2z" /><path d="M4 17a3 3 0 0 1 3-3h13" /></>}</svg>;
  if (name === 'user') return <svg {...common} fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{active ? <><circle cx="12" cy="8" r="4" /><path d="M4 21c.5-4 3.2-6 8-6s7.5 2 8 6z" /></> : <><circle cx="12" cy="8" r="4" /><path d="M4 21c.5-4 3.2-6 8-6s7.5 2 8 6" /></>}</svg>;
  return null;
}

export default function NativeShell({ children, hideNavigation = false }) {
  const pathname = usePathname();
  const router = useRouter();
  const { paywallRequest } = usePaywall();
  const currentRoute = pathname.split('/')[1] || '';

  useEffect(() => {
    if (hideNavigation || pathname !== '/') return;
    const requested = new URLSearchParams(window.location.search).get('section');
    const supported = new Set(['tools', 'preparation', 'library', 'profile', 'eligibility', 'photo', 'documents', 'assistant', 'winner', 'premium', 'news']);
    if (requested && supported.has(requested)) router.replace('/' + requested);
  }, [hideNavigation, pathname, router]);

  const activeNavId = ['eligibility', 'photo', 'news', 'documents', 'assistant'].includes(currentRoute)
    ? 'tools'
    : currentRoute === 'winner'
      ? 'preparation'
      : currentRoute === 'premium'
        ? 'library'
        : currentRoute;

  const handleNav = id => {
    triggerHaptic();
    router.push('/' + id);
  };

  const shellClassName = 'app-shell native-app-shell'
    + (paywallRequest ? ' is-paywall-open' : '')
    + (currentRoute === 'photo' ? ' photo-entry-shell' : '')
    + (currentRoute === 'assistant' ? ' assistant-app-shell' : '')
    + (currentRoute === 'documents' ? ' documents-app-shell' : '');

  const singlePageContentClassName = 'content-wrap single-page-content '
    + (!currentRoute
      ? 'single-page-home-content'
      : ['eligibility', 'photo', 'winner'].includes(currentRoute)
        ? 'has-fixed-action-bar'
        : 'single-page-standard-content');

  if (hideNavigation) {
    return (
      <>
        <div className={shellClassName + ' single-page-shell'}>
          <main className="main-area single-page-main">
            <div className={singlePageContentClassName}>
              {currentRoute ? (
                <div className="single-page-backbar">
                  <button type="button" onClick={() => router.replace('/')} aria-label="Вернуться на Readiness Dashboard">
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

  return (
    <>
    <div className={shellClassName}>
      <aside className="sidebar">
        <div style={{ padding: '24px 16px' }}>
          <a
            className="brand-lockup"
            href="/"
            onClick={event => {
              event.preventDefault();
              handleNav('');
            }}
            style={{ display: 'block', textDecoration: 'none' }}
          >
            <span style={{ fontSize: '24px', fontWeight: 800, color: 'var(--brand-blue)' }}>
              DV Navigator
            </span>
          </a>
        </div>

        <div style={{ padding: '0 16px', fontSize: '11px', fontWeight: 700, color: 'var(--muted)', marginBottom: '8px' }}>
          МЕНЮ
        </div>

        <nav className="side-nav" aria-label="Основная навигация" style={{ padding: '0 8px' }}>
          {navItems.map(item => (
            <button
              type="button"
              key={item.id}
              className={'native-list-item ' + (activeNavId === item.id ? 'active' : '')}
              aria-current={activeNavId === item.id ? 'page' : undefined}
              style={{
                border: 'none',
                borderRadius: '12px',
                background: activeNavId === item.id ? 'var(--accent-soft)' : 'transparent',
                marginBottom: '4px',
              }}
              onClick={() => handleNav(item.id)}
            >
              <div className="list-icon" style={{ background: 'transparent', margin: 0, width: 28, height: 28 }}>
                <Icon name={item.icon} size={18} />
              </div>
              <strong style={{ color: activeNavId === item.id ? 'var(--brand-blue)' : 'var(--ink)' }}>
                {item.label}
              </strong>
            </button>
          ))}
        </nav>
      </aside>

      <main className="main-area">
        <div
          className={'content-wrap ' + (['eligibility', 'photo', 'winner', 'premium'].includes(currentRoute) ? 'has-fixed-action-bar' : 'has-mobile-nav-only')}
          key={pathname}
        >
          {children}
        </div>
      </main>

      <nav className={'mobile-nav' + (currentRoute === 'photo' ? ' photo-mobile-nav' : '')} aria-label="Основная навигация" aria-hidden={Boolean(paywallRequest)}>
        {navItems.map(item => (
          <button
            type="button"
            key={item.id}
            aria-label={item.label}
            className={activeNavId === item.id ? 'active' : ''}
            aria-current={activeNavId === item.id ? 'page' : undefined}
            onClick={() => handleNav(item.id)}
          >
            <PremiumNavIcon name={item.icon} active={activeNavId === item.id} />
            <small className="t-tab">{item.short}</small>
          </button>
        ))}
      </nav>
    </div>
    {paywallRequest ? <PaywallSheetHost /> : null}
    </>
  );
}
