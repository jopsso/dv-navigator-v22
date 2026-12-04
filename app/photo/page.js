'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import QuickPurchasePanel from '../components/QuickPurchasePanel';
import {
  buildPhotoAnalysisInsights,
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
import { createDvJpegBlob } from '../../lib/photo-jpeg-export.mjs';
import { Icon } from '../components/AppUi';
import { getDocumentVaultPhotoParticipants } from '../../lib/document-vault.mjs';
import { clearPreparedPhotos, markPreparedPhoto, removePreparedPhoto } from '../../lib/preparation-plan.mjs';
import './family-photo.css';

async function buildStoredZip(entries) { const table=new Uint32Array(256); for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);table[n]=c>>>0;} const crc=b=>{let c=0xffffffff;for(const v of b)c=table[(c^v)&255]^(c>>>8);return(c^0xffffffff)>>>0;}; const enc=new TextEncoder(),local=[],central=[];let offset=0;const w16=(v,p,n)=>v.setUint16(p,n,true),w32=(v,p,n)=>v.setUint32(p,n,true); for(const e of entries){const name=enc.encode(e.name),sum=crc(e.bytes),h=new Uint8Array(30+name.length),v=new DataView(h.buffer);w32(v,0,0x04034b50);w16(v,4,20);w16(v,6,0x0800);w32(v,14,sum);w32(v,18,e.bytes.length);w32(v,22,e.bytes.length);w16(v,26,name.length);h.set(name,30);local.push(h,e.bytes);const d=new Uint8Array(46+name.length),dv=new DataView(d.buffer);w32(dv,0,0x02014b50);w16(dv,4,20);w16(dv,6,20);w16(dv,8,0x0800);w32(dv,16,sum);w32(dv,20,e.bytes.length);w32(dv,24,e.bytes.length);w16(dv,28,name.length);w32(dv,42,offset);d.set(name,46);central.push(d);offset+=h.length+e.bytes.length;}const size=central.reduce((n,x)=>n+x.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer);w32(ev,0,0x06054b50);w16(ev,8,entries.length);w16(ev,10,entries.length);w32(ev,12,size);w32(ev,16,offset);return new Blob([...local,...central,end],{type:'application/zip'});}

