"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  FileText,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import type { OnboardingProfile } from "@/components/dv/splash-onboarding";
import { PhotoCheckSheet } from "@/components/dv/photo-check-sheet";

export type DashboardUser = {
  firstName?: string;
  photoUrl?: string;
  username?: string;
};

type ActionId = "photo" | "passport" | "family" | "fee";

type Action = {
  id: ActionId;
  title: string;
  subtitle: string;
  status: string;
  statusClass: string;
  icon: typeof Camera;
  iconClass: string;
  detail: string;
};

const ACTIONS: Action[] = [
  {
    id: "photo",
    title: "Photo Check",
    subtitle: "Check your image against published State Department photo specifications.",
    status: "Required",
    statusClass: "bg-rose-50 text-rose-700",
    icon: Camera,
    iconClass: "bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-rose-200",
    detail: "Review the image dimensions, composition, background and other published photo requirements. This prototype does not upload or validate a photo.",
  },
  {
    id: "passport",
    title: "Passport Data",
    subtitle: "Review passport details and name transliteration before you prepare your entry.",
    status: "Review",
    statusClass: "bg-amber-50 text-amber-800",
    icon: FileText,
    iconClass: "bg-gradient-to-br from-amber-300 to-yellow-500 text-slate-900 shadow-amber-100",
    detail: "The DV-2027 rule generally requires valid, unexpired passport information and a scan of the biographic/signature page, subject to limited exemptions. This prototype does not collect passport data.",
  },
  {
    id: "family",
    title: "Household Cross-Filing Strategy",
    subtitle: "Coordinate eligible family members’ independent entries and shared preparation.",
    status: "Available",
    statusClass: "bg-blue-50 text-blue-700",
    icon: Users,
    iconClass: "bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-blue-200",
    detail: "Organize eligible family members’ separate entries and keep household preparation coordinated. A household plan does not itself increase anyone’s chance of selection.",
  },
  {
    id: "fee",
    title: "The $1 Entry Fee",
    subtitle: "Understand the official DV-2027 registration fee and payment step.",
    status: "Locked",
    statusClass: "bg-slate-100 text-slate-500",
    icon: LockKeyhole,
    iconClass: "bg-slate-100 text-slate-500",
    detail: "The U.S. Department of State established a $1 registration fee for DV entries. This card is a visual placeholder; this prototype does not take payments or provide payment instructions.",
  },
];

const ACTION_DETAILS: Record<ActionId, { label: string; note: string }> = {
  photo: { label: "Photo preparation", note: "Your photo is not uploaded in this prototype." },
  passport: { label: "Passport readiness", note: "No passport number or document is collected here." },
  family: { label: "Family preparation", note: "Family organization only; no selection guarantee." },
  fee: { label: "Official entry fee", note: "No payment is initiated from this demo." },
};

function ProgressRing({ value }: { value: number }) {
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;

  return (
    <div className="relative h-32 w-32 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-label={`${value}% readiness (demo)`}>
        <circle cx="60" cy="60" r={radius} fill="none" stroke="#E7EDF5" strokeWidth="9" />
        <motion.circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke="url(#readinessGradient)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
        />
        <defs>
          <linearGradient id="readinessGradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F59E0B" />
            <stop offset="55%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[30px] font-semibold leading-none tracking-[-0.06em] text-slate-950">{value}%</span>
        <span className="mt-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-400">Demo score</span>
      </div>
    </div>
  );
}

