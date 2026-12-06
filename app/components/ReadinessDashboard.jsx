"use client";

import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight, Bell, BookOpen, Camera, Check, ChevronRight,
  Circle, FileText, LockKeyhole, ShieldCheck, Sparkles,
  Users, X, ExternalLink, Info, UserRound, CalendarClock,
} from 'lucide-react';
import { COUNTRIES } from '../../lib/countries.mjs';

const STEP_ICONS = {
  eligibility: ShieldCheck,
  passport: FileText,
  family: Users,
  photo: Camera,
  fee: LockKeyhole,
};

const QUICK_LINKS = [
  { title: "Проверка допуска", detail: "Страна рождения, образование и стаж", icon: ShieldCheck, route: "/eligibility", tone: "blue" },
  { title: "Документы", detail: "Паспорт и данные заявителя", icon: FileText, route: "/documents", tone: "amber" },
  { title: "Семья", detail: "Состав семьи и участники", icon: Users, route: "/preparation?open=family-audit", tone: "violet" },
  { title: "Библиотека", detail: "Правила и инструкции DV", icon: BookOpen, route: "/library", tone: "emerald" },
  { title: "AI-помощник", detail: "Ответы по правилам программы", icon: Sparkles, route: "/assistant", tone: "cyan" },
  { title: "Профиль", detail: "Данные и тариф", icon: UserRound, route: "/profile", tone: "slate" },
];

