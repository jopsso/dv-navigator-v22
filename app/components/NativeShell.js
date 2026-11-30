'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { Icon } from './AppUi';

const navItems = [
  { id: '', label: 'Главная', short: 'Главная', icon: 'home' },
  { id: 'tools', label: 'Инструменты', short: 'Инструменты', icon: 'check' },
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

const SECTION_LABELS = {
  '': 'DV Navigator',
  tools: 'Инструменты',
  preparation: 'План подготовки',
  library: 'Библиотека',
  profile: 'Мой профиль',
  photo: 'Photo Checker',
  eligibility: 'Допуск к DV',
  documents: 'Документы',
  assistant: 'AI-помощник',
  news: 'Новости DV',
  winner: 'Winner Center',
  premium: 'Управление доступом',
};

export default function NativeShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, displayName, telegramUser } = useGlobal();

  const currentRoute = pathname.split('/')[1] || '';

  useEffect(() => {
    if (pathname !== '/') return;
    const requested = new URLSearchParams(window.location.search).get('section');
    const supported = new Set(['tools', 'preparation', 'library', 'profile', 'eligibility', 'photo', 'documents', 'assistant', 'winner', 'premium', 'news']);
    if (requested && supported.has(requested)) router.replace('/' + requested);
  }, [pathname, router]);
  const activeNavId = ['eligibility', 'photo', 'news', 'documents', 'assistant'].includes(currentRoute)
    ? 'tools'
    : currentRoute === 'winner'
      ? 'preparation'
      : currentRoute === 'premium'
        ? 'library'
        : currentRoute;

  const greeting = displayName?.trim()
    || session?.user?.user_metadata?.name
    || telegramUser?.first_name
    || 'друг';

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  return (
    <div className="app-shell native-app-shell">
      <aside className="sidebar">
        <div style={{ padding: '24px 16px' }}>
          <a
            className="brand-lockup"
            href="/"
            onClick={(event) => {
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
          {navItems.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`native-list-item ${activeNavId === item.id ? 'active' : ''}`}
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
        {currentRoute !== '' && (
        <header
          className="topbar"
          style={{ display: 'flex', alignItems: 'center', padding: '0 24px', justifyContent: 'space-between' }}
        >
          <div style={{ fontWeight: 600, color: 'var(--ink)' }}>
            {SECTION_LABELS[currentRoute] || 'DV Navigator'}
          </div>
          <button
            type="button"
            style={{
              border: 'none',
              background: 'var(--accent-soft)',
              color: 'var(--brand-blue)',
              padding: '6px 12px',
              borderRadius: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
            onClick={() => handleNav('profile')}
          >
            {session ? greeting : 'Войти'}
          </button>
        </header>
        )}

        <div
          className={'content-wrap ' + (['eligibility', 'photo', 'documents', 'assistant', 'preparation', 'news', 'winner', 'library', 'premium'].includes(currentRoute) ? 'has-fixed-action-bar' : 'has-mobile-nav-only')}
          key={pathname}
        >
          {children}
        </div>
      </main>

      <nav className="mobile-nav" aria-label="Основная навигация">
        {navItems.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-label={item.label}
            className={activeNavId === item.id ? 'active' : ''}
            aria-current={activeNavId === item.id ? 'page' : undefined}
            onClick={() => handleNav(item.id)}
          >
            <PremiumNavIcon name={item.icon} active={activeNavId === item.id} />
            <small>{item.short}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}
