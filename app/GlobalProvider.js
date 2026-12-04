'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { signInWithTelegram } from '../lib/telegram-auth';
import { deriveDvAccess } from '../lib/access-control.mjs';
import { getThemeChromeColors, resolveThemeMode } from '../lib/theme-mode.mjs';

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
  const [currentPlanId, setCurrentPlanId] = useState('free');
  const [entitlementSummary, setEntitlementSummary] = useState(null);
  const [paywallRequest, setPaywallRequest] = useState(null);
  const [isTelegramMiniApp, setIsTelegramMiniApp] = useState(false);
  const [accessClock, setAccessClock] = useState(Date.now());
  const [premiumTermsAccepted, setPremiumTermsAccepted] = useState(false);
  const [accessLoading, setAccessLoading] = useState(false);
  const [aiQuotaSnapshot, setAiQuotaSnapshot] = useState(null);
  const [selectedCycle, setSelectedCycleState] = useState('DV-2027');
  const accessRequestRef = useRef(0);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('dv-navigator-selected-cycle-v1');
      if (['DV-2026', 'DV-2027', 'DV-2028'].includes(stored)) setSelectedCycleState(stored);
    } catch {
      // The current cycle remains the default when local storage is unavailable.
    }
  }, []);

  const setSelectedCycle = useCallback((value) => {
    if (!['DV-2026', 'DV-2027', 'DV-2028'].includes(value)) return;
    setSelectedCycleState(value);
    try {
      window.localStorage.setItem('dv-navigator-selected-cycle-v1', value);
    } catch {
      // Keep the selection for the current session even when storage is blocked.
    }
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const telegramApp = window.Telegram?.WebApp;
    const hadHtmlLock = html.classList.contains('tma-scroll-locked');
    const hadBodyLock = body.classList.contains('tma-scroll-locked');
    const previousViewportHeight = html.style.getPropertyValue('--dv-app-viewport-height');
    const initialViewportHeight = Math.max(
      Number(window.innerHeight) || 0,
      Number(telegramApp?.viewportStableHeight) || 0,
      Number(telegramApp?.viewportHeight) || 0,
    );
    let keyboardFocusActive = false;

    html.classList.add('tma-scroll-locked');
    body.classList.add('tma-scroll-locked');

    try {
      telegramApp?.ready?.();
    } catch {}

    const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    const previousTheme = html.getAttribute('data-dv-theme');
    const previousColorScheme = html.style.colorScheme;
    const previousThemeColor = themeColorMeta?.getAttribute('content');

    const syncTheme = () => {
      const mode = resolveThemeMode(telegramApp?.colorScheme, Boolean(mediaQuery?.matches));
      const chrome = getThemeChromeColors(mode);

      html.setAttribute('data-dv-theme', mode);
      html.style.colorScheme = mode;
      themeColorMeta?.setAttribute('content', chrome.header);

      try { telegramApp?.setBackgroundColor?.(chrome.background); } catch {}
      try { telegramApp?.setHeaderColor?.(chrome.header); } catch {}
      try { telegramApp?.setBottomBarColor?.(chrome.bottomBar); } catch {}
    };

    const handleSystemThemeChange = () => syncTheme();
    syncTheme();

    try {
      telegramApp?.onEvent?.('themeChanged', syncTheme);
    } catch {}
    mediaQuery?.addEventListener?.('change', handleSystemThemeChange);
    if (mediaQuery && !mediaQuery.addEventListener) {
      mediaQuery.addListener?.(handleSystemThemeChange);
    }

    const syncViewportHeight = () => {
      const visualHeight = Number(window.visualViewport?.height);
      const stableTelegramHeight = Number(telegramApp?.viewportStableHeight);
      const telegramHeight = Number(telegramApp?.viewportHeight);
      const fallbackHeight = Number(window.innerHeight);

      const activeElement = document.activeElement;
      const textEntryFocused = activeElement instanceof HTMLElement && (
        activeElement.matches('textarea,[contenteditable="true"]') ||
        activeElement.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="range"]):not([type="hidden"])')
      );
      const viewportReduced = Number.isFinite(visualHeight) && visualHeight > 0
        && initialViewportHeight - visualHeight >= 120;

      if (textEntryFocused) keyboardFocusActive = true;
      if (!viewportReduced) keyboardFocusActive = false;

      const height = keyboardFocusActive && viewportReduced
        ? visualHeight
        : Number.isFinite(stableTelegramHeight) && stableTelegramHeight > 0
          ? stableTelegramHeight
          : Number.isFinite(telegramHeight) && telegramHeight > 0
            ? telegramHeight
            : Number.isFinite(visualHeight) && visualHeight > 0
              ? visualHeight
              : fallbackHeight;

      if (Number.isFinite(height) && height > 0) {
        html.style.setProperty('--dv-app-viewport-height', Math.round(height) + 'px');
      }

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
    try {
      telegramApp?.expand?.();
    } catch {}
    syncViewportHeight();

    return () => {
      window.removeEventListener('resize', syncViewportHeight);
      window.visualViewport?.removeEventListener('resize', syncViewportHeight);
      document.removeEventListener('focusin', syncViewportHeight, true);
      document.removeEventListener('focusout', syncViewportHeight, true);
      document.querySelector('.native-app-shell')?.removeAttribute('data-keyboard-open');
      try {
        telegramApp?.offEvent?.('viewportChanged', syncViewportHeight);
      } catch {}
      try {
        telegramApp?.offEvent?.('themeChanged', syncTheme);
      } catch {}
      mediaQuery?.removeEventListener?.('change', handleSystemThemeChange);
      if (mediaQuery && !mediaQuery.removeEventListener) {
        mediaQuery.removeListener?.(handleSystemThemeChange);
      }
      if (previousTheme === null) html.removeAttribute('data-dv-theme');
      else html.setAttribute('data-dv-theme', previousTheme);
      html.style.colorScheme = previousColorScheme;
      if (previousThemeColor === null) themeColorMeta?.removeAttribute('content');
      else themeColorMeta?.setAttribute('content', previousThemeColor);
      if (!hadHtmlLock) html.classList.remove('tma-scroll-locked');
      if (!hadBodyLock) body.classList.remove('tma-scroll-locked');
      if (previousViewportHeight) html.style.setProperty('--dv-app-viewport-height', previousViewportHeight);
      else html.style.removeProperty('--dv-app-viewport-height');
    };
  }, []);

  useEffect(() => {
    setIsTelegramMiniApp(Boolean(window.Telegram?.WebApp?.initData));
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

  const refreshAccessData = useCallback(async () => {
    const requestId = ++accessRequestRef.current;
    const userId = session?.user?.id;

    if (!supabase || !userId) {
      setIsAdmin(false);
      setCurrentPlanId('free');
      setEntitlementSummary(null);
      setAiQuotaSnapshot(null);
      setPremiumEntitlements([]);
      setDisplayName('');
      setAccessLoading(false);
      return { ok: false };
    }

    setAccessLoading(true);
    try {
      const [accessResponse, profileResult] = await Promise.all([
        fetch('/api/me/entitlements', {
          method: 'GET',
          headers: { Authorization: 'Bearer ' + session.access_token },
          cache: 'no-store',
        }).then(async (response) => ({
          ok: response.ok,
          payload: await response.json().catch(() => ({})),
        })),
        supabase.from('user_profiles')
          .select('display_name')
          .eq('id', userId)
          .maybeSingle(),
      ]);

      if (requestId !== accessRequestRef.current) return { ok: false, stale: true };
      if (!accessResponse.ok || !accessResponse.payload?.ok) {
        setIsAdmin(false);
        setCurrentPlanId('free');
        setEntitlementSummary(null);
        setAiQuotaSnapshot(null);
        setPremiumEntitlements([]);
        setDisplayName(!profileResult.error ? profileResult.data?.display_name || '' : '');
        return { ok: false };
      }

      setIsAdmin(accessResponse.payload.isAdmin === true);
      setCurrentPlanId(accessResponse.payload.planId || 'free');
      setEntitlementSummary(accessResponse.payload);
      if (Number.isFinite(Number(accessResponse.payload.ai_remaining))) {
        setAiQuotaSnapshot({
          remaining: Math.max(0, Number(accessResponse.payload.ai_remaining)),
          dailyLimit: accessResponse.payload.ai_quota_type === 'lifetime_bonus' ? 7 : Number(accessResponse.payload.ai_quota_limit) || 2,
          packageRemaining: accessResponse.payload.ai_package_remaining == null ? null : Number(accessResponse.payload.ai_package_remaining),
          freeRemaining: accessResponse.payload.ai_quota_type === 'lifetime_bonus'
            ? Math.max(0, Number(accessResponse.payload.ai_remaining) - Number(accessResponse.payload.ai_package_remaining || 0))
            : accessResponse.payload.ai_quota_type === 'lifetime' ? Math.max(0, Number(accessResponse.payload.ai_remaining)) : 0,
          quotaType: accessResponse.payload.ai_quota_type || 'lifetime',
          planId: accessResponse.payload.planId || 'free',
          resetsAt: accessResponse.payload.ai_reset_at || null,
          checkedAt: new Date().toISOString(),
        });
      }
      setDisplayName(!profileResult.error ? profileResult.data?.display_name || '' : '');
      setPremiumEntitlements(Array.isArray(accessResponse.payload.entitlements) ? accessResponse.payload.entitlements : []);
      return {
        ok: true,
        planId: accessResponse.payload.planId || 'free',
        maxProfiles: Number(accessResponse.payload.max_profiles || 0),
        usedProfilesCount: Number(accessResponse.payload.used_profiles_count || 0),
        summary: accessResponse.payload,
      };
    } catch {
      if (requestId === accessRequestRef.current) {
        setIsAdmin(false);
        setCurrentPlanId('free');
        setEntitlementSummary(null);
        setAiQuotaSnapshot(null);
        setPremiumEntitlements([]);
      }
      return { ok: false };
    } finally {
      if (requestId === accessRequestRef.current) setAccessLoading(false);
    }
  }, [session?.user?.id, session?.access_token]);

  useEffect(() => {
    setIsAdmin(false);
    setCurrentPlanId('free');
    setEntitlementSummary(null);
    setAiQuotaSnapshot(null);
    setPremiumEntitlements([]);
    setDisplayName('');

    if (!supabase || !session?.user?.id) {
      setAccessLoading(false);
      return undefined;
    }

    refreshAccessData();
    return () => {
      accessRequestRef.current += 1;
    };
  }, [session?.user?.id, refreshAccessData]);

  useEffect(() => {
    setPremiumTermsAccepted(false);
  }, [session?.user?.id]);

  const derivedAccess = deriveDvAccess(premiumEntitlements, isAdmin, accessClock);

  const openMainPaywall = useCallback((options = {}) => {
    const initData = typeof window !== 'undefined' ? window.Telegram?.WebApp?.initData : '';
    if (!initData) return false;
    triggerHaptic();
    setPremiumTermsAccepted(false);
    const allowedTriggers = ['photo_export', 'ai_limit', 'library_lock', 'profile'];
    setPaywallRequest({
      kind: 'main',
      trigger: allowedTriggers.includes(options.trigger) ? options.trigger : 'photo_export',
      onPaid: typeof options.onPaid === 'function' ? options.onPaid : null,
    });
    return true;
  }, []);

  const openWinnerPaywall = useCallback((options = {}) => {
    const initData = typeof window !== 'undefined' ? window.Telegram?.WebApp?.initData : '';
    if (!initData) return false;
    triggerHaptic();
    setPremiumTermsAccepted(false);
    setPaywallRequest({
      kind: 'winner',
      onPaid: typeof options.onPaid === 'function' ? options.onPaid : null,
    });
    return true;
  }, []);

  const openAgencyPaywall = useCallback(() => {
    const initData = typeof window !== 'undefined' ? window.Telegram?.WebApp?.initData : '';
    if (!initData) return false;
    triggerHaptic();
    setPremiumTermsAccepted(false);
    setPaywallRequest({ kind: 'agency', trigger: 'agency', onPaid: null });
    return true;
  }, []);

  const closePaywall = useCallback(() => setPaywallRequest(null), []);

  return (
    <GlobalContext.Provider value={{
      session,
      telegramUser,
      displayName,
      setDisplayName,
      isAdmin,
      premiumEntitlements,
      currentPlanId,
      entitlementSummary,
      paywallRequest,
      isTelegramMiniApp,
      openMainPaywall,
      openWinnerPaywall,
      openAgencyPaywall,
      closePaywall,
      accessClock,
      accessLoading,
      refreshAccessData,
      premiumTermsAccepted,
      setPremiumTermsAccepted,
      hasPhotoPassAccess: derivedAccess.photoPass,
      hasPremiumAccess: derivedAccess.premium,
      hasWinnerPlusAccess: derivedAccess.winnerPlus,
      aiQuotaSnapshot,
      setAiQuotaSnapshot,
      selectedCycle,
      setSelectedCycle,
      supabaseConfigured,
    }}>
      {children}
    </GlobalContext.Provider>
  );
}
