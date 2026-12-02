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
  getAdjustedPhotoCropPlan,
  getPhotoCropMetrics,
  PHOTO_MAX_BYTES,
  PHOTO_DV_REQUIREMENTS,
  PHOTO_MANUAL_CHECKS as PHOTO_SELF_CHECKS,
  getPhotoFileAssessment,
  getPhotoResultStatus,
  evaluatePhotoVisual,
} from '../../lib/photo-checker.mjs';
import { analyzeDvSmartPhoto } from '../../lib/dv-smart-photo-validator.mjs';
import { Icon } from '../components/AppUi';

async function buildStoredZip(entries) { const table=new Uint32Array(256); for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);table[n]=c>>>0;} const crc=b=>{let c=0xffffffff;for(const v of b)c=table[(c^v)&255]^(c>>>8);return(c^0xffffffff)>>>0;}; const enc=new TextEncoder(),local=[],central=[];let offset=0;const w16=(v,p,n)=>v.setUint16(p,n,true),w32=(v,p,n)=>v.setUint32(p,n,true); for(const e of entries){const name=enc.encode(e.name),sum=crc(e.bytes),h=new Uint8Array(30+name.length),v=new DataView(h.buffer);w32(v,0,0x04034b50);w16(v,4,20);w16(v,6,0x0800);w32(v,14,sum);w32(v,18,e.bytes.length);w32(v,22,e.bytes.length);w16(v,26,name.length);h.set(name,30);local.push(h,e.bytes);const d=new Uint8Array(46+name.length),dv=new DataView(d.buffer);w32(dv,0,0x02014b50);w16(dv,4,20);w16(dv,6,20);w16(dv,8,0x0800);w32(dv,16,sum);w32(dv,20,e.bytes.length);w32(dv,24,e.bytes.length);w16(dv,28,name.length);w32(dv,42,offset);d.set(name,46);central.push(d);offset+=h.length+e.bytes.length;}const size=central.reduce((n,x)=>n+x.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer);w32(ev,0,0x06054b50);w16(ev,8,entries.length);w16(ev,10,entries.length);w32(ev,12,size);w32(ev,16,offset);return new Blob([...local,...central,end],{type:'application/zip'});}

function NativeSpinner({ label }) {
  return (
    <div className="loading-view fade-scale-in" role="status" aria-live="polite">
      <span className="native-spinner" aria-hidden="true" />
      {label && <span>{label}</span>}
    </div>
  );
}

function createCenteredPhotoPreviewBasePlan(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const size = Math.min(width, height);
  return {
    x: (width - size) / 2,
    y: (height - size) / 2,
    size,
    previewOnly: true,
  };
}

function getAdjustedCenteredPhotoPreviewPlan(baseCrop, width, height, zoom = 1, shift = {}) {
  if (!baseCrop || !Number.isFinite(baseCrop.size) || baseCrop.size <= 0) return null;
  const maxSquare = Math.min(width, height);
  const maxZoom = Math.max(1, Math.min(1.25, maxSquare / Math.min(600, maxSquare)));
  const appliedZoom = Math.max(1, Math.min(maxZoom, Number.isFinite(zoom) ? zoom : 1));
  const cropSize = Math.min(maxSquare, baseCrop.size / appliedZoom);
  const shiftX = Math.max(-10, Math.min(10, Number.isFinite(shift?.x) ? shift.x : 0));
  const shiftY = Math.max(-10, Math.min(10, Number.isFinite(shift?.y) ? shift.y : 0));
  const centeredX = baseCrop.x + (baseCrop.size - cropSize) / 2;
  const centeredY = baseCrop.y + (baseCrop.size - cropSize) / 2;
  const x = Math.max(0, Math.min(width - cropSize, centeredX + shiftX * baseCrop.size / 100));
  const y = Math.max(0, Math.min(height - cropSize, centeredY + shiftY * baseCrop.size / 100));
  return {
    ...baseCrop,
    x,
    y,
    size: cropSize,
    zoom: baseCrop.size / cropSize,
    minZoom: 1,
    maxZoom,
    shift: {
      x: ((x - centeredX) / baseCrop.size) * 100,
      y: ((y - centeredY) / baseCrop.size) * 100,
    },
  };
}

function formatPhotoVerificationDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return match ? match[3] + '.' + match[2] + '.' + match[1] : String(value || '');
}

const PHOTO_ANALYSIS_MAX_DIMENSION = 2400;

function createPhotoAnalysisSource(image) {
  const width = image?.naturalWidth || image?.width || 0;
  const height = image?.naturalHeight || image?.height || 0;
  if (!width || !height) throw new Error('Не удалось определить размеры изображения для анализа.');
  const longestEdge = Math.max(width, height);
  if (longestEdge <= PHOTO_ANALYSIS_MAX_DIMENSION) {
    return { source: image, canvas: null, width, height, downscaled: false };
  }

  const scale = PHOTO_ANALYSIS_MAX_DIMENSION / longestEdge;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
  if (!context) return { source: image, canvas: null, width, height, downscaled: false, reason: 'canvas-unavailable' };
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return {
    source: canvas,
    canvas,
    width: canvas.width,
    height: canvas.height,
    downscaled: true,
    scale,
  };
}

