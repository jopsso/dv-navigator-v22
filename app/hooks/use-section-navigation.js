'use client';

import { useCallback, useEffect, useState } from 'react';
import { SECTION_IDS, SECTION_LABELS, buildSectionHref, resolveSectionFromUrl } from '../../lib/section-navigation.mjs';

function scrollToActiveContent() {
  if (typeof document !== 'undefined') {
    const content = document.querySelector('.native-app-shell .content-wrap');
    if (content) {
      content.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
  }
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
}


export function useSectionNavigation() {
  const [section, setSection] = useState('home');

  const navigateToSection = useCallback((nextSection, { replace = false, scroll = true } = {}) => {
    const targetSection = SECTION_LABELS[nextSection] ? nextSection : 'home';

    if (typeof window !== 'undefined') {
      // Telegram haptics are optional and safely ignored in a regular browser.
      try { window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.(); } catch {}
      const nextHref = buildSectionHref(targetSection, window.location.href);
      const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextHref !== currentHref) {
        const currentState = window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
        window.history[replace ? 'replaceState' : 'pushState'](
          { ...currentState, dvNavigatorSection: targetSection },
          '',
          nextHref,
        );
      }
      if (scroll && !replace) scrollToActiveContent();
    }

    setSection(targetSection);
  }, []);

  useEffect(() => {
    const syncSectionFromUrl = () => {
      const nextSection = resolveSectionFromUrl(window.location.href);
      setSection(nextSection);
      scrollToActiveContent();

      // Normalize legacy ?section=... and #section links to clean app URLs.
      const canonicalHref = buildSectionHref(nextSection, window.location.href);
      const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (canonicalHref !== currentHref) {
        const currentState = window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
        window.history.replaceState(
          { ...currentState, dvNavigatorSection: nextSection },
          '',
          canonicalHref,
        );
      }
    };

    syncSectionFromUrl();
    window.addEventListener('popstate', syncSectionFromUrl);
    window.addEventListener('hashchange', syncSectionFromUrl);
    return () => {
      window.removeEventListener('popstate', syncSectionFromUrl);
      window.removeEventListener('hashchange', syncSectionFromUrl);
    };
  }, []);

  return { section, navigateToSection };
}

export { SECTION_IDS };
