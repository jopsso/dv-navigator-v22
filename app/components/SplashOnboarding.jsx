'use client';

import { useEffect, useRef, useState } from 'react';
import './splash-onboarding.css';

export default function SplashOnboarding({ onComplete }) {
  const completeRef = useRef(onComplete);
  const [progress, setProgress] = useState(8);
  completeRef.current = onComplete;

  useEffect(() => {
    const startedAt = performance.now();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reducedMotion ? 450 : 1650;
    const tick = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      const ratio = Math.min(1, elapsed / duration);
      setProgress(Math.round(8 + ratio * 92));
      if (ratio >= 1) {
        window.clearInterval(tick);
        completeRef.current?.();
      }
    }, 40);

    return () => window.clearInterval(tick);
  }, []);

  return (
    <main className="dv-splash" aria-label="DV Navigator загружается" role="status" aria-live="polite">
      <div className="dv-splash-orbit dv-splash-orbit-a" aria-hidden="true" />
      <div className="dv-splash-orbit dv-splash-orbit-b" aria-hidden="true" />
      <div className="dv-splash-grain" aria-hidden="true" />
      <div className="dv-splash-content">
        <div className="dv-splash-mark" aria-hidden="true">
          <span>D</span><i>V</i>
          <b />
        </div>
        <span className="dv-splash-kicker">YOUR DV-2027 CONTROL CENTER</span>
        <h1>DV Navigator</h1>
        <p>Подготовка начинается<br />с одного точного шага.</p>
        <div className="dv-splash-loader">
          <div className="dv-splash-loader-track">
            <span style={{ width: progress + '%' }} />
          </div>
          <div className="dv-splash-loader-meta">
            <span>ЗАГРУЖАЕМ DASHBOARD</span>
            <strong>{progress}%</strong>
          </div>
        </div>
      </div>
      <span className="dv-splash-footer">DIVERSITY VISA · 2027</span>
    </main>
  );
}
