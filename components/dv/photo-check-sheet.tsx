"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CircleAlert,
  CloudUpload,
  FileImage,
  ImagePlus,
  LockKeyhole,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";

type PhotoStage = "upload" | "scanning" | "reveal" | "paywall";

type PhotoCheckSheetProps = {
  open: boolean;
  onClose: () => void;
};

const SCAN_MESSAGES = [
  "Checking background...",
  "Measuring head proportions...",
  "Analyzing lighting and shadows...",
  "Reviewing image dimensions...",
];

const FINDINGS = [
  "Background may not be plain white or off-white.",
  "Head placement may need adjustment.",
  "Lighting or shadows may need review.",
];

const MAX_FILE_SIZE = 10 * 1024 * 1024;

function formatFileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function StepIndicator({ stage }: { stage: PhotoStage }) {
  const active = stage === "upload" ? 0 : stage === "scanning" ? 1 : stage === "reveal" ? 2 : 3;
  const labels = ["Upload", "Scan", "Review", "Unlock"];

  return (
    <div className="grid grid-cols-4 gap-2" aria-label={`Step ${active + 1} of 4`}>
      {labels.map((label, index) => (
        <div key={label} className="min-w-0">
          <div className="mb-2 h-1 overflow-hidden rounded-full bg-slate-100">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-violet-500"
              initial={false}
              animate={{ width: index <= active ? "100%" : "0%" }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          <span className={`block truncate text-[10px] font-semibold ${index === active ? "text-slate-900" : index < active ? "text-blue-600" : "text-slate-400"}`}>
            {label}
          </span>
        </div>
      ))}
    </div>
  );
}

function PhotoFrame({
  src,
  alt,
  blurred = false,
  markers = false,
  className = "",
}: {
  src: string;
  alt: string;
  blurred?: boolean;
  markers?: boolean;
  className?: string;
}) {
  return (
    <div className={`relative isolate aspect-[4/5] overflow-hidden rounded-2xl bg-slate-100 ${className}`}>
      {/* A local file preview only. No facial analysis or image alteration is performed. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        className={`h-full w-full object-cover ${blurred ? "scale-[1.035] blur-[7px] brightness-[1.08]" : ""}`}
      />
      {markers && (
        <>
          <span className="absolute left-[22%] top-[23%] flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-rose-500 shadow-lg">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
          </span>
          <span className="absolute left-[61%] top-[43%] flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-rose-500 shadow-lg">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
          </span>
          <span className="absolute left-[42%] top-[73%] flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-rose-500 shadow-lg">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
          </span>
        </>
      )}
      {blurred && <div className="absolute inset-0 bg-white/10" />}
    </div>
  );
}

export function PhotoCheckSheet({ open, onClose }: PhotoCheckSheetProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<PhotoStage>("upload");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [photoSize, setPhotoSize] = useState(0);
  const [scanMessage, setScanMessage] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");
  const [checkoutNotice, setCheckoutNotice] = useState(false);

  const reset = useCallback(() => {
    setStage("upload");
    setPhotoUrl(null);
    setPhotoName("");
    setPhotoSize(0);
    setScanMessage(0);
    setError("");
    setCheckoutNotice(false);
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  const close = useCallback(() => {
    reset();
    onClose();
  }, [onClose, reset]);

  useEffect(() => {
    if (!photoUrl) return;
    return () => URL.revokeObjectURL(photoUrl);
  }, [photoUrl]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, close]);

  useEffect(() => {
    if (!open || stage !== "scanning") return;
    const messageTimers = [
      window.setTimeout(() => setScanMessage(1), 900),
      window.setTimeout(() => setScanMessage(2), 1800),
      window.setTimeout(() => setScanMessage(3), 2700),
    ];
    const finishTimer = window.setTimeout(() => setStage("reveal"), 3900);
    return () => {
      messageTimers.forEach(window.clearTimeout);
      window.clearTimeout(finishTimer);
    };
  }, [open, stage]);

  const acceptFile = useCallback((file?: File) => {
    if (!file) return;
    setError("");
    setCheckoutNotice(false);
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file such as JPG, PNG or WebP.");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setError("This prototype accepts image files up to 10 MB.");
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    setPhotoUrl(nextUrl);
    setPhotoName(file.name);
    setPhotoSize(file.size);
    setScanMessage(0);
    setStage("scanning");
  }, []);

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    acceptFile(event.target.files?.[0]);
  };

  const imageLabel = useMemo(() => {
    if (!photoName) return "Selected image";
    return photoName.length > 26 ? `${photoName.slice(0, 23)}…` : photoName;
  }, [photoName]);

  if (!open) return null;

  return (
    <AnimatePresence>
      <motion.div
        key="photo-check-backdrop"
        className="fixed inset-0 z-[70] flex items-end justify-center bg-[#061326]/65 px-0 backdrop-blur-md sm:items-center sm:px-5 sm:py-6"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <motion.section
          role="dialog"
          aria-modal="true"
          aria-labelledby="photo-check-title"
          initial={{ y: "8%", opacity: 0, scale: 0.985 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: "8%", opacity: 0, scale: 0.985 }}
          transition={{ type: "spring", damping: 30, stiffness: 310, mass: 0.88 }}
          className="relative flex max-h-[94svh] w-full max-w-xl flex-col overflow-hidden rounded-t-[30px] border border-white/80 bg-[#FCFCFE] shadow-[0_-22px_80px_rgba(2,8,23,0.28)] sm:rounded-[30px]"
        >
          <div className="shrink-0 px-5 pb-4 pt-3 sm:px-7 sm:pt-4">
            <div className="relative mb-4 flex items-center justify-center">
              <div className="h-1.5 w-11 rounded-full bg-slate-200 sm:hidden" />
              <button
                type="button"
                onClick={close}
                className="absolute right-0 top-[-1px] flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                aria-label="Close Photo Check"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mb-4 flex items-center gap-3 pr-10">
              <div className="flex h-10 w-10 items-center justify-center rounded-[15px] bg-gradient-to-br from-blue-600 via-indigo-500 to-violet-500 text-white shadow-[0_8px_24px_rgba(79,70,229,0.22)]">
                <ScanFace className="h-5 w-5" strokeWidth={1.8} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.17em] text-indigo-600">DV Navigator · Photo Lab</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-semibold text-slate-500">DEMO</span>
                </div>
                <h2 id="photo-check-title" className="mt-0.5 text-lg font-semibold tracking-[-0.035em] text-slate-950">Photo Check</h2>
              </div>
            </div>
            <StepIndicator stage={stage} />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-7">
            <AnimatePresence mode="wait" initial={false}>
              {stage === "upload" && (
                <motion.div
                  key="upload"
                  initial={{ opacity: 0, y: 14, filter: "blur(5px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -10, filter: "blur(4px)" }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                >
                  <div className="mb-5 pt-1">
                    <p className="text-[26px] font-semibold leading-[1.12] tracking-[-0.055em] text-slate-950 sm:text-[30px]">
                      Let’s get your photo
                      <span className="block bg-gradient-to-r from-blue-600 via-indigo-500 to-violet-500 bg-clip-text text-transparent">entry-ready.</span>
                    </p>
                    <p className="mt-2 max-w-md text-[13px] leading-5 text-slate-500">
                      Upload a recent photo to review it against published U.S. Department of State DV photo specifications.
                    </p>
                  </div>

                  <div
                    onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
                    onDragOver={(event) => event.preventDefault()}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      setIsDragging(false);
                      acceptFile(event.dataTransfer.files?.[0]);
                    }}
                    className={`relative overflow-hidden rounded-[26px] border-2 border-dashed p-6 text-center transition-all duration-200 sm:p-8 ${isDragging ? "border-blue-500 bg-blue-50 shadow-[0_0_0_5px_rgba(59,130,246,0.08)]" : "border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/40"}`}
                  >
                    <div className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-gradient-to-br from-blue-100 via-indigo-100 to-violet-100 opacity-80 blur-2xl" />
                    <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] bg-gradient-to-br from-blue-600 via-indigo-500 to-violet-500 text-white shadow-[0_12px_30px_rgba(79,70,229,0.24)]">
                      <CloudUpload className="h-7 w-7" strokeWidth={1.7} />
                      <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-white text-blue-600">
                        <ImagePlus className="h-3 w-3" />
                      </span>
                    </div>
                    <h3 className="relative mt-5 text-base font-semibold tracking-[-0.025em] text-slate-900">Drop your photo here</h3>
                    <p className="relative mt-1 text-xs text-slate-400">JPG, PNG or WebP · up to 10 MB</p>
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="relative mt-5 inline-flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-2xl bg-[#1769E0] px-5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(23,105,224,0.22)] transition hover:bg-[#0D5CCB] active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                    >
                      <Upload className="h-4 w-4" />
                      Upload Selfie or Photo
                    </button>
                    <input ref={inputRef} type="file" accept="image/*" onChange={onFileChange} className="sr-only" aria-label="Choose a photo" />
                    <p className="relative mt-4 text-[10px] leading-4 text-slate-400">Your image stays in this browser preview. It is not uploaded to a server.</p>
                  </div>

                  {error && (
                    <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2.5 text-xs leading-5 text-rose-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}
                    </div>
                  )}

                  <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-slate-100/80 px-3.5 py-3 text-[11px] leading-[1.55] text-slate-500">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <p>We’ll review key photo details. The U.S. Department of State makes the final decision on photo acceptance.</p>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[10px] font-medium text-slate-400">
                    <span className="inline-flex items-center gap-1"><Check className="h-3 w-3 text-emerald-500" /> Square image</span>
                    <span className="inline-flex items-center gap-1"><Check className="h-3 w-3 text-emerald-500" /> 600 × 600 px</span>
                    <span className="inline-flex items-center gap-1"><Check className="h-3 w-3 text-emerald-500" /> JPEG ≤ 240 KB</span>
                  </div>
                </motion.div>
              )}

              {stage === "scanning" && photoUrl && (
                <motion.div
                  key="scanning"
                  initial={{ opacity: 0, y: 12, filter: "blur(5px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -10, filter: "blur(4px)" }}
                  transition={{ duration: 0.28 }}
                  className="pb-2"
                >
                  <div className="mb-4 text-center">
                    <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <h3 className="text-xl font-semibold tracking-[-0.04em] text-slate-950">Reviewing your photo</h3>
                    <p className="mt-1 text-xs text-slate-500">A visual demo of the photo-check flow</p>
                  </div>

                  <div className="relative mx-auto w-full max-w-[270px] overflow-hidden rounded-[24px] border border-slate-200 bg-slate-100 p-1.5 shadow-[0_16px_38px_rgba(15,23,42,0.12)]">
                    <div className="relative overflow-hidden rounded-[19px]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photoUrl} alt="Your uploaded photo being scanned" className="aspect-[4/5] w-full object-cover" />
                      <motion.div
                        className="pointer-events-none absolute inset-x-0 h-20 bg-gradient-to-b from-transparent via-cyan-300/30 to-transparent"
                        initial={{ top: "-25%" }}
                        animate={{ top: ["-25%", "100%", "-25%"] }}
                        transition={{ duration: 2.2, ease: "linear", repeat: Infinity }}
                      />
                      <motion.div
                        className="pointer-events-none absolute inset-x-0 h-[2px] bg-cyan-300 shadow-[0_0_16px_4px_rgba(34,211,238,0.75)]"
                        initial={{ top: "0%" }}
                        animate={{ top: "100%" }}
                        transition={{ duration: 1.65, ease: "linear", repeat: Infinity }}
                      />
                      <div className="absolute inset-0 border-[18px] border-cyan-200/10" />
                      <div className="absolute left-3 top-3 rounded-full border border-white/30 bg-slate-950/45 px-2.5 py-1 text-[9px] font-semibold tracking-[0.12em] text-white backdrop-blur-md">LIVE SCAN · DEMO</div>
                    </div>
                  </div>
                  <div className="mx-auto mt-2 flex max-w-[270px] items-center justify-between gap-2 px-1 text-[10px] text-slate-400">
                    <span className="flex min-w-0 items-center gap-1.5 truncate"><FileImage className="h-3.5 w-3.5 shrink-0" />{imageLabel}</span>
                    <span className="shrink-0">{formatFileSize(photoSize)}</span>
                  </div>

                  <div className="mx-auto mt-5 flex min-h-14 max-w-sm items-center justify-center gap-3 rounded-2xl bg-slate-950 px-4 py-3 text-white">
                    <motion.span
                      className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_12px_rgba(103,232,249,0.9)]"
                      animate={{ opacity: [0.35, 1, 0.35], scale: [0.85, 1.15, 0.85] }}
                      transition={{ duration: 0.9, repeat: Infinity }}
                    />
                    <AnimatePresence mode="wait">
                      <motion.p
                        key={scanMessage}
                        initial={{ opacity: 0, y: 7 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -7 }}
                        transition={{ duration: 0.18 }}
                        className="text-xs font-medium"
                      >
                        {SCAN_MESSAGES[scanMessage]}
                      </motion.p>
                    </AnimatePresence>
                  </div>
                  <div className="mt-3 text-center text-[10px] text-slate-400">This timed sequence is simulated. No AI analysis is running.</div>
                </motion.div>
              )}

              {stage === "reveal" && photoUrl && (
                <motion.div
                  key="reveal"
                  initial={{ opacity: 0, y: 12, filter: "blur(5px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -10, filter: "blur(4px)" }}
                  transition={{ duration: 0.3 }}
                >
                  <div className="mb-4">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-amber-700">
                      <CircleAlert className="h-3 w-3" /> Sample result · Demo only
                    </div>
                    <h3 className="mt-2 text-[25px] font-semibold leading-tight tracking-[-0.05em] text-slate-950">A few things to review.</h3>
                    <p className="mt-1 text-xs leading-5 text-slate-500">This example illustrates how findings could be presented. It is not an assessment of your uploaded image.</p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <div className="mb-2 flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-slate-800">Your photo</span>
                        <span className="rounded-full bg-rose-50 px-2 py-1 text-[9px] font-semibold text-rose-600">Original</span>
                      </div>
                      <PhotoFrame src={photoUrl} alt="Original uploaded photo" markers />
                    </div>
                    <div className="min-w-0">
                      <div className="mb-2 flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-slate-800">Fix preview</span>
                        <span className="rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-semibold text-emerald-700">Illustrative</span>
                      </div>
                      <div className="relative">
                        <PhotoFrame src={photoUrl} alt="Blurred illustrative processing preview" blurred />
                        <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-slate-950/15 px-2 text-center">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/70 bg-emerald-400/90 text-white shadow-lg"><Check className="h-5 w-5" /></span>
                          <span className="mt-2 text-[11px] font-semibold text-white drop-shadow">Preview locked</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 rounded-[22px] border border-rose-100 bg-white p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-slate-900">Example findings</p>
                      <span className="text-[9px] font-medium text-slate-400">3 sample flags</span>
                    </div>
                    <div className="space-y-3">
                      {FINDINGS.map((finding) => (
                        <div key={finding} className="flex items-start gap-2.5">
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600"><X className="h-3 w-3" /></span>
                          <p className="text-[11px] leading-[1.5] text-slate-600">{finding}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-[10px] leading-[1.5] text-amber-800">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <p>Submitting a non-compliant or altered photo may affect your entry. The final decision belongs to the U.S. Department of State.</p>
                  </div>

                  <div className="mt-4 flex gap-2">
                    <button type="button" onClick={reset} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50">
                      <ArrowLeft className="h-4 w-4" /> Try another
                    </button>
                    <button type="button" onClick={() => setStage("paywall")} className="flex h-12 flex-[1.35] items-center justify-center gap-2 rounded-2xl bg-[#1769E0] px-3 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(23,105,224,0.20)] transition hover:bg-[#0D5CCB]">
                      See AI Fix preview <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </motion.div>
              )}

              {stage === "paywall" && photoUrl && (
                <motion.div
                  key="paywall"
                  initial={{ opacity: 0, y: 12, filter: "blur(5px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -10, filter: "blur(4px)" }}
                  transition={{ duration: 0.3 }}
                >
                  <div className="mb-4 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[18px] bg-gradient-to-br from-blue-600 via-indigo-500 to-violet-500 text-white shadow-[0_10px_28px_rgba(79,70,229,0.25)]">
                      <Sparkles className="h-6 w-6" />
                    </div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-600">Photo Lab · Premium</p>
                    <h3 className="mt-1 text-[27px] font-semibold leading-tight tracking-[-0.055em] text-slate-950">Unlock AI Fix &amp; Export</h3>
                    <p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-slate-500">Preview the correction workflow and prepare a properly sized file without changing your appearance.</p>
                  </div>

                  <div className="relative mx-auto max-w-[240px] overflow-hidden rounded-[23px] border border-slate-200 bg-slate-100 p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.10)]">
                    <PhotoFrame src={photoUrl} alt="Locked blurred correction preview" blurred className="aspect-[4/5] rounded-[18px]" />
                    <div className="absolute inset-0 flex flex-col items-center justify-center rounded-[23px] bg-slate-950/20">
                      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/70 bg-white/20 text-white backdrop-blur-md"><LockKeyhole className="h-5 w-5" /></span>
                      <span className="mt-2 rounded-full bg-slate-950/55 px-3 py-1 text-[10px] font-semibold text-white backdrop-blur-md">Correction preview locked</span>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-2xl bg-slate-100 px-3 py-3 text-center">
                      <p className="text-[13px] font-semibold text-slate-900">600 × 600 px</p>
                      <p className="mt-0.5 text-[9px] text-slate-500">Square image target</p>
                    </div>
                    <div className="rounded-2xl bg-slate-100 px-3 py-3 text-center">
                      <p className="text-[13px] font-semibold text-slate-900">≤ 240 KB</p>
                      <p className="mt-0.5 text-[9px] text-slate-500">JPEG file-size limit</p>
                    </div>
                  </div>

                  <div className="mt-4 rounded-2xl border border-emerald-100 bg-emerald-50/80 px-3.5 py-3">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                      <div>
                        <p className="text-[11px] font-semibold text-emerald-900">Prepared with published photo specifications in mind</p>
                        <p className="mt-1 text-[10px] leading-[1.5] text-emerald-800/85">No guarantee of acceptance. The Department of State makes the final decision. Any future processing must not alter your appearance.</p>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCheckoutNotice(true)}
                    className="mt-4 flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-700 via-indigo-600 to-violet-600 px-4 text-sm font-semibold text-white shadow-[0_12px_28px_rgba(79,70,229,0.24)] transition hover:brightness-105 active:scale-[0.99]"
                  >
                    <Sparkles className="h-4 w-4" />
                    Fix My Photo · 149 ⭐
                  </button>
                  <p className="mt-2 text-center text-[9px] leading-4 text-slate-400">Demo only · Telegram Stars checkout and image export are not connected.</p>
                  {checkoutNotice && (
                    <div role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2.5 text-[10px] leading-4 text-blue-800">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      This is a visual prototype. No Stars payment was started and no image was changed or exported.
                    </div>
                  )}

                  <button type="button" onClick={() => setStage("reveal")} className="mx-auto mt-4 flex items-center gap-1 text-[11px] font-semibold text-slate-500 transition hover:text-slate-900">
                    <ArrowLeft className="h-3.5 w-3.5" /> Back to sample findings
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {stage === "upload" && (
            <div className="shrink-0 border-t border-slate-100 bg-white/90 px-5 py-3 pb-[calc(12px+env(safe-area-inset-bottom))] sm:hidden">
              <div className="flex items-center justify-center gap-2 text-[10px] text-slate-400"><LockKeyhole className="h-3 w-3" /> Local preview only · No server upload</div>
            </div>
          )}
        </motion.section>
      </motion.div>
    </AnimatePresence>
  );
}