async function inspectBrowserPhotoFile(file, onProgress = () => {}, { allowMediaPipeMetrics = false } = {}) {
  const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const assessment = getPhotoFileAssessment({ headerBytes, sizeBytes: file.size, mimeType: file.type, fileName: file.name });
  let objectUrl = '';
  let image = null;
  let analysisCanvas = null;
  try {
    if (assessment.canDecode) {
      objectUrl = URL.createObjectURL(file);
      image = await new Promise(resolve => {
        const candidate = new Image();
        candidate.decoding = 'async';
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
    onProgress({ stage: 'decode', label: 'Изображение прочитано; готовим анализ', percent: 6 });
    let analysis = null;
    let analysisResolution = null;
    if (image) {
      const analysisInput = createPhotoAnalysisSource(image);
      analysisCanvas = analysisInput.canvas;
      analysisResolution = {
        width: analysisInput.width,
        height: analysisInput.height,
        originalWidth: image.naturalWidth,
        originalHeight: image.naturalHeight,
        downscaled: analysisInput.downscaled,
        maxDimension: PHOTO_ANALYSIS_MAX_DIMENSION,
        scale: Number.isFinite(analysisInput.scale) ? analysisInput.scale : 1,
        note: analysisInput.downscaled
          ? 'Для AI-моделей использована уменьшенная копия; исходный файл и его геометрия не изменялись.'
          : 'AI-модели использовали исходное разрешение.',
      };
      analysis = await analyzeDvSmartPhoto({
        image: analysisInput.source,
        fileName: file.name || '',
        fileSizeBytes: file.size,
        jpegSignature: assessment.isJpeg,
        onProgress,
        allowMediaPipeMetrics,
      });
    }
    const visualReport = analysis?.visualReport || evaluatePhotoVisual({ faceDetectionAvailable: false });
    const note = !assessment.canDecode
      ? assessment.issue
      : !image
        ? 'Файл распознан как изображение, но браузер не смог его декодировать. Возможно, файл повреждён или формат не поддерживается этим устройством.'
        : assessment.isJpeg
          ? (analysis?.message || 'AI-анализ выполнен.')
          : assessment.note + ' AI-анализ выполнен для предварительной оценки.';
    return {
      objectUrl,
      image,
      assessment,
      // File-level checks always use original decoded dimensions and original bytes.
      technicalReport,
      visualReport,
      analysisMode: analysis?.analysisMode || 'unavailable',
      analysisResolution,
      note,
    };
  } catch (error) {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    throw error;
  } finally {
    if (analysisCanvas) {
      analysisCanvas.width = 0;
      analysisCanvas.height = 0;
    }
  }
}

async function inspectPreparedPhotoBlob(blob, { fileName = '', allowMediaPipeMetrics = false } = {}) {
  if (!blob || typeof blob.slice !== 'function') throw new Error('Итоговый JPEG не найден.');
  const headerBytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const assessment = getPhotoFileAssessment({
    headerBytes,
    sizeBytes: blob.size,
    mimeType: blob.type || 'image/jpeg',
    fileName,
  });
  if (!assessment.canDecode) throw new Error(assessment.issue || 'Не удалось прочитать итоговый JPEG.');

  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = await new Promise((resolve, reject) => {
      const candidate = new Image();
      candidate.onload = () => resolve(candidate);
      candidate.onerror = () => reject(new Error('Не удалось декодировать готовый JPEG для повторной проверки.'));
      candidate.src = objectUrl;
    });
    const analysis = await analyzeDvSmartPhoto({
      image,
      fileName,
      fileSizeBytes: blob.size,
      jpegSignature: assessment.isJpeg,
      allowMediaPipeMetrics,
    });
    return {
      ...analysis,
      decodedWidth: image.naturalWidth || null,
      decodedHeight: image.naturalHeight || null,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function getPreparedPhotoCropMetrics(visualReport, width = 600, height = 600) {
  if (!visualReport?.landmarks) return null;
  const segmentation = visualReport.segmentation || null;
  const measuredHairTop = segmentation?.headTopSource === 'hair-mask'
    && Number.isFinite(segmentation.headHeightPct);
  const fullHeadHeight = Number.isFinite(segmentation?.headHeightPct)
    ? segmentation.headHeightPct / 100 * height
    : null;
  return getPhotoCropMetrics(visualReport.landmarks, {
    x: 0,
    y: 0,
    size: Math.min(width, height),
    ...(Number.isFinite(fullHeadHeight) ? { fullHeadHeight } : {}),
    hairlineEstimateApplied: !measuredHairTop,
    headTopSource: segmentation?.headTopSource || null,
  }, width, height);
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
    analysisResolution: inspection.analysisResolution || null,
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
    thumbnailUrl: inspection.objectUrl,
    landmarks: visual?.landmarks || null,
    segmentation: visual?.segmentation || null,
    finalUrl: '',
    finalBlob: null,
    role: 'Заявитель',
    technicalIssues: (technical?.checks || []).filter(item => !item.passed).map(item => item.detail),
  };
}


const PHOTO_RESULT_ACTION_COPY = {
  'face-visibility': { title: 'Лицо полностью видно', description: 'Убедитесь, что лоб, оба глаза, нос, рот и подбородок ничем не закрыты.', icon: 'user' },
  accessories: { title: 'Очки и аксессуары', description: 'Проверьте, что на фото нет обычных или солнцезащитных очков и наушников. Слуховой аппарат обычно допускается.', icon: 'users' },
  'eye-glare': { title: 'Глаза и отражения', description: 'Увеличьте область глаз: блики и отражения не должны закрывать глаза.', icon: 'info' },
  'head-size': { title: 'Размер головы', description: 'Проверьте расстояние от макушки до подбородка. Голова должна занимать 50–69% высоты кадра.', icon: 'camera' },
  background: { title: 'Фон', description: 'Фон должен быть белым или почти белым, ровным и без заметных теней или предметов.', icon: 'file' },
  'eye-line': { title: 'Положение глаз', description: 'Сверьте положение глаз с официальным шаблоном композиции.', icon: 'info' },
  centering: { title: 'Положение лица', description: 'Лицо должно быть расположено по центру кадра и смотреть прямо в камеру.', icon: 'user' },
  frontal: { title: 'Положение головы', description: 'Посмотрите прямо в объектив и держите голову ровно.', icon: 'user' },
  eyes: { title: 'Открытые глаза', description: 'Убедитесь, что оба глаза открыты и хорошо видны.', icon: 'info' },
  expression: { title: 'Выражение лица', description: 'Нейтральное выражение, рот закрыт, без улыбки.', icon: 'user' },
  exposure: { title: 'Освещение', description: 'Проверьте, что на лице нет сильных теней и пересвеченных участков.', icon: 'spark' },
  sharpness: { title: 'Чёткость фотографии', description: 'Увеличьте фото и убедитесь, что лицо не смазано.', icon: 'search' },
  'eye-sharpness': { title: 'Резкость глаз', description: 'Проверьте, что контуры глаз остаются чёткими при увеличении.', icon: 'search' },
  contrast: { title: 'Контраст и детали', description: 'Черты лица должны быть отчётливо видны без чрезмерной обработки.', icon: 'spark' },
  'face-light': { title: 'Освещение лица', description: 'Обе стороны лица должны быть освещены примерно одинаково.', icon: 'spark' },
};

function getPhotoAnalysisModeLabel(mode) {
  switch (mode) {
    case 'full':
      return 'Полный локальный AI-анализ: лицо и сегментация повторно проверены на итоговом JPEG.';
    case 'reduced-device':
      return 'Облегчённый режим устройства: часть ресурсоёмких моделей отключена, их критерии требуют ручной сверки.';
    case 'fallback':
      return 'Резервный режим: часть моделей недоступна, непроверенные критерии не считаются пройденными.';
    case 'pixel-only':
      return 'Пиксельный режим: MediaPipe не запускался, модельные критерии требуют ручной сверки.';
    default:
      return 'Режим повторного AI-анализа не удалось определить; проверьте итоговый JPEG вручную.';
  }
}

function getPhotoResultActionPresentation(action) {
  const copy = PHOTO_RESULT_ACTION_COPY[action?.id];
  return {
    title: copy?.title || action?.label || 'Дополнительная проверка',
    description: copy?.description || action?.instruction || 'Сверьте этот пункт вручную по официальному шаблону.',
    icon: copy?.icon || 'info',
    status: action?.status === 'warning' ? 'warning' : 'review',
    statusLabel: action?.status === 'warning' ? 'Замечание AI' : 'Проверьте сами',
  };
}

export default function PhotoPage() {
  const { hasPhotoPassAccess, hasPremiumAccess } = useGlobal();

  const [photoResult, setPhotoResult] = useState(null);
  const [photoMeta, setPhotoMeta] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [photoPreviewMode, setPhotoPreviewMode] = useState('original');
  const [photoVisualReport, setPhotoVisualReport] = useState(null);
  const [photoVisionMessage, setPhotoVisionMessage] = useState('');
  const [photoExportUrl, setPhotoExportUrl] = useState('');
  const [photoExportBlob, setPhotoExportBlob] = useState(null);
  const [photoDownloadMessage, setPhotoDownloadMessage] = useState('');
  const [photoExportMeta, setPhotoExportMeta] = useState(null);
  const [photoExportMessage, setPhotoExportMessage] = useState('');
  const [photoExportBusy, setPhotoExportBusy] = useState(false);
  const photoExportRunRef = useRef(false);
  const cropDragRef = useRef(null);
  const [photoSelfChecks, setPhotoSelfChecks] = useState([]);
  const [photoCropShift, setPhotoCropShift] = useState({ x: 0, y: 0 });
  const [photoCropZoom, setPhotoCropZoom] = useState(1);
  const [photoGuideVisibility, setPhotoGuideVisibility] = useState({ eye: true, center: true, head: true });
  const [photoIssueFocus, setPhotoIssueFocus] = useState('');
  const [familyNames, setFamilyNames] = useState({});
  const [familyRoles, setFamilyRoles] = useState({});
  const [familyManualChecks, setFamilyManualChecks] = useState({});
  const [familyExportBusy, setFamilyExportBusy] = useState(false);
  const [familyExportMessage, setFamilyExportMessage] = useState('');
  const [photoInspectionBusy, setPhotoInspectionBusy] = useState(false);
  const [photoAnalysisProgress, setPhotoAnalysisProgress] = useState(null);
  const [photoTelemetryConsent, setPhotoTelemetryConsent] = useState(false);
  const [photoMode, setPhotoMode] = useState('single');
  const [photoBatchResults, setPhotoBatchResults] = useState([]);
  const [photoBatchBusy, setPhotoBatchBusy] = useState(false);
  const [photoBatchTotal, setPhotoBatchTotal] = useState(0);
  const [photoBatchMessage, setPhotoBatchMessage] = useState('');
  const singleInspectionRef = useRef(false);
  const photoBatchRunRef = useRef(false);
  const photoBatchCancelRef = useRef(false);
  const photoBatchFilesRef = useRef([]);
  const singlePhotoFileRef = useRef(null);

  const photoExportAudit = photoExportMeta?.technicalReport
    ? buildPhotoExportAudit({
      technicalReport: photoExportMeta.technicalReport,
      visualReport: photoExportMeta.visualReport,
      compressionRatio: photoExportMeta.compressionRatio,
      manualChecks: photoSelfChecks,
      colorSpaceObserved: photoExportMeta.colorSpaceObserved || null,
    })
    : null;
  const photoExportDownloadAllowed = photoExportAudit
    ? canDownloadPhotoExport({ audit: photoExportAudit, compressionRatio: photoExportMeta.compressionRatio })
    : false;
  const photoBatchSummary = photoBatchResults.reduce((summary, item) => {
    const status = item.finalBlob
      ? item.finalTechnicalReport && item.finalVisualReport
        ? getPhotoResultStatus({
          technicalStatus: item.finalTechnicalReport.technicalStatus,
          visualStatus: item.finalVisualReport.visualStatus,
          warningCount: item.finalVisualReport.warningCount || 0,
          unknownCount: item.finalVisualReport.unknownCount || 0,
        })
        : 'review'
      : item.overallStatus || 'review';
    summary[status] += 1;
    return summary;
  }, { pass: 0, 'technical-warning': 0, warning: 0, review: 0 });
  const photoBatchTone = photoBatchSummary.warning + photoBatchSummary['technical-warning'] > 0
    ? 'warning'
    : photoBatchSummary.review > 0 ? 'review' : 'clear';
  const photoBatchHeadline = photoBatchTone === 'warning'
    ? 'В обработанных фото есть замечания'
    : photoBatchTone === 'review'
      ? 'Часть пунктов нужно сверить вручную'
      : 'В обработанных фото явных замечаний не найдено';
  const photoBatchSummaryText = photoBatchTone === 'warning'
    ? 'Ниже показаны параметры, которые стоит проверить у обработанных фотографий. Если очередь ещё выполняется, сводка обновится после следующих файлов.'
    : photoBatchTone === 'review'
      ? 'AI не смог подтвердить часть требований автоматически. Это не означает, что фотографии неправильные: сверьте отмеченные пункты вручную.'
      : 'В уже обработанных фотографиях явных технических или визуальных проблем не найдено. Дождитесь окончания очереди, если проверка ещё выполняется; перед подачей отдельно проверьте готовые JPEG и дату съёмки.';

  useEffect(() => {
    if (!photoPreviewUrl) return undefined;
    return () => URL.revokeObjectURL(photoPreviewUrl);
  }, [photoPreviewUrl]);

  useEffect(() => {
    if (!photoExportUrl) return undefined;
    return () => URL.revokeObjectURL(photoExportUrl);
  }, [photoExportUrl]);

  async function inspectPhoto(file, allowMediaPipeMetrics = photoTelemetryConsent) {
    if (!file || singleInspectionRef.current) return;
    singleInspectionRef.current = true;
    singlePhotoFileRef.current = file;
    photoBatchFilesRef.current = [];
    setPhotoResult(null); setPhotoMeta(null); setPhotoVisualReport(null); setPhotoVisionMessage('');
    setPhotoExportUrl(''); setPhotoExportBlob(null); setPhotoDownloadMessage(''); setPhotoExportMeta(null);
    setPhotoExportMessage(''); setPhotoSelfChecks([]); setPhotoPreviewUrl(''); setPhotoPreviewMode('original');
    setPhotoInspectionBusy(true);
    setPhotoAnalysisProgress({ stage: 'start', label: 'Подготавливаем локальный анализ', percent: 2 });
    try {
      const inspection = await inspectBrowserPhotoFile(file, setPhotoAnalysisProgress, { allowMediaPipeMetrics });
      setPhotoMeta({
        name: file.name || 'Фотография',
        size: file.size,
        type: file.type || 'не определён',
        format: inspection.assessment.format,
        formatLabel: inspection.assessment.formatLabel,
        width: inspection.image?.naturalWidth || null,
        height: inspection.image?.naturalHeight || null,
        analysisResolution: inspection.analysisResolution || null,
        readable: Boolean(inspection.image),
      });
      setPhotoPreviewUrl(inspection.objectUrl);
      setPhotoPreviewMode('original');
      setPhotoCropShift({ x: 0, y: 0 }); setPhotoCropZoom(1); setPhotoIssueFocus('');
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
      setPhotoAnalysisProgress(null);
      singleInspectionRef.current = false;
    }
  }

  async function inspectPhotoBatch(files, allowMediaPipeMetrics = photoTelemetryConsent) {
    if (!hasPremiumAccess || photoBatchRunRef.current) return;
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;
    const limitedFiles = selectedFiles.slice(0, 8);
    photoBatchResults.forEach(item => { if (item.thumbnailUrl) URL.revokeObjectURL(item.thumbnailUrl); if (item.finalUrl) URL.revokeObjectURL(item.finalUrl); });
    photoBatchRunRef.current = true;
    photoBatchCancelRef.current = false;
    photoBatchFilesRef.current = limitedFiles;
    singlePhotoFileRef.current = null;
    setPhotoBatchResults([]);
    setFamilyNames({}); setFamilyRoles({}); setFamilyManualChecks({}); setFamilyExportMessage('');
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
          inspection = await inspectBrowserPhotoFile(file, progress => {
            setPhotoBatchMessage('Фото ' + (index + 1) + ' из ' + limitedFiles.length + ': ' + progress.label);
          }, { allowMediaPipeMetrics });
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
          if (inspection?.objectUrl && !results.some(item => item.thumbnailUrl === inspection.objectUrl)) URL.revokeObjectURL(inspection.objectUrl);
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

  async function appendFamilyPhotos(files, allowMediaPipeMetrics = photoTelemetryConsent) {
    if (!hasPremiumAccess || photoBatchRunRef.current) return;
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;

    // Preserve completed participants. If the previous queue was stopped,
    // keep only completed files so participant indexes stay aligned.
    const existingResults = [...photoBatchResults];
    const existingFiles = photoBatchFilesRef.current.slice(0, existingResults.length);
    const availableSlots = Math.max(0, 8 - existingResults.length);
    if (!availableSlots) {
      setPhotoBatchMessage('Уже добавлены все 8 фотографий.');
      return;
    }
    const limitedFiles = selectedFiles.slice(0, availableSlots);
    if (!limitedFiles.length) return;

    const results = existingResults.slice(0, existingFiles.length);
    const baseIndex = results.length;
    const nextFiles = [...existingFiles, ...limitedFiles];
    const skippedCount = selectedFiles.length - limitedFiles.length;

    photoBatchRunRef.current = true;
    photoBatchCancelRef.current = false;
    photoBatchFilesRef.current = nextFiles;
    setPhotoBatchTotal(nextFiles.length);
    setFamilyExportMessage('');
    setPhotoBatchMessage('Добавляем новые фотографии. Существующие результаты сохраняются.');
    setPhotoBatchBusy(true);

    try {
      for (let offset = 0; offset < limitedFiles.length; offset += 1) {
        if (photoBatchCancelRef.current) break;
        const index = baseIndex + offset;
        const file = limitedFiles[offset];
        let inspection = null;
        try {
          inspection = await inspectBrowserPhotoFile(file, progress => {
            setPhotoBatchMessage('Фото ' + (index + 1) + ' из ' + nextFiles.length + ': ' + progress.label);
          }, { allowMediaPipeMetrics });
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
          if (inspection?.objectUrl && !results.some(item => item.thumbnailUrl === inspection.objectUrl)) {
            URL.revokeObjectURL(inspection.objectUrl);
          }
        }
        setPhotoBatchResults([...results]);
      }

      const appendedCount = Math.max(0, results.length - baseIndex);
      setPhotoBatchMessage(photoBatchCancelRef.current
        ? 'Добавление остановлено. Обработано ' + appendedCount + ' из ' + limitedFiles.length + ' новых фото.'
        : skippedCount > 0
          ? 'Добавлено ' + appendedCount + ' фото. Ещё ' + skippedCount + ' не помещаются: максимум 8 фотографий.'
          : 'Добавлено новых фото: ' + appendedCount + '.');
    } finally {
      setPhotoBatchBusy(false);
      photoBatchRunRef.current = false;
      photoBatchCancelRef.current = false;
    }
  }

  function handlePhotoConsentChange(event) {
    const allowMediaPipeMetrics = Boolean(event.target.checked);
    setPhotoTelemetryConsent(allowMediaPipeMetrics);
    if (photoInspectionBusy || photoBatchBusy) return;

    const familyFiles = photoBatchFilesRef.current;
    if (familyFiles.length) {
      inspectPhotoBatch(familyFiles, allowMediaPipeMetrics);
      return;
    }

    if (singlePhotoFileRef.current) {
      inspectPhoto(singlePhotoFileRef.current, allowMediaPipeMetrics);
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
      inspection = await inspectBrowserPhotoFile(file, progress => {
        setPhotoBatchMessage('Повторная проверка: ' + progress.label);
      }, { allowMediaPipeMetrics: photoTelemetryConsent });
      const nextResult = buildFamilyPhotoResult(file, index, inspection);
      setPhotoBatchResults(current => { const previous = current[index]; if (previous?.thumbnailUrl) URL.revokeObjectURL(previous.thumbnailUrl); if (previous?.finalUrl) URL.revokeObjectURL(previous.finalUrl); return current.map((item, itemIndex) => itemIndex === index ? nextResult : item); });
      setFamilyManualChecks(current => ({ ...current, [index]: [] }));
      setPhotoBatchMessage('Повторная проверка завершена: ' + (file.name || 'фото') + '.');
    } catch (error) {
      setPhotoBatchMessage(error?.message || 'Не удалось повторить проверку этого фото.');
    } finally {
      // The replacement thumbnail remains live until its card is removed.
      setPhotoBatchBusy(false);
      photoBatchRunRef.current = false;
    }
  }

  async function replaceFamilyPhoto(index,file){if(!file||photoBatchRunRef.current)return;const old=photoBatchResults[index];const files=[...photoBatchFilesRef.current];files[index]=file;photoBatchFilesRef.current=files;setPhotoBatchBusy(true);let inspection;try{inspection=await inspectBrowserPhotoFile(file, undefined, { allowMediaPipeMetrics: photoTelemetryConsent });const next=buildFamilyPhotoResult(file,index,inspection);if(old?.thumbnailUrl)URL.revokeObjectURL(old.thumbnailUrl);if(old?.finalUrl)URL.revokeObjectURL(old.finalUrl);setPhotoBatchResults(current=>current.map((item,i)=>i===index?next:item));setFamilyManualChecks(current=>({...current,[index]:[]}));setFamilyNames(current=>({...current,[index]:file.name||'Заявитель'}));setPhotoBatchMessage('Фотография заменена и проверена.');}catch(error){setPhotoBatchMessage(error?.message||'Не удалось заменить фото.');}finally{setPhotoBatchBusy(false);}}
  function removeFamilyPhoto(index){const old=photoBatchResults[index];if(old?.thumbnailUrl)URL.revokeObjectURL(old.thumbnailUrl);if(old?.finalUrl)URL.revokeObjectURL(old.finalUrl);photoBatchFilesRef.current=photoBatchFilesRef.current.filter((_,i)=>i!==index);setPhotoBatchResults(current=>current.filter((_,i)=>i!==index));setFamilyManualChecks({});setFamilyNames({});setFamilyRoles({});setPhotoBatchTotal(current=>Math.max(0,current-1));}
  async function exportFamilyPhotos() {
    if (familyExportBusy || photoBatchBusy || !photoBatchResults.length) return;
    const alreadyPrepared = photoBatchResults.every(item => item.finalBlob && item.finalUrl);
    if (alreadyPrepared) {
      const blockedIndex = photoBatchResults.findIndex(item => (
        !item.finalTechnicalReport
        || item.finalTechnicalReport.technicalStatus !== 'pass'
        || !item.finalVisualReport
        || (item.finalVisualReport.warningCount || 0) > 0
      ));
      if (blockedIndex >= 0) {
        const blockedItem = photoBatchResults[blockedIndex];
        const warning = blockedItem.finalVisualReport?.checks?.find(check => check.status === 'warning');
        setFamilyExportMessage(
          'Архив пока не сформирован: итоговый JPEG участника ' + (familyNames[blockedIndex] || blockedItem.name)
          + ' содержит автоматическое замечание. '
          + (warning?.label ? warning.label + '. ' : '')
          + (warning?.detail || 'Замените фотографию и выполните проверку повторно.')
        );
        return;
      }
      const incomplete = photoBatchResults.findIndex((item, index) => (familyManualChecks[index] || []).length !== PHOTO_SELF_CHECKS.length);
      if (incomplete >= 0) {
        setFamilyExportMessage('Проверьте итоговый JPEG каждого участника и завершите его ручную сверку.');
        return;
      }
      setFamilyExportBusy(true);
      try {
        const entries = [];
        for (let index = 0; index < photoBatchResults.length; index += 1) {
          const item = photoBatchResults[index];
          const label = (familyNames[index] || item.name || ('applicant-' + (index + 1))).replace(/[^a-z0-9а-яё_-]+/gi, '-').replace(/^-+|-+$/g, '') || ('applicant-' + (index + 1));
          entries.push({ name: String(index + 1).padStart(2, '0') + '-' + label + '-600x600.jpg', bytes: new Uint8Array(await item.finalBlob.arrayBuffer()) });
        }
        const archive = await buildStoredZip(entries);
        const url = URL.createObjectURL(archive);
        const link = document.createElement('a');
        link.href = url; link.download = 'dv-family-photos.zip'; link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        setFamilyExportMessage('Архив готов: ' + entries.length + ' проверенных JPEG-файлов.');
      } catch (error) {
        setFamilyExportMessage(error?.message || 'Не удалось собрать семейный архив.');
      } finally {
        setFamilyExportBusy(false);
      }
      return;
    }

    setFamilyExportBusy(true);
    setFamilyExportMessage('Подготавливаем отдельный JPEG для каждого заявителя…');
    const prepared = [];
    try {
      for (let index = 0; index < photoBatchResults.length; index += 1) {
        const item = photoBatchResults[index];
        if (!item.landmarks || item.overallStatus === 'warning' || item.overallStatus === 'technical-warning') {
          throw new Error('Сначала исправьте автоматические замечания для ' + (familyNames[index] || item.name) + '.');
        }
        const file = photoBatchFilesRef.current[index];
        const inspection = await inspectBrowserPhotoFile(file, undefined, { allowMediaPipeMetrics: photoTelemetryConsent });
        try {
          const plan = getPhotoCropPlan(inspection.visualReport?.landmarks, inspection.image.naturalWidth, inspection.image.naturalHeight, inspection.visualReport?.segmentation);
          if (!plan) throw new Error('Не удалось построить кадр: ' + file.name);
          const canvas = document.createElement('canvas');
          canvas.width = 600; canvas.height = 600;
          const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
          if (!context) throw new Error('Браузер не поддерживает JPEG.');
          const colorSpaceObserved = context.getContextAttributes?.()?.colorSpace || null;
          context.fillStyle = '#fff'; context.fillRect(0, 0, 600, 600);
          context.drawImage(inspection.image, plan.x, plan.y, plan.size, plan.size, 0, 0, 600, 600);
          let blob = null;
          for (const quality of [0.94, 0.9, 0.86, 0.82, 0.78, 0.74, 0.7]) {
            blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
            if (blob && blob.size <= PHOTO_MAX_BYTES) break;
          }
          if (!blob || blob.size > PHOTO_MAX_BYTES) throw new Error('Не удалось подготовить JPEG: ' + file.name);
          const header = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
          const technical = evaluatePhotoMetadata({ jpegSignature: header[0] === 255 && header[1] === 216 && header[2] === 255, sizeBytes: blob.size, width: 600, height: 600, readable: true });
          if (technical.technicalStatus !== 'pass') throw new Error('Итоговый JPEG не прошёл техпроверку: ' + file.name);
          const finalAnalysis = await inspectPreparedPhotoBlob(blob, {
            fileName: 'family-final.jpg',
            allowMediaPipeMetrics: photoTelemetryConsent,
          });
          if (finalAnalysis.technicalReport?.technicalStatus !== 'pass') {
            throw new Error('Итоговый JPEG не прошёл повторную техническую проверку: ' + file.name);
          }
          prepared.push({
            index,
            blob,
            url: URL.createObjectURL(blob),
            finalVisualReport: finalAnalysis.visualReport,
            finalTechnicalReport: finalAnalysis.technicalReport,
            finalAnalysisMode: finalAnalysis.analysisMode,
            finalCropMetrics: getPreparedPhotoCropMetrics(finalAnalysis.visualReport),
            finalColorSpaceObserved: colorSpaceObserved,
          });
        } finally {
          if (inspection.objectUrl) URL.revokeObjectURL(inspection.objectUrl);
        }
      }
      setPhotoBatchResults(current => current.map((item, index) => {
        const output = prepared.find(entry => entry.index === index);
        if (!output) return item;
        if (item.finalUrl) URL.revokeObjectURL(item.finalUrl);
        return { ...item, finalUrl: output.url, finalBlob: output.blob, finalVisualReport: output.finalVisualReport, finalTechnicalReport: output.finalTechnicalReport, finalAnalysisMode: output.finalAnalysisMode, finalCropMetrics: output.finalCropMetrics, finalColorSpaceObserved: output.finalColorSpaceObserved };
      }));
      setFamilyManualChecks({});
      setFamilyExportMessage('Итоговые JPEG подготовлены и повторно проверены. Откройте каждую карточку, осмотрите готовый кадр и завершите ручную сверку; затем скачайте архив.');
    } catch (error) {
      prepared.forEach(item => URL.revokeObjectURL(item.url));
      setFamilyExportMessage(error?.message || 'Не удалось подготовить семейные фотографии.');
    } finally {
      setFamilyExportBusy(false);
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
      const baseCrop = getPhotoCropPlan(photoVisualReport.landmarks, image.naturalWidth, image.naturalHeight, photoVisualReport.segmentation);
      if (!baseCrop) throw new Error('Не хватает фона вокруг головы.');
      const crop = getAdjustedPhotoCropPlan(baseCrop, image.naturalWidth, image.naturalHeight, photoCropZoom, photoCropShift);
      if (!crop) throw new Error('Не удалось рассчитать безопасную область кадрирования.');

      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 600;
      const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
      if (!context) throw new Error('Браузер не поддерживает JPEG.');
      const colorSpaceObserved = context.getContextAttributes?.()?.colorSpace || null;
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

      const outputAnalysis = await inspectPreparedPhotoBlob(outputBlob, {
        fileName: 'dv-photo-600x600.jpg',
        allowMediaPipeMetrics: photoTelemetryConsent,
      });
      if (outputAnalysis.technicalReport?.technicalStatus !== 'pass'
        || outputAnalysis.decodedWidth !== 600 || outputAnalysis.decodedHeight !== 600) {
        throw new Error('Готовый JPEG не прошёл финальную проверку фактического формата, размера или разрешения.');
      }
      const compressionRatio = outputAnalysis.technicalReport.compressionRatio
        || (outputAnalysis.decodedWidth * outputAnalysis.decodedHeight * 3) / outputBlob.size;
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
        analysisMode: outputAnalysis.analysisMode,
        cropMetrics: getPreparedPhotoCropMetrics(outputAnalysis.visualReport),
        colorSpaceObserved,
        requirementsVersion: PHOTO_DV_REQUIREMENTS.version,
        requirementsVerifiedOn: PHOTO_DV_REQUIREMENTS.verifiedOn,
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
    setPhotoMode('single');
    singlePhotoFileRef.current = null;
    photoBatchFilesRef.current = [];
    setPhotoResult(null); setPhotoMeta(null); setPhotoPreviewUrl(''); setPhotoPreviewMode('original'); setPhotoVisualReport(null); setPhotoVisionMessage('');
    setPhotoExportUrl(''); setPhotoExportBlob(null); setPhotoDownloadMessage(''); setPhotoExportMeta(null);
    setPhotoExportMessage(''); setPhotoSelfChecks([]); setPhotoCropShift({ x: 0, y: 0 }); setPhotoCropZoom(1); setPhotoIssueFocus('');
  }


  const photoLandmarks = photoVisualReport?.landmarks;
  const photoDetectedCropPlan = photoMeta?.width && photoMeta?.height && photoLandmarks
    ? getPhotoCropPlan(photoLandmarks, photoMeta.width, photoMeta.height, photoVisualReport?.segmentation)
    : null;
  const photoCropBasePlan = photoDetectedCropPlan
    || (photoMeta?.width && photoMeta?.height ? createCenteredPhotoPreviewBasePlan(photoMeta.width, photoMeta.height) : null);
  const photoCropPlan = photoCropBasePlan?.previewOnly
    ? getAdjustedCenteredPhotoPreviewPlan(photoCropBasePlan, photoMeta.width, photoMeta.height, photoCropZoom, photoCropShift)
    : photoCropBasePlan
      ? getAdjustedPhotoCropPlan(photoCropBasePlan, photoMeta.width, photoMeta.height, photoCropZoom, photoCropShift)
      : null;
  const photoCropMetrics = photoCropPlan
    ? getPhotoCropMetrics(photoLandmarks, photoCropPlan, photoMeta.width, photoMeta.height)
    : null;
  const photoAnalysisInsights = photoVisualReport ? buildPhotoAnalysisInsights(photoVisualReport) : null;
  const photoExportInsights = photoExportMeta?.visualReport ? buildPhotoAnalysisInsights(photoExportMeta.visualReport) : null;

  const photoWarningCount = photoVisualReport?.warningCount || 0;
  const photoUnknownCount = photoVisualReport?.unknownCount || 0;
  const photoResultTone = photoWarningCount > 0 ? 'warning' : photoUnknownCount > 0 ? 'review' : 'clear';
  const photoResultHeadline = photoWarningCount > 0
    ? 'Есть замечания по фотографии'
    : photoUnknownCount > 0
      ? 'Осталось проверить несколько пунктов'
      : 'Явных замечаний не найдено';
  const photoResultSummary = photoWarningCount > 0
    ? 'Ниже показано, что стоит исправить. После изменений проверьте итоговый квадрат.'
    : photoUnknownCount > 0
      ? 'AI не смог подтвердить часть требований автоматически. Это не означает, что фото неправильное: просто сверьте отмеченные пункты.'
      : 'Визуальная проверка не выявила явных проблем. Перед подачей всё равно проверьте дату съёмки и отсутствие ретуши.';
  const photoTechnicalIssues = (photoResult?.checks || []).filter(item => !item.passed);
  const photoSourceFileTitle = !photoMeta?.readable
    ? 'Не удалось прочитать исходный файл'
    : photoMeta?.format !== 'jpeg'
      ? 'Исходник в формате ' + (photoMeta?.formatLabel || 'не JPEG')
      : photoMeta?.size > PHOTO_MAX_BYTES
        ? 'Исходный файл больше 240 КБ'
        : photoMeta?.width !== 600 || photoMeta?.height !== 600
          ? 'Исходник ещё не в размере 600 × 600 px'
          : photoTechnicalIssues.length
            ? 'Нужна техническая проверка файла'
            : '';
  const photoSourceFileDescription = !photoMeta?.readable
    ? 'Выберите другое изображение или сохраните файл заново.'
    : photoMeta?.format !== 'jpeg'
      ? 'Для DV-подачи потребуется JPEG. Этот формат подходит для предварительного визуального анализа; итоговый файл проверяется отдельно.'
      : photoMeta?.size > PHOTO_MAX_BYTES
        ? 'Для подачи размер файла должен быть не более 240 КБ. Итоговый JPEG проходит отдельную техническую проверку.'
        : photoMeta?.width !== 600 || photoMeta?.height !== 600
          ? 'Для подачи требуется квадрат 600 × 600 px. Сейчас показан исходник; итоговые параметры проверяются после подготовки файла.'
          : photoTechnicalIssues.length
            ? 'Некоторые требования к файлу ещё не подтверждены. Откройте технические подробности ниже.'
            : 'Исходный файл соответствует основным техническим параметрам.';

  return (
<div className="fullscreen-wizard service-workspace service-workspace--photo photo-workspace">
  <div className="wizard-header-native service-page-heading photo-page-heading">
    <h2>Проверка фото</h2>
    <span hidden data-service-compatibility="photo-checker">DV Smart Photo Validator</span>
    <p>Подготовьте фотографию для заявки DV — свою или всей семьи.</p>
  </div>
  {!photoMeta && (
    <div className="photo-mode-switch" role="group" aria-label="Режим проверки фотографий">
      <button type="button" className={photoMode === 'single' ? 'is-active' : ''} aria-pressed={photoMode === 'single'} onClick={() => setPhotoMode('single')}>
        <Icon name="user" size={17}/><span>Один человек</span>
      </button>
      <button type="button" className={photoMode === 'family' ? 'is-active' : ''} aria-pressed={photoMode === 'family'} onClick={() => setPhotoMode('family')}>
        <Icon name="users" size={17}/><span>Семья до 8</span>
      </button>
    </div>
  )}
  <div key={photoMeta ? "photo-review" : "photo-upload"} className="wizard-step-container fade-slide-up">
              {!photoMeta ? (
                <>
                  <div className="photo-single-entry" hidden={photoMode !== 'single'}>
                    <label className="photo-dropzone photo-upload-hero">
                      <span className="photo-upload-illustration" aria-hidden="true">
                        <svg viewBox="0 0 120 120" role="presentation">
                          <rect x="19" y="10" width="82" height="100" rx="19" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="5 6"/>
                          <circle cx="60" cy="43" r="15" fill="none" stroke="currentColor" strokeWidth="2.4"/>
                          <path d="M32 94c3-17 13-25 28-25s25 8 28 25" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
                          <path d="M10 26V16a6 6 0 0 1 6-6h10M110 26V16a6 6 0 0 0-6-6H94M10 94v10a6 6 0 0 0 6 6h10M110 94v10a6 6 0 0 1-6 6H94" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                        </svg>
                      </span>
                      <strong>Загрузите портретное фото</strong>
                      <p>Начните с обычного снимка. Проверим кадр и подскажем, что можно улучшить.</p>
                      <span className="photo-upload-action">Выбрать фотографию</span>
                      <small>Не нужно заранее делать квадрат 600 × 600 px</small>
                      <input type="file" accept="image/*" disabled={photoInspectionBusy} onChange={e => { inspectPhoto(e.target.files?.[0]); e.target.value = ''; }}/>
                    </label>
                  </div>
                  {photoInspectionBusy && <section hidden={photoMode !== 'single'} role="status" aria-live="polite" aria-label="Стадия AI-анализа" style={{ margin: '12px 0 18px', padding: '13px 15px', border: '1px solid var(--line)', borderRadius: '14px', background: 'var(--surface)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', fontSize: '13px', marginBottom: '9px' }}>
                      <strong>{photoAnalysisProgress?.label || 'Выполняем проверку…'}</strong><span>{Math.max(0, Math.min(100, photoAnalysisProgress?.percent || 0))}%</span>
                    </div>
                    <div role="progressbar" aria-label="Прогресс анализа" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(100, photoAnalysisProgress?.percent || 0))} style={{ height: '7px', borderRadius: '99px', overflow: 'hidden', background: 'var(--line)' }}>
                      <span style={{ display: 'block', width: Math.max(0, Math.min(100, photoAnalysisProgress?.percent || 0)) + '%', height: '100%', background: 'var(--brand-blue)', transition: 'width .2s ease' }} />
                    </div>
                    <p style={{ fontSize: '11px', lineHeight: 1.45, color: 'var(--muted)', margin: '8px 0 0' }}>Изображение остаётся в браузере. Этапы показывают загрузку закреплённых моделей и локальный анализ.</p>
                  </section>}
                  
                  <section className="photo-batch-card photo-family-hero" aria-label="Семейная проверка фото" hidden={photoMode !== 'family'}>
                    <div className="photo-family-hero-visual" aria-hidden="true">
                      <span><Icon name="user" size={22}/></span><span><Icon name="user" size={22}/></span><span><Icon name="user" size={22}/></span>
                    </div>
                    <div className="photo-family-hero-copy">
                      <span className="photo-family-hero-eyebrow">ДО 8 ФОТОГРАФИЙ</span>
                      <h3>Проверка всей семьи</h3>
                    </div>
                    <ul className="photo-family-benefits">
                      <li><Icon name="check" size={16}/> До 8 фото в одной очереди</li>
                      <li><Icon name="check" size={16}/> Отдельный результат для каждого</li>
                      <li><Icon name="check" size={16}/> Общий семейный архив JPEG</li>
                    </ul>
                    {hasPremiumAccess ? (
                      <label className="native-list-item photo-family-upload-button" aria-disabled={photoBatchBusy || photoBatchResults.length >= 8} style={photoBatchBusy || photoBatchResults.length >= 8 ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}>
                        <div className="list-icon"><Icon name="upload" size={18}/></div>
                        <div className="list-body">
                          <strong>{photoBatchResults.length > 0 ? (photoBatchResults.length >= 8 ? 'Все 8 фотографий добавлены' : 'Добавить участника') : 'Выбрать фотографии семьи'}</strong>
                          <span>{photoBatchResults.length > 0 ? (photoBatchResults.length >= 8 ? 'Достигнут лимит семейной проверки' : 'Можно добавить ещё ' + (8 - photoBatchResults.length) + ' фото') : 'Добавьте до 8 изображений для проверки'}</span>
                        </div>
                        <Icon name="arrow" size={16} className="chevron"/>
                        <input type="file" accept="image/*" multiple disabled={photoBatchBusy || photoBatchResults.length >= 8} style={{ display: 'none' }} onChange={e => { const files = e.target.files; if (photoBatchResults.length > 0) appendFamilyPhotos(files); else inspectPhotoBatch(files); e.target.value = ''; }}/>
                      </label>
                    ) : (
                      <QuickPurchasePanel
                        title="Семейный доступ"
                        hideHeading
                        termsBeforeButton
                        circularTerms
                        hideAcceptedTermsNote
                        products={[{ productKey: 'premium_30d', title: 'Полный доступ на 30 дней', description: 'Разовая оплата · без автопродления', price: 399, buttonLabel: 'Открыть за 399 ★', featured: true }]}
                      />
                    )}
                  </section>


                  {familyExportBusy && <div hidden={photoMode !== 'family'}><NativeSpinner label="Готовим итоговые JPEG для семьи…" /></div>}
                  {familyExportMessage && <p hidden={photoMode !== 'family'} className="photo-family-export-message" role="status">{familyExportMessage}</p>}
                  {photoBatchBusy && <div hidden={photoMode !== 'family'}><NativeSpinner label={`Проверяем семейные фотографии… ${photoBatchResults.length} из ${photoBatchTotal}`} /></div>}
                  {photoBatchBusy && <button hidden={photoMode !== 'family'} type="button" className="btn-secondary" onClick={() => { photoBatchCancelRef.current = true; setPhotoBatchMessage('Останавливаем текущую фотографию…'); }}>Остановить очередь</button>}
                  {photoBatchMessage && <p hidden={photoMode !== 'family'} style={{ textAlign: 'center', fontSize: '13px', color: 'var(--muted)' }}>{photoBatchMessage}</p>}
                  
                  {photoBatchResults.length > 0 && <section hidden={photoMode !== 'family'} className="photo-family-results photo-results-v3 apple-family-results" aria-labelledby="photo-family-results-title">
                    <div className="photo-family-results-heading">
                      <div><span className="photo-family-eyebrow">СЕМЕЙНАЯ ПРОВЕРКА</span><h3 id="photo-family-results-title">Фотографии семьи</h3></div>
                      <span className="photo-family-count">{photoBatchResults.length} из {photoBatchTotal} обработано</span>
                    </div>

                    <section className={"photo-family-overview is-" + photoBatchTone} aria-label="Общая сводка семейной проверки">
                      <div className="photo-family-overview-main">
                        <span className="photo-family-overview-icon">
                          <Icon name={photoBatchTone === 'clear' ? 'check' : photoBatchTone === 'review' ? 'clipboard' : 'info'} size={22}/>
                        </span>
                        <div>
                          <span className="photo-result-eyebrow">СВОДКА СЕМЬИ</span>
                          <h4>{photoBatchHeadline}</h4>
                          <p>{photoBatchSummaryText}</p>
                        </div>
                      </div>
                      <div className="photo-family-overview-stats">
                        <div><strong>{photoBatchSummary.pass}</strong><span>без замечаний</span></div>
                        <div><strong>{photoBatchSummary.warning + photoBatchSummary['technical-warning']}</strong><span>требуют внимания</span></div>
                        <div><strong>{photoBatchSummary.review}</strong><span>ручная сверка</span></div>
                      </div>
                    </section>

                    <div className="photo-family-dashboard-toolbar">
                      <div>
                        <strong>{photoBatchResults.length} фото обработано</strong>
                        <small>{photoBatchResults.filter(item => item.finalBlob).length} итоговых JPEG подготовлено · {photoBatchResults.filter((item, index) => item.finalBlob && (familyManualChecks[index] || []).length === PHOTO_SELF_CHECKS.length).length} ручных сверок завершено</small>
                      </div>
                      <button type="button" className="btn-primary photo-family-prepare-cta" disabled={photoBatchBusy || familyExportBusy || !photoBatchResults.length} onClick={exportFamilyPhotos}>
                        {photoBatchResults.every(item => item.finalBlob) ? 'Скачать готовые фото · ZIP' : 'Подготовить итоговые фото семьи'}
                      </button>
                    </div>

                    <div className="photo-family-result-list">
                      {photoBatchResults.map((item, index) => {
                        const checks = Array.isArray(item.checks) ? item.checks : [];
                        const isPrepared = Boolean(item.finalUrl && item.finalBlob);
                        const finalAuditAvailable = isPrepared && Boolean(item.finalTechnicalReport && item.finalVisualReport);
                        const reportChecks = finalAuditAvailable
                          ? (item.finalVisualReport.checks || [])
                          : checks;
                        const issueChecks = reportChecks.filter(check => check.status !== 'pass');
                        const technicalIssues = finalAuditAvailable
                          ? (item.finalTechnicalReport.checks || []).filter(check => !check.passed)
                            .map(check => (check.label ? check.label + ': ' : '') + (check.detail || 'Необходимо проверить параметр файла.'))
                          : (item.technicalIssues || []);
                        const effectiveStatus = finalAuditAvailable
                          ? getPhotoResultStatus({
                            technicalStatus: item.finalTechnicalReport.technicalStatus,
                            visualStatus: item.finalVisualReport.visualStatus,
                            warningCount: item.finalVisualReport.warningCount || 0,
                            unknownCount: item.finalVisualReport.unknownCount || 0,
                          })
                          : isPrepared ? 'review' : item.overallStatus;
                        const tone = effectiveStatus === 'pass' ? 'clear' : effectiveStatus === 'review' ? 'review' : 'warning';
                        const statusLabels = {
                          pass: 'Без замечаний',
                          'technical-warning': 'Проблема с файлом',
                          warning: 'Есть замечания',
                          review: 'Нужна сверка',
                        };
                        const statusHeadlines = {
                          pass: 'Явных замечаний не найдено',
                          'technical-warning': 'Нужно исправить исходный файл',
                          warning: 'Есть замечания к фотографии',
                          review: 'Осталась ручная проверка',
                        };
                        const statusSummaries = {
                          pass: 'Автоматическая проверка не отметила явных проблем. Перед подачей всё равно сверьте готовый JPEG и дату съёмки.',
                          'technical-warning': 'Файл не прошёл одну или несколько технических проверок. Посмотрите причину ниже, затем замените фото или повторите проверку.',
                          warning: 'Ниже указаны параметры, которые AI отметил как требующие внимания. Исправьте их и проверьте фотографию повторно.',
                          review: 'AI не смог подтвердить часть требований автоматически. Это не означает, что фото неправильное: сверьте отмеченные пункты вручную.',
                        };
                        return <article className={"photo-family-result-card apple-family-person-card tone-" + tone + " status-" + effectiveStatus} key={item.id}>
                          <details className="apple-family-person-details">
                            <summary className="apple-family-person-summary" aria-label={"Открыть результат участника " + (familyNames[index] || item.name || (index + 1))}>
                              <span className="apple-family-person-summary-photo">
                                {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" /> : <span>{index + 1}</span>}
                              </span>
                              <span className="apple-family-person-summary-copy">
                                <strong>{familyNames[index] ?? item.name}</strong>
                                <small>{familyRoles[index] ?? item.role ?? 'Заявитель'}</small>
                              </span>
                              <span className={"photo-family-status is-" + tone}><i aria-hidden="true"/>{statusLabels[effectiveStatus] || 'Нужна сверка'}</span>
                              <span className="apple-family-person-chevron" aria-hidden="true">›</span>
                            </summary>
                            <div className="apple-family-person-body">
                              <div className="apple-family-person-edit">
                                <label><span>Имя участника</span><input className="photo-family-name-input" aria-label={"Имя участника " + (index + 1)} value={familyNames[index] ?? item.name} onChange={event => setFamilyNames(current => ({ ...current, [index]: event.target.value }))} /></label>
                                <label><span>Роль в заявке</span><select className="photo-family-role-select" aria-label={"Роль участника " + (index + 1)} value={familyRoles[index] ?? item.role ?? 'Заявитель'} onChange={event => setFamilyRoles(current => ({ ...current, [index]: event.target.value }))}>
                                  <option>Заявитель</option><option>Супруг / супруга</option><option>Ребёнок</option><option>Другой член семьи</option>
                                </select></label>
                              </div>

                          <section className={"photo-family-member-overview is-" + tone}>
                            <div className="photo-family-member-overview-main">
                              <span className="photo-family-member-status-icon">
                                <Icon name={tone === 'clear' ? 'check' : tone === 'review' ? 'clipboard' : 'info'} size={19}/>
                              </span>
                              <div>
                                <h4>{statusHeadlines[effectiveStatus] || 'Нужна дополнительная проверка'}</h4>
                                <p>{statusSummaries[effectiveStatus] || statusSummaries.review}</p>
                              </div>
                            </div>
                            <div className="photo-family-metrics">
                              <span><strong>{finalAuditAvailable ? item.finalTechnicalReport.passedCount : item.technicalPassed}/{finalAuditAvailable ? item.finalTechnicalReport.checks?.length || 0 : item.technicalTotal}</strong><small>{isPrepared ? 'Технические проверки JPEG' : 'Технические проверки'}</small></span>
                              <span><strong>{finalAuditAvailable ? item.finalVisualReport.warningCount || 0 : item.visualWarnings}</strong><small>Замечания AI</small></span>
                              <span><strong>{finalAuditAvailable ? item.finalVisualReport.unknownCount || 0 : item.visualUnknown}</strong><small>На ручную сверку</small></span>
                            </div>
                          </section>

                          <div className="photo-family-preview-heading">
                            <span className="photo-result-eyebrow">ШАГ 1 · ПРОСМОТР</span>
                            <strong>Фотография участника</strong>
                            <span>{isPrepared ? 'Сравните оригинал и готовый квадрат' : 'Оригинал до подготовки'}</span>
                          </div>
                          <div className="photo-family-preview-grid">
                            {item.thumbnailUrl && <figure className="photo-family-preview-item">
                              <img src={item.thumbnailUrl} alt={"Исходная фотография " + (familyNames[index] || item.name)} />
                              <figcaption>Исходное фото</figcaption>
                            </figure>}
                            {item.finalUrl && <figure className="photo-family-preview-item is-final">
                              <img src={item.finalUrl} alt={"Подготовленный JPEG " + (familyNames[index] || item.name)} />
                              <figcaption>Итоговый квадрат · 600 × 600 px</figcaption>
                            </figure>}
                            {!item.thumbnailUrl && !item.finalUrl && <div className="photo-family-preview-unavailable">Предпросмотр недоступен. Замените файл или повторите проверку.</div>}
                          </div>

                          <p className="photo-family-file-meta">
                            <strong>{item.formatLabel || 'Формат не определён'}</strong>
                            <span>{item.size ? (item.size / 1000).toFixed(1) + ' kB' : 'Размер неизвестен'}</span>
                            {item.width && item.height ? <span>{item.width} × {item.height} px</span> : null}
                            {item.analysisResolution?.downscaled ? <span>AI-вход {item.analysisResolution.width} × {item.analysisResolution.height} px</span> : null}
                          </p>
                          {item.note && <div className="photo-family-source-note"><strong>Исходный файл</strong><p>{item.note}</p></div>}

                          {isPrepared && item.finalVisualReport && (
                            <section className="photo-family-next-steps photo-family-final-audit" aria-label={'Проверка готового JPEG: участник ' + (index + 1)}>
                              <div className="photo-family-section-heading">
                                <div><span className="photo-result-eyebrow">ШАГ 2 · ФИНАЛЬНЫЙ ФАЙЛ</span><h4>JPEG 600 × 600 px готов</h4></div>
                                <span className="photo-family-audit-state">
                                  {item.finalVisualReport.warningCount > 0
                                    ? 'Есть замечания'
                                    : item.finalVisualReport.unknownCount > 0
                                      ? 'Нужна ручная сверка'
                                      : 'AI не отметил проблем'}
                                </span>
                              </div>
                              {item.finalCropMetrics && (
                                <div className="photo-final-crop-metrics" aria-label="Фактическая композиция итогового JPEG">
                                  <span><strong>{item.finalCropMetrics.headHeightPct.toFixed(1)}%</strong><small>Высота головы {item.finalCropMetrics.headHeightEstimated ? '· оценка' : '· маска волос'}</small></span>
                                  <span><strong>{item.finalCropMetrics.eyeLineFromTopPct.toFixed(1)}%</strong><small>Положение глаз</small></span>
                                  <span><strong>{item.finalCropMetrics.centerOffsetPct.toFixed(1)}%</strong><small>Смещение от центра</small></span>
                                </div>
                              )}
                              <p className="photo-audit-note">{getPhotoAnalysisModeLabel(item.finalAnalysisMode)}</p>
                            </section>
                          )}

                          <section className="photo-family-next-steps" aria-label={"Что проверить: участник " + (index + 1)}>
                            <div className="photo-family-section-heading">
                              <div><span className="photo-result-eyebrow">ШАГ 3 · ВАШИ ДЕЙСТВИЯ</span><h4>Что сделать дальше</h4></div>
                              <span className="photo-family-count">{issueChecks.length + technicalIssues.length} пунктов</span>
                            </div>
                            {technicalIssues.length > 0 && <div className="photo-family-technical-alert">
                              <strong>Технические замечания к файлу</strong>
                              {technicalIssues.map((detail, issueIndex) => <p key={"technical-" + issueIndex}>{detail}</p>)}
                            </div>}
                            {issueChecks.length > 0 ? (
                              <div className="photo-family-action-list">
                                {issueChecks.map(check => {
                                  const presentation = getPhotoResultActionPresentation({ id: check.id, label: check.label, instruction: check.detail, status: check.status });
                                  return <div className={"photo-family-action is-" + presentation.status} key={check.id}>
                                    <span className="photo-family-action-icon"><Icon name={presentation.icon} size={18}/></span>
                                    <span className="photo-family-action-copy">
                                      <span className="photo-family-action-status">{presentation.statusLabel}</span>
                                      <strong>{presentation.title}</strong>
                                      <small>{check.detail || presentation.description}</small>
                                    </span>
                                  </div>;
                                })}
                              </div>
                            ) : technicalIssues.length === 0 ? (
                              <div className="photo-family-all-clear">
                                <Icon name="check" size={18}/>
                                <div><strong>AI не отметил дополнительных замечаний</strong><span>Перед отправкой всё равно завершите ручную сверку готового файла.</span></div>
                              </div>
                            ) : null}
                          </section>

                          <details className="photo-family-full-report">
                            <summary>
                              <span><strong>Подробности проверки</strong><small>Технические параметры и полный AI-отчёт</small></span>
                            </summary>
                            <div className="photo-family-full-report-content">
                              <div className="photo-family-report-group">
                                <h5>Техническая проверка {finalAuditAvailable ? 'готового JPEG' : 'исходника'} · {finalAuditAvailable ? item.finalTechnicalReport.passedCount : item.technicalPassed}/{finalAuditAvailable ? item.finalTechnicalReport.checks?.length || 0 : item.technicalTotal}</h5>
                                {technicalIssues.length > 0
                                  ? technicalIssues.map((detail, issueIndex) => <p className="photo-family-report-issue" key={"report-tech-" + issueIndex}>{detail}</p>)
                                  : <p className="photo-family-report-clear">Технические проверки {finalAuditAvailable ? 'готового JPEG' : 'исходного файла'} не выявили замечаний.</p>}
                              </div>
                              <div className="photo-family-report-group">
                                <h5>Полный AI-анализ {finalAuditAvailable ? 'готового JPEG' : 'исходника'} · {finalAuditAvailable ? item.finalVisualReport.passedCount : item.visualPassed}/{finalAuditAvailable ? item.finalVisualReport.checks?.length || 0 : item.visualTotal}</h5>
                                {reportChecks.length > 0 ? reportChecks.map(check => (
                                  <div className={"photo-family-check status-" + check.status} key={check.id}>
                                    <span className="photo-family-check-icon" aria-hidden="true">{check.status === 'pass' ? '✓' : check.status === 'warning' ? '!' : 'i'}</span>
                                    <div><strong>{check.status === 'pass' ? 'Без замечаний' : check.status === 'warning' ? 'Предупреждение AI' : 'Нужна ручная проверка'}</strong><p>{check.label}</p><small>{check.detail}</small></div>
                                  </div>
                                )) : <p className="photo-family-report-issue">{item.note || 'Подробный AI-отчёт недоступен для этого файла.'}</p>}
                              </div>
                            </div>
                          </details>

                          {isPrepared ? (
                            <section className="photo-family-manual-review">
                              <div className="photo-family-section-heading">
                                <div><span className="photo-result-eyebrow">ПОСЛЕДНИЙ ШАГ</span><h4>Проверьте готовое фото</h4></div>
                                <span className="photo-family-count">{(familyManualChecks[index] || []).length}/{PHOTO_SELF_CHECKS.length}</span>
                              </div>
                              <p>Проверьте именно подготовленный квадрат выше, а не только исходную фотографию.</p>
                              <div className="photo-family-progress"><span style={{ width: ((familyManualChecks[index] || []).length / PHOTO_SELF_CHECKS.length) * 100 + '%' }} /></div>
                              <div className="photo-family-checklist">
                                {PHOTO_SELF_CHECKS.map(check => <label key={check.id}>
                                  <input type="checkbox" checked={(familyManualChecks[index] || []).includes(check.id)} onChange={() => setFamilyManualChecks(current => {
                                    const next = [...(current[index] || [])];
                                    return { ...current, [index]: next.includes(check.id) ? next.filter(id => id !== check.id) : [...next, check.id] };
                                  })} />
                                  <span>{check.title}</span>
                                </label>)}
                              </div>
                            </section>
                          ) : (
                            <div className="photo-family-preparation-note">
                              <strong>Следующий этап — итоговый JPEG</strong>
                              <p>Подготовьте квадрат 600 × 600 px. После этого проверьте готовый кадр по чек-листу перед скачиванием архива.</p>
                            </div>
                          )}

                          <div className="photo-family-card-actions">
                            <button type="button" className="btn-secondary" disabled={photoBatchBusy} onClick={() => retryPhotoBatchItem(index)}>Повторить проверку</button>
                            <label className="btn-secondary photo-family-replace">Заменить фото<input type="file" accept="image/*" disabled={photoBatchBusy} onChange={event => { replaceFamilyPhoto(index, event.target.files?.[0]); event.target.value = ''; }} /></label>
                            <button type="button" className="btn-secondary" disabled={photoBatchBusy} onClick={() => removeFamilyPhoto(index)}>Удалить</button>
                          </div>
                            </div>
                          </details>
                        </article>;
                      })}
                    </div>
                  </section>}
                </>
              ) : (
                <>
                  <div className="photo-result-screen photo-results-v3 apple-photo-result-screen">
                    {photoVisualReport && <section className={"photo-result-overview is-" + photoResultTone} aria-labelledby="photo-result-title">
                      <div className="photo-result-overview-main">
                        <span className="photo-result-status-icon" aria-hidden="true">
                          <Icon name={photoResultTone === 'warning' ? 'info' : photoResultTone === 'review' ? 'clipboard' : 'check'} size={25}/>
                        </span>
                        <div className="photo-result-overview-copy">
                          <span className="photo-result-eyebrow">ПРОВЕРКА ФОТО</span>
                          <h3 id="photo-result-title">{photoResultHeadline}</h3>
                          <p>{photoResultSummary}</p>
                        </div>
                      </div>
                      <div className="photo-result-overview-stats" aria-label="Сводка проверки">
                        <div><strong>{photoWarningCount}</strong><span>замечаний</span></div>
                        <div><strong>{photoUnknownCount}</strong><span>пунктов для ручной сверки</span></div>
                      </div>
                    </section>}
                  {photoVisualReport && (
                    <section className="photo-result-guidance" aria-labelledby="photo-result-guidance-title">
                      <div className="photo-result-section-heading">
                        <div><span className="photo-result-eyebrow">РЕКОМЕНДАЦИИ</span><h3 id="photo-result-guidance-title">Что можно улучшить</h3></div>
                        <span className="photo-result-action-count">{photoAnalysisInsights?.actions?.length || 0} пунктов</span>
                      </div>
                      {photoAnalysisInsights?.actions?.length ? (
                        <div className="photo-result-action-list">
                          {photoAnalysisInsights.actions.map(action => {
                            const presentation = getPhotoResultActionPresentation(action);
                            return <button type="button" key={action.id}
                              className={"photo-result-action is-" + presentation.status + (photoIssueFocus === action.id ? ' is-active' : '')}
                              aria-pressed={photoIssueFocus === action.id}
                              onClick={() => {
                                setPhotoIssueFocus(action.id);
                                setPhotoPreviewMode('crop');
                                triggerHaptic();
                                const previewCard = document.getElementById('photo-result-preview-card');
                                const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                                previewCard?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
                              }}>
                              <span className="photo-result-action-icon"><Icon name={presentation.icon} size={19}/></span>
                              <span className="photo-result-action-copy">
                                <span className="photo-result-action-status">{presentation.statusLabel}</span>
                                <strong>{presentation.title}</strong>
                                <small>{presentation.description}</small>
                              </span>
                              <Icon name="arrow" size={17} className="photo-result-action-chevron"/>
                            </button>;
                          })}
                        </div>
                      ) : (
                        <div className="photo-result-all-clear">
                          <Icon name="check" size={20}/>
                          <div><strong>AI не обнаружил явных замечаний</strong><span>Завершите короткую ручную сверку перед подачей.</span></div>
                        </div>
                      )}
                    </section>
                  )}
                  <div className="photo-result-preview-card" id="photo-result-preview-card">
                    <div className="photo-result-preview-heading">
                      <div>
                        <span className="photo-result-eyebrow">ПРЕДПРОСМОТР</span>
                        <h3>Ваше фото</h3>
                        <p>Посмотрите исходник и будущий квадрат для заявки DV.</p>
                      </div>
                      <span className="photo-result-preview-size">600 × 600 px</span>
                    </div>
                    {photoPreviewUrl ? (
                      <>
                        <div className="photo-preview-mode-toggle" role="group" aria-label="Режим предпросмотра фотографии">
                          <button type="button" className={photoPreviewMode === 'original' ? 'is-active' : ''} aria-pressed={photoPreviewMode === 'original'} onClick={() => setPhotoPreviewMode('original')}>Исходник</button>
                          <button type="button" className={photoPreviewMode === 'crop' ? 'is-active' : ''} aria-pressed={photoPreviewMode === 'crop'} onClick={() => setPhotoPreviewMode('crop')}>Итоговый квадрат</button>
                        </div>
                        <div
                          className={`photo-preview-wrap ${photoPreviewMode === 'crop' ? 'is-draggable' : 'is-original'}`}
                          onPointerDown={event => {
                            if (photoPreviewMode !== 'crop' || !photoCropPlan || event.target.closest('button,input,label')) return;
                            cropDragRef.current = {
                              x: event.clientX,
                              y: event.clientY,
                              shift: photoCropShift,
                              cropSize: photoCropPlan.size,
                              baseSize: photoCropBasePlan.size,
                            };
                            event.currentTarget.setPointerCapture?.(event.pointerId);
                          }}
                          onPointerMove={event => {
                            const drag = cropDragRef.current;
                            if (photoPreviewMode !== 'crop' || !drag || !photoCropPlan) return;
                            const rect = event.currentTarget.getBoundingClientRect();
                            if (!rect.width || !rect.height) return;
                            const cropRatio = drag.cropSize / drag.baseSize;
                            setPhotoCropShift({
                              x: Math.max(-10, Math.min(10, drag.shift.x - ((event.clientX - drag.x) / rect.width) * cropRatio * 100)),
                              y: Math.max(-10, Math.min(10, drag.shift.y - ((event.clientY - drag.y) / rect.height) * cropRatio * 100)),
                            });
                          }}
                          onPointerUp={() => { cropDragRef.current = null; }}
                          onPointerCancel={() => { cropDragRef.current = null; }}
                          style={{ width: '100%', maxWidth: '480px', margin: '12px auto 8px' }}
                          aria-label={photoPreviewMode === 'crop' ? 'Точный квадрат итогового кадра. Перетаскивайте фото для изменения положения.' : 'Исходная фотография целиком.'}
                        >
                          {photoPreviewMode === 'crop' && photoCropPlan ? (
                            <div className="photo-crop-stage">
                              <div
                                className="photo-crop-image-layer"
                                style={{
                                  left: `${-(photoCropPlan.x / photoCropPlan.size) * 100}%`,
                                  top: `${-(photoCropPlan.y / photoCropPlan.size) * 100}%`,
                                  width: `${(photoMeta.width / photoCropPlan.size) * 100}%`,
                                  height: `${(photoMeta.height / photoCropPlan.size) * 100}%`,
                                }}
                              >
                                <img src={photoPreviewUrl} alt={photoCropPlan.previewOnly ? 'Предварительный центральный квадрат для ручной оценки' : 'Точный предпросмотр итогового кадра'} />
                                {photoLandmarks?.length >= 455 && photoMeta?.width && photoMeta?.height && (
                                  <svg className="photo-landmark-overlay" viewBox={`0 0 ${photoMeta.width} ${photoMeta.height}`} preserveAspectRatio="none" aria-hidden="true">
                                    {photoGuideVisibility.eye && <line className={photoIssueFocus === 'eye-line' || photoIssueFocus === 'eyes' ? 'photo-eye-landmark-line photo-highlight-line' : 'photo-eye-landmark-line'} x1={photoLandmarks[33].x * photoMeta.width} y1={photoLandmarks[33].y * photoMeta.height} x2={photoLandmarks[263].x * photoMeta.width} y2={photoLandmarks[263].y * photoMeta.height} />}
                                    {photoGuideVisibility.center && <line className={photoIssueFocus === 'centering' ? 'photo-face-axis-line photo-highlight-line' : 'photo-face-axis-line'} x1={((photoLandmarks[234].x + photoLandmarks[454].x) / 2) * photoMeta.width} y1={photoLandmarks[10].y * photoMeta.height} x2={((photoLandmarks[234].x + photoLandmarks[454].x) / 2) * photoMeta.width} y2={photoLandmarks[152].y * photoMeta.height} />}
                                    {photoGuideVisibility.head && <line className={photoIssueFocus === 'head-size' || photoIssueFocus === 'frontal' ? 'photo-head-height-line photo-highlight-line' : 'photo-head-height-line'} x1={photoLandmarks[10].x * photoMeta.width} y1={photoLandmarks[10].y * photoMeta.height} x2={photoLandmarks[152].x * photoMeta.width} y2={photoLandmarks[152].y * photoMeta.height} />}
                                    {photoGuideVisibility.head && Number.isFinite(photoVisualReport?.segmentation?.hairTopY) && <line className="photo-hair-top-line" strokeDasharray={photoVisualReport.segmentation.headTopSource === 'person-silhouette' ? '6 5' : undefined} x1={(photoVisualReport.segmentation.hairBandLeft ?? 0.2) * photoMeta.width} y1={photoVisualReport.segmentation.hairTopY * photoMeta.height} x2={(photoVisualReport.segmentation.hairBandRight ?? 0.8) * photoMeta.width} y2={photoVisualReport.segmentation.hairTopY * photoMeta.height} />}
                                    {photoGuideVisibility.eye && [33, 263].map(idx => <circle key={idx} cx={photoLandmarks[idx].x * photoMeta.width} cy={photoLandmarks[idx].y * photoMeta.height} r={Math.max(photoMeta.width * 0.009, 3)} />)}
                                    {photoGuideVisibility.head && [10, 152].map(idx => <circle key={idx} cx={photoLandmarks[idx].x * photoMeta.width} cy={photoLandmarks[idx].y * photoMeta.height} r={Math.max(photoMeta.width * 0.009, 3)} />)}
                                  </svg>
                                )}
                              </div>
                              <div className="photo-crop-guide-layer" aria-hidden="true">
                                {photoGuideVisibility.head && <div className="photo-guide-head" />}
                                {photoGuideVisibility.eye && <>
                                  <span className="photo-guide-eye-zone" />
                                  <span className="photo-guide-eye-line" />
                                </>}
                                {photoGuideVisibility.center && <span className="photo-guide-center-line" />}
                              </div>
                            </div>
                          ) : (
                            <div className="photo-original-stage" style={{ aspectRatio: `${photoMeta.width || 3} / ${photoMeta.height || 4}` }}>
                              <img className="photo-source-image" src={photoPreviewUrl} alt="Исходная фотография целиком" />
                              {photoLandmarks?.length >= 455 && photoMeta?.width && photoMeta?.height && (
                                <svg className="photo-source-overlay" viewBox={`0 0 ${photoMeta.width} ${photoMeta.height}`} preserveAspectRatio="none" aria-hidden="true">
                                  {photoGuideVisibility.eye && <line className="photo-eye-landmark-line" x1={photoLandmarks[33].x * photoMeta.width} y1={photoLandmarks[33].y * photoMeta.height} x2={photoLandmarks[263].x * photoMeta.width} y2={photoLandmarks[263].y * photoMeta.height} />}
                                  {photoGuideVisibility.center && <line className="photo-face-axis-line" x1={((photoLandmarks[234].x + photoLandmarks[454].x) / 2) * photoMeta.width} y1={photoLandmarks[10].y * photoMeta.height} x2={((photoLandmarks[234].x + photoLandmarks[454].x) / 2) * photoMeta.width} y2={photoLandmarks[152].y * photoMeta.height} />}
                                  {photoGuideVisibility.head && <line className="photo-head-height-line" x1={photoLandmarks[10].x * photoMeta.width} y1={photoLandmarks[10].y * photoMeta.height} x2={photoLandmarks[152].x * photoMeta.width} y2={photoLandmarks[152].y * photoMeta.height} />}
                                </svg>
                              )}
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <div style={{ width: 220, height: 220, background: 'var(--line)', borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' }}>
                        <Icon name="info" size={32} />
                      </div>
                    )}
                    {photoPreviewUrl && <p className="photo-crop-instruction">{photoPreviewMode === 'crop' ? (photoCropPlan?.previewOnly ? 'Показан центральный квадрат. Откройте настройки кадрирования, чтобы изменить его.' : 'Так будет выглядеть квадратный файл. При необходимости переместите фото пальцем.') : 'Показан оригинал. Переключитесь на «Итоговый квадрат», чтобы проверить кадр для подачи.'}</p>}
                    {photoCropPlan?.previewOnly && <p className="photo-crop-review-note" role="note">Для этого снимка не рассчитано интеллектуальное кадрирование. Показан центральный квадрат для ручной оценки; проверка фото и требования к экспорту не меняются.</p>}
                    {photoLandmarks?.length >= 455 && <div className="photo-landmark-legend" aria-label="Обозначения направляющих">
                      <span>Направляющие показывают положение глаз, центра и границу головы.</span>
                    </div>}
                    {photoPreviewUrl && photoCropPlan && <details className="photo-crop-workbench photo-crop-workbench--disclosure">
                      <summary className="photo-crop-summary">
                        <span><strong>Настроить кадрирование</strong><small>{photoCropPlan.previewOnly ? 'Проверьте центральный квадрат вручную.' : 'Автокадрирование готово. При необходимости измените положение фото.'}</small></span>
                        <span className="photo-crop-chevron" aria-hidden="true">⌄</span>
                      </summary>
                      <div className="photo-crop-workbench-body">
                      <div className="photo-crop-workbench-heading">
                        <div><strong>Положение итогового кадра</strong><small>{photoCropPlan.previewOnly ? 'Нет надёжных ориентиров лица: настройте квадрат вручную.' : 'Автокадрирование ориентируется на размер головы 60% и линию глаз 62% от нижнего края.'}</small></div>
                        <button type="button" className="btn-secondary photo-crop-auto-button" onClick={() => { setPhotoCropShift({ x: 0, y: 0 }); setPhotoCropZoom(1); setPhotoPreviewMode('crop'); setPhotoIssueFocus(''); triggerHaptic(); }}>{photoCropPlan.previewOnly ? 'Вернуть по центру' : 'Автокадрирование'}</button>
                      </div>
                      <div className="photo-guide-toggles" aria-label="Показывать направляющие">
                        <label><input type="checkbox" checked={photoGuideVisibility.eye} onChange={event => setPhotoGuideVisibility(current => ({ ...current, eye: event.target.checked }))} /><span>Уровень глаз</span></label>
                        <label><input type="checkbox" checked={photoGuideVisibility.center} onChange={event => setPhotoGuideVisibility(current => ({ ...current, center: event.target.checked }))} /><span>Центр лица</span></label>
                        <label><input type="checkbox" checked={photoGuideVisibility.head} onChange={event => setPhotoGuideVisibility(current => ({ ...current, head: event.target.checked }))} /><span>Высота головы</span></label>
                      </div>
                      {photoCropMetrics?.verticalAnchorConflict && <p className="photo-crop-review-note">Ориентиры глаз и макушка по маске волос расходятся. Автокадрирование выбрало уровень глаз; проверьте верх головы по оригиналу вручную.</p>}
                      {photoCropMetrics && <details className="photo-disclosure photo-crop-metrics-disclosure">
                        <summary><span className="photo-disclosure-summary"><strong>Показатели итогового кадра</strong><small>Голова {photoCropMetrics.headHeightPct.toFixed(1)}% · глаза {photoCropMetrics.eyeLineFromTopPct.toFixed(1)}% от верхнего края · смещение {photoCropMetrics.centerOffsetPct.toFixed(1)}%</small></span></summary>
                        <div className="photo-disclosure-content">
                        <div className="photo-crop-metrics" aria-label="Измерения итогового кадра">
                        <article className={`photo-crop-metric ${photoCropMetrics.headHeightStatus === 'pass' ? 'is-in-range' : photoCropMetrics.headHeightEstimated ? 'is-estimate' : 'is-out-of-range'}`}>
                          <div className="photo-crop-metric-top"><span>Высота головы</span><strong>{photoCropMetrics.headHeightPct.toFixed(1)}%</strong></div>
                          <div className="photo-crop-meter"><span style={{ left: `${Math.max(0, Math.min(100, ((photoCropMetrics.headHeightPct - 50) / 19) * 100))}%` }} /></div>
                          <small>{photoCropMetrics.headHeightEstimated ? 'Макушка оценена приблизительно — проверьте вручную' : photoCropMetrics.headHeightStatus === 'pass' ? 'В официальном диапазоне 50–69%' : 'Вне официального диапазона 50–69%'}</small>
                        </article>
                        <article className={`photo-crop-metric ${photoCropMetrics.eyeLineStatus === 'pass' ? 'is-in-range' : 'is-out-of-range'}`}>
                          <div className="photo-crop-metric-top"><span>Уровень глаз от верхнего края</span><strong>{photoCropMetrics.eyeLineFromTopPct.toFixed(1)}%</strong></div>
                          <div className="photo-crop-meter"><span style={{ left: `${Math.max(0, Math.min(100, ((photoCropMetrics.eyeLineFromTopPct - 31) / 13) * 100))}%` }} /></div>
                          <small>{photoCropMetrics.eyeLineStatus === 'pass' ? 'В официальном диапазоне 31–44%' : 'Вне официального диапазона 31–44%'}</small>
                        </article>
                        <article className={`photo-crop-metric ${photoCropMetrics.centerOffsetPct <= 4.5 ? 'is-in-range' : 'is-out-of-range'}`}>
                          <div className="photo-crop-metric-top"><span>Центр лица в кадре</span><strong>{photoCropMetrics.centerXPct.toFixed(1)}%</strong></div>
                          <div className="photo-crop-meter"><span style={{ left: `${Math.max(0, Math.min(100, photoCropMetrics.centerXPct))}%` }} /></div>
                          <small>{photoCropMetrics.centerOffsetPct <= 4.5 ? 'Близко к центральной оси' : `Смещение от центра: ${photoCropMetrics.centerOffsetPct.toFixed(1)} п.п.`}</small>
                        </article>
                        </div>
                        </div>
                      </details>}
                      {photoVisualReport?.measurements?.landmarkQuality?.level !== 'high' && <p className="photo-crop-review-note">Геометрия ориентиров требует ручной проверки. Не полагайтесь на автоматические измерения, пока не проверите глаза, макушку и подбородок.</p>}
                      <div className="photo-crop-controls">
                        <div className="photo-crop-control"><label htmlFor="photo-crop-zoom">Масштаб кадра</label><input id="photo-crop-zoom" type="range" min={photoCropPlan.minZoom} max={photoCropPlan.maxZoom} step="0.01" value={photoCropPlan.zoom} onChange={event => { setPhotoPreviewMode('crop'); setPhotoCropZoom(Number(event.target.value)); }} /><output>{Math.round(photoCropPlan.zoom * 100)}%</output></div>
                        <div className="photo-crop-control"><label htmlFor="photo-crop-x">Сдвиг по горизонтали</label><input id="photo-crop-x" type="range" min="-10" max="10" step="0.5" value={photoCropShift.x} onChange={event => { setPhotoPreviewMode('crop'); setPhotoCropShift(current => ({ ...current, x: Number(event.target.value) })); }} /><output>{photoCropShift.x.toFixed(1)}%</output></div>
                        <div className="photo-crop-control"><label htmlFor="photo-crop-y">Сдвиг по вертикали</label><input id="photo-crop-y" type="range" min="-10" max="10" step="0.5" value={photoCropShift.y} onChange={event => { setPhotoPreviewMode('crop'); setPhotoCropShift(current => ({ ...current, y: Number(event.target.value) })); }} /><output>{photoCropShift.y.toFixed(1)}%</output></div>
                        <button type="button" className="btn-secondary" onClick={() => { setPhotoCropShift({ x: 0, y: 0 }); setPhotoCropZoom(1); setPhotoIssueFocus(''); }}>Сбросить кадр</button>
                      </div>
                      </div>
                    </details>}
                    <div className="photo-result-file-meta">
                       <strong>{photoMeta.name}</strong>
                       <span>{(photoMeta.size / 1000).toFixed(1)} kB <i/> {photoMeta.formatLabel || 'Формат не определён'} <i/> {photoMeta.width || '?'}×{photoMeta.height || '?'} px</span>
                       {photoMeta.analysisResolution?.downscaled && <span>AI-анализ: {photoMeta.analysisResolution.width} × {photoMeta.analysisResolution.height} px · уменьшенная копия</span>}
                    </div>
                  </div>

                  {(photoSourceFileTitle || photoSourceFileDescription) && photoVisualReport && (photoMeta?.format !== 'jpeg' || photoMeta?.size > PHOTO_MAX_BYTES || photoMeta?.width !== 600 || photoMeta?.height !== 600 || !photoMeta?.readable || photoTechnicalIssues.length > 0) && (
                    <section className="photo-result-file-note" aria-label="Параметры исходного файла">
                      <span className="photo-result-file-icon"><Icon name="file" size={18}/></span>
                      <div><strong>{photoSourceFileTitle || 'Исходный файл'}</strong><p>{photoSourceFileDescription}</p></div>
                    </section>
                  )}

                  {photoInspectionBusy && <p style={{ textAlign: 'center', fontWeight: '600', color: 'var(--brand-blue)' }}>Анализ изображения...</p>}

                  {photoResult && <>
                    <details className="photo-disclosure photo-technical-details">
                      <summary><span className="photo-disclosure-summary"><strong>Технические требования</strong><small>Пройдено {photoResult.passedCount || 0} из {photoResult.checks?.length || 0} проверок</small></span></summary>
                      <div className="photo-disclosure-content">
                        <div className="native-list-group">
                          {photoResult.checks.map(item => (
                            <div className="native-list-item" key={item.id}>
                              <div className="list-icon" style={{ background: item.passed ? 'rgba(52, 199, 89, 0.15)' : 'rgba(255, 59, 48, 0.15)', color: item.passed ? 'var(--success)' : 'var(--danger)' }}><Icon name={item.passed ? 'check' : 'info'} size={18}/></div>
                              <div className="list-body"><strong>{item.label}</strong><span>{item.detail}</span></div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </details>
                  </>}

                  {photoVisualReport && <>

                    <details className="photo-disclosure photo-result-full-report">
                      <summary><span className="photo-disclosure-summary"><strong>Подробности проверки</strong><small>Технические параметры, измерения и полный отчёт AI</small></span></summary>
                      <div className="photo-disclosure-content">
                  
                    <h3 style={{ fontSize: '20px', margin: '32px 0 12px 16px', color: 'var(--ink)' }}>DV Smart — анализ исходного снимка</h3>
                    <p className="photo-crop-instruction">Эти результаты относятся к исходному фото до кадрирования. Точные измерения итогового квадратного кадра показаны выше.</p>
                    <div className={`result-banner ${photoVisualReport.visualStatus === 'pass' ? 'success' : 'warning'}`}>
                      <div className="result-icon"><Icon name={photoVisualReport.visualStatus === 'pass' ? 'check' : 'info'} size={24}/></div>
                      <div className="result-content"><h3>{photoVisualReport.warningCount > 0 ? 'Есть замечания' : photoVisualReport.unknownCount > 0 ? 'Нужна ручная сверка' : 'Композиция в норме'}</h3><p>{photoVisionMessage || 'Проверьте предупреждения ниже'}</p></div>
                    </div>
                    {photoVisualReport.measurements && <details className="photo-disclosure photo-source-measurements">
                      <summary><span className="photo-disclosure-summary"><strong>Показатели исходного снимка</strong><small>{photoVisualReport.measurements.landmarkQuality?.label || 'Геометрические показатели доступны'}</small></span></summary>
                      <div className="photo-disclosure-content">
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(112px, 1fr))', gap: '8px', margin: '14px 0' }}>
                          {Number.isFinite(photoVisualReport.measurements.headHeightPct) && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>Голова с волосами</small><strong style={{ display: 'block', fontSize: '18px' }}>{photoVisualReport.measurements.headHeightPct.toFixed(1)}%</strong><small style={{ color: 'var(--muted)' }}>норма 50–69%</small></div>}
                          {Number.isFinite(photoVisualReport.measurements.eyeLinePct) && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>Уровень глаз от нижнего края</small><strong style={{ display: 'block', fontSize: '18px' }}>{photoVisualReport.measurements.eyeLinePct.toFixed(1)}%</strong><small style={{ color: 'var(--muted)' }}>официальный диапазон 56–69%</small></div>}
                          {Number.isFinite(photoVisualReport.measurements.centerOffsetPct) && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>Смещение центра</small><strong style={{ display: 'block', fontSize: '18px' }}>{photoVisualReport.measurements.centerOffsetPct.toFixed(1)}%</strong><small style={{ color: 'var(--muted)' }}>по горизонтали</small></div>}
                          {photoVisualReport.measurements.landmarkQuality && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>Качество ориентиров</small><strong style={{ display: 'block', fontSize: '14px', margin: '4px 0' }}>{photoVisualReport.measurements.landmarkQuality.label}</strong><small style={{ color: 'var(--muted)', lineHeight: 1.4 }}>{photoVisualReport.measurements.landmarkQuality.detail}</small></div>}
                          {photoVisualReport.measurements.facePose && <div style={{ padding: '12px', border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--surface)' }}><small style={{ color: 'var(--muted)' }}>3D-поза головы</small><strong style={{ display: 'block', fontSize: '15px' }}>Y {Math.abs(photoVisualReport.measurements.facePose.yawDegrees).toFixed(1)}° · P {Math.abs(photoVisualReport.measurements.facePose.pitchDegrees).toFixed(1)}°</strong><small style={{ color: 'var(--muted)' }}>наклон {Math.abs(photoVisualReport.measurements.facePose.rollDegrees).toFixed(1)}°</small></div>}
                        </div>
                      </div>
                    </details>}
                    <details className="photo-disclosure photo-ai-details">
                      <summary><span className="photo-disclosure-summary"><strong>Подробности AI-проверки</strong><small>{photoVisualReport.warningCount || 0} замечаний · {photoVisualReport.unknownCount || 0} пунктов требуют ручной сверки</small></span></summary>
                      <div className="photo-disclosure-content">
<div className="photo-ai-advice"><strong>{photoAnalysisInsights?.headline || 'AI-рекомендации'}</strong><p>{photoAnalysisInsights?.summary || 'Некоторые параметры требуют личной проверки.'}</p>{photoAnalysisInsights?.actions?.map(action => <button type="button" key={action.id} className={`${photoIssueFocus === action.id ? 'is-active' : ''} photo-ai-action-${action.status || 'unknown'}`} onClick={() => setPhotoIssueFocus(action.id)}><span className="photo-ai-action-status">{action.status === 'warning' ? 'Замечание AI' : 'Нужна ручная проверка'}</span><span>{action.instruction || action.label || action.id}</span></button>)}</div>
                    <h4 className="photo-audit-section-title">Сопоставление с официальными параметрами</h4><p className="photo-audit-note">AI оценивает видимые параметры по опубликованным требованиям. Это предварительная проверка, а не решение Госдепартамента США.</p>
                    <div className="native-list-group">
                      {photoVisualReport.checks.filter(item => ['head-size','eye-line','centering','landmark-quality','background','frontal','eyes','expression','face-detection'].includes(item.id)).map(item => (
                        <div className="native-list-item" key={item.id}>
                          <div className="list-body"><strong style={{ color: item.status === 'pass' ? 'var(--ink)' : 'var(--warning)' }}>{item.label}</strong><span>{item.detail}</span></div>
                        </div>
                      ))}
                    </div>
                    <h4 className="photo-audit-section-title">Дополнительные AI-рекомендации по качеству</h4>
                    <div className="native-list-group">{photoVisualReport.checks.filter(item => !['head-size','eye-line','centering','landmark-quality','background','frontal','eyes','expression','face-detection'].includes(item.id)).map(item => <div className={`native-list-item ${photoIssueFocus === item.id ? 'photo-issue-focused' : ''}`} key={item.id}><div className="list-body"><strong>{item.label}</strong><span>{item.detail}</span></div></div>)}</div>
                      </div>
                    </details>
                      </div>
                    </details>
                  </>}
                  {!hasPhotoPassAccess && (
                    <QuickPurchasePanel
                      title="Подготовить файл для DV"
                      description="Откройте экспорт JPEG 600 × 600 px, точное кадрирование и повторную проверку готового файла."
                      products={[
                        { productKey: 'photo_pass_7d', title: '1 Готовое DV-фото', description: 'Одно фото · 7 дней доступа', price: 129, buttonLabel: 'Сформировать 1 фото · 129 ⭐' },
                        { productKey: 'premium_30d', title: 'Семейный и полный доступ', description: 'Экспорт без лимита · семья · AI · Библиотека', price: 399, buttonLabel: 'Семейный доступ · 399 ⭐', featured: true },
                      ]}
                    />
                  )}

                  {!hasPhotoPassAccess && <div className="photo-manual-review photo-result-manual-review" style={{ marginTop: '22px' }}>
                    <h3>Проверьте перед подачей</h3>
                    <p>Эти требования нельзя надёжно подтвердить автоматически. Отметьте каждый пункт после личной проверки.</p>
                    {PHOTO_SELF_CHECKS.map(item => (
                      <label className="native-checkbox-label" key={item.id}>
                        <input type="checkbox" checked={photoSelfChecks.includes(item.id)} onChange={() => togglePhotoSelfCheck(item.id)} />
                        <span><b>{item.title}</b><small>{item.detail}</small></span>
                      </label>
                    ))}
                  </div>}

                  {photoExportUrl && photoExportMeta && <>
                     <div className="apple-photo-export-success" style={{ marginTop: '32px', padding: '24px', background: 'var(--surface)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--success)', textAlign: 'center' }}>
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
                       <p className="photo-audit-note">{getPhotoAnalysisModeLabel(photoExportMeta.analysisMode)}</p>
                       <p className="photo-audit-note">Требования DV: {PHOTO_DV_REQUIREMENTS.version} · сверено {formatPhotoVerificationDate(PHOTO_DV_REQUIREMENTS.verifiedOn)}. Цветовой профиль: {photoExportMeta.colorSpaceObserved === 'srgb' ? 'контекст sRGB подтверждён API браузера' : 'контекст sRGB запрошен, но API браузера не предоставил подтверждение профиля JPEG'}.</p>
                       {photoExportMeta.cropMetrics && (
                         <div className="photo-final-crop-metrics" aria-label="Фактическая композиция итогового JPEG">
                           <span><strong>{photoExportMeta.cropMetrics.headHeightPct.toFixed(1)}%</strong><small>Высота головы {photoExportMeta.cropMetrics.headHeightEstimated ? '· оценка, сверить вручную' : '· маска волос'}</small></span>
                           <span><strong>{photoExportMeta.cropMetrics.eyeLineFromTopPct.toFixed(1)}%</strong><small>Глаза от верхнего края (31–44%)</small></span>
                           <span><strong>{photoExportMeta.cropMetrics.centerOffsetPct.toFixed(1)}%</strong><small>Смещение от центра</small></span>
                         </div>
                       )}
                       {photoExportInsights?.actions?.length ? (
                         <section className="photo-result-guidance photo-export-audit-guidance" aria-label="Рекомендации по итоговому JPEG">
                           <div className="photo-result-section-heading">
                             <div><span className="photo-result-eyebrow">ПО ИТОГАМ ПОВТОРНОЙ ПРОВЕРКИ</span><h3>Что исправить или сверить</h3></div>
                             <span className="photo-result-action-count">{photoExportInsights.actions.length} пунктов</span>
                           </div>
                           <div className="photo-result-action-list">
                             {photoExportInsights.actions.map(action => {
                               const presentation = getPhotoResultActionPresentation(action);
                               return <div className={'photo-result-action is-' + presentation.status} key={'export-' + action.id}>
                                 <span className="photo-result-action-icon"><Icon name={presentation.icon} size={19}/></span>
                                 <span className="photo-result-action-copy">
                                   <span className="photo-result-action-status">{presentation.statusLabel}</span>
                                   <strong>{presentation.title}</strong>
                                   <small>{action.instruction || presentation.description}</small>
                                 </span>
                               </div>;
                             })}
                           </div>
                         </section>
                       ) : <p className="photo-audit-note">Повторная визуальная проверка не выявила пунктов для дополнительного внимания; ручная сверка остаётся обязательной.</p>}
                       <p className="photo-audit-note">Ручная сверка: <strong>{photoExportAudit?.manualReview.completedCount ?? 0}/{photoExportAudit?.manualReview.totalCount ?? PHOTO_SELF_CHECKS.length}</strong>. Отметки пересчитываются сразу; статус выше обновляется без повторного AI-анализа.</p>
                       <div className="native-list-group">{(photoExportAudit?.checks || []).map(item => <div className="native-list-item" key={item.id}><div className={`list-icon audit-icon status-${item.manuallyConfirmed ? 'pass' : item.status}`}><Icon name={item.manuallyConfirmed || item.status === 'pass' ? 'check' : item.status === 'warning' ? 'info' : 'clock'} size={16}/></div><div className="list-body"><strong>{item.label}{item.manuallyConfirmed ? ' · Сверено вручную' : ''}</strong><span>{item.detail}</span></div></div>)}</div>
                       <p className="photo-audit-note">Автоматическая проверка не определяет дату съёмки и отсутствие цифровой ретуши. Перед отправкой сравните файл с официальным шаблоном. Источники: <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[0]} target="_blank" rel="noreferrer">требования Госдепартамента</a>, <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[1]} target="_blank" rel="noreferrer">шаблон композиции</a>, <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[2]} target="_blank" rel="noreferrer">цифровые параметры</a>.</p>
                     </div>
                  </>}
                  {photoExportMessage && !photoExportUrl && <div className="native-info-box error native-inline-error" role="alert"><Icon name="info" size={18}/><p>{photoExportMessage}</p></div>}
                  </div>
                </>
              )}
            </div>

                        <div className="photo-trust-stack">
              <details className="photo-privacy-details">
                <summary>
                  <span className="photo-trust-icon"><Icon name="lock" size={18}/></span>
                  <span className="photo-trust-copy"><strong>Фото обрабатывается на вашем устройстве</strong><small>Исходный файл не отправляется на серверы DV Navigator</small></span>
                  <span className="photo-disclosure-chevron" aria-hidden="true">›</span>
                </summary>
                <div className="photo-privacy-expanded">
                  <p>Распознавание лица, измерения и кадрирование выполняются на вашем устройстве. Файл изображения не отправляется на серверы DV Navigator, Vercel или Supabase для анализа.</p>
                  <p>При согласованном запуске MediaPipe браузер дополнительно загружает библиотеку и модели с jsDelivr и Google Cloud Storage. Эти поставщики могут видеть технические сведения сетевого запроса; SDK может передавать Google метрики производительности и использования — не само изображение.</p>
                  <a href="/privacy">Политика конфиденциальности</a>
                </div>
              </details>
              <section className="photo-ai-consent-card" aria-label="Настройка расширенного AI-анализа">
                <div className="photo-ai-consent-row">
                  <details className="photo-ai-consent-details">
                    <summary>
                      <span className="photo-trust-icon photo-ai-trust-icon"><Icon name="spark" size={18}/></span>
                      <span className="photo-ai-consent-copy">
                        <strong>Расширенный AI-анализ</strong>
                        <small>Фото остаётся на устройстве · <span className="photo-ai-consent-more">Подробнее <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><path d="M4.25 2.5 7.75 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg></span></small>
                      </span>
                    </summary>
                    <div className="photo-ai-consent-expanded">
                      <p>При включении браузер загружает библиотеку и модели MediaPipe с jsDelivr и Google Cloud Storage. Распознавание и обработка изображения выполняются на устройстве; сам файл и его пиксели не отправляются Google. Google может получать технические метрики производительности и использования через SDK.</p>
                      <a href="https://developers.google.com/edge/mediapipe/solutions/privacy" target="_blank" rel="noreferrer">Уведомление MediaPipe</a>
                    </div>
                  </details>
                  <label className="photo-ai-consent-toggle" onClick={(event) => event.stopPropagation()}>
                    <input type="checkbox" role="switch" aria-label="Расширенный AI-анализ" checked={photoTelemetryConsent} onChange={handlePhotoConsentChange} disabled={photoInspectionBusy || photoBatchBusy}/>
                    <span className="photo-ai-consent-switch" aria-hidden="true"/>
                  </label>
                </div>
              </section>
              <details className="photo-requirements-details">
                <summary className="photo-requirements-version-note">
                  <span className="photo-trust-icon photo-requirements-icon"><Icon name="file" size={18}/></span>
                  <span className="photo-requirements-copy"><strong>Требования и шаблон Госдепартамента</strong><small>Сверено {formatPhotoVerificationDate(PHOTO_DV_REQUIREMENTS.verifiedOn)} · {PHOTO_DV_REQUIREMENTS.digitalImage.width} × {PHOTO_DV_REQUIREMENTS.digitalImage.height} px · до {Math.round(PHOTO_DV_REQUIREMENTS.digitalImage.maxBytes / 1000)} КБ</small></span>
                  <span className="photo-disclosure-chevron" aria-hidden="true">›</span>
                </summary>
                <div className="photo-requirements-expanded">
                  <p>Для электронной заявки DV: JPEG 600 × 600 px, не более 240 КБ и сжатие не выше 20:1. Высота головы — 50–69%; уровень глаз — 56–69% от нижнего края кадра.</p>
                  <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[0]} target="_blank" rel="noreferrer">Официальные требования к фото</a>
                  <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[1]} target="_blank" rel="noreferrer">Шаблон композиции Госдепартамента</a>
                  <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[2]} target="_blank" rel="noreferrer">Параметры цифрового изображения</a>
                  <p className="photo-requirements-disclaimer">Автоматическая проверка помогает подготовить снимок, но не заменяет окончательную оценку Госдепартамента США.</p>
                </div>
              </details>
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
