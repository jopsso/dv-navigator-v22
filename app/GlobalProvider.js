'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { signInWithTelegram } from '../lib/telegram-auth';
import { deriveDvAccess } from '../lib/access-control.mjs';

const GlobalContext = createContext({});
export const useGlobal = () => useContext(GlobalContext);

export function triggerHaptic() {
  if (typeof window !== 'undefined') {
    window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
  }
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
    const timer = window.setInterval(() => setAccessClock(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) setSession(nextSession || null);
    });

    async function bootTelegramAuth() {
      const telegramApp = window.Telegram?.WebApp;
      if (telegramApp) {
        telegramApp.ready?.();
        telegramApp.expand?.();
        telegramApp.setHeaderColor?.('#F2F2F7');
      }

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
    if (!supabase || !session?.user?.id) {
      setIsAdmin(false);
      setPremiumEntitlements([]);
      setDisplayName('');
      return undefined;
    }

    let active = true;

    supabase.rpc('is_dv_admin')
      .then(({ data, error }) => {
        if (active) setIsAdmin(!error && Boolean(data));
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      });

    supabase.from('user_profiles')
      .select('display_name')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data) setDisplayName(data.display_name || '');
      })
      .catch(() => {});

    supabase.from('dv_user_entitlements')
      .select('tier,starts_at,expires_at')
      .eq('user_id', session.user.id)
      .gt('expires_at', new Date().toISOString())
      .then(({ data }) => {
        if (active && data) setPremiumEntitlements(data);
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
