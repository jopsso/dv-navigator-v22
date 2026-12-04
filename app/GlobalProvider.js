'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { signInWithTelegram } from '../lib/telegram-auth';
import { deriveDvAccess, getNextAccessBoundary } from '../lib/access-control.mjs';
import { getThemeChromeColors, resolveThemeMode } from '../lib/theme-mode.mjs';
import { ACTIVE_PROGRAM_CYCLE } from '../lib/dv-program-cycle.mjs';

const GlobalContext = createContext({});
const PaywallContext = createContext({ paywallRequest: null });
const ProfileContext = createContext({});
const QuotaContext = createContext({});
export const useGlobal = () => useContext(GlobalContext);
export const usePaywall = () => useContext(PaywallContext);
export const useProfile = () => useContext(ProfileContext);
export const useQuota = () => useContext(QuotaContext);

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
  const [dvAlertsEnabled, setDvAlertsEnabled] = useState(false);
  const [hasLinkedTelegramAccount, setHasLinkedTelegramAccount] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [premiumEntitlements, setPremiumEntitlements] = useState([]);
  const [currentPlanId, setCurrentPlanId] = useState('free');
  const [unlockedGuideIds, setUnlockedGuideIds] = useState([]);
  const [paywallRequest, setPaywallRequest] = useState(null);
  const [isTelegramMiniApp, setIsTelegramMiniApp] = useState(false);
  const [accessClock, setAccessClock] = useState(Date.now());
  const [premiumTermsAccepted, setPremiumTermsAccepted] = useState(false);
  const [accessLoading, setAccessLoading] = useState(false);
  const [aiQuotaSnapshot, setAiQuotaSnapshot] = useState(null);
  const selectedCycle = ACTIVE_PROGRAM_CYCLE;
  const setSelectedCycle = useCallback(() => {}, []);
  const accessRequestRef = useRef(0);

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
    let expiryTimer = null;

    const scheduleNextBoundary = () => {
      if (expiryTimer !== null) {
        window.clearTimeout(expiryTimer);
        expiryTimer = null;
      }

      const now = Date.now();
      const nextBoundary = getNextAccessBoundary(premiumEntitlements, now);
      if (nextBoundary === null) return;

      // Browser timers clamp delays above 2^31-1 ms. Re-check and reschedule
      // when that cap is reached, so long-duration plans remain correct.
      const delay = Math.min(
        Math.max(0, nextBoundary - now + 1),
        2_147_483_647,
      );
      expiryTimer = window.setTimeout(syncAccessClock, delay);
    };

    const syncAccessClock = () => {
      setAccessClock(Date.now());
      scheduleNextBoundary();
    };

    const syncWhenVisible = () => {
      if (document.visibilityState === 'visible') syncAccessClock();
    };

    syncAccessClock();
    window.addEventListener('focus', syncAccessClock);
    window.addEventListener('pageshow', syncAccessClock);
    document.addEventListener('visibilitychange', syncWhenVisible);

    return () => {
      if (expiryTimer !== null) window.clearTimeout(expiryTimer);
      window.removeEventListener('focus', syncAccessClock);
      window.removeEventListener('pageshow', syncAccessClock);
      document.removeEventListener('visibilitychange', syncWhenVisible);
    };
  }, [premiumEntitlements]);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession || null);
      if (event === 'SIGNED_OUT') setTelegramUser(null);
    });

    const sessionPromise = supabase.auth.getSession();

    sessionPromise
      .then(({ data }) => {
        if (active && data?.session?.user?.user_metadata?.auth_provider === 'telegram') {
          setSession(data.session);
        }
      })
      .catch(() => {});

    async function bootTelegramAuth() {
      const telegramApp = window.Telegram?.WebApp;
      const initData = telegramApp?.initData || '';

      if (!initData) {
        const { data } = await sessionPromise;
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
      setPremiumEntitlements([]);
      setUnlockedGuideIds([]);
      setAiQuotaSnapshot(null);
      setDisplayName('');
      setAccessLoading(false);
      return { ok: false };
    }

    setAccessLoading(true);
    try {
      const accessResponse = await fetch('/api/me/entitlements', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + session.access_token },
        cache: 'no-store',
      }).then(async (response) => ({
        ok: response.ok,
        payload: await response.json().catch(() => ({})),
      }));

      if (requestId !== accessRequestRef.current) return { ok: false, stale: true };
      if (!accessResponse.ok || !accessResponse.payload?.ok) {
        setIsAdmin(false);
        setCurrentPlanId('free');
        setPremiumEntitlements([]);
      setUnlockedGuideIds([]);
        setAiQuotaSnapshot(null);
        const profileFallback = await supabase.from('user_profiles')
          .select('display_name,dv_alerts_enabled')
          .eq('id', userId)
          .maybeSingle();
        setDisplayName(!profileFallback.error ? profileFallback.data?.display_name || '' : '');
        setDvAlertsEnabled(!profileFallback.error && profileFallback.data?.dv_alerts_enabled === true);
        setHasLinkedTelegramAccount(false);
        return { ok: false };
      }

      setIsAdmin(accessResponse.payload.isAdmin === true);
      setCurrentPlanId(accessResponse.payload.planId || 'free');
      setAiQuotaSnapshot(accessResponse.payload.aiQuotaSnapshot || null);
      setDisplayName(accessResponse.payload.displayName || '');
      setDvAlertsEnabled(accessResponse.payload.dvAlertsEnabled === true);
      setHasLinkedTelegramAccount(Boolean(accessResponse.payload.telegramId));
      setPremiumEntitlements(Array.isArray(accessResponse.payload.entitlements) ? accessResponse.payload.entitlements : []);
      setUnlockedGuideIds(Array.isArray(accessResponse.payload.unlocked_guides)
        ? accessResponse.payload.unlocked_guides.filter((guideId) => typeof guideId === 'string')
        : []);
      return { ok: true, planId: accessResponse.payload.planId || 'free' };
    } catch {
      if (requestId === accessRequestRef.current) {
        setIsAdmin(false);
        setCurrentPlanId('free');
        setPremiumEntitlements([]);
      setUnlockedGuideIds([]);
      }
      return { ok: false };
    } finally {
      if (requestId === accessRequestRef.current) setAccessLoading(false);
    }
  }, [session?.user?.id, session?.access_token]);

  useEffect(() => {
    setIsAdmin(false);
    setCurrentPlanId('free');
    setPremiumEntitlements([]);
      setUnlockedGuideIds([]);
    setDisplayName('');
    setDvAlertsEnabled(false);
    setHasLinkedTelegramAccount(false);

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

  const openAgencyPaywall = useCallback((options = {}) => {
    const initData = typeof window !== 'undefined' ? window.Telegram?.WebApp?.initData : '';
    if (!initData) return false;
    triggerHaptic();
    setPremiumTermsAccepted(false);
    setPaywallRequest({
      kind: 'agency',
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

  const closePaywall = useCallback(() => setPaywallRequest(null), []);
  const updateAiQuotaSnapshot = useCallback((snapshot) => {
    if (!snapshot || typeof snapshot !== 'object') return;
    setAiQuotaSnapshot((current) => ({ ...(current || {}), ...snapshot }));
  }, []);


  const globalContextValue = useMemo(() => ({
    session,
    telegramUser,
    isAdmin,
    premiumEntitlements,
    unlockedGuideIds,
    currentPlanId,
    isTelegramMiniApp,
    openMainPaywall,
    openAgencyPaywall,
    openWinnerPaywall,
    closePaywall,
    accessClock,
    accessLoading,
    refreshAccessData,
    premiumTermsAccepted,
    setPremiumTermsAccepted,
    hasPhotoPassAccess: derivedAccess.photoPass,
    hasPremiumAccess: derivedAccess.premium,
    hasWinnerPlusAccess: derivedAccess.winnerPlus,
    selectedCycle,
    setSelectedCycle,
    supabaseConfigured,
  }), [
    session,
    telegramUser,
    isAdmin,
    premiumEntitlements,
    unlockedGuideIds,
    currentPlanId,
    isTelegramMiniApp,
    openMainPaywall,
    openAgencyPaywall,
    openWinnerPaywall,
    closePaywall,
    accessClock,
    accessLoading,
    refreshAccessData,
    premiumTermsAccepted,
    derivedAccess.photoPass,
    derivedAccess.premium,
    derivedAccess.winnerPlus,
  ]);
  const paywallContextValue = useMemo(() => ({ paywallRequest }), [paywallRequest]);
  const profileContextValue = useMemo(() => ({
    displayName,
    setDisplayName,
    dvAlertsEnabled,
    setDvAlertsEnabled,
    hasLinkedTelegramAccount,
  }), [displayName, dvAlertsEnabled, hasLinkedTelegramAccount]);
  const quotaContextValue = useMemo(() => ({
    aiQuotaSnapshot,
    setAiQuotaSnapshot,
    updateAiQuotaSnapshot,
  }), [aiQuotaSnapshot, updateAiQuotaSnapshot]);

  return (
    <PaywallContext.Provider value={paywallContextValue}>
      <ProfileContext.Provider value={profileContextValue}>
        <QuotaContext.Provider value={quotaContextValue}>
          <GlobalContext.Provider value={globalContextValue}>
            {children}
          </GlobalContext.Provider>
        </QuotaContext.Provider>
      </ProfileContext.Provider>
    </PaywallContext.Provider>
  );
}
