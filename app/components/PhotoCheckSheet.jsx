'use client';

import { useEffect, useRef, useState } from 'react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { cancelPendingStarsOrder } from '../../lib/stars-payments-client.mjs';

const MIN_SCAN_MS = 2800;
const PAYMENTS_UI_ENABLED = process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true';
const SCAN_MESSAGES = [
  'Проверяем исходный файл и его формат',
  'Анализируем положение лица и композицию',
  'Сверяем технические параметры фотографии',
  'Готовим отчёт по результатам проверки',
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatBytes(value) {
  if (!Number.isFinite(Number(value))) return '—';
  return Number(value) < 1000 ? Number(value) + ' байт' : (Number(value) / 1000).toFixed(1) + ' КБ';
}

function getInspectionChecks(inspection) {
  const technical = Array.isArray(inspection?.technicalReport?.checks) ? inspection.technicalReport.checks : [];
  const visual = Array.isArray(inspection?.visualReport?.checks) ? inspection.visualReport.checks : [];
  const rows = [...technical, ...visual].slice(0, 7);
  return rows.map((item, index) => {
    const status = item?.passed === true || item?.status === 'pass'
      ? 'pass'
      : item?.status === 'fail' || item?.severity === 'error'
        ? 'fail'
        : 'review';
    return {
      id: String(item?.id || item?.key || 'check-' + index) + '-' + index,
      label: item?.label || item?.title || 'Параметр проверки',
      detail: item?.detail || item?.message || 'Автоматическая оценка не дала однозначного результата.',
      status,
    };
  });
}

async function postCreditAction(accessToken, body) {
  const response = await fetch('/api/photo-export-credit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + accessToken,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || 'Не удалось проверить оплаченный экспорт.');
  }
  return payload;
}

export default function PhotoCheckSheet({
  isOpen,
  onClose,
  initialFile = null,
  initialInspection = null,
  onAnalyze,
  onExport,
  onDeliver,
  hasExistingAccess = false,
}) {
  const { session, isTelegramMiniApp } = useGlobal();
  const fileInputRef = useRef(null);
  const initialPropsRef = useRef({ initialFile, initialInspection });
  const runInspectionRef = useRef(null);
  const paidCallbackRef = useRef(false);
  const prepareRunRef = useRef(false);

  initialPropsRef.current = { initialFile, initialInspection };

  const [step, setStep] = useState('upload');
  const [file, setFile] = useState(null);
  const [inspection, setInspection] = useState(null);
  const [analysisProgress, setAnalysisProgress] = useState(null);
  const [scanMessageIndex, setScanMessageIndex] = useState(0);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [availableCreditOrderId, setAvailableCreditOrderId] = useState('');
  const [pendingPaymentOrderId, setPendingPaymentOrderId] = useState('');
  const [reservedOrderId, setReservedOrderId] = useState('');
  const [creditRequired, setCreditRequired] = useState(false);
  const [outputBlob, setOutputBlob] = useState(null);
  const [outputUrl, setOutputUrl] = useState('');

  const accessToken = session?.access_token || '';
  const busyRef = useRef(busy);
  busyRef.current = busy;

  async function runInspection(selectedFile) {
    if (!selectedFile || typeof onAnalyze !== 'function') return;
    if (!selectedFile.type?.startsWith('image/')) {
      setError('Выберите файл изображения.');
      return;
    }
    setFile(selectedFile);
    setInspection(null);
    setError('');
    setNotice('');
    setAnalysisProgress({ label: 'Подготавливаем локальный анализ', percent: 2 });
    setStep('scanning');
    setScanMessageIndex(0);
    triggerHaptic();

    const startedAt = Date.now();
    const analysisPromise = Promise.resolve()
      .then(() => onAnalyze(selectedFile, (progress) => setAnalysisProgress(progress || null)))
      .then((result) => ({ result }))
      .catch((reason) => ({ reason }));

    await sleep(Math.max(0, MIN_SCAN_MS - (Date.now() - startedAt)));
    const outcome = await analysisPromise;
    if (outcome.reason) {
      setError(outcome.reason?.message || 'Не удалось проверить фотографию.');
      setStep('upload');
      return;
    }
    if (!outcome.result) {
      setError('Не удалось получить результат проверки. Выберите фото и повторите попытку.');
      setStep('upload');
      return;
    }

    setInspection(outcome.result);
    setStep('review');
    setAnalysisProgress(null);
  }

  runInspectionRef.current = runInspection;

  useEffect(() => {
    if (!isOpen) return undefined;
    setError('');
    setTermsAccepted(false);
    const seed = initialPropsRef.current;
    if (seed.initialFile && seed.initialInspection) {
      setFile(seed.initialFile);
      setInspection(seed.initialInspection);
      setStep('review');
      setNotice('');
    } else if (seed.initialFile) {
      void runInspectionRef.current?.(seed.initialFile);
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !busyRef.current) handleClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  // Re-open behavior is intentionally tied to the sheet visibility; latest input data is read from initialPropsRef.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !accessToken) return undefined;
    let active = true;
    postCreditAction(accessToken, { action: 'status' }).then((result) => {
      if (!active) return;
      const credit = result.credit;
      if (credit?.orderId && ['available', 'reserved'].includes(credit.status)) {
        setAvailableCreditOrderId(credit.orderId);
        setPendingPaymentOrderId('');
        setNotice('У вас уже есть оплаченный экспорт. Повторно платить не нужно.');
      }
    }).catch(() => {
      // The upload path remains available if status lookup is temporarily unavailable.
    });
    return () => { active = false; };
  }, [isOpen, accessToken]);

  useEffect(() => {
    if (step !== 'scanning') return undefined;
    const interval = window.setInterval(() => {
      setScanMessageIndex((current) => (current + 1) % SCAN_MESSAGES.length);
    }, 950);
    return () => window.clearInterval(interval);
  }, [step]);

  useEffect(() => () => {
    if (outputUrl) URL.revokeObjectURL(outputUrl);
  }, [outputUrl]);

  async function releaseCredit(orderId) {
    if (!orderId || !accessToken) return;
    try {
      await postCreditAction(accessToken, { action: 'release', orderId });
    } catch {
      // A reservation expires automatically and can be recovered by the same Telegram account.
    }
  }

  async function handleClose() {
    if (busy) return;
    if (reservedOrderId && creditRequired && step !== 'done') {
      await releaseCredit(reservedOrderId);
      setReservedOrderId('');
      setCreditRequired(false);
      setAvailableCreditOrderId(reservedOrderId);
    }
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    setOutputUrl('');
    setOutputBlob(null);
    if (step === 'ready') setStep('review');
    onClose?.();
  }

  async function reserveCredit(orderId = '') {
    if (!accessToken) throw new Error('Сессия истекла. Откройте приложение через Telegram.');
    const result = await postCreditAction(accessToken, {
      action: 'reserve',
      ...(orderId ? { orderId } : {}),
    });
    const reservedId = result.credit?.orderId || orderId;
    if (!reservedId) throw new Error('Не удалось связать оплаченный экспорт с заказом.');
    setReservedOrderId(reservedId);
    setAvailableCreditOrderId(reservedId);
    setCreditRequired(true);
    return reservedId;
  }

  async function preparePhoto({ paidPurchase = false, orderId = '' } = {}) {
    if (prepareRunRef.current) return;
    if (!inspection || !file) {
      setError('Сначала загрузите фотографию и завершите проверку.');
      return;
    }
    prepareRunRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    setStep('preparing');
    let reservedId = '';
    try {
      if (paidPurchase) reservedId = await reserveCredit(orderId || availableCreditOrderId);
      const blob = await onExport?.({
        purchaseConfirmed: Boolean(paidPurchase),
        skipProfileSlotClaim: Boolean(paidPurchase),
      });
      if (!(blob instanceof Blob) || blob.type !== 'image/jpeg' || blob.size > 240000) {
        throw new Error('Не удалось подготовить JPEG до 240 КБ. Проверьте исходное фото и повторите попытку.');
      }
      if (outputUrl) URL.revokeObjectURL(outputUrl);
      setOutputBlob(blob);
      setOutputUrl(URL.createObjectURL(blob));
      setStep('ready');
      setNotice('Файл сформирован. Сохраните его на устройство, чтобы завершить разовый экспорт.');
    } catch (reason) {
      if (reservedId) {
        await releaseCredit(reservedId);
        setReservedOrderId('');
        setCreditRequired(false);
        setAvailableCreditOrderId(reservedId);
      }
      setError(reason?.message || 'Не удалось подготовить файл.');
      setStep('review');
    } finally {
      setBusy(false);
      prepareRunRef.current = false;
    }
  }

  async function pollPaidCredit(orderId) {
    for (let attempt = 0; attempt < 18; attempt += 1) {
      const result = await postCreditAction(accessToken, { action: 'status' });
      if (result.credit?.orderId === orderId && ['available', 'reserved'].includes(result.credit.status)) {
        setAvailableCreditOrderId(orderId);
        setPendingPaymentOrderId('');
        await preparePhoto({ paidPurchase: true, orderId });
        return true;
      }
      await sleep(850);
    }
    setPendingPaymentOrderId(orderId);
    setError('Telegram ещё не завершил выдачу экспорта. Проверьте статус чуть позже — повторно оплачивать заказ не нужно.');
    setStep('review');
    return false;
  }

  async function buySingleExport() {
    if (busy) return;
    if (!PAYMENTS_UI_ENABLED) {
      setError('Оплата временно отключена до завершения проверки Telegram Stars.');
      return;
    }
    if (!isTelegramMiniApp || !window.Telegram?.WebApp?.openInvoice) {
      setError('Оплата доступна при открытии DV Navigator внутри Telegram.');
      return;
    }
    if (!session?.access_token) {
      setError('Не удалось подтвердить сессию. Закройте Mini App и откройте его снова через бота.');
      return;
    }
    if (!termsAccepted) {
      setError('Подтвердите условия цифрового продукта перед оплатой.');
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    triggerHaptic();
    let orderId = '';
    try {
      const response = await fetch('/api/telegram/stars/invoice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token,
        },
        body: JSON.stringify({ productKey: 'photo_export_149', termsAccepted: true }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok || !payload?.invoiceUrl || !payload?.orderId) {
        throw new Error(payload?.error || 'Не удалось создать счёт Telegram Stars.');
      }
      orderId = payload.orderId;
      window.Telegram.WebApp.openInvoice(payload.invoiceUrl, async (status) => {
        if (paidCallbackRef.current) return;
        paidCallbackRef.current = true;
        if (status === 'paid' || status === 'pending') {
          setNotice(status === 'paid'
            ? 'Оплата подтверждена. Проверяем выдачу разового экспорта…'
            : 'Telegram ещё обрабатывает платёж. Проверяем статус заказа…');
          setBusy(true);
          try {
            await pollPaidCredit(orderId);
          } catch (reason) {
            setPendingPaymentOrderId(orderId);
            setStep('review');
            setError(reason?.message || 'Статус платежа пока не обновился. Проверьте его чуть позже.');
          } finally {
            setBusy(false);
            paidCallbackRef.current = false;
          }
          return;
        }
        if (status === 'cancelled' || status === 'failed') {
          await cancelPendingStarsOrder(orderId, session.access_token);
          setPendingPaymentOrderId('');
          setBusy(false);
          paidCallbackRef.current = false;
          setError(status === 'cancelled'
            ? 'Оплата отменена. Счёт закрыт, повторная покупка не списывает средства.'
            : 'Telegram не завершил платёж. Повторите попытку, когда будете готовы.');
          return;
        }
        setPendingPaymentOrderId(orderId);
        setStep('review');
        setBusy(false);
        paidCallbackRef.current = false;
        setError('Telegram пока не подтвердил результат платежа. Проверьте его позже — новый счёт пока не создавайте.');
      });
    } catch (reason) {
      if (orderId) await cancelPendingStarsOrder(orderId, session.access_token);
      setBusy(false);
      setError(reason?.message || 'Не удалось начать оплату.');
    }
  }

  async function checkExistingCredit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await postCreditAction(accessToken, { action: 'status' });
      if (!result.credit?.orderId) {
        setAvailableCreditOrderId('');
        throw new Error('Экспорт ещё не появился в аккаунте. Проверьте статус позже — повторно оплачивать заказ не нужно.');
      }
      setAvailableCreditOrderId(result.credit.orderId);
      setPendingPaymentOrderId('');
      await preparePhoto({ paidPurchase: true, orderId: result.credit.orderId });
    } catch (reason) {
      setError(reason?.message || 'Не удалось проверить оплату.');
    } finally {
      setBusy(false);
    }
  }

  async function deliverPhoto() {
    if (!outputBlob || busy) return;
    setBusy(true);
    setError('');
    try {
      let orderId = reservedOrderId;
      if (creditRequired) orderId = await reserveCredit(reservedOrderId || availableCreditOrderId);
      const delivered = await onDeliver?.(outputBlob, Boolean(creditRequired));
      if (delivered !== true) {
        if (orderId) {
          await releaseCredit(orderId);
          setReservedOrderId('');
          setAvailableCreditOrderId(orderId);
        }
        throw new Error('Сохранение не завершилось. Разовый экспорт не списан — повторите попытку.');
      }

      if (creditRequired && orderId) {
        let consumed = false;
        for (let attempt = 0; attempt < 3 && !consumed; attempt += 1) {
          try {
            await postCreditAction(accessToken, { action: 'consume', orderId });
            consumed = true;
          } catch {
            if (attempt < 2) await sleep(350 * (attempt + 1));
          }
        }
        if (!consumed) {
          setError('Файл уже передан, но сервер пока не подтвердил списание экспорта. Нажмите «Сохранить готовое фото» ещё раз, чтобы завершить синхронизацию.');
          setStep('ready');
          return;
        }
        setAvailableCreditOrderId('');
        setReservedOrderId('');
      }
      setStep('done');
      setNotice('Готово. JPEG 600×600 до 240 000 байт передан в меню сохранения устройства.');
    } catch (reason) {
      setError(reason?.message || 'Не удалось сохранить файл.');
    } finally {
      setBusy(false);
    }
  }

  if (!isOpen) return null;

  const checks = getInspectionChecks(inspection);
  const width = inspection?.width || inspection?.image?.naturalWidth || inspection?.image?.width || 0;
  const height = inspection?.height || inspection?.image?.naturalHeight || inspection?.image?.height || 0;
  const canExport = Boolean(inspection?.visualReport?.landmarks) && width >= 600 && height >= 600;
  const formatLabel = inspection?.assessment?.formatLabel || file?.type || 'Не определён';
  const technical = inspection?.technicalReport;
  const passCount = checks.filter((item) => item.status === 'pass').length;

  return (
    <div className="photo-check-sheet-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) void handleClose();
    }}>
      <section className="photo-check-sheet" role="dialog" aria-modal="true" aria-labelledby="photo-check-sheet-title">
        <div className="photo-check-sheet-grabber" aria-hidden="true" />
        <header className="photo-check-sheet-header">
          <div>
            <span className="photo-check-sheet-eyebrow">DV NAVIGATOR · PHOTO WORKBENCH</span>
            <h2 id="photo-check-sheet-title">Photo Check</h2>
            <p>Проверка и подготовка одного фото для анкеты DV</p>
          </div>
          <button type="button" className="photo-check-sheet-close" onClick={() => void handleClose()} aria-label="Закрыть" disabled={busy}>×</button>
        </header>

        <div className="photo-check-sheet-body">
          {step === 'upload' && (
            <div className="photo-check-upload">
              <div className="photo-check-upload-mark" aria-hidden="true">◎</div>
              <h3>Загрузите портрет</h3>
              <p>Используйте чёткую фотографию заявителя. Анализ выполняется локально в вашем браузере.</p>
              <button type="button" className="photo-check-primary" onClick={() => fileInputRef.current?.click()}>
                Выбрать фотографию
              </button>
              <span className="photo-check-muted">JPG, PNG или WebP · одно лицо · исходник от 600 × 600 px</span>
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/*" hidden onChange={(event) => {
                const selected = event.target.files?.[0];
                if (selected) void runInspection(selected);
                event.target.value = '';
              }} />
            </div>
          )}

          {step === 'scanning' && (
            <div className="photo-check-scanning">
              <div className="photo-check-scan-orbit"><span /><i /><b /></div>
              <span className="photo-check-status-label">ПРОВЕРКА В ПРОЦЕССЕ</span>
              <h3>{SCAN_MESSAGES[scanMessageIndex]}</h3>
              <p>{analysisProgress?.label || 'Анализируем фотографию в браузере…'}</p>
              <div className="photo-check-progress">
                <span className={Number.isFinite(analysisProgress?.percent) ? '' : 'is-indeterminate'} style={Number.isFinite(analysisProgress?.percent) ? { width: Math.max(2, Math.min(100, analysisProgress.percent)) + '%' } : undefined} />
              </div>
              <small>Проверка занимает несколько секунд. Результат появится после завершения анализа.</small>
            </div>
          )}

          {step === 'review' && inspection && (
            <>
              <div className="photo-check-preview-grid">
                <figure>
                  {inspection.objectUrl && <img src={inspection.objectUrl} alt="Исходная фотография" />}
                  <figcaption>ИСХОДНИК</figcaption>
                </figure>
                <figure className="is-locked">
                  {inspection.objectUrl && <img src={inspection.objectUrl} alt="Предпросмотр области будущего кадрирования" />}
                  <span className="photo-check-lock">PREVIEW</span>
                  <figcaption>ПОДГОТОВЛЕННЫЙ ФАЙЛ</figcaption>
                </figure>
              </div>

              <div className="photo-check-file-stats">
                <span><small>ФОРМАТ</small><strong>{formatLabel}</strong></span>
                <span><small>РАЗРЕШЕНИЕ</small><strong>{width && height ? width + ' × ' + height : 'Не определено'}</strong></span>
                <span><small>РАЗМЕР</small><strong>{formatBytes(file?.size)}</strong></span>
                <span><small>ТЕХНИЧЕСКИЙ ОТЧЁТ</small><strong>{Number.isFinite(technical?.passedCount) ? technical.passedCount + ' пройдено' : 'Часть пунктов вручную'}</strong></span>
              </div>

              <div className="photo-check-findings">
                <div className="photo-check-section-title">
                  <h3>Результаты анализа</h3>
                  <span>{passCount} подтверждено</span>
                </div>
                {checks.length ? checks.map((item) => (
                  <div className={'photo-check-finding is-' + item.status} key={item.id}>
                    <span className="photo-check-finding-icon">{item.status === 'pass' ? '✓' : item.status === 'fail' ? '!' : '·'}</span>
                    <div><strong>{item.label}</strong><small>{item.detail}</small></div>
                    <em>{item.status === 'pass' ? 'OK' : item.status === 'fail' ? 'ПРОБЛЕМА' : 'СВЕРИТЬ'}</em>
                  </div>
                )) : (
                  <p className="photo-check-empty-note">Автоматическая проверка не дала достаточных данных. Сверьте композицию и требования вручную.</p>
                )}
              </div>

              <p className="photo-check-disclaimer">Подготовка включает только кадрирование, JPEG-конвертацию и сжатие строго до 240 000 байт. Ретушь лица и замена фона не выполняются. Автоматический отчёт не гарантирует принятие фото Госдепартаментом США.</p>

              {hasExistingAccess ? (
                <button type="button" className="photo-check-primary" disabled={!canExport || busy} onClick={() => void preparePhoto({ paidPurchase: false })}>
                  {busy ? 'Подготавливаем…' : 'Подготовить JPEG'}
                </button>
              ) : availableCreditOrderId ? (
                <button type="button" className="photo-check-primary" disabled={!canExport || busy} onClick={() => void preparePhoto({ paidPurchase: true, orderId: availableCreditOrderId })}>
                  {busy ? 'Проверяем оплату…' : 'Использовать оплаченный экспорт'}
                </button>
              ) : pendingPaymentOrderId ? (
                <>
                  <p className="photo-check-validation-note">Платёж ожидает подтверждения Telegram. Новый счёт пока не создавайте.</p>
                  <button type="button" className="photo-check-primary" disabled={busy} onClick={() => void checkExistingCredit()}>
                    {busy ? 'Проверяем…' : 'Проверить оплату'}
                  </button>
                </>
              ) : (
                <>
                  {!canExport && <p className="photo-check-validation-note">Экспорт доступен, когда система распознала лицо и исходник имеет размер не менее 600 × 600 px.</p>}
                  <label className="photo-check-terms">
                    <input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} />
                    <span>Я принимаю <a href="/terms" target="_blank" rel="noreferrer">условия цифрового продукта</a>. Это разовая покупка без автопродления.</span>
                  </label>
                  <button type="button" className="photo-check-primary" disabled={!PAYMENTS_UI_ENABLED || !canExport || !termsAccepted || busy} onClick={() => void buySingleExport()}>
                    {busy ? 'Открываем оплату…' : PAYMENTS_UI_ENABLED ? 'Разблокировать экспорт · 149 ⭐' : 'Оплата временно отключена'}
                  </button>
                  <span className="photo-check-muted">Один готовый JPEG · один экспорт · 149 Telegram Stars</span>
                  {!PAYMENTS_UI_ENABLED && <p className="photo-check-validation-note">Покупка станет доступна после проверки полного платёжного сценария Telegram Stars.</p>}
                </>
              )}
              {availableCreditOrderId && !hasExistingAccess && (
                <button type="button" className="photo-check-link-button" disabled={!canExport || busy} onClick={() => void checkExistingCredit()}>
                  Проверить статус экспорта
                </button>
              )}
              <button type="button" className="photo-check-secondary" disabled={busy} onClick={() => fileInputRef.current?.click()}>Выбрать другое фото</button>
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/*" hidden onChange={(event) => {
                const selected = event.target.files?.[0];
                if (selected) void runInspection(selected);
                event.target.value = '';
              }} />
            </>
          )}

          {step === 'preparing' && (
            <div className="photo-check-scanning">
              <div className="photo-check-scan-orbit"><span /><i /><b /></div>
              <span className="photo-check-status-label">ФОРМИРУЕМ ФАЙЛ</span>
              <h3>Подготавливаем JPEG</h3>
              <p>Кадрируем фотографию, приводим её к 600 × 600 px и проверяем фактический размер файла.</p>
              <div className="photo-check-progress"><span className="is-indeterminate" /></div>
            </div>
          )}

          {step === 'ready' && outputUrl && (
            <div className="photo-check-ready">
              <div className="photo-check-ready-preview"><img src={outputUrl} alt="Готовая фотография 600 на 600 пикселей" /></div>
              <span className="photo-check-success-label">ФАЙЛ ПРОВЕРЕН</span>
              <h3>Ваш JPEG готов</h3>
              <div className="photo-check-output-spec">
                <strong>600 × 600 px</strong><strong>{formatBytes(outputBlob?.size)}</strong><strong>JPEG</strong>
              </div>
              <p>Сохранение или передача файла завершит разовый экспорт.</p>
              <button type="button" className="photo-check-primary" disabled={busy} onClick={() => void deliverPhoto()}>
                {busy ? 'Сохраняем…' : 'Сохранить готовое фото'}
              </button>
              <button type="button" className="photo-check-secondary" disabled={busy} onClick={() => void handleClose()}>Позже</button>
            </div>
          )}

          {step === 'done' && (
            <div className="photo-check-ready">
              <div className="photo-check-done-mark">✓</div>
              <span className="photo-check-success-label">ЭКСПОРТ ЗАВЕРШЁН</span>
              <h3>Файл передан</h3>
              <p>Проверьте папку загрузок или выберите «Сохранить в Файлы» в системном меню устройства.</p>
              <button type="button" className="photo-check-primary" onClick={() => void handleClose()}>Готово</button>
            </div>
          )}

          {notice && step !== 'done' && <p className="photo-check-notice" role="status">{notice}</p>}
          {error && <p className="photo-check-error" role="alert">{error}</p>}
        </div>
      </section>
    </div>
  );
}
