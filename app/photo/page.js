'use client';

import { useEffect, useRef, useState } from 'react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import QuickPurchasePanel from '../components/QuickPurchasePanel';
import {
  buildPhotoAnalysisInsights,
  buildPhotoExportAudit,
  canDownloadPhotoExport,
  evaluatePhotoMetadata,
  getPhotoCropPlan,
  PHOTO_MAX_BYTES,
  PHOTO_MANUAL_CHECKS as PHOTO_SELF_CHECKS,
  getPhotoFileAssessment,
  getPhotoResultStatus,
  evaluatePhotoVisual,
} from '../../lib/photo-checker.mjs';
import { analyzeDvSmartPhoto } from '../../lib/dv-smart-photo-validator.mjs';
import { Icon } from '../components/AppUi';

function NativeSpinner({ label }) {
  return (
    <div className="loading-view fade-scale-in" role="status" aria-live="polite">
      <span className="native-spinner" aria-hidden="true" />
      {label && <span>{label}</span>}
    </div>
  );
}

async function inspectBrowserPhotoFile(file) {
  const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const assessment = getPhotoFileAssessment({ headerBytes, sizeBytes: file.size, mimeType: file.type, fileName: file.name });
  let objectUrl = '';
  let image = null;
  try {
    if (assessment.canDecode) {
      objectUrl = URL.createObjectURL(file);
      image = await new Promise(resolve => {
        const candidate = new Image();
        candidate.onload = () => resolve(candidate);
        candidate.onerror = () => resolve(null);
        candidate.src = objectUrl;
      });
      if (!image) { URL.revokeObjectURL(objectUrl); objectUrl = ''; }
    }
    const technicalReport = evaluatePhotoMetadata({
      jpegSignature: assessment.isJpeg,
      sizeBytes: file.size,
      width: image?.naturalWidth || null,
      height: image?.naturalHeight || null,
      readable: Boolean(image),
    });
    const analysis = image ? await analyzeDvSmartPhoto({
      image, fileName: file.name || '', fileSizeBytes: file.size, jpegSignature: assessment.isJpeg,
    }) : null;
    const visualReport = analysis?.visualReport || evaluatePhotoVisual({ faceDetectionAvailable: false });
    const note = !assessment.canDecode
      ? assessment.issue
      : !image
        ? 'Файл распознан как изображение, но браузер не смог его декодировать. Возможно, файл повреждён или формат не поддерживается этим устройством.'
        : assessment.isJpeg
          ? (analysis?.message || 'AI-анализ выполнен.')
          : assessment.note + ' AI-анализ выполнен для предварительной оценки.';
    return { objectUrl, image, assessment, technicalReport: analysis?.technicalReport || technicalReport, visualReport, note };
  } catch (error) {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function buildFamilyPhotoResult(file, index, inspection) {
  const technical = inspection.technicalReport;
  const visual = inspection.visualReport;
  const overallStatus = getPhotoResultStatus({
    technicalStatus: technical?.technicalStatus,
    visualStatus: visual?.visualStatus,
    warningCount: visual?.warningCount || 0,
    unknownCount: visual?.unknownCount || 0,
  });
  return {
    id: index + '-' + (file.name || 'photo'),
    name: file.name || ('Фото ' + (index + 1)),
    formatLabel: inspection.assessment.formatLabel,
    size: file.size,
    width: inspection.image?.naturalWidth || null,
    height: inspection.image?.naturalHeight || null,
    overallStatus,
    technicalStatus: technical?.technicalStatus || 'fail',
    technicalPassed: technical?.passedCount || 0,
    technicalTotal: technical?.checks?.length || 0,
    visualStatus: visual?.visualStatus || 'unknown',
    visualPassed: visual?.passedCount || 0,
    visualTotal: visual?.checks?.length || 0,
    visualWarnings: visual?.warningCount || 0,
    visualUnknown: visual?.unknownCount || 0,
    checks: visual?.checks || [],
    note: inspection.note,
    technicalIssues: (technical?.checks || []).filter(item => !item.passed).map(item => item.detail),
  };
}

export default function PhotoPage() {
  const { hasPhotoPassAccess, hasPremiumAccess } = useGlobal();

  const [photoResult, setPhotoResult] = useState(null);
  const [photoMeta, setPhotoMeta] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [photoVisualReport, setPhotoVisualReport] = useState(null);
  const [photoVisionMessage, setPhotoVisionMessage] = useState('');
  const [photoExportUrl, setPhotoExportUrl] = useState('');
  const [photoExportBlob, setPhotoExportBlob] = useState(null);
  const [photoDownloadMessage, setPhotoDownloadMessage] = useState('');
  const [photoExportMeta, setPhotoExportMeta] = useState(null);
  const [photoExportMessage, setPhotoExportMessage] = useState('');
  const [photoExportBusy, setPhotoExportBusy] = useState(false);
  const photoExportRunRef = useRef(false);
  const [photoSelfChecks, setPhotoSelfChecks] = useState([]);
  const [photoInspectionBusy, setPhotoInspectionBusy] = useState(false);
  const [photoBatchResults, setPhotoBatchResults] = useState([]);
  const [photoBatchBusy, setPhotoBatchBusy] = useState(false);
  const [photoBatchTotal, setPhotoBatchTotal] = useState(0);
  const [photoBatchMessage, setPhotoBatchMessage] = useState('');
  const singleInspectionRef = useRef(false);
  const photoBatchRunRef = useRef(false);
  const photoBatchCancelRef = useRef(false);
  const photoBatchFilesRef = useRef([]);

  const photoExportAudit = photoExportMeta?.technicalReport
    ? buildPhotoExportAudit({
      technicalReport: photoExportMeta.technicalReport,
      visualReport: photoExportMeta.visualReport,
      compressionRatio: photoExportMeta.compressionRatio,
      manualChecks: photoSelfChecks,
    })
    : null;
  const photoExportDownloadAllowed = photoExportAudit
    ? canDownloadPhotoExport({ audit: photoExportAudit, compressionRatio: photoExportMeta.compressionRatio })
    : false;
  const photoBatchSummary = photoBatchResults.reduce((summary, item) => {
    summary[item.overallStatus || 'review'] += 1;
    return summary;
  }, { pass: 0, 'technical-warning': 0, warning: 0, review: 0 });

  useEffect(() => {
    if (!photoPreviewUrl) return undefined;
    return () => URL.revokeObjectURL(photoPreviewUrl);
  }, [photoPreviewUrl]);

  useEffect(() => {
    if (!photoExportUrl) return undefined;
    return () => URL.revokeObjectURL(photoExportUrl);
  }, [photoExportUrl]);

  async function inspectPhoto(file) {
    if (!file || singleInspectionRef.current) return;
    singleInspectionRef.current = true;
    setPhotoResult(null); setPhotoMeta(null); setPhotoVisualReport(null); setPhotoVisionMessage('');
    setPhotoExportUrl(''); setPhotoExportBlob(null); setPhotoDownloadMessage(''); setPhotoExportMeta(null);
    setPhotoExportMessage(''); setPhotoSelfChecks([]); setPhotoPreviewUrl('');
    setPhotoInspectionBusy(true);
    try {
      const inspection = await inspectBrowserPhotoFile(file);
      setPhotoMeta({
        name: file.name || 'Фотография',
        size: file.size,
        type: file.type || 'не определён',
        format: inspection.assessment.format,
        formatLabel: inspection.assessment.formatLabel,
        width: inspection.image?.naturalWidth || null,
        height: inspection.image?.naturalHeight || null,
        readable: Boolean(inspection.image),
      });
      setPhotoPreviewUrl(inspection.objectUrl);
      setPhotoResult(inspection.technicalReport);
      setPhotoVisualReport(inspection.visualReport);
      setPhotoVisionMessage(inspection.note);
    } catch (error) {
      setPhotoMeta({ name: file.name || 'Фотография', size: file.size, type: file.type || 'не определён', formatLabel: 'Не определён', readable: false });
      setPhotoResult({
        technicalStatus: 'fail',
        passedCount: 0,
        checks: [{ id: 'read', label: 'Чтение файла', passed: false, detail: error?.message || 'Не удалось прочитать файл.' }],
      });
      setPhotoVisualReport(evaluatePhotoVisual({ faceDetectionAvailable: false }));
      setPhotoVisionMessage(error?.message || 'Не удалось обработать файл.');
    } finally {
      setPhotoInspectionBusy(false);
      singleInspectionRef.current = false;
    }
  }

  async function inspectPhotoBatch(files) {
    if (!hasPremiumAccess || photoBatchRunRef.current) return;
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;
    const limitedFiles = selectedFiles.slice(0, 8);
    photoBatchRunRef.current = true;
    photoBatchCancelRef.current = false;
    photoBatchFilesRef.current = limitedFiles;
    setPhotoBatchResults([]);
    setPhotoBatchTotal(limitedFiles.length);
    setPhotoBatchMessage(selectedFiles.length > limitedFiles.length
      ? 'Выбраны первые 8 файлов. Проверка выполняется последовательно.'
      : 'Проверяем фотографии по единому алгоритму. Анализ выполняется на устройстве.');
    setPhotoBatchBusy(true);
    const results = [];
    try {
      for (let index = 0; index < limitedFiles.length; index += 1) {
        if (photoBatchCancelRef.current) break;
        const file = limitedFiles[index];
        let inspection = null;
        try {
          inspection = await inspectBrowserPhotoFile(file);
          results.push(buildFamilyPhotoResult(file, index, inspection));
        } catch (error) {
          results.push({
            id: index + '-' + (file.name || 'photo'),
            name: file.name || ('Фото ' + (index + 1)),
            formatLabel: 'Не определён',
            size: file.size,
            overallStatus: 'technical-warning',
            technicalStatus: 'fail',
            technicalPassed: 0,
            technicalTotal: 4,
            visualStatus: 'unknown',
            visualPassed: 0,
            visualTotal: 0,
            visualWarnings: 0,
            visualUnknown: 0,
            checks: [],
            note: error?.message || 'Ошибка браузера при чтении файла.',
            technicalIssues: ['Не удалось выполнить предварительную проверку файла.'],
          });
        } finally {
          if (inspection?.objectUrl) URL.revokeObjectURL(inspection.objectUrl);
        }
        setPhotoBatchResults([...results]);
      }
      setPhotoBatchMessage(photoBatchCancelRef.current
        ? 'Проверка остановлена. Обработано ' + results.length + ' из ' + limitedFiles.length + ' фото.'
        : 'Проверка завершена: ' + results.length + ' фото.');
    } finally {
      setPhotoBatchBusy(false);
      photoBatchRunRef.current = false;
      photoBatchCancelRef.current = false;
    }
  }

  async function retryPhotoBatchItem(index) {
    if (!hasPremiumAccess || photoBatchRunRef.current) return;
    const file = photoBatchFilesRef.current[index];
    if (!file) return;
    photoBatchRunRef.current = true;
    setPhotoBatchBusy(true);
    setPhotoBatchMessage('Повторно проверяем ' + (file.name || 'фото') + '…');
    let inspection = null;
    try {
      inspection = await inspectBrowserPhotoFile(file);
      const nextResult = buildFamilyPhotoResult(file, index, inspection);
      setPhotoBatchResults(current => current.map((item, itemIndex) => itemIndex === index ? nextResult : item));
      setPhotoBatchMessage('Повторная проверка завершена: ' + (file.name || 'фото') + '.');
    } catch (error) {
      setPhotoBatchMessage(error?.message || 'Не удалось повторить проверку этого фото.');
    } finally {
      if (inspection?.objectUrl) URL.revokeObjectURL(inspection.objectUrl);
      setPhotoBatchBusy(false);
      photoBatchRunRef.current = false;
    }
  }

  async function downloadDvPhoto() {
    if (!hasPhotoPassAccess) { setPhotoDownloadMessage('Экспорт доступен в тарифе Photo Pass или выше.'); return; }
    if (!photoExportDownloadAllowed) {
      setPhotoDownloadMessage('Сохранение пока недоступно. Завершите ручную сверку и устраните предупреждения в аудите.');
      return;
    }
    const blob = photoExportBlob;
    if (!blob) { setPhotoDownloadMessage('Сначала сформируйте фотографию.'); return; }
    const file = new File([blob], 'dv-photo-600x600.jpg', { type: 'image/jpeg', lastModified: Date.now() });
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        let canShareFiles = true;
        if (typeof navigator.canShare === 'function') canShareFiles = navigator.canShare({ files: [file] });
        if (canShareFiles) { await navigator.share({ files: [file], title: 'DV photo', text: 'Готовая фотография' }); setPhotoDownloadMessage('Открылось системное меню.'); return; }
      }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = objectUrl; link.download = 'dv-photo-600x600.jpg'; link.style.display = 'none'; document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      setPhotoDownloadMessage('Файл сохранён.');
    } catch (error) { setPhotoDownloadMessage(error?.name === 'AbortError' ? 'Сохранение отменено.' : 'Не удалось открыть меню.'); }
  }

  async function exportDvPhoto() {
    if (!hasPhotoPassAccess) {
      setPhotoExportMessage('Формирование файла доступно в тарифе Photo Pass или выше.');
      return;
    }
    if (photoExportRunRef.current) return;

    photoExportRunRef.current = true;
    setPhotoExportBusy(true);
    setPhotoExportMessage('');
    setPhotoExportUrl('');
    setPhotoExportBlob(null);
    setPhotoDownloadMessage('');
    setPhotoExportMeta(null);
    setPhotoSelfChecks([]);

    try {
      if (!photoPreviewUrl || !photoMeta?.readable || !photoVisualReport?.landmarks) {
        throw new Error('Нужно распознать одно лицо.');
      }
      if (photoMeta.width < 600 || photoMeta.height < 600) {
        throw new Error('Исходник меньше 600 px.');
      }

      const image = await new Promise((resolve, reject) => {
        const loaded = new Image();
        loaded.onload = () => resolve(loaded);
        loaded.onerror = () => reject(new Error('Не удалось переоткрыть фото.'));
        loaded.src = photoPreviewUrl;
      });
      const crop = getPhotoCropPlan(
        photoVisualReport.landmarks,
        image.naturalWidth,
        image.naturalHeight,
        photoVisualReport.segmentation
      );
      if (!crop) throw new Error('Не хватает фона вокруг головы.');

      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 600;
      const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
      if (!context) throw new Error('Браузер не поддерживает JPEG.');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 600, 600);
      context.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, 600, 600);

      let outputBlob = null;
      let outputQuality = 0.94;
      for (const quality of [0.94, 0.9, 0.86, 0.82, 0.78, 0.74, 0.7]) {
        outputBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        outputQuality = quality;
        if (outputBlob && outputBlob.size <= PHOTO_MAX_BYTES) break;
      }
      if (!outputBlob || outputBlob.size > PHOTO_MAX_BYTES) {
        throw new Error('Не удалось сжать до 240 kB.');
      }

      const header = new Uint8Array(await outputBlob.slice(0, 3).arrayBuffer());
      const jpegSignature = header.length === 3
        && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
      const technicalReport = evaluatePhotoMetadata({
        jpegSignature,
        sizeBytes: outputBlob.size,
        width: 600,
        height: 600,
        readable: true,
      });
      if (technicalReport.technicalStatus !== 'pass') {
        throw new Error('Файл не прошёл финальную техническую автопроверку.');
      }

      const auditUrl = URL.createObjectURL(outputBlob);
      let exportedImage;
      try {
        exportedImage = await new Promise((resolve, reject) => {
          const loaded = new Image();
          loaded.onload = () => resolve(loaded);
          loaded.onerror = () => reject(new Error('Ошибка чтения готового JPEG при повторном аудите.'));
          loaded.src = auditUrl;
        });
      } finally {
        URL.revokeObjectURL(auditUrl);
      }

      const outputAnalysis = await analyzeDvSmartPhoto({
        image: exportedImage,
        fileName: 'dv-photo-600x600.jpg',
        fileSizeBytes: outputBlob.size,
        jpegSignature: true,
      });
      const compressionRatio = (600 * 600 * 3) / outputBlob.size;
      const nextPreviewUrl = URL.createObjectURL(outputBlob);
      setPhotoExportBlob(outputBlob);
      setPhotoExportUrl(nextPreviewUrl);
      setPhotoExportMeta({
        size: outputBlob.size,
        quality: outputQuality,
        width: 600,
        height: 600,
        compressionRatio,
        technicalReport: outputAnalysis.technicalReport,
        visualReport: outputAnalysis.visualReport,
      });
      setPhotoExportMessage('');
    } catch (error) {
      setPhotoExportMessage(error?.message || 'Ошибка обработки.');
    } finally {
      setPhotoExportBusy(false);
      photoExportRunRef.current = false;
    }
  }

  function togglePhotoSelfCheck(checkId) { triggerHaptic(); setPhotoSelfChecks(current => current.includes(checkId) ? current.filter(item => item !== checkId) : [...current, checkId]); }
  function resetPhotoCheck() {
    triggerHaptic();
    setPhotoResult(null); setPhotoMeta(null); setPhotoPreviewUrl(''); setPhotoVisualReport(null); setPhotoVisionMessage('');
    setPhotoExportUrl(''); setPhotoExportBlob(null); setPhotoDownloadMessage(''); setPhotoExportMeta(null);
    setPhotoExportMessage(''); setPhotoSelfChecks([]);
  }


  const photoLandmarks = photoVisualReport?.landmarks;
  const photoAnalysisInsights = photoVisualReport ? buildPhotoAnalysisInsights(photoVisualReport) : null;

  return (
<div className="fullscreen-wizard service-workspace service-workspace--photo">
            <div className="wizard-header-native service-page-heading">
              <h2>DV Smart Photo Validator</h2>
              <p>Локальный AI-анализ лица, позы, волос, фона и качества фото</p>
            </div>
            
            <div className="native-source-links" aria-label="Официальные требования к фотографии">
              <a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html" target="_blank" rel="noreferrer">Официальные требования к фото <Icon name="arrow" size={14}/></a>
              <a href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html" target="_blank" rel="noreferrer">Шаблон композиции и размера головы <Icon name="arrow" size={14}/></a>
            </div>
            <div key={photoMeta ? "photo-review" : "photo-upload"} className="wizard-step-container fade-slide-up">
              {!photoMeta ? (
                <>
                  <label className="photo-dropzone">
                    <div className="photo-dropzone-icon"><Icon name="camera" size={28}/></div>
                    <strong>Загрузить фотографию</strong>
                    <p>JPEG, минимум 600x600 px, до 240 Кб</p>
                    <input type="file" accept="image/*" disabled={photoInspectionBusy} onChange={e => { inspectPhoto(e.target.files?.[0]); e.target.value = ''; }}/>
                  </label>
                  
                  <section className="photo-batch-card" aria-label="Семейная проверка фото">
                    <div className="photo-batch-card-heading">
                      <span className="list-icon"><Icon name="users" size={19}/></span>
                      <span><strong>Семейный режим</strong><small>До 8 фотографий одновременно · одна локальная проверка на каждого</small></span>
                    </div>
                    {hasPremiumAccess ? (
                      <label className="native-list-item">
                        <div className="list-icon"><Icon name="upload" size={18}/></div>
                        <div className="list-body"><strong>Выбрать фотографии семьи</strong><span>Изображения · до 8 файлов · для DV-подачи итоговый файл должен быть JPEG</span></div>
                        <Icon name="arrow" size={16} className="chevron"/>
                        <input type="file" accept="image/*" multiple disabled={photoBatchBusy} style={{ display: 'none' }} onChange={e => { inspectPhotoBatch(e.target.files); e.target.value = ''; }}/>
                      </label>
                    ) : (
                      <QuickPurchasePanel
                        title="Проверка всей семьи"
                        description="Пакетная проверка до 8 фотографий доступна в тарифе «Семейный и полный доступ»."
                        products={[{ productKey: 'premium_30d', title: 'Семейный и полный доступ', price: 399, buttonLabel: 'Открыть за 399 ⭐', featured: true }]}
                      />
                    )}
                  </section>
                  <div className="native-list-group">
                    <a className="native-list-item" href="https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html" target="_blank" rel="noreferrer">
                      <div className="list-icon"><Icon name="book" size={18}/></div>
                      <div className="list-body"><strong>Официальные требования</strong><span>Шаблон композиции Госдепартамента</span></div>
                      <Icon name="arrow" size={16} className="chevron" />
                    </a>
                  </div>

                  {photoBatchBusy && <NativeSpinner label={`Проверяем семейные фотографии… ${photoBatchResults.length} из ${photoBatchTotal}`} />}
                  {photoBatchBusy && <button type="button" className="btn-secondary" onClick={() => { photoBatchCancelRef.current = true; setPhotoBatchMessage('Останавливаем текущую фотографию…'); }}>Остановить очередь</button>}
                  {photoBatchMessage && <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--muted)' }}>{photoBatchMessage}</p>}
                  
                  {photoBatchResults.length > 0 && <section className="photo-family-results" aria-labelledby="photo-family-results-title">
                    <div className="photo-family-results-heading">
                      <div><span className="photo-family-eyebrow">DV SMART PHOTO VALIDATOR</span><h3 id="photo-family-results-title">Результаты семьи</h3></div>
                      <span className="photo-family-count">{photoBatchResults.length} / {photoBatchTotal}</span>
                    </div>
                    <div className="photo-family-result-list">
                      {photoBatchResults.map((item, index) => {
                        const passed = item.overallStatus === 'pass';
                        const statusLabels = {
                          pass: 'Готово',
                          'technical-warning': 'Техническая ошибка',
                          warning: 'Есть замечания',
                          review: 'Ручная сверка',
                        };
                        const hasIssues = (item.technicalIssues?.length || 0) > 0;
                        return <article className={`photo-family-result-card ${passed ? 'is-pass' : 'needs-review'} status-${item.overallStatus}`} key={item.id}>
                          <div className="photo-family-result-top">
                            <div className="photo-family-person">
                              <span className="photo-family-avatar">{index + 1}</span>
                              <div><span className="photo-family-person-label">ЗАЯВИТЕЛЬ {index + 1}</span><strong>{item.name}</strong></div>
                            </div>
                            <span className={`photo-family-status ${passed ? 'is-pass' : 'needs-review'}`}><i aria-hidden="true"/>{statusLabels[item.overallStatus] || 'Ручная сверка'}</span>
                          </div>
                          <div className="photo-family-metrics">
                            <span><small>Техника</small><strong>{item.technicalPassed}/{item.technicalTotal}</strong></span>
                            <span><small>AI-анализ</small><strong>{item.visualPassed}/{item.visualTotal}</strong><em>{item.visualWarnings} предупреждений · {item.visualUnknown} не определено</em></span>
                          </div>
                          <p className="photo-family-note">{item.formatLabel || 'Формат не определён'} · {item.size ? (item.size / 1000).toFixed(1) + ' kB' : 'размер неизвестен'}{item.width && item.height ? ' · ' + item.width + '×' + item.height + ' px' : ''}</p>
                          {item.note && <p className="photo-family-note">{item.note}</p>}
                          {hasIssues && <div className="photo-family-issues"><strong>Технические замечания</strong>{item.technicalIssues?.map((detail, idx) => <p key={`tech-${idx}`}>{detail}</p>)}</div>}
                          {item.checks.length > 0 && <div className="photo-family-checks">
                            <h4>Результаты AI-проверки</h4>
                            {item.checks.map(check => <div className={`photo-family-check status-${check.status}`} key={check.id}>
                              <span className="photo-family-check-icon" aria-hidden="true">{check.status === 'pass' ? '✓' : check.status === 'warning' ? '!' : 'i'}</span>
                              <div><strong>{check.status === 'pass' ? 'Без замечаний' : check.status === 'warning' ? 'Предупреждение' : 'Нужна ручная проверка'}</strong><p>{check.label}</p><small>{check.detail}</small></div>
                            </div>)}
                          </div>}
                          <button type="button" className="btn-secondary" disabled={photoBatchBusy} onClick={() => retryPhotoBatchItem(index)}>Повторить проверку</button>
                        </article>;
                      })}
                    </div>
                    <div className="photo-family-summary" aria-label="Сводка результатов семьи">
                      <span>Готово: <strong>{photoBatchSummary.pass}</strong></span>
                      <span>Замечания: <strong>{photoBatchSummary.warning}</strong></span>
                      <span>Ручная сверка: <strong>{photoBatchSummary.review}</strong></span>
                      <span>Технические ошибки: <strong>{photoBatchSummary['technical-warning']}</strong></span>
                    </div>
                  </section>}
                </>
              ) : (
                <>
                  <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                    {photoPreviewUrl ? (
                      <div
                        className="photo-preview-wrap"
                        style={{
                          position: 'relative',
                          display: 'grid',
                          gridTemplateColumns: 'minmax(0, 1fr)',
                          justifyItems: 'center',
                          alignItems: 'center',
                          gap: 0,
                          width: '100%',
                          maxWidth: '360px',
                          aspectRatio: '1 / 1',
                          margin: '16px auto 24px',
                          padding: 0,
                          overflow: 'hidden',
                        }}
                      >
                        <img src={photoPreviewUrl} alt="Предпросмотр загруженной фотографии" style={{ display: 'block', width: '100%', height: '100%', minWidth: 0, borderRadius: '16px', objectFit: 'contain', boxShadow: 'var(--shadow-sm)' }} />
                        {photoLandmarks?.length >= 455 && photoMeta?.width && photoMeta?.height && (
                          <svg className="photo-landmark-overlay" viewBox={`0 0 ${photoMeta.width} ${photoMeta.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                            <line x1={photoLandmarks[33].x * photoMeta.width} y1={photoLandmarks[33].y * photoMeta.height} x2={photoLandmarks[263].x * photoMeta.width} y2={photoLandmarks[263].y * photoMeta.height}/>
                            <line x1={photoLandmarks[10].x * photoMeta.width} y1={photoLandmarks[10].y * photoMeta.height} x2={photoLandmarks[152].x * photoMeta.width} y2={photoLandmarks[152].y * photoMeta.height}/>
                            {Number.isFinite(photoVisualReport?.segmentation?.hairTopY) && <line className="photo-hair-top-line" x1={(photoVisualReport.segmentation.hairBandLeft ?? 0.2) * photoMeta.width} y1={photoVisualReport.segmentation.hairTopY * photoMeta.height} x2={(photoVisualReport.segmentation.hairBandRight ?? 0.8) * photoMeta.width} y2={photoVisualReport.segmentation.hairTopY * photoMeta.height}/>}
                            {[10, 152, 33, 263, 1].map(idx => <circle key={idx} cx={photoLandmarks[idx].x * photoMeta.width} cy={photoLandmarks[idx].y * photoMeta.height} r={Math.max(photoMeta.width * 0.009, 3)}/>)}
                          </svg>
                        )}
                      </div>
                    ) : (
                      <div style={{ width: 220, height: 220, background: 'var(--line)', borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' }}>
                         <Icon name="info" size={32} />
                      </div>
                    )}
                    <div style={{ marginTop: '12px' }}>
                       <strong style={{ display: 'block', fontSize: '16px' }}>{photoMeta.name}</strong>
                       <span style={{ fontSize: '13px', color: 'var(--muted)' }}>{(photoMeta.size / 1000).toFixed(1)} kB • {photoMeta.formatLabel || 'Формат не определён'} • {photoMeta.width || '?'}×{photoMeta.height || '?'} px</span>
                    </div>
                  </div>

                  {photoInspectionBusy && <p style={{ textAlign: 'center', fontWeight: '600', color: 'var(--brand-blue)' }}>Анализ изображения...</p>}

                  {photoResult && <>
                    <h3 style={{ fontSize: '20px', margin: '0 0 12px 16px', color: 'var(--ink)' }}>Технические требования</h3>
                    <div className="native-list-group">
                      {photoResult.checks.map(item => (
                        <div className="native-list-item" key={item.id}>
                          <div className="list-icon" style={{ background: item.passed ? 'rgba(52, 199, 89, 0.15)' : 'rgba(255, 59, 48, 0.15)', color: item.passed ? 'var(--success)' : 'var(--danger)' }}><Icon name={item.passed ? 'check' : 'info'} size={18}/></div>
                          <div className="list-body"><strong>{item.label}</strong><span>{item.detail}</span></div>
                        </div>
                      ))}
                    </div>
                  </>}

                  {photoVisualReport && <>
                    <h3 style={{ fontSize: '20px', margin: '32px 0 12px 16px', color: 'var(--ink)' }}>DV Smart — анализ композиции</h3>
                    <div className={`result-banner ${photoVisualReport.visualStatus === 'pass' ? 'success' : 'warning'}`}>
                      <div className="result-icon"><Icon name={photoVisualReport.visualStatus === 'pass' ? 'check' : 'info'} size={24}/></div>
                      <div className="result-content"><h3>{photoVisualReport.warningCount > 0 ? 'Есть замечания' : photoVisualReport.unknownCount > 0 ? 'Нужна ручная сверка' : 'Композиция в норме'}</h3><p>{photoVisionMessage || 'Проверьте предупреждения ниже'}</p></div>
                    </div>
                    {photoVisualReport.measurements && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(112px, 1fr))', gap: '8px', margin: '14px 0' }}>
                      {Number.isFinite(photoVisualReport.measurements.headHeightPct) && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>Голова с волосами</small><strong style={{ display: 'block', fontSize: '18px' }}>{photoVisualReport.measurements.headHeightPct.toFixed(1)}%</strong><small style={{ color: 'var(--muted)' }}>норма 50–69%</small></div>}
                      {Number.isFinite(photoVisualReport.measurements.eyeLinePct) && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>Линия глаз</small><strong style={{ display: 'block', fontSize: '18px' }}>{photoVisualReport.measurements.eyeLinePct.toFixed(1)}%</strong><small style={{ color: 'var(--muted)' }}>норма 56–69%</small></div>}
                      {Number.isFinite(photoVisualReport.measurements.centerOffsetPct) && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>Смещение центра</small><strong style={{ display: 'block', fontSize: '18px' }}>{photoVisualReport.measurements.centerOffsetPct.toFixed(1)}%</strong><small style={{ color: 'var(--muted)' }}>по горизонтали</small></div>}
                      {photoVisualReport.measurements.facePose && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>3D-поза головы</small><strong style={{ display: 'block', fontSize: '15px' }}>Y {Math.abs(photoVisualReport.measurements.facePose.yawDegrees).toFixed(1)}° · P {Math.abs(photoVisualReport.measurements.facePose.pitchDegrees).toFixed(1)}°</strong><small style={{ color: 'var(--muted)' }}>наклон {Math.abs(photoVisualReport.measurements.facePose.rollDegrees).toFixed(1)}°</small></div>}
                    </div>}
                    {photoAnalysisInsights && <div className="native-info-box" style={{ flexDirection: 'column' }}><strong style={{ fontSize: '15px' }}>{photoAnalysisInsights.headline}</strong><p>{photoAnalysisInsights.summary}</p></div>}

                    <div className="native-list-group">
                      {photoVisualReport.checks.map(item => (
                        <div className="native-list-item" key={item.id}>
                          <div className="list-body"><strong style={{ color: item.status === 'pass' ? 'var(--ink)' : 'var(--warning)' }}>{item.label}</strong><span>{item.detail}</span></div>
                        </div>
                      ))}
                    </div>
                  </>}

                  {!hasPhotoPassAccess && (
                    <QuickPurchasePanel
                      title="Диагноз бесплатный — готовый файл по доступу"
                      description="Техническая и визуальная проверка остаётся бесплатной. Экспорт 600×600 px, повторный аудит JPEG и скачивание открываются с Photo Pass."
                      products={[
                        { productKey: 'photo_pass_7d', title: '1 Готовое DV-фото', description: 'Одно фото · 7 дней доступа', price: 129, buttonLabel: 'Сформировать 1 фото · 129 ⭐' },
                        { productKey: 'premium_30d', title: 'Семейный и полный доступ', description: 'Экспорт без лимита · семья · AI · Библиотека', price: 399, buttonLabel: 'Семейный доступ · 399 ⭐', featured: true },
                      ]}
                    />
                  )}

                  {!hasPhotoPassAccess && <div className="photo-manual-review" style={{ marginTop: '32px' }}>
                    <h3 style={{ fontSize: '20px', margin: '0 0 16px 16px', color: 'var(--ink)' }}>Ручная сверка ({PHOTO_SELF_CHECKS.length} пунктов)</h3>
                    <p style={{ padding: '0 16px', fontSize: '13px', color: 'var(--muted)', marginBottom: '16px' }}>Отмечайте пункты после личной проверки оригинала. Для итогового файла потребуется отдельная сверка после кадрирования.</p>
                    {PHOTO_SELF_CHECKS.map(item => (
                      <label className="native-checkbox-label" key={item.id}>
                        <input type="checkbox" checked={photoSelfChecks.includes(item.id)} onChange={() => togglePhotoSelfCheck(item.id)} />
                        <span><b>{item.title}</b><small>{item.detail}</small></span>
                      </label>
                    ))}
                  </div>}

                  {photoExportUrl && photoExportMeta && <>
                     <div style={{ marginTop: '32px', padding: '24px', background: 'var(--surface)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--success)', textAlign: 'center' }}>
                        <h3 style={{ margin: '0 0 20px', color: 'var(--success)' }}>Файл DV подготовлен (600x600)</h3>
                        <div className="photo-before-after-grid">
                          <figure><img src={photoPreviewUrl} alt="Исходник"/><figcaption>Оригинал</figcaption></figure>
                          <figure><img src={photoExportUrl} alt="Кадрировано"/><figcaption>DV Формат (600x600)</figcaption></figure>
                        </div>
                        <p style={{ fontSize: '14px', color: 'var(--ink-soft)', marginTop: '20px' }}>{(photoExportMeta.size / 1000).toFixed(1)} Кб • JPEG • Качество {Math.round(photoExportMeta.quality * 100)}%</p>

                        <div className="photo-manual-review" style={{ marginTop: '24px', textAlign: 'left' }}>
                          <h3 style={{ fontSize: '20px', margin: '0 0 12px 0', color: 'var(--ink)' }}>Ручная сверка итогового файла ({PHOTO_SELF_CHECKS.length} пунктов)</h3>
                          <p style={{ fontSize: '13px', color: 'var(--muted)', marginBottom: '16px' }}>Проверьте именно кадрированную фотографию справа, а не только оригинал. Сверяйте каждое условие и отмечайте его только после осмотра.</p>
                          {PHOTO_SELF_CHECKS.map(item => (
                            <label className="native-checkbox-label" key={item.id}>
                              <input type="checkbox" checked={photoSelfChecks.includes(item.id)} onChange={() => togglePhotoSelfCheck(item.id)} />
                              <span><b>{item.title}</b><small>{item.detail}</small></span>
                            </label>
                          ))}
                        </div>
                        
                        {photoExportDownloadAllowed ? (
                           <button className="btn-primary" style={{ width: '100%', marginTop: '20px', minHeight: '52px', borderRadius: '14px', background: 'var(--brand-blue)', color: '#fff', border: 'none', fontWeight: '600' }} onClick={downloadDvPhoto}>Сохранить фото</button>
                        ) : <p style={{ fontSize: '13px', color: 'var(--warning)', marginTop: '16px' }}>Сохранение пока закрыто: завершите ручную сверку и устраните автоматические предупреждения.</p>}
                        {photoDownloadMessage && <p style={{ fontSize: '13px', color: 'var(--success)', marginTop: '12px' }}>{photoDownloadMessage}</p>}
                     </div>

                     <div className="photo-export-audit" style={{ marginTop: '24px' }}>
                       <div className="photo-export-audit-heading"><h3>Повторный аудит готового JPEG</h3><strong className={`audit-status status-${photoExportAudit?.finalStatus || 'review'}`}>{photoExportAudit?.finalStatus === 'pass' ? 'Все проверки завершены' : photoExportAudit?.finalStatus === 'warning' ? 'Есть автоматические замечания' : 'Нужна ручная сверка'}</strong></div>
                       <div className="photo-audit-summary"><span><b>{photoExportAudit?.passedCount ?? 0}</b> без замечаний</span><span><b>{photoExportAudit?.warningCount ?? 0}</b> предупреждений</span><span><b>{photoExportAudit?.unknownCount ?? 0}</b> не определено</span><span><b>{photoExportMeta.compressionRatio?.toFixed(1) || '—'}:1</b> сжатие JPEG</span></div>
                       <p className="photo-audit-note">Ручная сверка: <strong>{photoExportAudit?.manualReview.completedCount ?? 0}/{photoExportAudit?.manualReview.totalCount ?? PHOTO_SELF_CHECKS.length}</strong>. Отметки пересчитываются сразу; статус выше обновляется без повторного AI-анализа.</p>
                       <div className="native-list-group">{(photoExportAudit?.checks || []).map(item => <div className="native-list-item" key={item.id}><div className={`list-icon audit-icon status-${item.manuallyConfirmed ? 'pass' : item.status}`}><Icon name={item.manuallyConfirmed || item.status === 'pass' ? 'check' : item.status === 'warning' ? 'info' : 'clock'} size={16}/></div><div className="list-body"><strong>{item.label}{item.manuallyConfirmed ? ' · Сверено вручную' : ''}</strong><span>{item.detail}</span></div></div>)}</div>}
                       <p className="photo-audit-note">Автоматическая проверка не определяет дату съёмки и отсутствие цифровой ретуши. Перед отправкой сравните файл с официальным шаблоном.</p>
                     </div>
                  </>}
                  {photoExportMessage && !photoExportUrl && <div className="native-info-box error native-inline-error" role="alert"><Icon name="info" size={18}/><p>{photoExportMessage}</p></div>}
                </>
              )}
            </div>

            {photoMeta && <div className="bottom-action-bar">
                <button className="btn-secondary" onClick={resetPhotoCheck}>Заменить</button>
                {hasPhotoPassAccess && (
                  <button className="btn-primary" onClick={exportDvPhoto} disabled={photoExportBusy || !photoVisualReport?.landmarks || photoMeta.width < 600 || photoMeta.height < 600 || photoExportUrl}>
                    {photoExportBusy ? 'Проверяем и формируем…' : photoExportUrl ? 'Готово' : 'Кадрировать для DV'}
                  </button>
                )}
            </div>}
          </div>
  );
}
