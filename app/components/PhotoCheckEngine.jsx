'use client';

import { useEffect, useRef, useState } from 'react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import PhotoCheckSheet from '../components/PhotoCheckSheet';
import {
  PHOTO_MAX_BYTES,
  PHOTO_DV_REQUIREMENTS,
  PHOTO_MANUAL_CHECKS as PHOTO_SELF_CHECKS,
} from '../../lib/photo-requirements.mjs';
import { createDvJpegBlob } from '../../lib/photo-jpeg-export.mjs';
import { getDocumentVaultPhotoParticipants } from '../../lib/document-vault.mjs';
import { clearPreparedPhotos, markPreparedPhoto, removePreparedPhoto } from '../../lib/preparation-plan.mjs';
import './photo-check-sheet.css';

let photoCheckerModulePromise = null;
let photoCheckerModule = null;

function loadPhotoChecker() {
  if (!photoCheckerModulePromise) {
    photoCheckerModulePromise = import('../../lib/photo-checker.mjs')
      .then(module => {
        photoCheckerModule = module;
        return module;
      })
      .catch(error => {
        photoCheckerModulePromise = null;
        throw error;
      });
  }
  return photoCheckerModulePromise;
}

function callPhotoChecker(name, ...args) {
  const method = photoCheckerModule?.[name];
  if (typeof method !== 'function') {
    throw new Error('Модуль проверки фотографии ещё не загружен. Выберите фото и повторите попытку.');
  }
  return method(...args);
}

const buildPhotoAnalysisInsights = (...args) => callPhotoChecker('buildPhotoAnalysisInsights', ...args);
const evaluatePhotoMetadata = (...args) => callPhotoChecker('evaluatePhotoMetadata', ...args);
const getPhotoCropPlan = (...args) => callPhotoChecker('getPhotoCropPlan', ...args);
const getAdjustedPhotoCropPlan = (...args) => callPhotoChecker('getAdjustedPhotoCropPlan', ...args);
const getPhotoCropMetrics = (...args) => callPhotoChecker('getPhotoCropMetrics', ...args);
const getPhotoFileAssessment = (...args) => callPhotoChecker('getPhotoFileAssessment', ...args);
const getPhotoResultStatus = (...args) => callPhotoChecker('getPhotoResultStatus', ...args);
const evaluatePhotoVisual = (...args) => callPhotoChecker('evaluatePhotoVisual', ...args);


let smartPhotoValidatorPromise = null;

