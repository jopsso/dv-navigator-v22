'use client';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, BookOpenCheck, Check, Globe2, GraduationCap, LoaderCircle, ShieldCheck, Sparkles } from 'lucide-react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { COUNTRIES } from '../../lib/countries.mjs';

const EDUCATION_LEVELS = ['Среднее образование','Профессиональное / техническое образование','Незаконченное высшее образование','Степень бакалавра','Степень магистра','Докторская степень','Другое','Возможно, подхожу по опыту работы'];
const STEPS = [
  { title: 'Страна рождения', caption: 'Это отправная точка для проверки правил участия.', icon: Globe2 },
  { title: 'Образование', caption: 'Укажите наивысший завершённый уровень образования.', icon: GraduationCap },
  { title: 'Паспорт', caption: 'Подтвердите только наличие действующего паспорта.', icon: ShieldCheck },
];

export default function SplashOnboarding({ onComplete }) {
  const { session } = useGlobal();
  const completeRef = useRef(onComplete);
  const [screen,setScreen] = useState('splash');
  const [step,setStep] = useState(0);
  const [countryOfBirth,setCountryOfBirth] = useState('');
  const [educationLevel,setEducationLevel] = useState('');
  const [hasValidPassport,setHasValidPassport] = useState(false);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  completeRef.current = onComplete;

  useEffect(() => {
    const timer = window.setTimeout(() => setScreen('form'), 900);
    return () => window.clearTimeout(timer);
  }, []);

  const canContinue = step === 0 ? Boolean(countryOfBirth) : step === 1 ? Boolean(educationLevel) : true;
  const CurrentIcon = STEPS[step].icon;
  const back = () => { triggerHaptic(); setError(''); setStep(v => Math.max(0,v-1)); };
  const next = () => { if (!canContinue) return; triggerHaptic(); setError(''); setStep(v => Math.min(2,v+1)); };

  const submit = async () => {
    if (!canContinue || saving) return;
    const userId = session?.user?.id;
    if (!supabase || !userId) {
      setError('Не удалось подтвердить вход через Telegram. Закройте Mini App и откройте его заново.');
      return;
    }
    setSaving(true); setError(''); setScreen('analysis'); triggerHaptic();
    const profile = { countryOfBirth, educationLevel, hasValidPassport };
    try {
      const now = new Date().toISOString();
      const { error: saveError } = await supabase.from('user_profiles').upsert({
        id:userId, country_of_birth:countryOfBirth, education_level:educationLevel,
        has_valid_passport:hasValidPassport, onboarding_completed_at:now, updated_at:now,
      }, { onConflict:'id' });
      if (saveError) throw saveError;
      completeRef.current?.(profile);
    } catch (reason) {
      setScreen('form');
      setError(reason?.message || 'Не удалось сохранить профиль. Проверьте соединение и повторите попытку.');
    } finally { setSaving(false); }
  };

  return (
    <main className="relative grid min-h-[100svh] place-items-center overflow-hidden bg-[#081426] px-4 py-[max(24px,env(safe-area-inset-top))] text-slate-950">
      <div className="pointer-events-none absolute -left-36 -top-28 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-36 -right-32 h-96 w-96 rounded-full bg-cyan-500/15 blur-3xl" />
      <AnimatePresence mode="wait" initial={false}>
        {screen === 'splash' && <motion.section key="splash" initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} exit={{opacity:0,scale:.98}} className="relative z-10 flex w-full max-w-sm flex-col items-center text-center text-white">
          <div className="mb-7 grid h-[82px] w-[82px] place-items-center rounded-[26px] border border-blue-100/25 bg-gradient-to-br from-blue-400/20 to-cyan-300/10 text-cyan-100 shadow-[0_22px_65px_rgba(0,0,0,.32)]"><Sparkles className="h-9 w-9"/></div>
          <p className="text-[10px] font-bold uppercase tracking-[.25em] text-cyan-200/75">DV NAVIGATOR</p>
          <h1 className="mt-4 text-[34px] font-semibold leading-[1.12] tracking-[-.055em] sm:text-[38px]">Ваша подготовка<br/><span className="bg-gradient-to-r from-cyan-200 via-blue-200 to-violet-200 bg-clip-text text-transparent">начинается здесь</span></h1>
          <div className="mt-9 h-1 w-32 overflow-hidden rounded-full bg-white/10"><motion.div className="h-full w-1/3 rounded-full bg-gradient-to-r from-cyan-300 to-blue-400" animate={{x:['-100%','300%']}} transition={{duration:1.2,repeat:Infinity,ease:'easeInOut'}}/></div>
          <p className="mt-4 text-xs text-slate-400">Настраиваем рабочее пространство</p>
        </motion.section>}

        {screen === 'form' && <motion.section key="form" initial={{opacity:0,y:14}} animate={{opacity:1,y:0}} exit={{opacity:0,scale:.985}} className="relative z-10 w-full max-w-[460px]">
          <header className="mb-5 flex items-center justify-between gap-3 px-1 text-white">
            <div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-cyan-200/75">DV NAVIGATOR</p><p className="mt-1 text-sm text-slate-300">Настройка вашего профиля</p></div>
            <span className="rounded-full border border-white/15 bg-white/[0.08] px-3 py-1.5 text-[11px] font-semibold text-slate-200">{String(step+1).padStart(2,'0')} / 03</span>
          </header>
          <div className="mb-3 flex gap-2" aria-label={`Шаг ${step+1} из 3`}>{[0,1,2].map(n=><span key={n} className={`h-1.5 flex-1 rounded-full ${n<=step?'bg-gradient-to-r from-cyan-300 to-blue-400':'bg-white/15'}`}/>)}</div>
          <div className="rounded-[28px] border border-white/70 bg-white p-5 shadow-[0_28px_90px_rgba(0,0,0,.28)] sm:p-7">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={step} initial={{opacity:0,x:12}} animate={{opacity:1,x:0}} exit={{opacity:0,x:-8}} transition={{duration:.2}}>
                <div className={`mb-5 grid h-12 w-12 place-items-center rounded-2xl ${step===0?'bg-blue-50 text-blue-700':step===1?'bg-violet-50 text-violet-700':'bg-emerald-50 text-emerald-700'}`}><CurrentIcon className="h-6 w-6"/></div>
                <h2 className="text-[25px] font-semibold tracking-[-.045em] text-slate-950">{STEPS[step].title}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">{STEPS[step].caption}</p>
                {step===0 && <>
                  <label htmlFor="dv-onboarding-country" className="mt-7 block text-[10px] font-bold uppercase tracking-[.14em] text-slate-500">Страна рождения</label>
                  <select id="dv-onboarding-country" value={countryOfBirth} onChange={e=>setCountryOfBirth(e.target.value)} className="mt-2 h-14 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-900 outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100">
                    <option value="">Выберите страну</option>{COUNTRIES.map(c=><option key={c.code} value={c.code}>{c.label}</option>)}<option value="ZZ">Другая / нет в списке</option>
                  </select>
                  <p className="mt-3 text-xs leading-5 text-slate-400">В отдельных случаях страна участия определяется через супруга или родителей.</p>
                </>}
                {step===1 && <>
                  <label htmlFor="dv-onboarding-education" className="mt-7 block text-[10px] font-bold uppercase tracking-[.14em] text-slate-500">Наивысший завершённый уровень</label>
                  <select id="dv-onboarding-education" value={educationLevel} onChange={e=>setEducationLevel(e.target.value)} className="mt-2 h-14 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-900 outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100">
                    <option value="">Выберите уровень</option>{EDUCATION_LEVELS.map(v=><option key={v} value={v}>{v}</option>)}
                  </select>
                  <p className="mt-3 rounded-2xl bg-slate-50 p-4 text-xs leading-5 text-slate-500">Ответ сохраняется в профиле. Это не юридическое заключение о праве на участие.</p>
                </>}
                {step===2 && <>
                  <button type="button" onClick={()=>setHasValidPassport(v=>!v)} aria-pressed={hasValidPassport} className={`mt-7 flex w-full items-start gap-3 rounded-2xl border p-4 text-left ${hasValidPassport?'border-blue-300 bg-blue-50':'border-slate-200 bg-slate-50'}`}>
                    <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border ${hasValidPassport?'border-blue-600 bg-blue-600 text-white':'border-slate-300 bg-white'}`}>{hasValidPassport&&<Check className="h-3.5 w-3.5" strokeWidth={3}/>}</span>
                    <span><strong className="block text-sm font-semibold text-slate-900">У меня есть действующий паспорт</strong><small className="mt-1 block text-xs leading-5 text-slate-500">Подтверждаю только наличие действующего документа.</small></span>
                  </button>
                  <div className="mt-4 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900"><BookOpenCheck className="mt-0.5 h-4 w-4 shrink-0"/><p>Не указывайте номер паспорта и не загружайте сканы на этом этапе. Возможные исключения оцениваются отдельно.</p></div>
                </>}
              </motion.div>
            </AnimatePresence>
            {error&&<p className="mt-4 rounded-xl bg-rose-50 px-3 py-2.5 text-xs leading-5 text-rose-700" role="alert">{error}</p>}
            <div className="mt-7 flex items-center gap-3">
              {step>0&&<button type="button" onClick={back} className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-slate-200 text-slate-600" aria-label="Назад"><ArrowLeft className="h-5 w-5"/></button>}
              <button type="button" disabled={!canContinue||saving} onClick={step===2?submit:next} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#1769E0] px-5 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(23,105,224,.24)] transition hover:bg-[#0D5CCB] active:scale-[.98] disabled:bg-slate-300 disabled:shadow-none">{step===2?'Сохранить профиль':'Продолжить'}<ArrowRight className="h-4 w-4"/></button>
            </div>
          </div>
          <p className="mx-auto mt-4 max-w-sm text-center text-[10px] leading-5 text-slate-400">Ответы сохраняются в вашем профиле. Данные паспорта и документы не запрашиваются.</p>
        </motion.section>}

        {screen==='analysis' && <motion.section key="analysis" initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} className="relative z-10 w-full max-w-md rounded-[28px] border border-white/70 bg-white p-6 shadow-[0_28px_90px_rgba(0,0,0,.25)] sm:p-8">
          <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-blue-50 text-blue-700"><Sparkles className="h-5 w-5"/></div><div><p className="text-sm font-semibold text-slate-900">Сохраняем профиль</p><p className="text-xs text-slate-500">Подготавливаем рабочее пространство</p></div></div>
          <div className="mt-8 space-y-4">{['Сохраняем данные профиля','Подготавливаем план действий','Открываем панель подготовки'].map((item,i)=><div key={item} className="flex items-center gap-3"><motion.div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100" animate={{opacity:[.45,1,.45]}} transition={{duration:1,repeat:Infinity,delay:i*.15}}><LoaderCircle className="h-4 w-4 animate-spin text-blue-500"/></motion.div><span className="text-xs font-medium text-slate-600">{item}</span></div>)}</div>
          <p className="mt-8 text-center text-[11px] text-slate-400">Пожалуйста, не закрывайте приложение</p>
        </motion.section>}
      </AnimatePresence>
    </main>
  );
}
