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
            className={activeNavId === item.id ? 'active' : ''}
            aria-current={activeNavId === item.id ? 'page' : undefined}
            onClick={() => handleNav(item.id)}
          >
            <Icon name={item.icon} size={19} />
            <small>{item.short}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}