function ProgressRing({ value }) {
  const radius = 47;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;

  return (
    <div className="relative h-32 w-32 shrink-0" aria-label={`Готовность ${value}%`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="#E8EDF5" strokeWidth="9" />
        <motion.circle
          cx="60" cy="60" r={radius} fill="none" stroke="url(#dvReadinessGradient)"
          strokeWidth="9" strokeLinecap="round" strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
        />
        <defs>
          <linearGradient id="dvReadinessGradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0EA5E9" />
            <stop offset="55%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[30px] font-semibold leading-none tracking-[-0.06em] text-slate-950 tabular-nums">{value}%</span>
        <span className="mt-1 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">готовность</span>
      </div>
    </div>
  );
}

function StatusPill({ children, tone = "neutral" }) {
  const tones = {
    done: "bg-emerald-50 text-emerald-700",
    next: "bg-blue-50 text-blue-700",
    neutral: "bg-slate-100 text-slate-500",
  };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold ${tones[tone] || tones.neutral}`}>{children}</span>;
}

export default function ReadinessDashboard({
  user,
  profile,
  progress,
  readinessSteps = [],
  nextStepRoute = "/eligibility",
  nextStepShort = "Допуск",
  preparationReady = false,
  cycleStatus,
  planLabel = "Базовый",
  aiBadge = "2 free",
  offerKind = null,
  newsItems = [],
  onNavigate = () => {},
  onToggleAlerts = () => {},
}) {
  const [activeSheet, setActiveSheet] = useState(null);
  const firstName = user?.firstName || "Добро пожаловать";
  const progressValue = Math.max(0, Math.min(100, Math.round(Number(progress?.progressPercent) || 0)));
  const completed = Number(progress?.completedCount) || 0;
  const total = Number(progress?.total) || readinessSteps.length || 5;
  const nextId = progress?.nextStep?.id;
  const countryLabel = useMemo(
    () => COUNTRIES.find((country) => country.code === profile?.countryOfBirth)?.label || (profile?.countryOfBirth === "ZZ" ? "Другая страна" : "Не указана"),
    [profile?.countryOfBirth],
  );
  const educationLabel = profile?.educationLevel || "Не указано";
  const passportLabel = profile?.hasValidPassport ? "Подтверждён" : "Не подтверждён";

  const openRoute = (route) => {
    setActiveSheet(null);
    onNavigate(route);
  };

  return (
    <main data-testid="readiness-dashboard" className="relative min-h-[100svh] overflow-hidden bg-[#081426] px-4 pb-[calc(34px+env(safe-area-inset-bottom))] pt-5 text-slate-950 sm:px-6 sm:pt-8">
      <div className="pointer-events-none absolute -left-36 top-8 h-80 w-80 rounded-full bg-blue-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -right-36 top-[34rem] h-96 w-96 rounded-full bg-violet-500/15 blur-3xl" />

      <div className="relative mx-auto max-w-5xl">
        <header className="mb-5 flex items-center justify-between gap-3 text-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-200/75">DV Navigator</span>
              <span className="rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-1 text-[10px] font-semibold text-slate-200">DV-2027</span>
            </div>
            <h1 className="mt-1 truncate text-xl font-semibold tracking-[-0.04em] sm:text-2xl">{firstName === "Добро пожаловать" ? firstName : `Здравствуйте, ${firstName}`}</h1>
          </div>
          <button type="button" onClick={() => openRoute("/profile")} className="flex h-11 shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-2.5 text-left backdrop-blur-xl transition hover:bg-white/[0.14]" aria-label="Открыть профиль">
            {user?.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.photoUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-500/25 text-sm font-bold text-blue-100">{String(firstName).slice(0, 1).toUpperCase()}</span>
            )}
            <span className="hidden text-xs font-semibold text-slate-100 sm:block">{planLabel}</span>
            <ChevronRight className="h-4 w-4 text-slate-400" />
          </button>
        </header>

        <button type="button" onClick={() => setActiveSheet({ type: "cycle" })} className="mb-5 flex w-full items-center justify-between gap-3 rounded-full border border-white/15 bg-white/[0.08] px-4 py-3 text-left text-white shadow-lg shadow-black/10 backdrop-blur-xl transition hover:bg-white/[0.12]">
          <span className="flex min-w-0 items-center gap-2.5">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${cycleStatus?.registrationOpen ? "bg-emerald-400 shadow-[0_0_13px_rgba(52,211,153,.8)]" : "bg-amber-400 shadow-[0_0_13px_rgba(251,191,36,.65)]"}`} />
            <span className="truncate text-xs font-medium text-slate-100">{cycleStatus?.statusText || "Проверяем статус программы"}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-cyan-200">Статус <Info className="h-3.5 w-3.5" /></span>
        </button>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.12fr)_minmax(300px,.88fr)]">
          <div className="space-y-5">
            <section className="relative overflow-hidden rounded-[30px] bg-white p-5 shadow-[0_24px_70px_rgba(0,0,0,.24)] sm:p-7">
              <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-gradient-to-br from-cyan-100 via-blue-100 to-violet-100 blur-2xl" />
              <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:gap-7">
                <ProgressRing value={progressValue} />
                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <p className="text-[10px] font-bold uppercase tracking-[0.17em] text-blue-700">Ваш план подготовки</p>
                  <h2 className="mt-1 text-[25px] font-semibold leading-tight tracking-[-0.05em] text-slate-950">Подготовка к DV-2027</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-500">Пять ключевых этапов — от проверки допуска до готовности документов.</p>
                  <p className="mt-2 text-xs font-semibold text-slate-700">{completed} из {total} этапов выполнено</p>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-3 gap-2 border-t border-slate-100 pt-4 text-center">
                <div><p className="text-lg font-semibold tracking-tight text-slate-900 tabular-nums">{String(completed).padStart(2, "0")}</p><p className="mt-1 text-[10px] text-slate-400">Готово</p></div>
                <div><p className="text-lg font-semibold tracking-tight text-slate-900 tabular-nums">{String(Math.max(total - completed, 0)).padStart(2, "0")}</p><p className="mt-1 text-[10px] text-slate-400">Осталось</p></div>
                <div><p className="text-lg font-semibold tracking-tight text-slate-900 tabular-nums">{progress?.participantCount || 1}</p><p className="mt-1 text-[10px] text-slate-400">Участник</p></div>
              </div>

              <button type="button" data-testid="dashboard-next-step" onClick={() => openRoute(nextStepRoute)} className="mt-5 flex w-full items-center justify-between gap-3 rounded-2xl bg-[#1769E0] px-4 py-3.5 text-left text-white shadow-[0_10px_24px_rgba(23,105,224,.22)] transition hover:bg-[#0D5CCB] active:scale-[.99]">
                <span><span className="block text-[10px] font-semibold uppercase tracking-[.13em] text-blue-100">Следующий шаг</span><span className="mt-0.5 block text-sm font-semibold">{preparationReady ? "Открыть шпаргалку для подачи" : nextStepShort}</span></span>
                <ArrowRight className="h-5 w-5 shrink-0" />
              </button>
            </section>

            <section>
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-cyan-200/70">Контрольный список</p>
                  <h2 className="mt-1 text-xl font-semibold tracking-[-.04em] text-white">Ваши этапы</h2>
                </div>
                <span className="text-xs text-slate-400">{completed}/{total}</span>
              </div>
              <div className="space-y-3">
                {readinessSteps.map((step, index) => {
                  const StepIcon = STEP_ICONS[step.id] || Circle;
                  const isNext = !step.done && step.id === nextId;
                  return (
                    <motion.button
                      key={step.id}
                      type="button"
                      onClick={() => openRoute(step.route)}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.05, duration: .28 }}
                      whileTap={{ scale: .99 }}
                      className="group flex w-full items-center gap-3.5 rounded-[22px] bg-white p-4 text-left shadow-[0_12px_35px_rgba(0,0,0,.14)] transition hover:-translate-y-0.5 hover:shadow-[0_18px_40px_rgba(0,0,0,.18)] sm:p-5"
                    >
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${step.done ? "bg-emerald-50 text-emerald-700" : isNext ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500"}`}>
                        {step.done ? <Check className="h-5 w-5" strokeWidth={2.5} /> : <StepIcon className="h-5 w-5" strokeWidth={1.9} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold tracking-[-.02em] text-slate-950">{step.title}</span>
                          {step.done ? <StatusPill tone="done">Готово</StatusPill> : isNext ? <StatusPill tone="next">Следующий шаг</StatusPill> : <StatusPill>Ожидает</StatusPill>}
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-slate-500">{step.subtitle}</span>
                      </span>
                      <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500" />
                    </motion.button>
                  );
                })}
              </div>
            </section>
          </div>

          <aside className="space-y-5">
            <section className="relative overflow-hidden rounded-[28px] border border-blue-300/20 bg-gradient-to-br from-[#123c71] via-[#174b86] to-[#292e72] p-5 text-white shadow-[0_18px_50px_rgba(0,0,0,.22)] sm:p-6">
              <div className="pointer-events-none absolute -right-10 -top-12 h-48 w-48 rounded-full bg-cyan-300/15 blur-3xl" />
              <div className="relative flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.15em] text-cyan-100"><Sparkles className="h-3 w-3" /> Photo Lab</span>
                  <h2 className="mt-3 text-2xl font-semibold tracking-[-.045em]">Photo Check</h2>
                  <p className="mt-1 max-w-[260px] text-xs leading-5 text-blue-100/80">AI-анализ, кадрирование и подготовка JPEG 600 × 600 до 240 КБ.</p>
                </div>
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-cyan-100 ring-1 ring-white/15"><Camera className="h-6 w-6" /></div>
              </div>
              <div className="relative mt-5 flex items-center justify-between gap-3">
                <span className="text-[10px] font-medium text-blue-100/75">{progress?.preparedPhotoCount ? `Подготовлено фото: ${progress.preparedPhotoCount}` : "Проверьте фото до заполнения анкеты"}</span>
                <button type="button" data-testid="photo-check-open" onClick={() => openRoute("/photo")} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-white px-3.5 text-xs font-bold text-blue-800 transition hover:bg-blue-50 active:scale-[.98]">Открыть <ArrowRight className="h-4 w-4" /></button>
              </div>
            </section>

            <section className="rounded-[26px] border border-white/15 bg-white/[0.07] p-5 text-white backdrop-blur-xl">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/10 text-cyan-200"><CalendarClock className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-cyan-200/75">Статус программы</p>
                  <h3 className="mt-1 text-sm font-semibold">DV-2027</h3>
                </div>
                <button type="button" onClick={() => setActiveSheet({ type: "cycle" })} className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-slate-200 transition hover:bg-white/15" aria-label="Подробнее о статусе"><Info className="h-4 w-4" /></button>
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-300">{cycleStatus?.summary || "Статус обновится после проверки официальных источников."}</p>
              <button type="button" onClick={() => setActiveSheet({ type: "cycle" })} className="mt-4 flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-3 text-xs font-semibold text-cyan-100 transition hover:bg-white/10">
                Подробнее и уведомления <ChevronRight className="h-4 w-4" />
              </button>
            </section>

            {offerKind && (
              <button type="button" onClick={() => openRoute(offerKind === "fee" ? "/library/entry-rules" : "/premium")} className="flex w-full items-center gap-3 rounded-[24px] border border-white/15 bg-gradient-to-r from-indigo-500/20 to-cyan-500/10 p-4 text-left text-white transition hover:bg-white/10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-cyan-100">{offerKind === "fee" ? <FileText className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}</span>
                <span className="min-w-0 flex-1"><strong className="block text-sm">{offerKind === "fee" ? "Новые правила: паспорт и сбор $1" : "Расширенные возможности DV Navigator"}</strong><small className="mt-1 block text-xs leading-5 text-blue-100/70">{offerKind === "fee" ? "Откройте краткую памятку перед подачей" : "Посмотреть доступные тарифы"}</small></span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              </button>
            )}

            <section>
              <div className="mb-3 flex items-end justify-between">
                <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-cyan-200/70">Инструменты</p><h2 className="mt-1 text-lg font-semibold tracking-[-.035em] text-white">Быстрый доступ</h2></div>
                <span className="text-[10px] text-slate-400">DV Navigator</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {QUICK_LINKS.map((item, index) => {
                  const QuickIcon = item.icon;
                  const tones = { blue: "text-blue-700 bg-blue-50", amber: "text-amber-700 bg-amber-50", violet: "text-violet-700 bg-violet-50", emerald: "text-emerald-700 bg-emerald-50", cyan: "text-cyan-700 bg-cyan-50", slate: "text-slate-600 bg-slate-100" };
                  return (
                    <motion.button key={item.route} type="button" onClick={() => openRoute(item.route)} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * .035 }} whileTap={{ scale: .98 }} className="min-h-[116px] rounded-[20px] bg-white p-3.5 text-left shadow-[0_10px_25px_rgba(0,0,0,.12)] transition hover:-translate-y-0.5 hover:shadow-[0_16px_30px_rgba(0,0,0,.16)]">
                      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tones[item.tone]}`}><QuickIcon className="h-[18px] w-[18px]" /></span>
                      <strong className="mt-3 block text-xs font-semibold text-slate-950">{item.title}</strong>
                      <span className="mt-1 block text-[10px] leading-4 text-slate-500">{item.detail}</span>{item.route === "/assistant" && <span className="mt-2 inline-flex rounded-full bg-blue-50 px-2 py-1 text-[9px] font-bold text-blue-700">{aiBadge || "AI"}</span>}
                    </motion.button>
                  );
                })}
              </div>
            </section>

            {newsItems.length > 0 && (
              <section>
                <div className="mb-3 flex items-end justify-between gap-3">
                  <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-cyan-200/70">Обновления</p><h2 className="mt-1 text-lg font-semibold tracking-[-.035em] text-white">Новости DV-2027</h2></div>
                  <button type="button" onClick={() => openRoute("/news")} className="text-[11px] font-semibold text-cyan-200">Все новости <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></button>
                </div>
                <div className="space-y-2.5">
                  {newsItems.slice(0, 3).map((item) => (
                    <button key={item.id} type="button" onClick={() => setActiveSheet({ type: "news", item })} className="w-full rounded-[19px] border border-white/12 bg-white/[0.07] p-4 text-left text-white backdrop-blur-xl transition hover:bg-white/[0.11]">
                      <span className="flex items-center gap-2 text-[10px] font-semibold text-cyan-200/75"><span className={`h-1.5 w-1.5 rounded-full ${item.dot === "amber" ? "bg-amber-400" : item.dot === "emerald" ? "bg-emerald-400" : "bg-blue-400"}`} />{item.meta}</span>
                      <strong className="mt-2 block text-xs leading-5">{item.title}</strong>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </aside>
        </div>

        <section className="mt-5 rounded-[22px] border border-white/10 bg-white/[0.05] p-4 text-[10px] leading-5 text-slate-400">
          <div className="mb-2 flex items-center gap-2 text-slate-300"><ShieldCheck className="h-4 w-4 text-cyan-200" /><strong>Данные профиля</strong></div>
          <div className="grid gap-1 sm:grid-cols-3">
            <p>Страна рождения: <span className="text-slate-200">{countryLabel}</span></p>
            <p>Образование: <span className="text-slate-200">{educationLabel}</span></p>
            <p>Паспорт: <span className="text-slate-200">{passportLabel}</span></p>
          </div>
          <p className="mt-3 text-slate-500">DV Navigator — независимый сервис подготовки к Diversity Visa и не связан с Государственным департаментом США. Показатель готовности отражает заполнение разделов приложения, а не решение о допуске к программе.</p>
        </section>
      </div>

      <AnimatePresence>
        {activeSheet && (
          <>
            <motion.button type="button" aria-label="Закрыть окно" onClick={() => setActiveSheet(null)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[80] cursor-default bg-[#020817]/65 backdrop-blur-sm" />
            <motion.section role="dialog" aria-modal="true" aria-labelledby="dashboard-sheet-title" initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", damping: 30, stiffness: 280 }} className="fixed inset-x-0 bottom-0 z-[81] mx-auto max-h-[88svh] max-w-xl overflow-y-auto rounded-t-[30px] border border-white/70 bg-white px-5 pb-[calc(24px+env(safe-area-inset-bottom))] pt-4 shadow-[0_-24px_80px_rgba(0,0,0,.25)] sm:bottom-5 sm:rounded-[30px] sm:px-7">
              <div className="mx-auto mb-5 h-1.5 w-12 rounded-full bg-slate-200 sm:hidden" />
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">{activeSheet.type === "cycle" ? "Официальный статус программы" : activeSheet.item?.meta}</p>
                  <h3 id="dashboard-sheet-title" className="mt-1 text-xl font-semibold tracking-[-.04em] text-slate-950">{activeSheet.type === "cycle" ? (cycleStatus?.statusText || "Статус DV-2027") : activeSheet.item?.title}</h3>
                </div>
                <button type="button" onClick={() => setActiveSheet(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600" aria-label="Закрыть"><X className="h-4 w-4" /></button>
              </div>

              {activeSheet.type === "cycle" ? (
                <>
                  <p className="mt-4 text-sm leading-6 text-slate-600">{cycleStatus?.summary}</p>
                  {cycleStatus?.lastVerifiedAt && <p className="mt-3 text-[11px] text-slate-400">Последняя проверка: {new Date(cycleStatus.lastVerifiedAt).toLocaleDateString("ru-RU")}</p>}
                  {!cycleStatus?.registrationOpen && (
                    <div className="mt-5 rounded-2xl border border-blue-100 bg-blue-50 p-4">
                      <p className="text-sm font-semibold text-slate-900">Уведомить о начале регистрации</p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">{cycleStatus?.hasLinkedTelegramAccount ? (cycleStatus?.alertsEnabled ? "Уведомление включено. Мы сообщим после подтверждения официального старта." : "Получите сообщение в Telegram после подтверждения даты регистрации.") : "Откройте Telegram-бота и нажмите Start, чтобы получать уведомления."}</p>
                      <div className="mt-3">
                        {cycleStatus?.hasLinkedTelegramAccount && cycleStatus?.userLoggedIn ? (
                          <button type="button" disabled={cycleStatus?.alertBusy} onClick={() => onToggleAlerts(!cycleStatus?.alertsEnabled)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white disabled:opacity-50"><Bell className="h-4 w-4" />{cycleStatus?.alertsEnabled ? "Отключить уведомление" : "Включить уведомление"}</button>
                        ) : (
                          <a href="https://t.me/DVNavigatorAppBot?start=dv_alerts" target="_blank" rel="noreferrer noopener" className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white">Открыть Telegram-бота <ExternalLink className="h-3.5 w-3.5" /></a>
                        )}
                      </div>
                      {cycleStatus?.alertMessage && <p className="mt-3 text-xs leading-5 text-rose-700" role="status">{cycleStatus.alertMessage}</p>}
                    </div>
                  )}
                  <div className="mt-5 flex flex-col gap-2">
                    {cycleStatus?.registrationOpen ? (
                      <a href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer noopener" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-blue-700 text-sm font-semibold text-white">Открыть официальный сайт <ExternalLink className="h-4 w-4" /></a>
                    ) : (
                      <a href={cycleStatus?.officialUrl || "https://travel.state.gov/"} target="_blank" rel="noreferrer noopener" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-blue-700 text-sm font-semibold text-white">Официальный источник <ExternalLink className="h-4 w-4" /></a>
                    )}
                    <a href="https://www.drdocket.com/case/ivan-ivannikov-v-marco-rubio-cacd-2026" target="_blank" rel="noreferrer noopener" className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-slate-100 text-xs font-semibold text-slate-700">Карточка судебного дела <ExternalLink className="h-3.5 w-3.5" /></a>
                  </div>
                </>
              ) : (
                <>
                  <p className="mt-4 text-sm leading-6 text-slate-600">{activeSheet.item?.summary}</p>
                  <div className="mt-5 flex flex-col gap-2">
                    {activeSheet.item?.external ? (
                      <a href={activeSheet.item.href} target="_blank" rel="noreferrer noopener" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-blue-700 text-sm font-semibold text-white">{activeSheet.item.actionLabel || "Открыть источник"} <ExternalLink className="h-4 w-4" /></a>
                    ) : (
                      <button type="button" onClick={() => openRoute(activeSheet.item?.href || "/news")} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-blue-700 text-sm font-semibold text-white">{activeSheet.item?.actionLabel || "Открыть"} <ArrowRight className="h-4 w-4" /></button>
                    )}
                    {activeSheet.item?.secondaryHref && <a href={activeSheet.item.secondaryHref} target="_blank" rel="noreferrer noopener" className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-slate-100 text-xs font-semibold text-slate-700">{activeSheet.item.secondaryLabel || "Дополнительный источник"} <ExternalLink className="h-3.5 w-3.5" /></a>}
                  </div>
                </>
              )}
            </motion.section>
          </>
        )}
      </AnimatePresence>
    </main>
  );
}