async function saveFamilyFileBlob(blob, fileName, title, shareText) {
  const telegramPlatform = typeof window !== 'undefined' ? window.Telegram?.WebApp?.platform : '';
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isMobileDevice = ['ios', 'android'].includes(String(telegramPlatform).toLowerCase())
    || /Android|iPhone|iPad|iPod/i.test(userAgent)
    || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  if (isMobileDevice && typeof File !== 'undefined' && typeof navigator !== 'undefined'
    && typeof navigator.share === 'function') {
    const file = new File([blob], fileName, {
      type: blob.type || (fileName.endsWith('.zip') ? 'application/zip' : 'image/jpeg'),
      lastModified: Date.now(),
    });
    let canShareFiles = true;
    if (typeof navigator.canShare === 'function') {
      try { canShareFiles = navigator.canShare({ files: [file] }); }
      catch { canShareFiles = false; }
    }
    if (canShareFiles) {
      try {
        await navigator.share({ files: [file], title, text: shareText });
        return { status: 'shared' };
      } catch (error) {
        if (error?.name === 'AbortError') return { status: 'cancelled' };
        // Some embedded browsers expose Web Share but reject local files.
        // Fall through to a regular download instead of blocking the user.
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
  return { status: 'downloaded' };
}

async function saveFamilyArchiveBlob(blob) {
  return saveFamilyFileBlob(
    blob,
    'dv-family-photos.zip',
    'Архив фотографий семьи для DV',
    'Архив фотографий семьи. Выберите сохранение в файлы или другое приложение.'
  );
}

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

const PHOTO_FAMILY_MANUAL_CHECKS = PHOTO_SELF_CHECKS.filter(check => ['recent', 'glasses', 'unaltered', 'quality'].includes(check.id));

const PHOTO_ANALYSIS_MAX_DIMENSION = 2400;
const PHOTO_ADVANCED_AI_PREFERENCE_STORAGE_KEY = 'dv-photo-advanced-ai-preference-v1';
const PHOTO_CANONICAL_MIME_TYPES = Object.freeze({
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tiff: 'image/tiff',
  avif: 'image/avif',
  heif: 'image/heif',
});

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

async function inspectBrowserPhotoFile(file, onProgress = () => {}, { enableAdvancedModels = true } = {}) {
  const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const assessment = getPhotoFileAssessment({ headerBytes, sizeBytes: file.size, mimeType: file.type, fileName: file.name });
  let objectUrl = '';
  let image = null;
  let analysisCanvas = null;
  let imageBitmapFallback = null;
  try {
    if (assessment.canDecode) {
      const canonicalMime = PHOTO_CANONICAL_MIME_TYPES[assessment.format];
      const previewBlob = canonicalMime && file.type !== canonicalMime
        ? new Blob([file], { type: canonicalMime })
        : file;
      objectUrl = URL.createObjectURL(previewBlob);
      image = await new Promise(resolve => {
        const candidate = new Image();
        candidate.decoding = 'async';
        let settled = false;
        const finish = value => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          candidate.onload = null;
          candidate.onerror = null;
          resolve(value);
        };
        const timeoutId = window.setTimeout(() => finish(null), 12000);
        candidate.onload = () => finish(candidate);
        candidate.onerror = () => finish(null);
        candidate.src = objectUrl;
      });

      // Some browsers trust a Blob URL's declared MIME more than its byte signature.
      // Decode the real bytes locally when the browser's <img> decoder rejects them.
      if (!image && typeof createImageBitmap === 'function') {
        try {
          imageBitmapFallback = await createImageBitmap(previewBlob);
          image = imageBitmapFallback;
          const canvas = document.createElement('canvas');
          canvas.width = imageBitmapFallback.width;
          canvas.height = imageBitmapFallback.height;
          const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
          if (context) {
            context.drawImage(imageBitmapFallback, 0, 0);
            const normalizedBlob = await new Promise(resolve => canvas.toBlob(resolve, canonicalMime || 'image/png'));
            if (normalizedBlob) {
              URL.revokeObjectURL(objectUrl);
              objectUrl = URL.createObjectURL(normalizedBlob);
            }
          }
          canvas.width = 0;
          canvas.height = 0;
        } catch {
          image = null;
        }
      }
      if (!image) { URL.revokeObjectURL(objectUrl); objectUrl = ''; }
    }
    const decodedWidth = image?.naturalWidth || image?.width || null;
    const decodedHeight = image?.naturalHeight || image?.height || null;
    const technicalReport = evaluatePhotoMetadata({
      jpegSignature: assessment.isJpeg,
      sizeBytes: file.size,
      width: decodedWidth,
      height: decodedHeight,
      readable: Boolean(image),
    });
    onProgress({ stage: 'decode', label: 'Изображение прочитано; готовим анализ', percent: 6 });
    let analysis = null;
    let analysisResolution = null;
    let analysisError = '';
    if (image) {
      const analysisInput = createPhotoAnalysisSource(image);
      analysisCanvas = analysisInput.canvas;
      analysisResolution = {
        width: analysisInput.width,
        height: analysisInput.height,
        originalWidth: decodedWidth,
        originalHeight: decodedHeight,
        downscaled: analysisInput.downscaled,
        maxDimension: PHOTO_ANALYSIS_MAX_DIMENSION,
        scale: Number.isFinite(analysisInput.scale) ? analysisInput.scale : 1,
        note: analysisInput.downscaled
          ? 'Для AI-моделей использована уменьшенная копия; исходный файл и его геометрия не изменялись.'
          : 'AI-модели использовали исходное разрешение.',
      };
      try {
        analysis = await analyzeDvSmartPhoto({
          image: analysisInput.source,
          fileName: file.name || '',
          fileSizeBytes: file.size,
          jpegSignature: assessment.isJpeg,
          onProgress,
          enableAdvancedModels,
        });
      } catch (error) {
        // A temporary model/network failure must not discard a valid local image or its preview.
        analysisError = error?.message || 'Локальная AI-модель временно недоступна.';
      }
    }
    const visualReport = analysis?.visualReport || evaluatePhotoVisual({ faceDetectionAvailable: false });
    const note = !assessment.canDecode
      ? assessment.issue
      : !image
        ? 'Файл распознан как изображение, но браузер не смог его декодировать. Возможно, файл повреждён или формат не поддерживается этим устройством.'
        : analysisError
          ? 'Фотография загружена и доступна для ручной сверки. ' + analysisError
          : assessment.isJpeg
            ? (analysis?.message || 'AI-анализ выполнен.')
            : assessment.note + ' AI-анализ выполнен для предварительной оценки.';
    return {
      objectUrl,
      image,
      width: decodedWidth,
      height: decodedHeight,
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
    imageBitmapFallback?.close?.();
  }
}

async function inspectPreparedPhotoBlob(blob, { fileName = '', enableAdvancedModels = true } = {}) {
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
      enableAdvancedModels,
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

async function loadFamilyPreviewImage(item) {
  if (!item?.thumbnailUrl) throw new Error('Предпросмотр исходного фото недоступен. Замените фотографию.');

  return new Promise((resolve, reject) => {
    const candidate = new Image();
    let settled = false;
    const finish = (error, image = null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      candidate.onload = null;
      candidate.onerror = null;
      if (error) reject(error);
      else resolve(image);
    };
    const timeoutId = window.setTimeout(
      () => finish(new Error('Не удалось загрузить исходное фото для подготовки JPEG.')),
      12000
    );
    candidate.decoding = 'async';
    candidate.onload = () => finish(null, candidate);
    candidate.onerror = () => finish(new Error('Браузер не смог декодировать исходное фото.'));
    candidate.src = item.thumbnailUrl;
  });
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
  // Source format and source dimensions are normalized during export.
  // They must not turn an otherwise acceptable portrait into a warning.
  const overallStatus = !inspection.image
    ? 'technical-warning'
    : getPhotoResultStatus({
      technicalStatus: 'pass',
      visualStatus: visual?.visualStatus,
      warningCount: visual?.warningCount || 0,
      unknownCount: visual?.unknownCount || 0,
    });
  return {
    id: index + '-' + (file.name || 'photo'),
    name: file.name || ('Фото ' + (index + 1)),
    formatLabel: inspection.assessment.formatLabel,
    size: file.size,
    width: inspection.width || inspection.image?.naturalWidth || inspection.image?.width || null,
    height: inspection.height || inspection.image?.naturalHeight || inspection.image?.height || null,
    analysisResolution: inspection.analysisResolution || null,
    analysisMode: inspection.analysisMode || 'unavailable',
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
    role: getFamilyDefaultRole(index),
    sourceTechnicalIssues: (technical?.checks || []).filter(item => !item.passed).map(item => item.detail),
    technicalIssues: [],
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
    case 'source-ai-reused':
      return 'AI-анализ исходного снимка сохранён. Итоговый JPEG проверен по формату, размеру и читаемости без повторного запуска модели.';
    default:
      return 'Режим повторного AI-анализа не удалось определить; проверьте итоговый JPEG вручную.';
  }
}

function formatRussianCount(value, one, few, many) {
  const count = Math.abs(Number(value) || 0);
  const lastTwo = count % 100, last = count % 10;
  return count + ' ' + (lastTwo >= 11 && lastTwo <= 14 ? many : last === 1 ? one : last >= 2 && last <= 4 ? few : many);
}

function getFamilyDefaultRole(index) {
  return index === 0 ? 'Заявитель' : index === 1 ? 'Супруг / Супруга' : 'Ребёнок';
}

function getFamilyRoleLabel(role, index, results = [], roles = {}) {
  const selectedRole = role || getFamilyDefaultRole(index);
  if (selectedRole !== 'Ребёнок') return selectedRole;
  let childNumber = 0;
  for (let current = 0; current <= index; current += 1) {
    const currentRole = roles[current] ?? results[current]?.role ?? getFamilyDefaultRole(current);
    if (currentRole === 'Ребёнок') childNumber += 1;
  }
  return 'Ребёнок ' + Math.max(1, childNumber);
}

function getFamilyArchiveLabel(name, role, index, results = [], roles = {}) {
  const fallback = getFamilyRoleLabel(role, index, results, roles) || ('Участник ' + (index + 1));
  const raw = String(name || fallback).trim();
  return raw.replace(/[^a-z0-9а-яё_-]+/gi, '-').replace(/^-+|-+$/g, '') || ('family-member-' + (index + 1));
}

function getPhotoFriendlyCheckDetail(check) {
  const passed = check?.status === 'pass';
  switch (check?.id) {
    case 'sharpness':
    case 'eye-sharpness': return passed ? 'Резкость в норме. Дополнительно оцените глаза при увеличении.' : 'Увеличьте изображение и проверьте, что глаза и контуры лица не смазаны.';
    case 'background': return passed ? 'Ровный светлый фон без заметных отвлекающих элементов.' : 'Проверьте белый или почти белый однотонный фон без предметов и заметных теней.';
    case 'exposure':
    case 'face-light': return passed ? 'Освещение выглядит равномерным, без резких теней.' : 'Проверьте, нет ли резких теней и пересвеченных участков на лице.';
    case 'contrast': return passed ? 'Черты лица хорошо различимы.' : 'Убедитесь, что детали лица отчётливо видны.';
    case 'head-size':
    case 'eye-line': return check.detail || 'Сверьте показатель с официальным диапазоном.';
    case 'frontal': return passed ? 'Положение головы выглядит фронтальным.' : 'Проверьте, что лицо обращено прямо к камере.';
    case 'eyes': return passed ? 'Оба глаза распознаны и открыты.' : 'Проверьте, что оба глаза открыты и хорошо видны.';
    case 'expression': return passed ? 'Выражение лица выглядит нейтральным.' : 'Проверьте нейтральное выражение лица и закрытый рот.';
    case 'centering': return passed ? 'Лицо расположено близко к центру кадра.' : 'Проверьте положение лица относительно центра кадра.';
    case 'eye-glare': return 'Проверьте крупным планом, что глаза не закрыты очками или бликами.';
    case 'face-detection': return passed ? 'В кадре распознано одно лицо.' : 'Убедитесь, что в кадре только один заявитель и лицо хорошо видно.';
    case 'landmark-quality': return passed ? 'Геометрические ориентиры распознаны достаточно чётко.' : 'Проверьте положение глаз, макушки и подбородка по шаблону.';
    default: return passed ? 'Автоматическая проверка не отметила проблем.' : 'Параметр требует дополнительной визуальной проверки.';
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
function getFamilyVisibleIssueDetail(check, fallback = '') {
  const detail = String(check?.detail || '');
  if (check?.id !== 'frontal' || check?.status !== 'warning') return detail || fallback;
  const readAngle = pattern => {
    const match = pattern.exec(detail);
    return match ? Number(match[1].replace(',', '.')) : 0;
  };
  const yaw = readAngle(/поворот\s+([\d.,]+)°/i);
  const pitch = readAngle(/наклон вверх\/вниз\s+([\d.,]+)°/i);
  const roll = readAngle(/наклон в сторону\s+([\d.,]+)°/i);
  if (roll > 5) return 'Наклон в сторону ' + roll.toFixed(1) + '° — держите голову ровно.';
  if (pitch > 10) return 'Наклон вверх/вниз ' + pitch.toFixed(1) + '° — смотрите прямо в камеру и держите голову ровно.';
  if (yaw > 10) return 'Поворот головы ' + yaw.toFixed(1) + '° — смотрите прямо в камеру.';
  return detail || fallback;
}


export default function PhotoPage() {
  const { hasPhotoPassAccess, hasPremiumAccess, isTelegramMiniApp, openMainPaywall, openAgencyPaywall, currentPlanId, entitlementSummary, session, refreshAccessData, accessLoading, isAdmin } = useGlobal();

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
  const cropPointerPointsRef = useRef(new Map());
  const cropPinchRef = useRef(null);
  const [photoCleanView, setPhotoCleanView] = useState(false);
  const [photoPurchaseInView, setPhotoPurchaseInView] = useState(false);
  const [photoSelfChecks, setPhotoSelfChecks] = useState([]);
  const [photoCropShift, setPhotoCropShift] = useState({ x: 0, y: 0 });
  const [photoCropZoom, setPhotoCropZoom] = useState(1);
  const [photoGuideVisibility, setPhotoGuideVisibility] = useState({ eye: true, center: true, head: true });
  const [photoIssueFocus, setPhotoIssueFocus] = useState('');
  const [activeFamilySheetIndex, setActiveFamilySheetIndex] = useState(null);
  const [familyNames, setFamilyNames] = useState({});
  const [familyRoles, setFamilyRoles] = useState({});
  const [familySlotIds, setFamilySlotIds] = useState({});
  const [familyClaimedSlots, setFamilyClaimedSlots] = useState({});
  const [familyManualChecks, setFamilyManualChecks] = useState({});
  const [familyPreviewModes, setFamilyPreviewModes] = useState({});
  const [familyCropAdjustments, setFamilyCropAdjustments] = useState({});
  const [familyPreparingIndex, setFamilyPreparingIndex] = useState(null);
  const [familyExportBusy, setFamilyExportBusy] = useState(false);
  const [familyExportMessage, setFamilyExportMessage] = useState('');
  const [photoInspectionBusy, setPhotoInspectionBusy] = useState(false);
  const [photoAnalysisProgress, setPhotoAnalysisProgress] = useState(null);
  const [photoAdvancedAiEnabled, setPhotoAdvancedAiEnabled] = useState(true);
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
  const [requestedPhotoParticipant, setRequestedPhotoParticipant] = useState(null);

  useEffect(() => {
    const requestedId = new URLSearchParams(window.location.search).get('participant');
    if (!requestedId) return;
    const participants = getDocumentVaultPhotoParticipants();
    const index = participants.findIndex(person => person.id === requestedId);
    if (index < 0) return;
    setRequestedPhotoParticipant({ ...participants[index], index });
    setPhotoMode(index === 0 && participants.length === 1 ? 'single' : 'family');
  }, []);

  useEffect(() => {
    if (!requestedPhotoParticipant || photoMode !== 'family' || photoBatchBusy) return;
    if (photoBatchResults.length > requestedPhotoParticipant.index) {
      setActiveFamilySheetIndex(requestedPhotoParticipant.index);
    }
  }, [requestedPhotoParticipant, photoMode, photoBatchBusy, photoBatchResults.length]);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(PHOTO_ADVANCED_AI_PREFERENCE_STORAGE_KEY) === 'disabled') {
        setPhotoAdvancedAiEnabled(false);
      }
    } catch {
      // Advanced AI remains enabled by default when storage is unavailable.
    }
  }, []);

  useEffect(() => {
    if (!photoExportUrl) return;
    const target = document.getElementById('photo-export-success');
    if (!target) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }, [photoExportUrl]);

  const photoProfileLimit = Number(entitlementSummary?.max_profiles || (currentPlanId === 'agency_pack_25' ? 25 : currentPlanId === 'solo_season' ? 1 : 8));
  const photoProfileUsed = Number(entitlementSummary?.used_profiles_count || 0);
  const existingAgencyProfileSlots = (Array.isArray(entitlementSummary?.profile_slots) ? entitlementSummary.profile_slots : [])
    .filter(slot => slot?.role === 'client' && typeof slot?.profile_slot_id === 'string')
    .slice()
    .sort((a,b) => String(a.display_name || '').localeCompare(String(b.display_name || ''), 'ru'));

  function getPhotoProfileSlotId(index) {
    const participant = getDocumentVaultPhotoParticipants()[index] || {};
    return currentPlanId === 'agency_pack_25'
      ? familySlotIds[index] || 'agency-client-' + (index + 1)
      : index === 0 ? 'applicant' : participant.id || 'family-' + index;
  }

  const photoClaimedQueueCount = photoBatchResults.filter((item, index) => {
    const slotId = getPhotoProfileSlotId(index);
    return Boolean(familyClaimedSlots[slotId]);
  }).length;
  const photoPendingQueueCount = Math.max(0, photoBatchResults.length - photoClaimedQueueCount);
  const photoSlotsReserved = photoProfileUsed + photoPendingQueueCount;
  const supportsFamilyPhotoSlots = isAdmin || ['family_season','winner_60d','agency_pack_25'].includes(currentPlanId);

  function getAgencyClientNumber(index) {
    const claimedInCurrentQueue = photoClaimedQueueCount;
    return Math.max(0, photoProfileUsed - claimedInCurrentQueue) + index + 1;
  }

  async function claimPhotoProfileSlot(profileSlotId, displayName, role) {
    if (!isTelegramMiniApp) return { ok: true, already_claimed: true };
    if (!session?.access_token) throw new Error('Сессия Telegram истекла. Откройте Mini App заново.');
    const response = await fetch('/api/profiles/claim-slot', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + session.access_token,
      },
      body: JSON.stringify({
        profile_slot_id: profileSlotId,
        display_name: displayName || '',
        role: role || 'applicant',
      }),
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok !== true) {
      const code = payload?.code || '';
      if (code === 'SLOTS_LIMIT_REACHED') {
        if (currentPlanId === 'agency_pack_25') openAgencyPaywall();
        else if (currentPlanId === 'solo_season' || currentPlanId === 'free') {
          openMainPaywall({ trigger: 'photo_export' });
        }
        setFamilyExportMessage(currentPlanId === 'agency_pack_25'
          ? 'Использованы все ' + photoProfileLimit + ' мест. Откройте дополнительный пакет агентства.'
          : 'Лимит участников текущего тарифа исчерпан.');
      }
      throw new Error(payload?.error || 'Не удалось подтвердить доступ к экспорту фото.');
    }
    if (payload.already_claimed !== true) {
      try { await refreshAccessData?.(); } catch {}
    }
    return payload;
  }

  const photoBatchSummary = photoBatchResults.reduce((summary, item) => {
    const status = item.finalBlob && item.finalTechnicalReport
      ? getPhotoResultStatus({
        technicalStatus: item.finalTechnicalReport.technicalStatus,
        visualStatus: item.finalVisualReport?.visualStatus || item.visualStatus,
        warningCount: item.finalVisualReport?.warningCount ?? item.visualWarnings ?? 0,
        unknownCount: item.finalVisualReport?.unknownCount ?? item.visualUnknown ?? 0,
      })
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
    if (!photoMeta || photoMode !== 'single' || !photoVisualReport) { setPhotoPurchaseInView(false); return undefined; }
    const target = document.getElementById('photo-purchase-card');
    if (!target || typeof IntersectionObserver === 'undefined') { setPhotoPurchaseInView(false); return undefined; }
    const observer = new IntersectionObserver(([entry]) => setPhotoPurchaseInView(entry.isIntersecting && entry.intersectionRatio >= 0.12), { threshold: [0, 0.12, 0.25] });
    observer.observe(target);
    return () => observer.disconnect();
  }, [photoMeta, photoMode, photoVisualReport]);

  useEffect(() => {
    if (!photoExportUrl) return undefined;
    return () => URL.revokeObjectURL(photoExportUrl);
  }, [photoExportUrl]);

  async function inspectPhoto(file, enableAdvancedModels = photoAdvancedAiEnabled) {
    if (!file || singleInspectionRef.current) return;
    singleInspectionRef.current = true;
    singlePhotoFileRef.current = file;
    removePreparedPhoto('applicant');
    photoBatchFilesRef.current = [];
    setPhotoResult(null); setPhotoMeta(null); setPhotoVisualReport(null); setPhotoVisionMessage('');
    setPhotoExportUrl(''); setPhotoExportBlob(null); setPhotoDownloadMessage(''); setPhotoExportMeta(null);
    setPhotoExportMessage(''); setPhotoSelfChecks([]); setPhotoPreviewUrl(''); setPhotoPreviewMode('crop'); setPhotoCleanView(false);
    setPhotoInspectionBusy(true);
    setPhotoAnalysisProgress({ stage: 'start', label: 'Подготавливаем локальный анализ', percent: 2 });
    try {
      const inspection = await inspectBrowserPhotoFile(file, setPhotoAnalysisProgress, { enableAdvancedModels });
      setPhotoMeta({
        name: file.name || 'Фотография',
        size: file.size,
        type: file.type || 'не определён',
        format: inspection.assessment.format,
        formatLabel: inspection.assessment.formatLabel,
        width: inspection.width || inspection.image?.naturalWidth || inspection.image?.width || null,
        height: inspection.height || inspection.image?.naturalHeight || inspection.image?.height || null,
        analysisResolution: inspection.analysisResolution || null,
        readable: Boolean(inspection.image),
      });
      setPhotoPreviewUrl(inspection.objectUrl);
      setPhotoPreviewMode('crop');
      setPhotoCleanView(false);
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

  async function inspectPhotoBatch(files, enableAdvancedModels = photoAdvancedAiEnabled, preserveFamilyMetadata = false) {
    if (!hasPremiumAccess || photoBatchRunRef.current || familyExportBusy) return;
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;
    const maxSlots = Math.max(0, Math.min(250, (Number(photoProfileLimit) || 8) - photoProfileUsed));
    if (maxSlots <= 0) {
      setPhotoBatchMessage('Использованы все ' + photoProfileLimit + ' мест текущего тарифа.');
      return;
    }
    const limitedFiles = selectedFiles.slice(0, maxSlots);
    photoBatchResults.forEach(item => { if (item.thumbnailUrl) URL.revokeObjectURL(item.thumbnailUrl); if (item.finalUrl) URL.revokeObjectURL(item.finalUrl); });
    photoBatchRunRef.current = true;
    photoBatchCancelRef.current = false;
    clearPreparedPhotos();
    photoBatchFilesRef.current = limitedFiles;
    singlePhotoFileRef.current = null;
    setPhotoBatchResults([]);
    if (!preserveFamilyMetadata) {
      const vaultParticipants = getDocumentVaultPhotoParticipants();
      const suggestedNames = Object.fromEntries(limitedFiles
        .map((file, index) => [index, currentPlanId === 'agency_pack_25'
          ? (vaultParticipants[index]?.displayName || 'Клиент ' + (photoProfileUsed + index + 1))
          : vaultParticipants[index]?.displayName || ''])
        .filter(([, name]) => Boolean(name)));
      setFamilyNames(suggestedNames);
      setFamilyRoles(Object.fromEntries(limitedFiles.map((file, index) => [
        index,
        currentPlanId === 'agency_pack_25' ? 'Клиент' : vaultParticipants[index]?.role || getFamilyDefaultRole(index),
      ])));
      setFamilySlotIds(currentPlanId === 'agency_pack_25'
        ? Object.fromEntries(limitedFiles.map((file, index) => [index, 'agency-client-' + crypto.randomUUID()]))
        : {});
      setFamilyClaimedSlots({});
      setFamilyCropAdjustments({});
    }
    setFamilyManualChecks({}); setFamilyPreviewModes({}); setFamilyExportMessage('');
    setPhotoBatchTotal(limitedFiles.length);
    setPhotoBatchMessage(selectedFiles.length > limitedFiles.length
      ? 'Выбраны первые ' + maxSlots + ' файлов — это лимит мест текущего тарифа. Проверка выполняется последовательно.'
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
          }, { enableAdvancedModels });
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
        : '');
    } finally {
      setPhotoBatchBusy(false);
      photoBatchRunRef.current = false;
      photoBatchCancelRef.current = false;
    }
  }

  async function appendFamilyPhotos(files, enableAdvancedModels = photoAdvancedAiEnabled) {
    if (!hasPremiumAccess || photoBatchRunRef.current || familyExportBusy) return;
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;

    // Preserve completed participants. If the previous queue was stopped,
    // keep only completed files so participant indexes stay aligned.
    const existingResults = [...photoBatchResults];
    const existingFiles = photoBatchFilesRef.current.slice(0, existingResults.length);
    const maxSlots = Math.max(1, Math.min(250, Number(photoProfileLimit) || 8));
    const claimedInCurrentQueue = existingResults.filter((item, index) => {
      const slotId = familySlotIds[index];
      return Boolean(slotId && familyClaimedSlots[slotId]);
    }).length;
    const pendingInQueue = Math.max(0, existingResults.length - claimedInCurrentQueue);
    const availableSlots = Math.max(0, maxSlots - photoProfileUsed - pendingInQueue);
    if (!availableSlots) {
      setPhotoBatchMessage('Уже использованы все ' + maxSlots + ' мест текущего тарифа.');
      return;
    }
    const limitedFiles = selectedFiles.slice(0, availableSlots);
    if (!limitedFiles.length) return;

    const results = existingResults.slice(0, existingFiles.length);
    const baseIndex = results.length;
    const vaultParticipants = getDocumentVaultPhotoParticipants();
    setFamilyRoles(current => ({
      ...current,
      ...Object.fromEntries(limitedFiles.map((file, offset) => [
        baseIndex + offset,
        currentPlanId === 'agency_pack_25' ? 'Клиент' : vaultParticipants[baseIndex + offset]?.role || getFamilyDefaultRole(baseIndex + offset),
      ])),
    }));
    setFamilyNames(current => ({
      ...current,
      ...Object.fromEntries(limitedFiles
        .map((file, offset) => [baseIndex + offset, currentPlanId === 'agency_pack_25'
          ? (vaultParticipants[baseIndex + offset]?.displayName || 'Клиент ' + (Math.max(0, photoProfileUsed - existingResults.filter((item, itemIndex) => Boolean(familySlotIds[itemIndex] && familyClaimedSlots[familySlotIds[itemIndex]])).length) + baseIndex + offset + 1))
          : vaultParticipants[baseIndex + offset]?.displayName || ''])
        .filter(([, name]) => Boolean(name))),
    }));
    if (currentPlanId === 'agency_pack_25') {
      setFamilySlotIds(current => ({
        ...current,
        ...Object.fromEntries(limitedFiles.map((file, offset) => [
          baseIndex + offset,
          'agency-client-' + crypto.randomUUID(),
        ])),
      }));
    }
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
          }, { enableAdvancedModels });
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
          ? 'Добавлено ' + appendedCount + ' фото. Ещё ' + skippedCount + ' не помещаются: максимум ' + maxSlots + ' мест.'
          : 'Добавлено новых фото: ' + appendedCount + '.');
    } finally {
      setPhotoBatchBusy(false);
      photoBatchRunRef.current = false;
      photoBatchCancelRef.current = false;
    }
  }

  function handleAdvancedAiChange(event) {
    const enableAdvancedModels = Boolean(event.target.checked);
    setPhotoAdvancedAiEnabled(enableAdvancedModels);
    try {
      window.localStorage.setItem(PHOTO_ADVANCED_AI_PREFERENCE_STORAGE_KEY, enableAdvancedModels ? 'enabled' : 'disabled');
    } catch {
      // The selected AI preference still applies to this session if storage is unavailable.
    }
    if (photoInspectionBusy || photoBatchBusy) return;

    const familyFiles = photoBatchFilesRef.current;
    if (familyFiles.length) {
      inspectPhotoBatch(familyFiles, enableAdvancedModels, true);
      return;
    }

    if (singlePhotoFileRef.current) {
      inspectPhoto(singlePhotoFileRef.current, enableAdvancedModels);
    }
  }

  async function replaceFamilyPhoto(index,file){if(!file||photoBatchRunRef.current)return;const participant=getDocumentVaultPhotoParticipants()[index];if(participant?.id)removePreparedPhoto(participant.id);const old=photoBatchResults[index];const files=[...photoBatchFilesRef.current];files[index]=file;photoBatchFilesRef.current=files;setPhotoBatchBusy(true);let inspection;try{inspection=await inspectBrowserPhotoFile(file, undefined, { enableAdvancedModels: photoAdvancedAiEnabled });const next=buildFamilyPhotoResult(file,index,inspection);if(old?.thumbnailUrl)URL.revokeObjectURL(old.thumbnailUrl);if(old?.finalUrl)URL.revokeObjectURL(old.finalUrl);setPhotoBatchResults(current=>current.map((item,i)=>i===index?next:item));setFamilyManualChecks(current=>({...current,[index]:[]}));setFamilyPreviewModes(current=>({...current,[index]:'grid'}));setFamilyCropAdjustments(current=>({...current,[index]:{zoom:1,shift:{x:0,y:0}}}));setPhotoBatchMessage('Фотография заменена и проверена.');}catch(error){setPhotoBatchMessage(error?.message||'Не удалось заменить фото.');}finally{setPhotoBatchBusy(false);}}
  function updateFamilyCropAdjustment(index, patch) {
    const currentAdjustment = familyCropAdjustments[index] || { zoom: 1, shift: { x: 0, y: 0 } };
    const nextAdjustment = {
      ...currentAdjustment,
      ...patch,
      shift: { ...currentAdjustment.shift, ...(patch.shift || {}) },
    };
    setFamilyCropAdjustments(current => ({ ...current, [index]: nextAdjustment }));

    const currentResult = photoBatchResults[index];
    if (currentResult?.finalBlob || currentResult?.finalUrl) {
      const participant = getDocumentVaultPhotoParticipants()[index];
      if (participant?.id) removePreparedPhoto(participant.id);
      if (currentResult.finalUrl) URL.revokeObjectURL(currentResult.finalUrl);
      setPhotoBatchResults(current => current.map((item, itemIndex) => itemIndex === index ? {
        ...item,
        finalUrl: null,
        finalBlob: null,
        finalVisualReport: null,
        finalTechnicalReport: null,
        finalAnalysisMode: null,
        finalCropMetrics: null,
        finalColorSpaceObserved: null,
      } : item));
      setFamilyManualChecks(current => ({ ...current, [index]: [] }));
      setFamilyPreviewModes(current => ({ ...current, [index]: 'grid' }));
      setFamilyExportMessage('Кадр изменён. Подготовьте новый JPEG и повторно сверьте готовый файл.');
    }
  }

  function removeFamilyPhoto(index) {
    const participant = getDocumentVaultPhotoParticipants()[index];
    if (participant?.id) removePreparedPhoto(participant.id);
    const old = photoBatchResults[index];
    if (old?.thumbnailUrl) URL.revokeObjectURL(old.thumbnailUrl);
    if (old?.finalUrl) URL.revokeObjectURL(old.finalUrl);
    photoBatchFilesRef.current = photoBatchFilesRef.current.filter((_, itemIndex) => itemIndex !== index);
    setPhotoBatchResults(current => current.filter((_, itemIndex) => itemIndex !== index));
    const remap = source => Object.fromEntries(Object.entries(source).reduce((entries, [key, value]) => {
      const oldIndex = Number(key);
      if (oldIndex === index) return entries;
      entries.push([oldIndex > index ? oldIndex - 1 : oldIndex, value]);
      return entries;
    }, []));
    setFamilyNames(current => remap(current));
    setFamilySlotIds(current => remap(current));
    setFamilyRoles(current => {
      const next = remap(current);
      const hasApplicant = Object.values(next).includes('Заявитель');
      if (!hasApplicant && photoBatchResults.length > 1) next[0] = 'Заявитель';
      return next;
    });
    setFamilyManualChecks(current => remap(current));
    setFamilyPreviewModes(current => remap(current));
    setFamilyCropAdjustments(current => remap(current));
    setPhotoBatchTotal(current => Math.max(0, current - 1));
    setFamilyExportMessage('');
  }

  async function createPreparedFamilyPhoto(index, item) {
    if (!item?.thumbnailUrl) throw new Error('Предпросмотр исходного фото недоступен. Замените фотографию.');
    const sourceImage = await loadFamilyPreviewImage(item);
    const sourceWidth = sourceImage.naturalWidth || sourceImage.width;
    const sourceHeight = sourceImage.naturalHeight || sourceImage.height;
    const basePlan = getPhotoCropPlan(item.landmarks, sourceWidth, sourceHeight, item.segmentation)
      || createCenteredPhotoPreviewBasePlan(sourceWidth, sourceHeight);
    const adjustment = familyCropAdjustments[index] || { zoom: 1, shift: { x: 0, y: 0 } };
    const plan = basePlan?.previewOnly
      ? getAdjustedCenteredPhotoPreviewPlan(basePlan, sourceWidth, sourceHeight, adjustment.zoom, adjustment.shift)
      : basePlan && getAdjustedPhotoCropPlan(basePlan, sourceWidth, sourceHeight, adjustment.zoom, adjustment.shift);
    if (!plan) throw new Error('Не удалось подготовить квадратный кадр. Настройте кадр вручную или замените фото.');

    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 600;
    const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
    if (!context) throw new Error('Браузер не поддерживает подготовку JPEG.');
    const colorSpaceObserved = context.getContextAttributes?.()?.colorSpace || null;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, 600, 600);
    context.drawImage(sourceImage, plan.x, plan.y, plan.size, plan.size, 0, 0, 600, 600);

    let encoded;
    try {
      encoded = await createDvJpegBlob(canvas);
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
    const { blob } = encoded;

    const outputUrl = URL.createObjectURL(blob);
    try {
      const decoded = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => reject(new Error('Не удалось прочитать готовый JPEG. Повторите скачивание.'));
        image.src = outputUrl;
      });
      const header = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
      const technicalReport = evaluatePhotoMetadata({
        jpegSignature: header[0] === 255 && header[1] === 216 && header[2] === 255,
        sizeBytes: blob.size,
        width: decoded.width,
        height: decoded.height,
        readable: decoded.width === 600 && decoded.height === 600,
      });
      if (technicalReport.technicalStatus !== 'pass') {
        throw new Error('Готовый JPEG не прошёл техническую проверку. Попробуйте другое фото.');
      }
      const participant = getDocumentVaultPhotoParticipants()[index] || {};
      const displayName = familyNames[index] || participant.displayName || (currentPlanId === 'agency_pack_25' ? 'Клиент ' + getAgencyClientNumber(index) : '');
      const role = currentPlanId === 'agency_pack_25'
        ? 'client'
        : index === 0 ? 'applicant'
          : /супруг|супруга/i.test(familyRoles[index] || participant.role || '') ? 'spouse' : 'child';
      const profileSlotId = getPhotoProfileSlotId(index);
      await claimPhotoProfileSlot(profileSlotId, displayName, role);
      setFamilyClaimedSlots(current => ({ ...current, [profileSlotId]: true }));
      markPreparedPhoto({
        participantId: profileSlotId,
        displayName,
        role: familyRoles[index] || participant.role || (currentPlanId === 'agency_pack_25' ? 'Клиент' : 'Участник'),
        width: decoded.width,
        height: decoded.height,
        sizeBytes: blob.size,
        preparedAt: Date.now(),
      });
      return {
        finalUrl: outputUrl,
        finalBlob: blob,
        finalTechnicalReport: technicalReport,
        finalVisualReport: null,
        finalAnalysisMode: 'source-ai-reused',
        finalCropMetrics: null,
        finalColorSpaceObserved: colorSpaceObserved,
      };
    } catch (error) {
      URL.revokeObjectURL(outputUrl);
      throw error;
    }
  }

  async function downloadFamilyPhoto(index) {
    if (familyExportBusy || photoBatchBusy || !photoBatchResults[index]) return;
    const currentItem = photoBatchResults[index];
    setFamilyExportBusy(true);
    setFamilyPreparingIndex(index);
    setFamilyExportMessage(currentItem.finalBlob
      ? 'Открываем скачивание фотографии…'
      : 'Готовим JPEG 600 × 600 px и сразу открываем скачивание…');
    try {
      let item = currentItem;
      if (!item.finalBlob) {
        const prepared = await createPreparedFamilyPhoto(index, item);
        item = { ...item, ...prepared };
        if (currentItem.finalUrl) URL.revokeObjectURL(currentItem.finalUrl);
        setPhotoBatchResults(current => current.map((candidate, candidateIndex) => candidateIndex === index ? item : candidate));
      }
      const label = getFamilyArchiveLabel(familyNames[index], familyRoles[index] || item.role, index, photoBatchResults, familyRoles);
      const saveResult = await saveFamilyFileBlob(
        item.finalBlob,
        label + '-600x600.jpg',
        'Фотография ' + (familyNames[index] || label) + ' для DV',
        'Подготовленная фотография JPEG 600 × 600 px. Перед подачей самостоятельно проверьте официальные требования.'
      );
      const messages = {
        shared: 'Открылось меню устройства. Выберите «Сохранить изображение» или «Сохранить в Файлы».',
        cancelled: 'Скачивание фотографии отменено.',
        downloaded: 'Скачивание фотографии начато.',
      };
      setFamilyExportMessage(messages[saveResult.status] || 'Фотография подготовлена.');
    } catch (error) {
      setFamilyExportMessage(error?.message || 'Не удалось скачать фотографию участника.');
    } finally {
      setFamilyExportBusy(false);
      setFamilyPreparingIndex(null);
    }
  }

  async function exportFamilyPhotos() {
    if (familyExportBusy || photoBatchBusy || !photoBatchResults.length) return;
    setFamilyExportBusy(true);
    setFamilyExportMessage('Подготавливаем недостающие JPEG и собираем семейный архив…');
    const preparedItems = [...photoBatchResults];
    try {
      for (let index = 0; index < preparedItems.length; index += 1) {
        const item = preparedItems[index];
        if (item.finalBlob) continue;
        setFamilyExportMessage('Подготавливаем фото ' + (index + 1) + ' из ' + preparedItems.length + '…');
        const prepared = await createPreparedFamilyPhoto(index, item);
        preparedItems[index] = { ...item, ...prepared };
      }

      const entries = [];
      for (let index = 0; index < preparedItems.length; index += 1) {
        const item = preparedItems[index];
        if (!item.finalBlob) throw new Error('Не удалось подготовить фото участника ' + (index + 1) + '.');
        const label = getFamilyArchiveLabel(familyNames[index], familyRoles[index] || item.role, index, preparedItems, familyRoles);
        entries.push({
          name: String(index + 1).padStart(2, '0') + '-' + label + '-600x600.jpg',
          bytes: new Uint8Array(await item.finalBlob.arrayBuffer()),
        });
      }

      setPhotoBatchResults(current => current.map((item, index) => preparedItems[index] || item));
      setFamilyExportMessage('Фотографии готовы. Собираем ZIP-архив…');
      const archive = await buildStoredZip(entries);
      const saveResult = await saveFamilyArchiveBlob(archive);
      const messages = {
        shared: 'Открылось меню устройства. Выберите «Сохранить в Файлы», чтобы сохранить ZIP-архив семьи.',
        cancelled: 'Скачивание семейного архива отменено.',
        downloaded: 'Скачивание ZIP-архива семьи начато.',
      };
      setFamilyExportMessage(messages[saveResult.status] || 'Семейный архив подготовлен. AI-замечания и ручная сверка не блокировали скачивание.');
    } catch (error) {
      setPhotoBatchResults(current => current.map((item, index) => preparedItems[index] || item));
      setFamilyExportMessage(error?.message || 'Не удалось собрать семейный архив.');
    } finally {
      setFamilyExportBusy(false);
      setFamilyPreparingIndex(null);
    }
  }

  async function downloadDvPhoto({ share = false, blobOverride = null, purchaseConfirmed = false } = {}) {
    if (!hasPhotoPassAccess && !purchaseConfirmed) { setPhotoDownloadMessage('Экспорт доступен в тарифе «1 Заявитель» или выше.'); return; }
    const blob = blobOverride || photoExportBlob;
    if (!blob) { setPhotoDownloadMessage('Сначала сформируйте фотографию.'); return; }
    const file = new File([blob], 'dv-photo-600x600.jpg', { type: 'image/jpeg', lastModified: Date.now() });

    try {
      const telegramPlatform = typeof window !== 'undefined'
        ? window.Telegram?.WebApp?.platform
        : '';
      const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
      const isMobileDevice = ['ios', 'android'].includes(String(telegramPlatform).toLowerCase())
        || /Android|iPhone|iPad|iPod/i.test(userAgent)
        || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      let canShareFiles = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
      if (canShareFiles && typeof navigator.canShare === 'function') {
        try {
          canShareFiles = navigator.canShare({ files: [file] });
        } catch {
          canShareFiles = false;
        }
      }

      // Mobile WebViews may ignore <a download> for blob: URLs and navigate to the image.
      // Keep the JPEG on-device and hand the File directly to the native share/save sheet.
      if (canShareFiles && (share || isMobileDevice)) {
        await navigator.share({
          files: [file],
          title: share ? 'Фотография для DV' : 'Сохранить фотографию DV',
          text: share
            ? 'Выберите Telegram, затем отправьте файл в «Избранное», чтобы сохранить его в чате с собой.'
            : 'Выберите «Сохранить изображение» или «Сохранить в Файлы», чтобы сохранить готовый JPEG на устройство.',
        });
        setPhotoDownloadMessage(share
          ? 'Меню отправки открыто. Выберите Telegram и чат «Избранное».'
          : 'Системное меню открыто. Выберите «Сохранить изображение» или «Сохранить в Файлы».');
        return;
      }

      // Do not send mobile users to a raw blob: page when the WebView cannot share files.
      if (isMobileDevice) {
        setPhotoDownloadMessage('Системное меню сохранения недоступно в этом WebView. Откройте DV Navigator в браузере устройства и повторите попытку.');
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = 'dv-photo-600x600.jpg';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      setPhotoDownloadMessage('Загрузка JPEG начата.');
    } catch (error) {
      setPhotoDownloadMessage(error?.name === 'AbortError'
        ? (share ? 'Отправка отменена.' : 'Сохранение отменено.')
        : 'Не удалось сохранить JPEG. Попробуйте ещё раз или отправьте файл себе в Telegram.');
    }
  }

  async function exportDvPhoto({ purchaseConfirmed = false } = {}) {
    if (!hasPhotoPassAccess && !purchaseConfirmed) {
      setPhotoExportMessage('Формирование файла доступно в тарифе «1 Заявитель» или выше.');
      return null;
    }
    if (photoExportRunRef.current) return null;

    photoExportRunRef.current = true;
    setPhotoExportBusy(true);
    setPhotoExportMessage('');
    setPhotoExportUrl('');
    setPhotoExportBlob(null);
    setPhotoDownloadMessage('');
    setPhotoExportMeta(null);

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
        enableAdvancedModels: photoAdvancedAiEnabled,
      });
      if (outputAnalysis.technicalReport?.technicalStatus !== 'pass'
        || outputAnalysis.decodedWidth !== 600 || outputAnalysis.decodedHeight !== 600) {
        throw new Error('Готовый JPEG не прошёл финальную проверку фактического формата, размера или разрешения.');
      }
      const compressionRatio = outputAnalysis.technicalReport.compressionRatio
        || (outputAnalysis.decodedWidth * outputAnalysis.decodedHeight * 3) / outputBlob.size;
      await claimPhotoProfileSlot('applicant', 'Заявитель', 'applicant');
      const nextPreviewUrl = URL.createObjectURL(outputBlob);
      setPhotoExportBlob(outputBlob);
      setPhotoExportUrl(nextPreviewUrl);
      markPreparedPhoto({
        participantId: 'applicant',
        displayName: '',
        role: 'Заявитель',
        width: 600,
        height: 600,
        sizeBytes: outputBlob.size,
        preparedAt: Date.now(),
      });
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
      return outputBlob;
    } catch (error) {
      setPhotoExportMessage(error?.message || 'Ошибка обработки.');
      return null;
    } finally {
      setPhotoExportBusy(false);
      photoExportRunRef.current = false;
    }
  }

  function togglePhotoSelfCheck(checkId) { triggerHaptic(); setPhotoSelfChecks(current => current.includes(checkId) ? current.filter(item => item !== checkId) : [...current, checkId]); }
  function resetPhotoCheck() {
    triggerHaptic();
    removePreparedPhoto('applicant');
    setPhotoMode('single');
    singlePhotoFileRef.current = null;
    photoBatchFilesRef.current = [];
    setPhotoResult(null); setPhotoMeta(null); setPhotoPreviewUrl(''); setPhotoPreviewMode('original'); setPhotoCleanView(false); setPhotoVisualReport(null); setPhotoVisionMessage('');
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

  const photoWarningCount = photoVisualReport?.warningCount || 0;
  const photoUnknownCount = photoVisualReport?.unknownCount || 0;
  const photoResultTone = photoWarningCount > 0 || photoUnknownCount > 0 ? 'warning' : 'clear';
  const photoResultHeadline = photoWarningCount > 0 ? 'Требуется правка кадра' : photoUnknownCount > 0 ? 'Кадр подходит · проверьте детали' : 'Кадр подходит · завершите сверку';
  const photoResultSummary = photoWarningCount > 0
    ? 'AI отметил параметр, который стоит исправить или внимательно сверить перед подготовкой файла.'
    : 'Автоматическая проверка оценила композицию. Дату съёмки и отсутствие ретуши подтвердите самостоятельно.';
  const photoPrimaryManualIds = ['recent', 'glasses', 'unaltered', 'quality'];
  const photoPrimaryManualChecks = PHOTO_SELF_CHECKS.filter(item => photoPrimaryManualIds.includes(item.id));
  const photoPrimaryManualCompleted = photoPrimaryManualChecks.filter(item => photoSelfChecks.includes(item.id)).length;
  const photoSecondaryManualChecks = PHOTO_SELF_CHECKS.filter(item => !photoPrimaryManualIds.includes(item.id));
  const photoAutomatedPassedChecks = (photoVisualReport?.checks || []).filter(item => item.status === 'pass');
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
    <div className="photo-page-title-row">
      <h2>Проверка фото</h2>
      <details className="photo-result-settings photo-page-settings">
        <summary
          className="photo-result-settings-trigger"
          aria-label={photoAdvancedAiEnabled ? "Настройки проверки фото" : "Настройки проверки фото. Расширенный AI-анализ выключен"}
          title={photoAdvancedAiEnabled ? "Настройки фото" : "Расширенный AI-анализ выключен"}
        >
          <Icon name="settings" size={19}/>
          {!photoAdvancedAiEnabled && <span className="photo-settings-ai-dot" aria-hidden="true"/>}
        </summary>
        <div className="photo-result-settings-panel photo-settings-sheet-content" role="dialog" aria-modal="true" aria-label="Настройки проверки фото">
          <div className="photo-settings-sheet-header">
            <strong>Настройки проверки</strong>
            <button type="button" aria-label="Закрыть настройки" onClick={event => event.currentTarget.closest('details.photo-page-settings')?.removeAttribute('open')}>Закрыть</button>
          </div>
          <div className="photo-result-ai-setting">
            <div>
              <strong>Расширенный AI-анализ</strong>
              <small>{photoAdvancedAiEnabled ? 'Включён по умолчанию · дополнительные модели лица и позы работают на устройстве.' : 'Выключен вручную · доступны базовые локальные проверки. Включите для 3D-анализа лица и сегментации.'}</small>
            </div>
            <label className="photo-ai-consent-toggle" onClick={event => event.stopPropagation()}>
              <input type="checkbox" role="switch" aria-label="Расширенный AI-анализ" checked={photoAdvancedAiEnabled} onChange={handleAdvancedAiChange} disabled={photoInspectionBusy || photoBatchBusy}/>
              <span className="photo-ai-consent-switch" aria-hidden="true"/>
            </label>
          </div>
          <details className="photo-privacy-details">
            <summary>Конфиденциальность обработки</summary>
            <p>Распознавание лица, измерения и кадрирование выполняются на устройстве. Файл изображения не отправляется на серверы DV Navigator, Vercel или Supabase для анализа.</p>
            <p>Текущая Web SDK MediaPipe 1.2.3 выполняет анализ на устройстве: файл фотографии не отправляется в Google. Библиотека и модели загружаются с jsDelivr и Google Cloud Storage, которые могут получать стандартные технические данные запросов. Разработчик MediaPipe отдельно уточнил, что текущая Web SDK не включает телеметрию; общее уведомление Google о метриках относится к MediaPipe Tasks в целом. При обновлении SDK эту особенность нужно проверять повторно.</p>
            <a href="/privacy">Политика конфиденциальности</a>
          </details>
          <details className="photo-requirements-details">
            <summary className="photo-requirements-version-note">
              <span className="photo-requirements-copy">
                <strong>Требования и шаблон Госдепартамента</strong>
                <small>Сверено {formatPhotoVerificationDate(PHOTO_DV_REQUIREMENTS.verifiedOn)} · {PHOTO_DV_REQUIREMENTS.digitalImage.width} × {PHOTO_DV_REQUIREMENTS.digitalImage.height} px · до {Math.round(PHOTO_DV_REQUIREMENTS.digitalImage.maxBytes / 1000)} КБ</small>
              </span>
            </summary>
            <p>JPEG 600 × 600 px, не более 240 КБ; сжатие не выше 20:1. Высота головы — 50–69%; уровень глаз — 56–69% от нижнего края кадра.</p>
            <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[0]} target="_blank" rel="noreferrer">Официальные требования</a>
            <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[1]} target="_blank" rel="noreferrer">Шаблон композиции</a>
            <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[2]} target="_blank" rel="noreferrer">Цифровые параметры</a>
            <p>Автоматическая проверка не заменяет окончательную оценку Госдепартамента США.</p>
          </details>
        </div>
      </details>
    </div>
    <span hidden data-service-compatibility="photo-checker">DV Smart Photo Validator</span>
    <p>Подготовьте фотографию для заявки DV — свою или всей семьи.</p>
    {isTelegramMiniApp && hasPhotoPassAccess && (
      <div className="dv-photo-slot-summary" role="status">
        <span>{currentPlanId === 'agency_pack_25' ? 'Использовано ' + photoProfileUsed + ' из ' + photoProfileLimit + ' мест' : 'Участники: ' + photoProfileUsed + ' из ' + photoProfileLimit}</span>
        <small>{currentPlanId === 'solo_season' ? 'Экспорт без ограничений для основного заявителя' : currentPlanId === 'agency_pack_25' ? 'Клиентские профили агентства' : 'Семейные профили на весь сезон'}</small>
        {currentPlanId === 'agency_pack_25' && photoProfileUsed >= photoProfileLimit && (
          <button type="button" className="dv-photo-agency-topup" onClick={() => openAgencyPaywall()}>
            Докупить пакет 25 мест · 2 499 ⭐
          </button>
        )}
      </div>
    )}
  </div>
  {!photoMeta && (
    <div className="photo-mode-switch" role="group" aria-label="Режим проверки фотографий">
      <button type="button" className={photoMode === 'single' ? 'is-active' : ''} aria-pressed={photoMode === 'single'} onClick={() => setPhotoMode('single')}>
        <Icon name="user" size={17}/><span>Один человек</span>
      </button>
      <button type="button" className={photoMode === 'family' ? 'is-active' : ''} aria-pressed={photoMode === 'family'} onClick={() => {
        if (isTelegramMiniApp && !supportsFamilyPhotoSlots) {
          openMainPaywall({ trigger: 'photo_export' });
          return;
        }
        setPhotoMode('family');
      }}>
        <Icon name="users" size={17}/><span>{isTelegramMiniApp && currentPlanId === 'solo_season'
          ? '+ Добавить супруга или ребёнка'
          : isTelegramMiniApp && currentPlanId === 'agency_pack_25'
            ? 'Клиенты до ' + photoProfileLimit
            : 'Семья до 8'}</span>
      </button>
    </div>
  )}
  <div key={photoMeta ? "photo-review" : "photo-upload"} className="wizard-step-container fade-slide-up">
              {requestedPhotoParticipant && <div className="photo-plan-target-note" role="status"><strong>Следующий участник для фото:</strong> {requestedPhotoParticipant.displayName || requestedPhotoParticipant.role}. В семейном режиме располагайте фото в том же порядке, что и участники в разделе «Документы».</div>}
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
                  
                  <section className={"photo-batch-card photo-family-hero" + (hasPremiumAccess ? " is-unlocked" : "")} aria-label="Семейная проверка фото" hidden={photoMode !== 'family'}>
                    {!hasPremiumAccess ? <>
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
                      <QuickPurchasePanel
                        title="Семейный доступ"
                        hideHeading
                        termsBeforeButton
                        circularTerms
                        hideAcceptedTermsNote
                        products={[{ productKey: 'premium_30d', title: 'Полный доступ на 30 дней', description: 'Разовая оплата · без автопродления', price: 399, buttonLabel: 'Открыть за 399 ★', featured: true }]}
                      />
                    </> : (
                      <>
                      <div className="photo-family-unlocked-toolbar">
                        <div>
                          <strong>{currentPlanId === 'agency_pack_25' ? 'Фото клиентов' : 'Фотографии семьи'}</strong>
                          <small>{photoBatchResults.length} из {photoProfileLimit} · можно добавить ещё {Math.max(0, photoProfileLimit - photoBatchResults.length)}</small>
                        </div>
                      </div>
                      {isTelegramMiniApp ? (
                        <nav className="dv-photo-family-slot-rail" aria-label={currentPlanId === 'agency_pack_25' ? 'Клиентские профили' : 'Слоты участников'}>
                          {photoBatchResults.map((item, index) => {
                            const slotLabel = currentPlanId === 'agency_pack_25'
                              ? 'Клиент ' + (index + 1)
                              : getFamilyRoleLabel(familyRoles[index] || item.role, index, photoBatchResults, familyRoles);
                            return (
                              <button type="button" key={item.id} className={'dv-photo-family-slot' + (activeFamilySheetIndex === index ? ' is-active' : '')} onClick={() => setActiveFamilySheetIndex(index)}>
                                <strong>{slotLabel}</strong>
                                <small>{item.finalBlob ? 'JPEG готов' : 'Фото загружено'}</small>
                              </button>
                            );
                          })}
                          <label className="dv-photo-family-slot dv-photo-family-slot--add" aria-disabled={photoBatchBusy || familyExportBusy || photoSlotsReserved >= photoProfileLimit}>
                            <strong>＋ Добавить</strong>
                            <small>{photoSlotsReserved >= photoProfileLimit ? 'Места использованы' : 'Новое фото'}</small>
                            <input type="file" accept="image/*" multiple disabled={photoBatchBusy || familyExportBusy || photoSlotsReserved >= photoProfileLimit} onChange={event => { const files = event.target.files; if (photoBatchResults.length > 0) appendFamilyPhotos(files); else inspectPhotoBatch(files); event.target.value = ''; }}/>
                          </label>
                        </nav>
                      ) : (
                        <div className="photo-family-unlocked-toolbar">
                          <div>
                            <strong>Фотографии семьи</strong>
                            <small>{photoBatchResults.length} из 8 · можно добавить ещё {Math.max(0, 8 - photoBatchResults.length)}</small>
                          </div>
                          <label className="photo-family-add-compact" aria-disabled={photoBatchBusy || familyExportBusy || photoBatchResults.length >= 8}>
                            <Icon name="plus" size={16}/>
                            <span>{photoBatchResults.length >= 8 ? 'Лимит достигнут' : 'Добавить фото'}</span>
                            <input type="file" accept="image/*" multiple disabled={photoBatchBusy || familyExportBusy || photoBatchResults.length >= 8} onChange={event => { const files = event.target.files; if (photoBatchResults.length > 0) appendFamilyPhotos(files); else inspectPhotoBatch(files); event.target.value = ''; }}/>
                          </label>
                        </div>
                      )}
                      </>
                    )}
                  </section>


                  {familyExportBusy && <div hidden={photoMode !== 'family'}><NativeSpinner label="Готовим итоговые JPEG для семьи…" /></div>}
                  {familyExportMessage && <p hidden={photoMode !== 'family'} className="photo-family-export-message" role="status">{familyExportMessage}</p>}
                  {photoBatchBusy && <div hidden={photoMode !== 'family'}><NativeSpinner label={`Проверяем семейные фотографии… ${photoBatchResults.length} из ${photoBatchTotal}`} /></div>}
                  {photoBatchBusy && <button hidden={photoMode !== 'family'} type="button" className="btn-secondary" onClick={() => { photoBatchCancelRef.current = true; setPhotoBatchMessage('Останавливаем текущую фотографию…'); }}>Остановить очередь</button>}
                  {photoBatchMessage && <p hidden={photoMode !== 'family'} style={{ textAlign: 'center', fontSize: '13px', color: 'var(--muted)' }}>{photoBatchMessage}</p>}
                  
                  {photoBatchResults.length > 0 && <section hidden={photoMode !== 'family'} className="photo-family-results photo-results-v3 apple-family-results" aria-label="Результаты семейной проверки">
                    <section className={"photo-family-overview is-" + photoBatchTone} aria-label="Общая сводка семейной проверки">
                      <div className="photo-family-overview-main">
                        <span className="photo-family-overview-icon">
                          <Icon name={photoBatchTone === 'clear' ? 'check' : photoBatchTone === 'review' ? 'clipboard' : 'info'} size={22}/>
                        </span>
                        <div>
                                          <h4>{photoBatchHeadline}</h4>
                          <p>{photoBatchSummaryText}</p>
                        </div>
                      </div>
                      <div className="photo-family-overview-stats">
                        <div><strong>{photoBatchSummary.pass}</strong><span>готовы</span></div>
                        <div><strong>{photoBatchSummary.warning + photoBatchSummary['technical-warning']}</strong><span>требуют правки</span></div>
                        <div><strong>{photoBatchSummary.review}</strong><span>нужна сверка</span></div>
                        <div><strong>{photoBatchResults.filter(item => item.finalBlob).length}</strong><span>JPEG подготовлено</span></div>
                      </div>
                      <button type="button" className="btn-primary photo-family-prepare-cta" disabled={photoBatchBusy || familyExportBusy || !photoBatchResults.length} onClick={exportFamilyPhotos}>
                        {familyExportBusy ? 'Готовим фотографии…' : 'Скачать все фото семьи (ZIP)'}
                      </button>
                      <p className="photo-family-export-hint">Недостающие JPEG подготовим автоматически. AI-замечания и ручная сверка не блокируют скачивание.</p>
                    </section>

                    <div className="photo-family-result-list">
                      {photoBatchResults.map((item, index) => {
                        const checks = Array.isArray(item.checks) ? item.checks : [];
                        const isPrepared = Boolean(item.finalUrl && item.finalBlob);
                        const finalAuditAvailable = isPrepared && Boolean(item.finalTechnicalReport);
                        const reportVisual = finalAuditAvailable && item.finalVisualReport
                          ? item.finalVisualReport
                          : { checks, visualStatus: item.visualStatus, warningCount: item.visualWarnings || 0, unknownCount: item.visualUnknown || 0 };
                        const reportChecks = Array.isArray(reportVisual.checks) ? reportVisual.checks : [];
                        const issueChecks = reportChecks.filter(check => check.status === 'warning' && check.id !== 'eye-sharpness' && (check.label || check.detail));
                        const effectiveStatus = finalAuditAvailable
                          ? getPhotoResultStatus({
                            technicalStatus: item.finalTechnicalReport.technicalStatus,
                            visualStatus: reportVisual.visualStatus || item.visualStatus,
                            warningCount: reportVisual.warningCount || 0,
                            unknownCount: reportVisual.unknownCount || 0,
                          })
                          : item.overallStatus || 'review';
                        const tone = effectiveStatus === 'pass' ? 'clear' : effectiveStatus === 'review' ? 'review' : 'warning';
                        const statusLabels = {
                          pass: isPrepared ? 'Готово' : 'Кадр подходит',
                          'technical-warning': 'Не удалось прочитать',
                          warning: 'Нужна правка',
                          review: 'Нужна сверка',
                        };
                        const statusSummaries = {
                          pass: 'AI не отметил замечаний к лицу и композиции. При подготовке исходник будет преобразован в JPEG 600 × 600 px.',
                          'technical-warning': 'Не удалось прочитать изображение на этом устройстве. Попробуйте другой файл или сохраните его в поддерживаемом формате.',
                          warning: 'AI отметил параметры, которые стоит исправить. Ниже показано, на что обратить внимание.',
                          review: 'AI не смог подтвердить часть требований автоматически. Это не означает, что фотография неправильная: сверьте отмеченные пункты вручную.',
                        };
                        const selectedRole = familyRoles[index] ?? item.role ?? getFamilyDefaultRole(index);
                        const roleLabel = getFamilyRoleLabel(selectedRole, index, photoBatchResults, familyRoles);
                        const memberName = String(familyNames[index] || '').trim() || roleLabel;
                        const previewIsClean = familyPreviewModes[index] === 'clean';
                        const previewUrl = finalAuditAvailable ? item.finalUrl : item.thumbnailUrl;
                        const previewLandmarks = finalAuditAvailable ? item.finalVisualReport?.landmarks : item.landmarks;
                        const previewWidth = finalAuditAvailable ? 600 : item.width;
                        const previewHeight = finalAuditAvailable ? 600 : item.height;
                        const cropAdjustment = familyCropAdjustments[index] || { zoom: 1, shift: { x: 0, y: 0 } };
                        const previewCropBase = finalAuditAvailable
                          ? { x: 0, y: 0, size: 600 }
                          : getPhotoCropPlan(item.landmarks, item.width, item.height, item.segmentation)
                            || createCenteredPhotoPreviewBasePlan(item.width, item.height);
                        const previewCrop = finalAuditAvailable
                          ? previewCropBase
                          : previewCropBase?.previewOnly
                            ? getAdjustedCenteredPhotoPreviewPlan(previewCropBase, previewWidth, previewHeight, cropAdjustment.zoom, cropAdjustment.shift)
                            : getAdjustedPhotoCropPlan(previewCropBase, previewWidth, previewHeight, cropAdjustment.zoom, cropAdjustment.shift)
                              || previewCropBase;
                        const pointAt = point => {
                          if (!point || !previewCrop || !previewWidth || !previewHeight) return null;
                          return {
                            x: ((point.x * previewWidth - previewCrop.x) / previewCrop.size) * 100,
                            y: ((point.y * previewHeight - previewCrop.y) / previewCrop.size) * 100,
                          };
                        };
                        const eyeLeft = pointAt(previewLandmarks?.[33]);
                        const eyeRight = pointAt(previewLandmarks?.[263]);
                        const faceTop = pointAt(previewLandmarks?.[10]);
                        const faceBottom = pointAt(previewLandmarks?.[152]);
                        const faceLeft = pointAt(previewLandmarks?.[234]);
                        const faceRight = pointAt(previewLandmarks?.[454]);
                        const hasOtherApplicant = selectedRole !== 'Заявитель' && photoBatchResults.some((candidate, candidateIndex) =>
                          candidateIndex !== index && (familyRoles[candidateIndex] ?? candidate.role) === 'Заявитель'
                        );
                        const manualChecks = familyManualChecks[index] || [];
                        return <article className={"photo-family-result-card apple-family-person-card tone-" + tone + " status-" + effectiveStatus} key={item.id}>
                          <details className="apple-family-person-details" open={activeFamilySheetIndex === index}>
                            <summary className="apple-family-person-summary" aria-label={"Открыть результат участника " + memberName} onClick={event => { event.preventDefault(); setActiveFamilySheetIndex(current => current === index ? null : index); }}>
                              <span className="apple-family-person-summary-photo">
                                {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" /> : <span>{index + 1}</span>}
                              </span>
                              <span className="apple-family-person-summary-copy">
                                <strong>{memberName}</strong>
                                <small>{familyNames[index]?.trim() ? roleLabel + ' · ' : ''}{item.name || 'Исходное фото'} · {isPrepared ? 'JPEG 600 × 600' : (item.width && item.height ? item.width + ' × ' + item.height + ' px' : 'исходный файл')}</small>
                              </span>
                              <span className={"photo-family-status is-" + tone}><i aria-hidden="true"/>{statusLabels[effectiveStatus] || 'Нужна сверка'}</span>
                              <span className="apple-family-person-chevron" aria-hidden="true">›</span>
                            </summary>
                            {activeFamilySheetIndex === index && createPortal(
                              <div className="apple-family-sheet-layer">
                                <button type="button" className="apple-family-sheet-backdrop" aria-label="Закрыть карточку участника" onClick={() => setActiveFamilySheetIndex(null)}/>
                                <div className="apple-family-person-body apple-family-results" role="dialog" aria-modal="true" aria-label={"Проверка участника " + memberName}>
                              <div className="apple-family-sheet-header">
                                <div className="apple-family-sheet-title">
                                  <strong>{roleLabel}</strong>
                                  <small>{familyNames[index]?.trim() || 'Участник ' + (index + 1) + ' из ' + photoBatchResults.length}</small>
                                </div>
                                <button type="button" className="apple-family-sheet-done" onClick={() => setActiveFamilySheetIndex(null)}>Готово</button>
                              </div>
                              <div className="apple-family-person-scroll">
                              <div className="apple-family-person-edit">
                                <label>
                                  <span>Имя</span>
                                  <input className="photo-family-name-input" aria-label={"Имя участника " + (index + 1)} value={familyNames[index] ?? ''} placeholder="Например, Анна" onChange={event => setFamilyNames(current => ({ ...current, [index]: event.target.value }))} />
                                </label>
                                {currentPlanId === 'agency_pack_25' && existingAgencyProfileSlots.length > 0 && (
                                  <label>
                                    <span>Существующий клиент</span>
                                    <select
                                      className="photo-family-role-select"
                                      aria-label={"Выбрать существующий профиль клиента " + (index + 1)}
                                      value={existingAgencyProfileSlots.some(slot => slot.profile_slot_id === familySlotIds[index]) ? familySlotIds[index] : '__new__'}
                                      onChange={event => {
                                        const selectedId = event.target.value;
                                        if (selectedId === '__new__') {
                                          setFamilySlotIds(current => ({ ...current, [index]: 'agency-client-' + crypto.randomUUID() }));
                                          return;
                                        }
                                        const selectedSlot = existingAgencyProfileSlots.find(slot => slot.profile_slot_id === selectedId);
                                        setFamilySlotIds(current => ({ ...current, [index]: selectedId }));
                                        setFamilyClaimedSlots(current => ({ ...current, [selectedId]: true }));
                                        if (selectedSlot?.display_name) {
                                          setFamilyNames(current => ({ ...current, [index]: selectedSlot.display_name }));
                                        }
                                      }}
                                    >
                                      <option value="__new__">Новый клиент — займёт место</option>
                                      {existingAgencyProfileSlots.map(slot => (
                                        <option key={slot.profile_slot_id} value={slot.profile_slot_id}>
                                          {slot.display_name || 'Клиент'} · профиль уже учтён
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                )}
                                <label>
                                  <span>Роль в заявке</span>
                                  <select className="photo-family-role-select" aria-label={"Роль участника " + (index + 1)} value={selectedRole} onChange={event => setFamilyRoles(current => ({ ...current, [index]: event.target.value }))}>
                                    <option value="Заявитель" disabled={hasOtherApplicant}>Заявитель</option>
                                    <option value="Супруг / Супруга">Супруг / Супруга</option>
                                    <option value="Ребёнок">Ребёнок</option>
                                  </select>
                                </label>
                              </div>

                              <section className={"photo-family-member-overview is-" + tone} role="status">
                                <span className="photo-family-member-status-icon">
                                  <Icon name={tone === 'clear' ? 'check' : tone === 'review' ? 'clipboard' : 'info'} size={19}/>
                                </span>
                                <div className="photo-family-member-status-copy">
                                  <h4>{effectiveStatus === 'warning' ? 'Есть замечания к кадру' : effectiveStatus === 'technical-warning' ? 'Не удалось прочитать фото' : effectiveStatus === 'review' ? 'Нужна ручная сверка' : 'Кадр подходит · проверьте 4 детали'}</h4>
                                  <p>{effectiveStatus === 'warning'
                                    ? 'AI выявил замечание. Краткая рекомендация приведена ниже.'
                                    : effectiveStatus === 'technical-warning'
                                      ? statusSummaries['technical-warning']
                                      : effectiveStatus === 'review'
                                        ? 'Некоторые критерии нельзя подтвердить автоматически. Проверьте четыре пункта ниже.'
                                        : 'AI не отметил замечаний к лицу и композиции. Сверьте четыре пункта, которые требуют участия человека.'}</p>
                                </div>
                              </section>

                              <div className="photo-family-preview-heading">
                                <strong>Кадр для анкеты DV</strong>
                                <span>{isPrepared ? 'Итоговый JPEG · 600 × 600 px' : 'Автокадрирование исходного снимка'}</span>
                              </div>
                              <div className="photo-preview-mode-toggle photo-family-preview-toggle" role="group" aria-label="Режим предпросмотра фотографии участника">
                                <button type="button" className={!previewIsClean ? 'is-active' : ''} aria-pressed={!previewIsClean} onClick={() => setFamilyPreviewModes(current => ({ ...current, [index]: 'grid' }))}>Сетка проверки</button>
                                <button type="button" className={previewIsClean ? 'is-active' : ''} aria-pressed={previewIsClean} onClick={() => setFamilyPreviewModes(current => ({ ...current, [index]: 'clean' }))}>Чистый кадр</button>
                              </div>
                              <div className="photo-family-preview-grid">
                                {previewUrl && previewCrop ? <figure className="photo-family-preview-item photo-family-member-preview">
                                  <div className="photo-family-member-frame">
                                    <div className="photo-family-member-image-layer" style={{
                                      left: (-(previewCrop.x / previewCrop.size) * 100) + '%',
                                      top: (-(previewCrop.y / previewCrop.size) * 100) + '%',
                                      width: ((previewWidth / previewCrop.size) * 100) + '%',
                                      height: ((previewHeight / previewCrop.size) * 100) + '%',
                                    }}>
                                      <img src={previewUrl} alt={"Кадр участника " + memberName}/>
                                      {!previewIsClean && eyeLeft && eyeRight && faceTop && faceBottom && faceLeft && faceRight && <svg className="photo-family-biometric-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                                        <line className="photo-eye-landmark-line" x1={eyeLeft.x} y1={eyeLeft.y} x2={eyeRight.x} y2={eyeRight.y}/>
                                        <line className="photo-face-axis-line" x1={(faceLeft.x + faceRight.x) / 2} y1={faceTop.y} x2={(faceLeft.x + faceRight.x) / 2} y2={faceBottom.y}/>
                                        <line className="photo-head-height-line" x1={50} y1={faceTop.y} x2={50} y2={faceBottom.y}/>
                                      </svg>}
                                    </div>
                                    {!previewIsClean && <div className="photo-family-member-grid-overlay" aria-hidden="true"><span/><span/></div>}
                                  </div>
                                  <figcaption>{previewIsClean ? 'Чистый кадр без направляющих' : 'Сетка положения лица и глаз'}</figcaption>
                                </figure> : <div className="photo-family-preview-unavailable">Предпросмотр недоступен. Замените фото.</div>}
                              </div>

                              <div className="photo-family-preview-actions">
                                <button type="button" className="photo-family-auto-crop" onClick={() => updateFamilyCropAdjustment(index, { zoom: 1, shift: { x: 0, y: 0 } })}>
                                  <Icon name="refresh-cw" size={15}/> Автокадрирование
                                </button>
                                <details className="photo-family-precision-panel">
                                  <summary><span>Точная подстройка</span></summary>
                                  <div className="photo-family-crop-controls">
                                    <label>
                                      <span>Масштаб <output>{Math.round((previewCrop?.zoom || cropAdjustment.zoom || 1) * 100)}%</output></span>
                                      <input aria-label={"Масштаб кадра участника " + (index + 1)} type="range" min={previewCrop?.minZoom || 1} max={previewCrop?.maxZoom || 1.25} step="0.01" value={Math.min(previewCrop?.maxZoom || 1.25, Math.max(previewCrop?.minZoom || 1, cropAdjustment.zoom || 1))} disabled={isPrepared && !item.thumbnailUrl} onChange={event => updateFamilyCropAdjustment(index, { zoom: Number(event.target.value) })}/>
                                    </label>
                                    <label>
                                      <span>Сдвиг по горизонтали <output>{(cropAdjustment.shift?.x || 0).toFixed(1)}%</output></span>
                                      <input aria-label={"Горизонтальный сдвиг кадра участника " + (index + 1)} type="range" min="-10" max="10" step="0.5" value={cropAdjustment.shift?.x || 0} onChange={event => updateFamilyCropAdjustment(index, { shift: { x: Number(event.target.value) } })}/>
                                    </label>
                                    <label>
                                      <span>Сдвиг по вертикали <output>{(cropAdjustment.shift?.y || 0).toFixed(1)}%</output></span>
                                      <input aria-label={"Вертикальный сдвиг кадра участника " + (index + 1)} type="range" min="-10" max="10" step="0.5" value={cropAdjustment.shift?.y || 0} onChange={event => updateFamilyCropAdjustment(index, { shift: { y: Number(event.target.value) } })}/>
                                    </label>
                                    <p>При изменении кадра ранее подготовленный JPEG будет пересобран заново.</p>
                                  </div>
                                </details>
                              </div>

                              {issueChecks.length > 0 && <section className="photo-family-next-steps" aria-label={"Рекомендации AI для участника " + (index + 1)}>
                                <div className="photo-family-section-heading">
                                  <h4>Что стоит проверить</h4>
                                  <span className="photo-family-count">{formatRussianCount(issueChecks.length, 'пункт', 'пункта', 'пунктов')}</span>
                                </div>
                                <div className="photo-family-action-list">
                                  {issueChecks.map(check => {
                                    const presentation = getPhotoResultActionPresentation({ id: check.id, label: check.label, instruction: check.detail, status: check.status });
                                    return <div className={"photo-family-action is-" + presentation.status} key={check.id}>
                                      <span className="photo-family-action-icon"><Icon name={presentation.icon} size={18}/></span>
                                      <span className="photo-family-action-copy">
                                        <strong>{presentation.title}</strong>
                                        <small>{getFamilyVisibleIssueDetail(check, presentation.description)}</small>
                                      </span>
                                    </div>;
                                  })}
                                </div>
                              </section>}

                              <section className="photo-family-manual-review">
                                <div className="photo-family-section-heading">
                                  <h4>Визуальная сверка кадра</h4>
                                  <span className="photo-family-count">{manualChecks.length}/4</span>
                                </div>
                                <p>Отметьте пункты, которые нельзя подтвердить автоматически.</p>
                                <div className="photo-family-progress"><span style={{ width: ((manualChecks.length / PHOTO_FAMILY_MANUAL_CHECKS.length) * 100) + '%' }} /></div>
                                <div className="photo-family-checklist">
                                  {PHOTO_FAMILY_MANUAL_CHECKS.map(check => <label key={check.id}>
                                    <input type="checkbox" checked={manualChecks.includes(check.id)} onChange={() => setFamilyManualChecks(current => {
                                      const next = [...(current[index] || [])];
                                      return { ...current, [index]: next.includes(check.id) ? next.filter(id => id !== check.id) : [...next, check.id] };
                                    })}/>
                                    <span>{check.title}</span>
                                  </label>)}
                                </div>
                              </section>

                              <details className="photo-family-full-report">
                                <summary>
                                  <span><strong>Подробный отчёт AI +</strong><small>{formatRussianCount(reportChecks.length, 'проверка', 'проверки', 'проверок')} · автоматические параметры и диагностика</small></span>
                                </summary>
                                <div className="photo-family-full-report-content">
                                  <p className="photo-result-report-disclaimer">Это предварительная автоматическая оценка. Она не является решением Госдепартамента США.</p>
                                  <p className="photo-audit-note">{finalAuditAvailable ? getPhotoAnalysisModeLabel(item.finalAnalysisMode) : 'Изображение анализируется локально на вашем устройстве.'}</p>
                                  {finalAuditAvailable && (item.finalTechnicalReport.checks || []).map(check => (
                                    <div className={"photo-family-check status-" + (check.passed ? 'pass' : 'warning')} key={check.id}>
                                      <span className="photo-family-check-icon" aria-hidden="true">{check.passed ? '✓' : '!'}</span>
                                      <div><strong>{check.label}</strong><p>{check.passed ? 'Проверка пройдена' : 'Нужно проверить'}</p><small>{check.detail}</small></div>
                                    </div>
                                  ))}
                                  {reportChecks.length > 0 ? reportChecks.map(check => (
                                    <div className={"photo-family-check status-" + check.status} key={check.id}>
                                      <span className="photo-family-check-icon" aria-hidden="true">{check.status === 'pass' ? '✓' : check.status === 'warning' ? '!' : 'i'}</span>
                                      <div><strong>{check.status === 'pass' ? 'Без замечаний' : check.status === 'warning' ? 'Предупреждение AI' : 'Нужна ручная проверка'}</strong><p>{check.label}</p><small>{check.detail}</small></div>
                                    </div>
                                  )) : <p className="photo-family-report-issue">{item.note || 'Подробный AI-отчёт недоступен для этого файла.'}</p>}
                                  {item.analysisResolution?.downscaled && <p className="photo-family-report-clear">Для AI использовалась копия {item.analysisResolution.width} × {item.analysisResolution.height} px. Исходное разрешение не изменялось.</p>}
                                </div>
                              </details>

                              <div className="photo-family-card-actions">
                                <button type="button" className="photo-family-prepare-action photo-family-download-action" disabled={photoBatchBusy || familyExportBusy || familyPreparingIndex === index || !item.thumbnailUrl} onClick={() => downloadFamilyPhoto(index)}>
                                  {familyPreparingIndex === index ? 'Готовим фото…' : isPrepared ? 'Скачать фото' : 'Подготовить и скачать фото'}
                                </button>
                                <label className="photo-family-replace">
                                  Заменить фото
                                  <input type="file" accept="image/*" disabled={photoBatchBusy || familyExportBusy} onChange={event => { replaceFamilyPhoto(index, event.target.files?.[0]); event.target.value = ''; }}/>
                                </label>
                                <button type="button" className="photo-family-danger-action" disabled={photoBatchBusy || familyExportBusy} onClick={() => { if (window.confirm('Удалить участника «' + memberName + '» из семейной проверки?')) { setActiveFamilySheetIndex(null); removeFamilyPhoto(index); } }}>
                                  Удалить участника
                                </button>
                              </div>
                              </div>
                                </div>
                              </div>,
                              document.body
                            )}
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
                        <span className="photo-result-status-icon"><Icon name={photoResultTone === 'warning' ? 'info' : 'check'} size={24}/></span>
                        <div className="photo-result-overview-copy">
                          <h3 id="photo-result-title">{photoResultHeadline}</h3>
                          <p>{photoCropMetrics ? 'Автокадрирование выполнено · голова ' + photoCropMetrics.headHeightPct.toFixed(1) + '% · глаза ' + photoCropMetrics.eyeLineFromBottomPct.toFixed(1) + '% от нижнего края.' : photoResultSummary}</p>
                        </div>
                      </div>
                    </section>}

                    <section className="photo-result-preview-card" id="photo-result-preview-card">
                      <div className="photo-result-preview-heading">
                        <div className="photo-result-preview-heading-copy"><h3>Предпросмотр фотографии</h3><p>Квадрат, который будет подготовлен для анкеты DV.</p></div>
                        <span className="photo-result-preview-size">600 × 600 px</span>
                      </div>
                      {photoPreviewUrl ? <>
                        <div className="photo-preview-mode-toggle" role="group" aria-label="Режим предпросмотра">
                          <button type="button" className={!photoCleanView ? 'is-active' : ''} aria-pressed={!photoCleanView} onClick={() => {setPhotoPreviewMode('crop');setPhotoCleanView(false);}}>Сетка проверки</button>
                          <button type="button" className={photoCleanView ? 'is-active' : ''} aria-pressed={photoCleanView} onClick={() => {setPhotoPreviewMode('crop');setPhotoCleanView(true);}}>Чистый кадр</button>
                        </div>
                        <div
                          className={'photo-preview-wrap ' + (photoPreviewMode === 'crop' ? 'is-draggable' : 'is-original')}
                          onPointerDown={event=>{
                            if(photoPreviewMode!=='crop'||!photoCropPlan||event.target.closest('button,input,label,summary'))return;
                            const points=cropPointerPointsRef.current;
                            points.set(event.pointerId,{x:event.clientX,y:event.clientY});
                            event.currentTarget.setPointerCapture?.(event.pointerId);
                            if(points.size>=2){
                              const pair=Array.from(points.values()).slice(0,2);
                              cropPinchRef.current={distance:Math.max(1,Math.hypot(pair[1].x-pair[0].x,pair[1].y-pair[0].y)),zoom:photoCropPlan.zoom||1};
                              cropDragRef.current=null;
                            }else cropDragRef.current={x:event.clientX,y:event.clientY,shift:photoCropShift,cropSize:photoCropPlan.size,baseSize:photoCropBasePlan.size};
                          }}
                          onPointerMove={event=>{
                            const points=cropPointerPointsRef.current;
                            if(!points.has(event.pointerId)||photoPreviewMode!=='crop'||!photoCropPlan)return;
                            points.set(event.pointerId,{x:event.clientX,y:event.clientY});
                            if(points.size>=2&&cropPinchRef.current){
                              const pair=Array.from(points.values()).slice(0,2);
                              const distance=Math.max(1,Math.hypot(pair[1].x-pair[0].x,pair[1].y-pair[0].y));
                              const pinch=cropPinchRef.current;
                              setPhotoCropZoom(Math.max(photoCropPlan.minZoom||1,Math.min(photoCropPlan.maxZoom||1.25,pinch.zoom*distance/pinch.distance)));
                              return;
                            }
                            const drag=cropDragRef.current;
                            if(!drag)return;
                            const rect=event.currentTarget.getBoundingClientRect();
                            if(!rect.width||!rect.height)return;
                            const ratio=drag.cropSize/drag.baseSize;
                            setPhotoCropShift({
                              x:Math.max(-10,Math.min(10,drag.shift.x-((event.clientX-drag.x)/rect.width)*ratio*100)),
                              y:Math.max(-10,Math.min(10,drag.shift.y-((event.clientY-drag.y)/rect.height)*ratio*100))
                            });
                          }}
                          onPointerUp={event=>{cropPointerPointsRef.current.delete(event.pointerId);if(cropPointerPointsRef.current.size<2)cropPinchRef.current=null;cropDragRef.current=null;}}
                          onPointerCancel={event=>{cropPointerPointsRef.current.delete(event.pointerId);cropPinchRef.current=null;cropDragRef.current=null;}}
                          style={{width:'100%',maxWidth:'480px',margin:'12px auto 8px'}}
                          aria-label="Квадрат итогового кадра. Перемещайте фото пальцем или используйте щипок для масштаба."
                        >
                          {photoPreviewMode==='crop'&&photoCropPlan?(
                            <div className="photo-crop-stage">
                              <div className="photo-crop-image-layer" style={{
                                left: (-(photoCropPlan.x/photoCropPlan.size)*100)+'%',
                                top: (-(photoCropPlan.y/photoCropPlan.size)*100)+'%',
                                width: ((photoMeta.width/photoCropPlan.size)*100)+'%',
                                height: ((photoMeta.height/photoCropPlan.size)*100)+'%'
                              }}>
                                <img src={photoPreviewUrl} alt="Квадратный кадр для DV"/>
                                {!photoCleanView&&photoLandmarks?.length>=455&&photoMeta?.width&&photoMeta?.height&&<svg className="photo-landmark-overlay" viewBox={'0 0 '+photoMeta.width+' '+photoMeta.height} preserveAspectRatio="none" aria-hidden="true">
                                  {photoGuideVisibility.eye&&<line className="photo-eye-landmark-line" x1={photoLandmarks[33].x*photoMeta.width} y1={photoLandmarks[33].y*photoMeta.height} x2={photoLandmarks[263].x*photoMeta.width} y2={photoLandmarks[263].y*photoMeta.height}/>}
                                  {photoGuideVisibility.center&&<line className="photo-face-axis-line" x1={((photoLandmarks[234].x+photoLandmarks[454].x)/2)*photoMeta.width} y1={photoLandmarks[10].y*photoMeta.height} x2={((photoLandmarks[234].x+photoLandmarks[454].x)/2)*photoMeta.width} y2={photoLandmarks[152].y*photoMeta.height}/>}
                                  {photoGuideVisibility.head&&<line className="photo-head-height-line" x1={photoLandmarks[10].x*photoMeta.width} y1={photoLandmarks[10].y*photoMeta.height} x2={photoLandmarks[152].x*photoMeta.width} y2={photoLandmarks[152].y*photoMeta.height}/>}
                                </svg>}
                              </div>
                              {!photoCleanView&&<div className="photo-crop-guide-layer" aria-hidden="true">
                                {photoGuideVisibility.head&&<div className="photo-guide-head"/>}
                                {photoGuideVisibility.eye&&<><span className="photo-guide-eye-zone"/><span className="photo-guide-eye-line"/></>}
                                {photoGuideVisibility.center&&<span className="photo-guide-center-line"/>}
                              </div>}
                            </div>
                          ):<div className="photo-original-stage" style={{aspectRatio:(photoMeta.width||3)+' / '+(photoMeta.height||4)}}><img className="photo-source-image" src={photoPreviewUrl} alt="Исходное фото целиком"/></div>}
                        </div>
                        {photoLandmarks?.length >= 455 && <div className="photo-landmark-legend" aria-label="Обозначения направляющих"><span>Направляющие показывают положение глаз, центра и границу головы.</span></div>}
                        {photoCropPlan?.previewOnly&&<p className="photo-crop-review-note">Лицевые ориентиры не определены надёжно. Проверьте центральный квадрат вручную.</p>}
                        {photoCropMetrics?.verticalAnchorConflict&&<p className="photo-crop-review-note">Положение макушки по волосам и линия глаз расходятся. Проверьте верх головы по чистому кадру.</p>}
                        {photoCropMetrics&&<div className="photo-result-gauges">
                          <div className="photo-result-gauge">
                            <div className="photo-result-gauge-heading"><span>Высота головы</span><strong>{photoCropMetrics.headHeightPct.toFixed(1)}%</strong></div>
                            <div className={'photo-result-gauge-track '+(photoCropMetrics.headHeightStatus==='pass'?'is-pass':'is-review')}><span className="photo-result-gauge-range"/><i style={{left:Math.max(0,Math.min(100,((photoCropMetrics.headHeightPct-50)/19)*100))+'%'}}/></div>
                            <small>{photoCropMetrics.headHeightEstimated?'Макушка оценена приблизительно · проверьте вручную':'Допустимый диапазон 50–69%'}</small>
                          </div>
                          <div className="photo-result-gauge">
                            <div className="photo-result-gauge-heading"><span>Уровень глаз от нижнего края</span><strong>{photoCropMetrics.eyeLineFromBottomPct.toFixed(1)}%</strong></div>
                            <div className={'photo-result-gauge-track '+(photoCropMetrics.eyeLineStatus==='pass'?'is-pass':'is-review')}><span className="photo-result-gauge-range"/><i style={{left:Math.max(0,Math.min(100,((photoCropMetrics.eyeLineFromBottomPct-56)/13)*100))+'%'}}/></div>
                            <small>Допустимый диапазон 56–69%</small>
                          </div>
                          <div className="photo-result-gauge">
                            <div className="photo-result-gauge-heading"><span>Центр лица</span><strong>{photoCropMetrics.centerXPct.toFixed(1)}%</strong></div>
                            <div className={'photo-result-gauge-track '+(photoCropMetrics.centerOffsetPct<=4.5?'is-pass':'is-review')}><span className="photo-result-gauge-range"/><i style={{left:Math.max(0,Math.min(100,photoCropMetrics.centerXPct))+'%'}}/></div>
                            <small>{photoCropMetrics.centerOffsetPct<=4.5?'Расположено близко к центру':'Сверьте положение лица по центру'}</small>
                          </div>
                        </div>}
                        <div className="photo-result-preview-actions">
                          <button type="button" className="photo-result-auto-crop" onClick={()=>{setPhotoCropShift({x:0,y:0});setPhotoCropZoom(1);setPhotoPreviewMode('crop');setPhotoCleanView(false);setPhotoIssueFocus('');triggerHaptic();}}><Icon name="camera" size={16}/> Автокадрирование</button>
                          <details className="photo-crop-workbench photo-crop-workbench--disclosure photo-result-precision-panel">
                            <summary className="photo-crop-summary"><span><strong>Точная подстройка</strong><small>Масштаб и положение</small></span><Icon name="arrow" size={16}/></summary>
                            <div className="photo-crop-workbench-body">
                              <div className="photo-guide-toggles">
                                <label><input type="checkbox" checked={photoGuideVisibility.eye} onChange={event=>setPhotoGuideVisibility(current=>({...current,eye:event.target.checked}))}/><span>Уровень глаз</span></label>
                                <label><input type="checkbox" checked={photoGuideVisibility.center} onChange={event=>setPhotoGuideVisibility(current=>({...current,center:event.target.checked}))}/><span>Центр лица</span></label>
                                <label><input type="checkbox" checked={photoGuideVisibility.head} onChange={event=>setPhotoGuideVisibility(current=>({...current,head:event.target.checked}))}/><span>Высота головы</span></label>
                              </div>
                              <details className="photo-disclosure photo-crop-metrics-disclosure"><summary><span className="photo-disclosure-summary"><strong>Показатели итогового кадра</strong><small>Официальные диапазоны</small></span></summary><div className="photo-disclosure-content"><p>Высота головы: {photoCropMetrics?.headHeightPct?.toFixed(1)??'—'}% (50–69%). Уровень глаз от нижнего края: {photoCropMetrics?.eyeLineFromBottomPct?.toFixed(1)??'—'}% (56–69%).</p></div></details>
                              {photoVisualReport?.measurements?.landmarkQuality?.level!=='high'&&<p className="photo-crop-review-note">Геометрия ориентиров требует ручной проверки.</p>}
                              <div className="photo-crop-controls">
                                <div className="photo-crop-control"><label htmlFor="photo-crop-zoom">Масштаб</label><input id="photo-crop-zoom" type="range" min={photoCropPlan?.minZoom||1} max={photoCropPlan?.maxZoom||1.25} step="0.01" value={photoCropPlan?.zoom||1} onChange={event=>{setPhotoPreviewMode('crop');setPhotoCropZoom(Number(event.target.value));}}/><output>{Math.round((photoCropPlan?.zoom||1)*100)}%</output></div>
                                <div className="photo-crop-control"><label htmlFor="photo-crop-x">Сдвиг X</label><input id="photo-crop-x" type="range" min="-10" max="10" step="0.5" value={photoCropShift.x} onChange={event=>{setPhotoPreviewMode('crop');setPhotoCropShift(current=>({...current,x:Number(event.target.value)}));}}/><output>{photoCropShift.x.toFixed(1)}%</output></div>
                                <div className="photo-crop-control"><label htmlFor="photo-crop-y">Сдвиг Y</label><input id="photo-crop-y" type="range" min="-10" max="10" step="0.5" value={photoCropShift.y} onChange={event=>{setPhotoPreviewMode('crop');setPhotoCropShift(current=>({...current,y:Number(event.target.value)}));}}/><output>{photoCropShift.y.toFixed(1)}%</output></div>
                                <button type="button" className="btn-secondary" onClick={()=>{setPhotoCropShift({x:0,y:0});setPhotoCropZoom(1);setPhotoIssueFocus('');}}>Сбросить кадр</button>
                              </div>
                            </div>
                          </details>
                        </div>
                      </> : <div className="photo-result-empty-preview"><Icon name="file" size={28}/><span>Предпросмотр пока недоступен</span></div>}
                    </section>

                    {photoWarningCount>0&&photoAnalysisInsights?.actions?.[0]&&<section className="photo-result-primary-warning" role="status"><Icon name="info" size={18}/><div><strong>{getPhotoResultActionPresentation(photoAnalysisInsights.actions[0]).title}</strong><span>{getPhotoResultActionPresentation(photoAnalysisInsights.actions[0]).description}</span></div></section>}

                    {photoVisualReport&&<section className="photo-result-guidance photo-result-checklist" aria-labelledby="photo-result-guidance-title">
                      <div className="photo-result-section-heading"><div><h3 id="photo-result-guidance-title">Что проверить глазами</h3><p>Отметьте только то, что вы действительно проверили.</p></div><span className="photo-result-action-count">{photoPrimaryManualCompleted}/{photoPrimaryManualChecks.length}</span></div>
                      <div className="photo-result-checklist-rows">
                        {photoPrimaryManualChecks.map(item=><label className="photo-result-manual-row" key={item.id}><input type="checkbox" checked={photoSelfChecks.includes(item.id)} onChange={()=>togglePhotoSelfCheck(item.id)}/><span><strong>{item.title}</strong><small>{item.detail}</small></span></label>)}
                      </div>
                      {photoSecondaryManualChecks.length>0&&<details className="photo-result-more-checks"><summary><span>Все требования к внешнему виду ({photoSecondaryManualChecks.length})</span><Icon name="arrow" size={14}/></summary><div className="photo-result-checklist-rows">{photoSecondaryManualChecks.map(item=><label className="photo-result-manual-row" key={item.id}><input type="checkbox" checked={photoSelfChecks.includes(item.id)} onChange={()=>togglePhotoSelfCheck(item.id)}/><span><strong>{item.title}</strong><small>{item.detail}</small></span></label>)}</div></details>}
                      <details className="photo-result-automated-checks"><summary><span>Проверено автоматически ({formatRussianCount(photoAutomatedPassedChecks.length,'параметр','параметра','параметров')})</span><span className="photo-result-disclosure-indicator" aria-hidden="true"/></summary><div className="photo-result-report-list">{photoAutomatedPassedChecks.map(item=><div className="photo-result-report-row is-pass" key={item.id}><Icon name="check" size={17}/><div><strong>{item.label}</strong><span>{getPhotoFriendlyCheckDetail(item)}</span></div></div>)}</div></details>
                      <details className="photo-disclosure photo-result-full-report">
                        <summary><span className="photo-disclosure-summary"><strong>Подробный отчёт AI</strong><small>{photoVisualReport.checks.length} проверок · метрики · параметры исходника</small></span></summary>
                        <div className="photo-disclosure-content">
                          <div className="photo-report-grabber" aria-hidden="true"><span/></div>
                          <p className="photo-result-report-disclaimer">Это предварительная автоматическая оценка. Она не является решением Госдепартамента США.</p>
                          {photoAnalysisInsights?.actions?.length > 0 && <details className="photo-disclosure photo-report-ai-recommendations">
                            <summary><span className="photo-disclosure-summary"><strong>Все рекомендации AI</strong><small>{formatRussianCount(photoAnalysisInsights.actions.length,'пункт','пункта','пунктов')} для внимания</small></span></summary>
                            <div className="photo-disclosure-content"><div className="photo-result-report-list">
                              {photoAnalysisInsights.actions.map(action => {
                                const presentation = getPhotoResultActionPresentation(action);
                                return <div className={'photo-result-report-row is-' + presentation.status} key={action.id}>
                                  <Icon name={presentation.icon} size={16}/>
                                  <div><strong>{presentation.title}</strong><span>{action.instruction || presentation.description}</span></div>
                                </div>;
                              })}
                            </div></div>
                          </details>}
                          {photoResult?.checks?.length>0&&<details className="photo-disclosure photo-technical-details"><summary><span className="photo-disclosure-summary"><strong>Параметры исходного файла</strong><small>Сведения об оригинале до экспорта</small></span></summary><div className="photo-disclosure-content"><p className="photo-result-source-note">Эти сведения описывают только загруженный оригинал и не означают, что готовый файл не соответствует требованиям. При подготовке создаётся JPEG 600 × 600 px, до 240 КБ.</p>
                              <p className="photo-result-file-meta" aria-label="Параметры исходной фотографии">
                                <span>Формат: {photoMeta.formatLabel || 'не определён'}</span>
                                <span>{photoMeta.width} × {photoMeta.height} px</span>
                                <span>{photoMeta.size ? (photoMeta.size / 1000).toFixed(1) + ' КБ' : 'Размер неизвестен'}</span>
                                {photoMeta.analysisResolution?.downscaled && <span>AI-анализ: {photoMeta.analysisResolution.width} × {photoMeta.analysisResolution.height} px · уменьшенная копия</span>}
                              </p><div className="photo-result-report-list">{photoResult.checks.map(item=><div className="photo-result-report-row" key={item.id}><Icon name="info" size={16}/><div><strong>{item.label}</strong><span>{item.detail}</span></div></div>)}</div></div></details>}
                          {photoVisualReport.measurements&&<details className="photo-disclosure photo-source-measurements"><summary><span className="photo-disclosure-summary"><strong>Геометрия исходного снимка</strong><small>Пропорции, положение лица и 3D-поза</small></span></summary><div className="photo-disclosure-content"><div className="photo-result-report-list">
                            {Number.isFinite(photoVisualReport.measurements.headHeightPct)&&<div className="photo-result-report-row"><Icon name="camera" size={16}/><div><strong>Высота головы · {photoVisualReport.measurements.headHeightPct.toFixed(1)}%</strong><span>Официальный диапазон 50–69%.</span></div></div>}
                            {Number.isFinite(photoVisualReport.measurements.eyeLinePct)&&<div className="photo-result-report-row"><Icon name="camera" size={16}/><div><strong>Уровень глаз от нижнего края · {photoVisualReport.measurements.eyeLinePct.toFixed(1)}%</strong><span>Официальный диапазон 56–69%.</span></div></div>}
                            {Number.isFinite(photoVisualReport.measurements.centerOffsetPct)&&<div className="photo-result-report-row"><Icon name="user" size={16}/><div><strong>Смещение центра · {photoVisualReport.measurements.centerOffsetPct.toFixed(1)}%</strong><span>Геометрическая оценка.</span></div></div>}
                            {photoVisualReport.measurements.facePose&&<div className="photo-result-report-row"><Icon name="user" size={16}/><div><strong>3D-положение головы</strong><span>Поворот {Math.abs(photoVisualReport.measurements.facePose.yawDegrees).toFixed(1)}° · наклон вперёд/назад {Math.abs(photoVisualReport.measurements.facePose.pitchDegrees).toFixed(1)}° · наклон вбок {Math.abs(photoVisualReport.measurements.facePose.rollDegrees).toFixed(1)}°.</span></div></div>}
                            {photoVisualReport.measurements.landmarkQuality&&<div className="photo-result-report-row"><Icon name="search" size={16}/><div><strong>Качество ориентиров · {photoVisualReport.measurements.landmarkQuality.label}</strong><span>{photoVisualReport.measurements.landmarkQuality.detail}</span></div></div>}
                          </div></div></details>}
                          <p className="photo-audit-note">Источник правил: Госдепартамент США · сверено {formatPhotoVerificationDate(PHOTO_DV_REQUIREMENTS.verifiedOn)}. Автоматическая проверка не подтверждает дату съёмки и отсутствие ретуши.</p>
                        </div>
                      </details>
                    </section>}

                    {isTelegramMiniApp && photoMode === 'single' && photoVisualReport?.visualStatus === 'pass' && (
                      <section className="dv-photo-spouse-share" aria-label="Пригласить супруга или супругу">
                        <div><strong>Проверили фото основного заявителя?</strong><p>Отправьте супругу ссылку, чтобы он или она проверили отдельное фото для второй анкеты DV.</p></div>
                        <button type="button" onClick={() => {
                          const telegramApp = window.Telegram?.WebApp;
                          try {
                            if (typeof telegramApp?.switchInlineQuery === 'function') {
                              telegramApp.switchInlineQuery('https://t.me/DVNavigatorAppBot?start=ref_spouse');
                            } else if (typeof telegramApp?.openTelegramLink === 'function') {
                              telegramApp.openTelegramLink('https://t.me/DVNavigatorAppBot?start=ref_spouse');
                            }
                          } catch {
                            setPhotoExportMessage('Не удалось открыть Telegram для отправки приглашения.');
                          }
                        }}>Отправить ссылку супругу(е) ›</button>
                      </section>
                    )}
                    {!photoExportUrl && <section className="photo-result-purchase" id="photo-purchase-card" aria-labelledby="photo-result-purchase-title">
                      <div className="photo-result-purchase-heading"><div><h3 id="photo-result-purchase-title">Подготовить файл для DV</h3><p>Итоговый файл будет приведён к цифровым требованиям.</p></div></div>
                      <div className="photo-result-output-spec"><Icon name="file" size={18}/><span><strong>JPEG 600 × 600 px</strong> · до 240 КБ · сжатие не выше 20:1</span></div>
                      {isTelegramMiniApp && !hasPhotoPassAccess && (
                        <button
                          type="button"
                          className="photo-result-purchase-export dv-photo-paywall-trigger"
                          onClick={() => {
                            const opened = openMainPaywall({
                              trigger: 'photo_export',
                              onPaid: async () => {
                                const preparedBlob = await exportDvPhoto({ purchaseConfirmed: true });
                                if (preparedBlob) await downloadDvPhoto({ blobOverride: preparedBlob, purchaseConfirmed: true });
                              },
                            });
                            if (!opened) setPhotoExportMessage('Откройте Mini App через Telegram, чтобы продолжить.');
                          }}
                        >
                          <Icon name="lock" size={15} /> Скачать готовое фото 600×600 JPEG
                        </button>
                      )}
                      {isTelegramMiniApp && !hasPhotoPassAccess && (
                        <p className="dv-photo-export-caption">Обрезка под стандарт DV, сжатие до 240 КБ и удаление метаданных</p>
                      )}
                      {!isTelegramMiniApp && (!hasPhotoPassAccess || !hasPremiumAccess) && (
                        <QuickPurchasePanel title="Доступ к подготовке фото" description="Разовая оплата через Telegram Stars · без автопродления." products={[
                          ...(!hasPhotoPassAccess ? [{productKey:'photo_pass_7d',title:'Одно готовое фото',description:'1 фото · 7 дней доступа',price:129,buttonLabel:'Подготовить файл · 129 ★'}] : []),
                          ...(!hasPremiumAccess ? [{productKey:'premium_30d',title:'Семейный доступ',description:'До 8 фото · все разделы на 30 дней',price:399,buttonLabel:'Открыть семейный доступ · 399 ★',featured:true}] : [])
                        ]}/>
                      )}
                      {hasPhotoPassAccess && <button type="button" className="photo-result-purchase-export" onClick={exportDvPhoto} disabled={photoExportBusy || !photoVisualReport?.landmarks || photoMeta.width < 600 || photoMeta.height < 600}>{photoExportBusy ? 'Формируем файл…' : 'Подготовить готовый JPEG'}</button>}
                    </section>}
                  </div>
                  {photoExportUrl && photoExportMeta && <>
                    <section className="apple-photo-export-success photo-export-result-card" id="photo-export-success" aria-labelledby="photo-export-success-title">
                      <div className="photo-export-result-heading">
                        <Icon name="check" size={21}/>
                        <h3 id="photo-export-success-title">Файл DV подготовлен</h3>
                        <span>600 × 600</span>
                      </div>
                      <div className="photo-before-after-grid">
                        <figure><img src={photoPreviewUrl} alt="Исходная фотография"/><figcaption>Оригинал</figcaption></figure>
                        <figure><img src={photoExportUrl} alt="Подготовленная фотография DV"/><figcaption>DV Формат (600 × 600)</figcaption></figure>
                      </div>
                      <div className="photo-result-file-meta" aria-label="Параметры готового файла">
                        <span>{(photoExportMeta.size / 1000).toFixed(1)} КБ</span>
                        <span>JPEG</span>
                        <span>600 × 600 px</span>
                        <span>{photoExportMeta.colorSpaceObserved === 'srgb' ? 'sRGB · canvas' : 'sRGB запрошен'}</span>
                      </div>
                      <p className="photo-export-manual-note">Перед отправкой проверьте дату съёмки и отсутствие ретуши — эти параметры нельзя надёжно подтвердить автоматически.</p>
                      <details className="photo-export-audit-disclosure">
                        <summary>
                          <span>Параметры файла проверены ({photoExportMeta.technicalReport?.passedCount ?? 0} из {photoExportMeta.technicalReport?.checks?.length ?? 4})</span>
                          <span className="photo-result-disclosure-indicator" aria-hidden="true"/>
                        </summary>
                        <div className="photo-export-audit-content">
                          <div className="photo-export-technical-checks">
                            {(photoExportMeta.technicalReport?.checks || []).map(check => (
                              <div className={'photo-export-technical-check ' + (check.passed ? 'is-pass' : 'is-warning')} key={check.id}>
                                <Icon name={check.passed ? 'check' : 'info'} size={16}/>
                                <div><strong>{check.label}</strong><small>{check.detail}</small></div>
                              </div>
                            ))}
                          </div>
                          <p><strong>Сжатие JPEG:</strong> {photoExportMeta.compressionRatio?.toFixed(1) || '—'}:1.</p>
                          <p><strong>Цветовой контекст:</strong> {photoExportMeta.colorSpaceObserved === 'srgb'
                            ? 'Canvas API сообщил sRGB для контекста формирования. Наличие встроенного ICC-профиля в JPEG отдельно не проверялось.'
                            : 'Для canvas был запрошен sRGB, но браузер не вернул подтверждение. Встроенный ICC-профиль JPEG отдельно не проверялся.'}</p>
                          <p><strong>Требования DV:</strong> {PHOTO_DV_REQUIREMENTS.version}, сверено {formatPhotoVerificationDate(PHOTO_DV_REQUIREMENTS.verifiedOn)}. Автоматическая проверка не является одобрением фотографии Госдепартаментом США.</p>
                          <div className="photo-export-source-links">
                            <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[0]} target="_blank" rel="noreferrer">Официальные требования</a>
                            <a href={PHOTO_DV_REQUIREMENTS.sourceUrls[1]} target="_blank" rel="noreferrer">Шаблон композиции</a>
                          </div>
                          <p className="photo-audit-note">Дата съёмки, отсутствие ретуши и некоторые визуальные условия требуют самостоятельной проверки.</p>
                        </div>
                      </details>
                      <div className="photo-export-actions">
                        <button type="button" className="photo-export-save-button" onClick={() => downloadDvPhoto()}>Сохранить JPEG</button>
                        <button type="button" className="photo-export-share-button" onClick={() => downloadDvPhoto({ share: true })}>Отправить себе в Telegram</button>
                      </div>
                      {photoDownloadMessage && <p className="photo-export-download-message" role="status">{photoDownloadMessage}</p>}
                    </section>
                  </>}                  
                  {photoExportMessage && !photoExportUrl && <div className="native-info-box error native-inline-error" role="alert"><Icon name="info" size={18}/><p>{photoExportMessage}</p></div>}
                </>
              )}
            </div>

{photoMeta && photoMode === "single" && photoVisualReport && <div className={"bottom-action-bar photo-result-sticky-action-bar" + (photoExportUrl ? " is-export-ready" : "")}>
  <button className="btn-secondary" type="button" onClick={resetPhotoCheck}>Заменить</button>
  {photoExportUrl ? (
    <>
      <button type="button" className="photo-export-sticky-share" aria-label="Отправить себе в Telegram" onClick={() => downloadDvPhoto({ share: true })}>Telegram</button>
      <button className="btn-primary photo-export-sticky-save" type="button" onClick={() => downloadDvPhoto()}>Сохранить JPEG</button>
    </>
  ) : !photoPurchaseInView && <button className="btn-primary" type="button" onClick={() => {
    if (hasPhotoPassAccess) { exportDvPhoto(); return; }
    const target = document.getElementById("photo-purchase-card");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target?.scrollIntoView({behavior:reduceMotion ? "auto" : "smooth",block:"center"});
  }} disabled={photoExportBusy || (hasPhotoPassAccess && (!photoVisualReport?.landmarks || photoMeta.width<600 || photoMeta.height<600))}>
    {photoExportBusy ? "Формируем…" : hasPhotoPassAccess ? "Подготовить файл" : "Подготовить файл · 129 ★"}
  </button>}
</div>}
{photoMeta && !(photoMode === "single" && photoVisualReport) && <div className="bottom-action-bar">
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