async function runSmartPhotoAnalysis(options) {
  if (!smartPhotoValidatorPromise) {
    smartPhotoValidatorPromise = import('../../lib/dv-smart-photo-validator.mjs')
      .then(module => module.analyzeDvSmartPhoto);
  }

  try {
    const analyze = await smartPhotoValidatorPromise;
    return await analyze(options);
  } catch (error) {
    smartPhotoValidatorPromise = null;
    throw error;
  }
}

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
  await loadPhotoChecker();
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
        analysis = await runSmartPhotoAnalysis({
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
  await loadPhotoChecker();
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
    const analysis = await runSmartPhotoAnalysis({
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


export default function PhotoCheckEngine({ onClose }) {
  const { session, currentPlanId, premiumEntitlements, refreshAccessData, hasPhotoPassAccess, hasPremiumAccess, isTelegramMiniApp, openMainPaywall, openAgencyPaywall } = useGlobal();
  const agencyEntitlement = premiumEntitlements.find((item) => item?.plan_id === 'agency_pack_25' && item?.status === 'active') || null;
  const maxPhotoBatchSize = isTelegramMiniApp && currentPlanId === 'agency_pack_25'
    ? Math.min(100, Math.max(25, Number(agencyEntitlement?.max_profiles) || 25))
    : 8;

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
  const [photoQuickSheetOpen, setPhotoQuickSheetOpen] = useState(true);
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

  async function inspectPhoto(file, enableAdvancedModels = photoAdvancedAiEnabled, progressOverride = null) {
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
      const reportProgress = (progress) => {
        setPhotoAnalysisProgress(progress);
        progressOverride?.(progress);
      };
      const inspection = await inspectBrowserPhotoFile(file, reportProgress, { enableAdvancedModels });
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
      return inspection;
    } catch (error) {
      setPhotoMeta({ name: file.name || 'Фотография', size: file.size, type: file.type || 'не определён', formatLabel: 'Не определён', readable: false });
      setPhotoResult({
        technicalStatus: 'fail',
        passedCount: 0,
        checks: [{ id: 'read', label: 'Чтение файла', passed: false, detail: error?.message || 'Не удалось прочитать файл.' }],
      });
      setPhotoVisualReport(photoCheckerModule ? evaluatePhotoVisual({ faceDetectionAvailable: false }) : null);
      setPhotoVisionMessage(error?.message || 'Не удалось обработать файл.');
      return null;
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
    const limitedFiles = selectedFiles.slice(0, maxPhotoBatchSize);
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
        .map((file, index) => [index, vaultParticipants[index]?.displayName || ''])
        .filter(([, name]) => Boolean(name)));
      setFamilyNames(suggestedNames);
      setFamilyRoles(Object.fromEntries(limitedFiles.map((file, index) => [
        index,
        vaultParticipants[index]?.role || getFamilyDefaultRole(index),
      ])));
      setFamilyCropAdjustments({});
    }
    setFamilyManualChecks({}); setFamilyPreviewModes({}); setFamilyExportMessage('');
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
    const availableSlots = Math.max(0, maxPhotoBatchSize - existingResults.length);
    if (!availableSlots) {
      setPhotoBatchMessage('Уже добавлены все ' + maxPhotoBatchSize + ' фотографий.');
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
        vaultParticipants[baseIndex + offset]?.role || getFamilyDefaultRole(baseIndex + offset),
      ])),
    }));
    setFamilyNames(current => ({
      ...current,
      ...Object.fromEntries(limitedFiles
        .map((file, offset) => [baseIndex + offset, vaultParticipants[baseIndex + offset]?.displayName || ''])
        .filter(([, name]) => Boolean(name))),
    }));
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
          ? 'Добавлено ' + appendedCount + ' фото. Ещё ' + skippedCount + ' не помещаются: максимум 8 фотографий.'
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
      markPreparedPhoto({
        participantId: participant.id || 'family-' + index,
        displayName: familyNames[index] || participant.displayName || '',
        role: familyRoles[index] || participant.role || 'Участник',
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

  async function claimPhotoProfileSlot(index = 0) {
    if (!isTelegramMiniApp) return true;
    if (!session?.access_token) throw new Error('Откройте Mini App через Telegram, чтобы проверить доступ к месту.');

    const participants = getDocumentVaultPhotoParticipants();
    const participant = participants[index] || { id: index === 0 ? 'applicant' : 'profile-' + index, displayName: '', role: index === 0 ? 'Заявитель' : 'Ребёнок' };
    const roleText = String(familyRoles[index] || participant.role || '').toLowerCase();
    const role = currentPlanId === 'agency_pack_25'
      ? 'client'
      : index === 0
        ? 'applicant'
        : roleText.includes('супруг') || roleText.includes('супруга')
          ? 'spouse'
          : 'child';

    const response = await fetch('/api/profiles/claim-slot', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + session.access_token,
      },
      body: JSON.stringify({
        profile_slot_id: String(participant.id || ('profile-' + index)),
        role,
      }),
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.ok) {
      if (payload?.code === 'SLOTS_LIMIT_REACHED' && currentPlanId === 'solo_season') {
        openMainPaywall({ trigger: 'photo_export' });
      }
      throw new Error(payload?.error || 'Не удалось подтвердить свободное место для этого человека.');
    }
    refreshAccessData?.().catch(() => {});
    return true;
  }

  function inviteSpouseToPhotoCheck() {
    const url = 'https://t.me/DVNavigatorAppBot?startapp=ref_spouse';
    const webApp = typeof window !== 'undefined' ? window.Telegram?.WebApp : null;
    if (typeof webApp?.openTelegramLink === 'function') {
      webApp.openTelegramLink(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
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
      await claimPhotoProfileSlot(index);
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
        await claimPhotoProfileSlot(index);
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
    if (!hasPhotoPassAccess && !purchaseConfirmed) { setPhotoDownloadMessage('Экспорт доступен после оплаты одного фото или в действующем тарифе.'); return false; }
    const blob = blobOverride || photoExportBlob;
    if (!blob) { setPhotoDownloadMessage('Сначала сформируйте фотографию.'); return false; }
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
          ? 'Меню отправки открыто. Выберите Telegram и чат «Избранное». '
          : 'Системное меню открыто. Выберите «Сохранить изображение» или «Сохранить в Файлы».');
        return true;
      }

      // Do not send mobile users to a raw blob: page when the WebView cannot share files.
      if (isMobileDevice) {
        setPhotoDownloadMessage('Системное меню сохранения недоступно в этом WebView. Откройте DV Navigator в браузере устройства и повторите попытку.');
        return false;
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
      return true;
    } catch (error) {
      setPhotoDownloadMessage(error?.name === 'AbortError'
        ? (share ? 'Отправка отменена.' : 'Сохранение отменено.')
        : 'Не удалось сохранить JPEG. Попробуйте ещё раз или отправьте файл себе в Telegram.');
      return false;
    }
  }

  async function exportDvPhoto({ purchaseConfirmed = false, skipProfileSlotClaim = false } = {}) {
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
      if (!skipProfileSlotClaim) {
        const photoParticipants = getDocumentVaultPhotoParticipants();
        const selectedParticipantIndex = photoParticipants.findIndex((person) => person.id === requestedPhotoParticipant?.id);
        await claimPhotoProfileSlot(selectedParticipantIndex >= 0 ? selectedParticipantIndex : 0);
      }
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
      const oneTimeExport = Boolean(purchaseConfirmed && skipProfileSlotClaim);
      if (!oneTimeExport) {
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
      }
      markPreparedPhoto({
        participantId: 'applicant',
        displayName: '',
        role: 'Заявитель',
        width: 600,
        height: 600,
        sizeBytes: outputBlob.size,
        preparedAt: Date.now(),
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
    <PhotoCheckSheet
      isOpen={photoQuickSheetOpen}
      onClose={() => {
        setPhotoQuickSheetOpen(false);
        onClose?.();
      }}
      initialFile={singlePhotoFileRef.current}
      initialInspection={photoMeta && photoPreviewUrl ? {
        objectUrl: photoPreviewUrl,
        width: photoMeta.width,
        height: photoMeta.height,
        assessment: { format: photoMeta.format, formatLabel: photoMeta.formatLabel },
        technicalReport: photoResult,
        visualReport: photoVisualReport,
        note: photoVisionMessage,
      } : null}
      onAnalyze={(selectedFile, onProgress) => inspectPhoto(selectedFile, photoAdvancedAiEnabled, onProgress)}
      onExport={({ purchaseConfirmed, skipProfileSlotClaim }) => exportDvPhoto({ purchaseConfirmed, skipProfileSlotClaim })}
      onDeliver={(blob, purchaseConfirmed) => downloadDvPhoto({ blobOverride: blob, purchaseConfirmed })}
      hasExistingAccess={hasPhotoPassAccess}
    />
  );
}