export function ReadinessDashboard({
  user,
  profile,
  onRestart,
}: {
  user?: DashboardUser;
  profile: OnboardingProfile;
  onRestart: () => void;
}) {
  const [activeAction, setActiveAction] = useState<Action | null>(null);
  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  const firstName = user?.firstName || "there";

  return (
    <main className="relative min-h-[100svh] overflow-hidden bg-[#0A192F] px-4 pb-10 pt-5 text-slate-950 sm:px-6 sm:pt-8">
      <div className="pointer-events-none absolute -left-40 top-10 h-96 w-96 rounded-full bg-blue-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -right-40 top-[34rem] h-[28rem] w-[28rem] rounded-full bg-violet-500/15 blur-3xl" />

      <div className="relative mx-auto max-w-xl">
        <header className="mb-5 flex items-center justify-between text-white">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-200/75">DV Navigator</p>
            <h1 className="mt-1 text-xl font-semibold tracking-[-0.04em]">Welcome, {firstName}</h1>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white" aria-label="Notifications">
              <Bell className="h-4 w-4" />
            </button>
            <button type="button" onClick={onRestart} className="h-10 w-10 overflow-hidden rounded-full border border-white/30 bg-white/15" aria-label="Restart demo onboarding">
              {user?.photoUrl ? (
                // Telegram photo URLs are user-provided; use a plain img for this small demo avatar.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.photoUrl} alt="Telegram profile" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-sm font-semibold text-white">
                  {firstName.slice(0, 1).toUpperCase()}
                </span>
              )}
            </button>
          </div>
        </header>

        <div className="mb-4 flex items-center justify-between rounded-full border border-white/15 bg-white/[0.08] px-4 py-2.5 text-white backdrop-blur-xl">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
            <span className="h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.8)]" />
            <span>DV-2027</span>
            <span className="text-slate-500">/</span>
            <span>Preparation overview</span>
          </div>
          <span className="rounded-full bg-blue-500/20 px-3 py-1 text-[11px] font-semibold text-blue-200">Demo</span>
        </div>

        <section className="relative overflow-hidden rounded-[30px] bg-white p-5 shadow-[0_24px_70px_rgba(0,0,0,0.22)] sm:p-7">
          <div className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-gradient-to-br from-cyan-100 via-blue-100 to-violet-100 blur-2xl" />
          <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:gap-7">
            <ProgressRing value={30} />
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">Readiness overview</p>
              <h2 className="mt-1 text-[25px] font-semibold leading-tight tracking-[-0.05em] text-slate-950">Ready for DV-2027</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">Your preparation snapshot, all in one place.</p>
              <p className="mt-2 text-[11px] font-medium text-amber-700">Illustrative 30% demo progress — not an eligibility result.</p>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-3 gap-2 border-t border-slate-100 pt-4 text-center">
            <div>
              <p className="text-lg font-semibold tracking-tight text-slate-900">01</p>
              <p className="mt-1 text-[10px] text-slate-400">Profile</p>
            </div>
            <div>
              <p className="text-lg font-semibold tracking-tight text-slate-900">02</p>
              <p className="mt-1 text-[10px] text-slate-400">Documents</p>
            </div>
            <div>
              <p className="text-lg font-semibold tracking-tight text-slate-900">03</p>
              <p className="mt-1 text-[10px] text-slate-400">Photo</p>
            </div>
          </div>
        </section>

        <section className="mt-7">
          <div className="mb-3 flex items-end justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200/70">Your checklist</p>
              <h2 className="mt-1 text-xl font-semibold tracking-[-0.04em] text-white">Action Cards</h2>
            </div>
            <span className="text-xs text-slate-400">4 items</span>
          </div>

          <div className="space-y-3">
            {ACTIONS.map((action, index) => {
              const Icon = action.icon;
              return (
                <motion.button
                  key={action.id}
                  type="button"
                  onClick={() => action.id === "photo" ? setPhotoSheetOpen(true) : setActiveAction(action)}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.07, duration: 0.35 }}
                  whileTap={{ scale: 0.985 }}
                  className="group flex w-full items-center gap-4 rounded-[22px] bg-white p-4 text-left shadow-[0_12px_35px_rgba(0,0,0,0.14)] transition hover:-translate-y-0.5 hover:shadow-[0_18px_40px_rgba(0,0,0,0.18)] sm:p-5"
                >
                  <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-lg ${action.iconClass}`}>
                    <Icon className="h-5 w-5" strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold tracking-[-0.02em] text-slate-950">{action.title}</span>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${action.statusClass}`}>{action.status}</span>
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-slate-500">{action.subtitle}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500" />
                </motion.button>
              );
            })}
          </div>
        </section>

        <section className="mt-6 rounded-[26px] border border-white/15 bg-gradient-to-r from-blue-500/20 via-indigo-500/20 to-violet-500/20 p-5 text-white backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-300 via-blue-400 to-violet-500 text-white shadow-[0_8px_24px_rgba(96,165,250,0.25)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Have a question about DV-2027?</p>
              <p className="mt-0.5 text-xs text-blue-100/75">Explore answers based on published guidance.</p>
            </div>
          </div>
          <button type="button" onClick={() => setActiveAction({ ...ACTIONS[0], id: "photo", title: "AI Assistant", detail: "This is a visual prototype. Connect the existing AI assistant route to enable real conversations." })} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-blue-800 transition hover:bg-blue-50 active:scale-[0.99]">
            Open AI Assistant <ArrowRight className="h-4 w-4" />
          </button>
        </section>

        <div className="mt-6 flex items-start gap-2 px-1 text-[10px] leading-5 text-slate-400">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>Independent preparation tool. Not affiliated with or endorsed by the U.S. Department of State. Your selected country: {profile.countryOfBirth || "Not selected"}. Education: {profile.educationLevel || "Not selected"}. Passport status: {profile.hasValidPassport ? "Marked as available" : "Not confirmed"}.</p>
        </div>
      </div>

      <PhotoCheckSheet open={photoSheetOpen} onClose={() => setPhotoSheetOpen(false)} />

      <AnimatePresence>
        {activeAction && (
          <>
            <motion.button
              type="button"
              aria-label="Close details"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveAction(null)}
              className="fixed inset-0 z-40 cursor-default bg-[#020817]/60 backdrop-blur-sm"
            />
            <motion.section
              role="dialog"
              aria-modal="true"
              aria-labelledby="action-sheet-title"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 30, stiffness: 280 }}
              className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-xl rounded-t-[30px] border border-white/70 bg-white px-6 pb-[calc(24px+env(safe-area-inset-bottom))] pt-4 shadow-[0_-24px_80px_rgba(0,0,0,0.25)]"
            >
              <div className="mx-auto mb-5 h-1.5 w-12 rounded-full bg-slate-200" />
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">{ACTION_DETAILS[activeAction.id].label}</p>
                  <h3 id="action-sheet-title" className="mt-1 text-xl font-semibold tracking-[-0.04em] text-slate-950">{activeAction.title}</h3>
                </div>
                <button type="button" onClick={() => setActiveAction(null)} className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600" aria-label="Close">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-4 text-sm leading-6 text-slate-600">{activeAction.detail}</p>
              <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">{ACTION_DETAILS[activeAction.id].note}</p>
              <button type="button" onClick={() => setActiveAction(null)} className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#1769E0] text-sm font-semibold text-white transition hover:bg-[#0D5CCB]">
                Got it <CheckCircle2 className="h-4 w-4" />
              </button>
            </motion.section>
          </>
        )}
      </AnimatePresence>
    </main>
  );
}
