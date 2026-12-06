'use client';

import { useEffect, useRef, useState } from 'react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import './splash-onboarding.css';

const COUNTRIES = ['Armenia','Azerbaijan','Belarus','Estonia','Georgia','Kazakhstan','Kyrgyzstan','Latvia','Lithuania','Moldova','Russia','Tajikistan','Turkmenistan','Ukraine','Uzbekistan','Türkiye','United States','Other / not listed'];
const EDUCATION_LEVELS = ['Secondary school completed','Vocational / technical education','Some college / university','Bachelor’s degree','Master’s degree','Doctoral degree','Other','I may qualify through work experience'];

function Glyph({ type }) {
  const paths = {
    globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></>,
    cap: <><path d="m2 9 10-5 10 5-10 5L2 9Z"/><path d="M6 11v5c3.5 2.5 8.5 2.5 12 0v-5M22 9v6"/></>,
    shield: <><path d="M12 3 20 6v5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-3Z"/><path d="m8.5 12 2.2 2.2 4.8-4.8"/></>,
    spark: <><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[type]}</svg>;
}

export default function SplashOnboarding({ onComplete }) {
  const { session } = useGlobal();
  const completeRef = useRef(onComplete);
  const [screen, setScreen] = useState('splash');
  const [step, setStep] = useState(0);
  const [countryOfBirth, setCountryOfBirth] = useState('');
  const [educationLevel, setEducationLevel] = useState('');
  const [hasValidPassport, setHasValidPassport] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  completeRef.current = onComplete;

  useEffect(() => {
    const timer = window.setTimeout(() => setScreen('form'), 1350);
    return () => window.clearTimeout(timer);
  }, []);

  const canContinue = step === 0 ? Boolean(countryOfBirth) : step === 1 ? Boolean(educationLevel) : true;
  const next = () => {
    if (!canContinue) return;
    triggerHaptic();
    setError('');
    setStep(value => Math.min(2, value + 1));
  };

  const submit = async () => {
    if (!canContinue || saving) return;
    const userId = session?.user?.id;
    if (!supabase || !userId) {
      setError('Не удалось подтвердить вход через Telegram. Закройте Mini App и откройте его заново.');
      return;
    }
    setSaving(true);
    setError('');
    setScreen('analysis');
    triggerHaptic();
    const profile = { countryOfBirth, educationLevel, hasValidPassport };
    try {
      const now = new Date().toISOString();
      const { error: saveError } = await supabase.from('user_profiles').upsert({
        id: userId,
        country_of_birth: countryOfBirth,
        education_level: educationLevel,
        has_valid_passport: hasValidPassport,
        onboarding_completed_at: now,
        updated_at: now,
      }, { onConflict: 'id' });
      if (saveError) throw saveError;
      completeRef.current?.(profile);
    } catch (reason) {
      setScreen('form');
      setError(reason?.message || 'Не удалось сохранить профиль. Проверьте соединение и повторите попытку.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="dv-onboarding" aria-label="DV Navigator onboarding">
      <div className="dv-onboarding-glow dv-onboarding-glow-a" />
      <div className="dv-onboarding-glow dv-onboarding-glow-b" />
      {screen === 'splash' && <section className="dv-onboarding-splash">
        <div className="dv-onboarding-logo"><Glyph type="spark" /></div>
        <p className="dv-onboarding-eyebrow">DV NAVIGATOR</p>
        <h1>DV-2027: New Rules.<br/><span>Are you ready?</span></h1>
        <div className="dv-onboarding-loading"><i /></div>
        <p className="dv-onboarding-caption">A quick profile setup · about 15 seconds</p>
      </section>}
      {screen === 'form' && <section className="dv-onboarding-form">
        <header className="dv-onboarding-top">
          <div><p className="dv-onboarding-eyebrow">DV NAVIGATOR</p><p className="dv-onboarding-subhead">Let’s prepare your profile</p></div>
          <span className="dv-onboarding-counter">{String(step + 1).padStart(2,'0')} / 03</span>
        </header>
        <div className="dv-onboarding-progress" aria-label={'Step ' + (step + 1) + ' of 3'}>
          {[0,1,2].map(item => <i key={item} className={item <= step ? 'is-active' : ''} />)}
        </div>
        <div className="dv-onboarding-card">
          {step === 0 && <>
            <div className="dv-onboarding-icon blue"><Glyph type="globe" /></div>
            <h2>Country of Birth</h2>
            <p className="dv-onboarding-description">Choose the country where you were born. This is a starting point, not an eligibility decision.</p>
            <label htmlFor="dv-onboarding-country">COUNTRY</label>
            <select id="dv-onboarding-country" value={countryOfBirth} onChange={event => setCountryOfBirth(event.target.value)}>
              <option value="">Select your country</option>
              {COUNTRIES.map(country => <option key={country} value={country}>{country}</option>)}
            </select>
            <p className="dv-onboarding-note">DV chargeability rules may include special cases involving a spouse or parents.</p>
          </>}
          {step === 1 && <>
            <div className="dv-onboarding-icon violet"><Glyph type="cap" /></div>
            <h2>Education Level</h2>
            <p className="dv-onboarding-description">Select your highest completed level. Some applicants may qualify through qualifying work experience instead.</p>
            <label htmlFor="dv-onboarding-education">HIGHEST COMPLETED LEVEL</label>
            <select id="dv-onboarding-education" value={educationLevel} onChange={event => setEducationLevel(event.target.value)}>
              <option value="">Choose education level</option>
              {EDUCATION_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
            </select>
            <p className="dv-onboarding-note">This answer is saved as profile information. It is not a legal eligibility assessment.</p>
          </>}
          {step === 2 && <>
            <div className="dv-onboarding-icon green"><Glyph type="shield" /></div>
            <h2>Passport Readiness</h2>
            <p className="dv-onboarding-description">Do you currently have a valid, unexpired passport?</p>
            <button type="button" className={'dv-onboarding-passport' + (hasValidPassport ? ' is-selected' : '')} onClick={() => setHasValidPassport(value => !value)} aria-pressed={hasValidPassport}>
              <span className="dv-onboarding-check">{hasValidPassport ? '✓' : ''}</span>
              <span><strong>I have a valid, unexpired passport</strong><small>I can provide the required passport details and page scan when needed.</small></span>
            </button>
            <p className="dv-onboarding-note">This is a self-reported readiness prompt. Limited exemptions may apply; this step does not assess them.</p>
          </>}
          {error && <p className="dv-onboarding-error" role="alert">{error}</p>}
          <div className="dv-onboarding-actions">
            {step > 0 && <button type="button" className="dv-onboarding-back" onClick={() => {setError('');setStep(value => Math.max(0,value-1));}}>Back</button>}
            <button type="button" className="dv-onboarding-next" disabled={!canContinue || saving} onClick={step === 2 ? submit : next}>
              {step === 2 ? (saving ? 'Saving profile…' : 'Analyze My Profile') : 'Next'} <span>→</span>
            </button>
          </div>
        </div>
        <p className="dv-onboarding-legal">Your answers are saved to your private DV Navigator profile. Do not enter passport numbers or upload documents here.</p>
      </section>}
      {screen === 'analysis' && <section className="dv-onboarding-analysis" role="status" aria-live="polite">
        <div className="dv-onboarding-analysis-mark"><Glyph type="spark" /></div>
        <p className="dv-onboarding-eyebrow">PROFILE SETUP</p>
        <h2>Preparing your dashboard</h2>
        <p>Saving your answers securely to your DV Navigator profile…</p>
        <div className="dv-onboarding-loading"><i /></div>
      </section>}
    </main>
  );
}
