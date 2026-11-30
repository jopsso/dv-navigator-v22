'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { signInWithTelegram } from '../lib/telegram-auth';
import { deriveDvAccess } from '../lib/access-control.mjs';

const GlobalContext = createContext({});
export const useGlobal = () => useContext(GlobalContext);

export function triggerHaptic() {
  if (typeof window === 'undefined') return;
  try {
    window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
  } catch {}
}

export function GlobalProvider({ children }) {
  const [session, setSession] = useState(null);
  const [telegramUser, setTelegramUser] = useState(null);
  const [displayName, setDisplayName] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [premiumEntitlements, setPremiumEntitlements] = useState([]);
  const [accessClock, setAccessClock] = useState(Date.now());
  const [aiQuotaSnapshot, setAiQuotaSnapshot] = useState(null);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const telegramApp = window.Telegram?.WebApp;
    const hadHtmlLock = html.classList.contains('tma-scroll-locked');
    const hadBodyLock = body.classList.contains('tma-scroll-locked');
    const previousViewportHeight = html.style.getPropertyValue('--dv-app-viewport-height');
    const initialViewportHeight = Math.max(
      Number(window.innerHeight) || 0,
      Number(telegramApp?.viewportHeight) || 0,
    );
    let keyboardFocusActive = false;

    html.classList.add('tma-scroll-locked');
    body.classList.add('tma-scroll-locked');

    try {
      telegramApp?.ready?.();
      telegramApp?.expand?.();
      telegramApp?.setHeaderColor?.('#F2F2F7');
    } catch {}

    const syncViewportHeight = () => {
      const visualHeight = Number(window.visualViewport?.height);
      const telegramHeight = Number(telegramApp?.viewportHeight);
      const fallbackHeight = Number(window.innerHeight);
      const height = Number.isFinite(visualHeight) && visualHeight > 0
        ? visualHeight
        : Number.isFinite(telegramHeight) && telegramHeight > 0
          ? telegramHeight
          : fallbackHeight;

      if (Number.isFinite(height) && height > 0) {
        html.style.setProperty('--dv-app-viewport-height', Math.round(height) + 'px');
      }

      const activeElement = document.activeElement;
      const textEntryFocused = activeElement instanceof HTMLElement && (
        activeElement.matches('textarea,[contenteditable="true"]') ||
        activeElement.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="range"]):not([type="hidden"])')
      );
      const viewportReduced = Number.isFinite(visualHeight) && visualHeight > 0
        && initialViewportHeight - visualHeight >= 120;

      if (textEntryFocused) keyboardFocusActive = true;
      if (!viewportReduced) keyboardFocusActive = false;

      const shell = document.querySelector('.native-app-shell');
      if (keyboardFocusActive && viewportReduced) shell?.setAttribute('data-keyboard-open', 'true');
      else shell?.removeAttribute('data-keyboard-open');
    };

    syncViewportHeight();
    window.addEventListener('resize', syncViewportHeight, { passive: true });
    window.visualViewport?.addEventListener('resize', syncViewportHeight, { passive: true });
    document.addEventListener('focusin', syncViewportHeight, true);
    document.addEventListener('focusout', syncViewportHeight, true);
    try {
      telegramApp?.onEvent?.('viewportChanged', syncViewportHeight);
    } catch {}

    return () => {
      window.removeEventListener('resize', syncViewportHeight);
      window.visualViewport?.removeEventListener('resize', syncViewportHeight);
      document.removeEventListener('focusin', syncViewportHeight, true);
      document.removeEventListener('focusout', syncViewportHeight, true);
      document.querySelector('.native-app-shell')?.removeAttribute('data-keyboard-open');
      try {
        telegramApp?.offEvent?.('viewportChanged', syncViewportHeight);
      } catch {}
      if (!hadHtmlLock) html.classList.remove('tma-scroll-locked');
      if (!hadBodyLock) body.classList.remove('tma-scroll-locked');
      if (previousViewportHeight) html.style.setProperty('--dv-app-viewport-height', previousViewportHeight);
      else html.style.removeProperty('--dv-app-viewport-height');
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setAccessClock(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession || null);
      if (event === 'SIGNED_OUT') setTelegramUser(null);
    });

    async function bootTelegramAuth() {
      const telegramApp = window.Telegram?.WebApp;
      const initData = telegramApp?.initData || '';

      if (!initData) {
        const { data } = await supabase.auth.getSession();
        if (active && data?.session && data.session.user?.user_metadata?.auth_provider !== 'telegram') {
          await supabase.auth.signOut();
        }
        return;
      }

      const result = await signInWithTelegram(supabase);
      if (!active) return;
      if (result.ok) {
        setTelegramUser(result.telegram);
        setSession(result.session);
      }
    }

    supabase.auth.getSession()
      .then(({ data }) => {
        if (active && data?.session?.user?.user_metadata?.auth_provider === 'telegram') {
          setSession(data.session);
        }
      })
      .catch(() => {});

    bootTelegramAuth().catch(() => {});

    return () => {
      active = false;
      listener?.subscription?.unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    setIsAdmin(false);
    setPremiumEntitlements([]);
    setDisplayName('');

    if (!supabase || !session?.user?.id) return undefined;

    let active = true;
    const userId = session.user.id;

    supabase.rpc('is_dv_admin')
      .then(({ data, error }) => {
        if (active) setIsAdmin(!error && Boolean(data));
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      });

    supabase.from('user_profiles')
      .select('display_name')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setDisplayName(data?.display_name || '');
      })
      .catch(() => {});

    supabase.from('dv_user_entitlements')
      .select('tier,starts_at,expires_at')
      .eq('user_id', userId)
      .gt('expires_at', new Date().toISOString())
      .then(({ data }) => {
        if (active) setPremiumEntitlements(data || []);
      })
      .catch(() => {
        if (active) setPremiumEntitlements([]);
      });

    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  const derivedAccess = deriveDvAccess(premiumEntitlements, isAdmin, accessClock);

  return (
    <GlobalContext.Provider value={{
      session,
      telegramUser,
      displayName,
      setDisplayName,
      isAdmin,
      premiumEntitlements,
      accessClock,
      hasPremiumAccess: derivedAccess.premium,
      hasWinnerPlusAccess: derivedAccess.winnerPlus,
      aiQuotaSnapshot,
      setAiQuotaSnapshot,
      supabaseConfigured,
    }}>
      {children}
    </GlobalContext.Provider>
  );
}
