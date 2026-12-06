"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  GraduationCap,
  Globe2,
  BookUser,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

export type OnboardingProfile = {
  countryOfBirth: string;
  educationLevel: string;
  hasValidPassport: boolean;
};

type SplashOnboardingProps = {
  onComplete: (profile: OnboardingProfile) => void;
};

const COUNTRIES = [
  "Armenia",
  "Azerbaijan",
  "Belarus",
  "Estonia",
  "Georgia",
  "Kazakhstan",
  "Kyrgyzstan",
  "Latvia",
  "Lithuania",
  "Moldova",
  "Russia",
  "Tajikistan",
  "Turkmenistan",
  "Ukraine",
  "Uzbekistan",
  "Türkiye",
  "United States",
  "Other / not listed",
];

const EDUCATION_LEVELS = [
  "Secondary school completed",
  "Vocational / technical education",
  "Some college / university",
  "Bachelor’s degree",
  "Master’s degree",
  "Doctoral degree",
  "Other",
  "I may qualify through work experience",
];

const stepVariants = {
  initial: { opacity: 0, x: 24, filter: "blur(5px)" },
  animate: { opacity: 1, x: 0, filter: "blur(0px)" },
  exit: { opacity: 0, x: -18, filter: "blur(4px)" },
};

export function SplashOnboarding({ onComplete }: SplashOnboardingProps) {
  const [screen, setScreen] = useState<"splash" | "form" | "analysis">("splash");
  const [step, setStep] = useState(0);
  const [countryOfBirth, setCountryOfBirth] = useState("");
  const [educationLevel, setEducationLevel] = useState("");
  const [hasValidPassport, setHasValidPassport] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setScreen("form"), 1350);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (screen !== "analysis") return;
    const timer = window.setTimeout(() => {
      onComplete({ countryOfBirth, educationLevel, hasValidPassport });
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [screen, countryOfBirth, educationLevel, hasValidPassport, onComplete]);

  const canContinue = step === 0 ? Boolean(countryOfBirth) : Boolean(educationLevel);

  const next = () => {
    if (!canContinue) return;
    setStep((current) => Math.min(current + 1, 2));
  };

  const previous = () => setStep((current) => Math.max(current - 1, 0));

  return (
    <main className="relative flex min-h-[100svh] items-center justify-center overflow-hidden bg-[#0A192F] px-4 py-8 text-slate-950">
      <div className="pointer-events-none absolute -left-28 -top-24 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -right-20 h-96 w-96 rounded-full bg-cyan-400/15 blur-3xl" />
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-400/10 blur-3xl" />

      <AnimatePresence mode="wait">
        {screen === "splash" && (
          <motion.section
            key="splash"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 1.02, filter: "blur(8px)" }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex w-full max-w-sm flex-col items-center text-center text-white"
          >
            <div className="mb-7 flex h-20 w-20 items-center justify-center rounded-[28px] border border-white/20 bg-white/10 shadow-[0_20px_80px_rgba(56,189,248,0.2)] backdrop-blur-xl">
              <Sparkles className="h-10 w-10 text-cyan-200" strokeWidth={1.6} />
            </div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-cyan-200/80">
              DV Navigator
            </p>
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.04em]">
              DV-2027: New Rules.
              <br />
              <span className="bg-gradient-to-r from-cyan-200 via-blue-300 to-violet-300 bg-clip-text text-transparent">
                Are you ready?
              </span>
            </h1>
            <div className="mt-10 h-1 w-32 overflow-hidden rounded-full bg-white/15">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-cyan-300 to-blue-500"
                initial={{ width: "0%" }}
                animate={{ width: "100%" }}
                transition={{ duration: 1.2, ease: "easeInOut" }}
              />
            </div>
            <p className="mt-4 text-xs text-slate-400">A quick profile setup · about 15 seconds</p>
          </motion.section>
        )}

        {screen === "form" && (
          <motion.section
            key="form"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.35 }}
            className="relative z-10 w-full max-w-md"
          >
            <div className="mb-5 flex items-center justify-between text-white">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.22em] text-cyan-200/70">
                  DV Navigator
                </p>
                <p className="mt-1 text-sm text-slate-300">Let’s prepare your profile</p>
              </div>
              <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-slate-200">
                {String(step + 1).padStart(2, "0")} / 03
              </span>
            </div>

            <div className="mb-4 flex gap-2" aria-label={`Step ${step + 1} of 3`}>
              {[0, 1, 2].map((item) => (
                <div key={item} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-300 to-blue-500"
                    initial={false}
                    animate={{ width: item <= step ? "100%" : "0%" }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
              ))}
            </div>

            <div className="overflow-hidden rounded-[30px] border border-white/70 bg-white p-6 shadow-[0_28px_90px_rgba(0,0,0,0.24)] sm:p-8">
              <AnimatePresence mode="wait">
                {step === 0 && (
                  <motion.div key="country" variants={stepVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.24 }}>
                    <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
                      <Globe2 className="h-6 w-6" />
                    </div>
                    <h2 className="text-2xl font-semibold tracking-[-0.04em] text-slate-950">Country of Birth</h2>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      Choose the country where you were born. This is a starting point, not an eligibility decision.
                    </p>
                    <label className="mt-7 block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500" htmlFor="country">
                      Country
                    </label>
                    <select
                      id="country"
                      value={countryOfBirth}
                      onChange={(event) => setCountryOfBirth(event.target.value)}
                      className="mt-2 h-14 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-[15px] font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                    >
                      <option value="">Select your country</option>
                      {COUNTRIES.map((country) => <option key={country} value={country}>{country}</option>)}
                    </select>
                    <p className="mt-3 text-xs leading-5 text-slate-400">
                      DV chargeability rules may include special cases involving a spouse or parents.
                    </p>
                  </motion.div>
                )}

                {step === 1 && (
                  <motion.div key="education" variants={stepVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.24 }}>
                    <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-700">
                      <GraduationCap className="h-6 w-6" />
                    </div>
                    <h2 className="text-2xl font-semibold tracking-[-0.04em] text-slate-950">Education Level</h2>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      Select your highest completed level. Some applicants may qualify through qualifying work experience instead.
                    </p>
                    <label className="mt-7 block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500" htmlFor="education">
                      Highest completed level
                    </label>
                    <select
                      id="education"
                      value={educationLevel}
                      onChange={(event) => setEducationLevel(event.target.value)}
                      className="mt-2 h-14 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-[15px] font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                    >
                      <option value="">Choose education level</option>
                      {EDUCATION_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
                    </select>
                    <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-xs leading-5 text-slate-500">
                      The principal applicant generally needs qualifying secondary education or qualifying work experience. This selection alone does not determine eligibility.
                    </div>
                  </motion.div>
                )}

                {step === 2 && (
                  <motion.div key="passport" variants={stepVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.24 }}>
                    <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-800">
                      <BookUser className="h-6 w-6" />
                    </div>
                    <h2 className="text-2xl font-semibold tracking-[-0.04em] text-slate-950">Passport readiness</h2>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      Do you currently have a valid, unexpired passport?
                    </p>

                    <label className={`mt-7 flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition ${hasValidPassport ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-slate-50 hover:border-slate-300"}`}>
                      <input
                        type="checkbox"
                        checked={hasValidPassport}
                        onChange={(event) => setHasValidPassport(event.target.checked)}
                        className="sr-only"
                      />
                      <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${hasValidPassport ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"}`}>
                        {hasValidPassport && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                      </span>
                      <span>
                        <span className="block text-sm font-semibold text-slate-900">I have a valid, unexpired passport</span>
                        <span className="mt-1 block text-xs leading-5 text-slate-500">I can provide the required passport details and page scan when needed.</span>
                      </span>
                    </label>

                    <div className="mt-4 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                      <p>
                        DV-2027 rules generally require valid passport information and a scan of the biographic/signature page, subject to limited exemptions. This prototype does not assess exemptions or eligibility.
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="mt-8 flex items-center gap-3">
                {step > 0 && (
                  <button
                    type="button"
                    onClick={previous}
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-slate-200 text-slate-600 transition hover:bg-slate-50 active:scale-[0.97]"
                    aria-label="Previous step"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={step < 2 && !canContinue}
                  onClick={() => step === 2 ? setScreen("analysis") : next()}
                  className="flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#1769E0] px-5 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(23,105,224,0.24)] transition hover:bg-[#0D5CCB] active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
                >
                  {step === 2 ? "Analyze My Profile" : "Next"}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
            <p className="mt-5 text-center text-[11px] leading-5 text-slate-400">
              Your answers stay in this demo session. No data is sent to a server.
            </p>
          </motion.section>
        )}

        {screen === "analysis" && (
          <motion.section
            key="analysis"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="relative z-10 w-full max-w-md rounded-[30px] border border-white/70 bg-white p-6 shadow-[0_28px_90px_rgba(0,0,0,0.24)] sm:p-8"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">Preparing your dashboard</p>
                <p className="text-xs text-slate-500">A short visual demo analysis</p>
              </div>
            </div>
            <div className="mt-8 space-y-4">
              {["Reviewing your profile details", "Preparing your readiness overview", "Organizing next steps"].map((item, index) => (
                <div key={item} className="flex items-center gap-3">
                  <motion.div
                    className="h-9 w-9 shrink-0 rounded-xl bg-slate-100"
                    animate={{ opacity: [0.45, 1, 0.45] }}
                    transition={{ duration: 1, repeat: Infinity, delay: index * 0.16 }}
                  />
                  <div className="flex-1 space-y-2">
                    <div className="h-2.5 w-2/3 rounded-full bg-slate-100" />
                    <div className="h-2 w-1/3 rounded-full bg-slate-50" />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-8 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500"
                initial={{ width: "0%" }}
                animate={{ width: "100%" }}
                transition={{ duration: 1.85, ease: "easeInOut" }}
              />
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </main>
  );
}
