'use client';

import { useEffect, useState } from 'react';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import QuickPurchasePanel from '../components/QuickPurchasePanel';
import {
  buildPhotoAnalysisInsights,
  buildPhotoExportAudit,
  canDownloadPhotoExport,
  evaluatePhotoMetadata,
  getPhotoCropPlan,
  PHOTO_MAX_BYTES,
} from '../../lib/photo-checker.mjs';
import { analyzeDvSmartPhoto } from '../../lib/dv-smart-photo-validator.mjs';
import { Icon } from '../components/AppUi';

const PHOTO_SELF_CHECKS = [
  { id: 'recent', title: 'Фотография сделана в течение последних 6 месяцев', detail: 'Она должна отражать вашу текущую внешность.' },
  { id: 'background', title: 'Фон белый или почти белый', detail: 'Фон однотонный; на лице и фоне нет заметных теней.' },
  { id: 'front', title: 'Лицо полностью обращено к камере', detail: 'Снимок анфас, лицо расположено по центру.' },
  { id: 'expression', title: 'Нейтральное выражение, оба глаза открыты', detail: 'Не используйте профиль, гримасы или прищур.' },
  { id: 'head-size', title: 'Высота головы занимает 50–69% высоты кадра', detail: 'Измеряется от макушки до нижней точки подбородка.' },
  { id: 'eye-line', title: 'Уровень глаз находится в диапазоне 56–69%', detail: 'Ориентируйтесь на официальный шаблон композиции.' },
  { id: 'glasses', title: 'Нет очков, наушников и предметов, закрывающих лицо', detail: 'Слуховые аппараты обычно допускаются; для медицинского исключения по очкам действуют особые условия.' },
  { id: 'attire', title: 'Обычная повседневная одежда', detail: 'Религиозный головной убор допускается, если носится ежедневно и не закрывает лицо.' },
  { id: 'unaltered', title: 'Внешность не изменена цифровой обработкой', detail: 'Не используйте ретушь и AI-редактирование, меняющее внешность.' },
];

function NativeSpinner({ label }) {
  return (
    <div className="loading-view fade-scale-in" role="status" aria-live="polite">
      <span className="native-spinner" aria-hidden="true" />
      {label && <span>{label}</span>}
    </div>
  );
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
  const [photoSelfChecks, setPhotoSelfChecks] = useState([]);
  const [photoInspectionBusy, setPhotoInspectionBusy] = useState(false);
  const [photoBatchResults, setPhotoBatchResults] = useState([]);
  const [photoBatchBusy, setPhotoBatchBusy] = useState(false);
  const [photoBatchTotal, setPhotoBatchTotal] = useState(0);
  const [photoBatchMessage, setPhotoBatchMessage] = useState('');

  useEffect(() => {
    if (!photoPreviewUrl) return undefined;
    return () => URL.revokeObjectURL(photoPreviewUrl);
  }, [photoPreviewUrl]);

  useEffect(() => {
    if (!photoExportUrl) return undefined;
    return () => URL.revokeObjectURL(photoExportUrl);
  }, [photoExportUrl]);

  async function inspectPhoto(file) {
    setPhotoResult(null); setPhotoMeta(null); setPhotoVisualReport(null); setPhotoVisionMessage('');
    setPhotoExportUrl(''); setPhotoExportBlob(null); setPhotoDownloadMessage(''); setPhotoExportMeta(null);
    setPhotoExportMessage(''); setPhotoSelfChecks([]); setPhotoPreviewUrl('');
    if (!file) return;

    setPhotoInspectionBusy(true);
    const nameLooksJpeg = /\.(jpe?g)$/i.test(file.name || '');
    let jpegSignature = false;
    let dimensions = { width: null, height: null, readable: false };
    let previewUrl = ''; let loadedImage = null;

    try {
      const header = new Uint8Array(await file.slice(0, 3).arrayBuffer());
      jpegSignature = header.length === 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
      const imageExtension = /\.(?:jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '');
      const canPreviewImage = file.size > 0 && file.size <= 25 * 1024 * 1024
        && (String(file.type || '').toLowerCase().startsWith('image/') || imageExtension || jpegSignature);
      if (canPreviewImage) {
        previewUrl = URL.createObjectURL(file);
        const imageInfo = await new Promise(resolve => {
          const image = new Image();
          image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight, readable: true, image });
          image.onerror = () => resolve({ width: null, height: null, readable: false, image: null });
          image.src = previewUrl;
        });
        dimensions = imageInfo; loadedImage = imageInfo.image;
        if (dimensions.readable) setPhotoPreviewUrl(previewUrl);
        else { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
      }

      const evaluation = evaluatePhotoMetadata({
        jpegSignature: jpegSignature && nameLooksJpeg,
        sizeBytes: file.size,
        width: dimensions.width,
        height: dimensions.height,
        readable: dimensions.readable,
      });
      setPhotoMeta({ name: file.name, size: file.size, type: file.type || 'не определён', width: dimensions.width, height: dimensions.height, readable: dimensions.readable });

      if (loadedImage) {
        const analysis = await analyzeDvSmartPhoto({
          image: loadedImage,
          fileName: file.name || '',
          fileSizeBytes: file.size,
          jpegSignature: jpegSignature && nameLooksJpeg,
        });
        setPhotoResult(analysis.technicalReport);
        setPhotoVisualReport(analysis.visualReport);
        setPhotoVisionMessage(analysis.message);
      } else {
        setPhotoResult(evaluation);
        setPhotoVisionMessage('Не удалось открыть изображение для AI-анализа. Проверьте формат файла или выберите другой снимок.');
      }
    } catch (error) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPhotoMeta({ name: file.name, size: file.size, type: file.type || 'не определён' });
      setPhotoResult({ technicalStatus: 'fail', passedCount: 0, checks: [{ id: 'read', label: 'Чтение файла', passed: false, detail: 'Не удалось прочитать файл.' }] });
    } finally { setPhotoInspectionBusy(false); }
  }

  async function inspectPhotoBatch(files) {
    if (!hasPremiumAccess) return;
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;
    const limitedFiles = selectedFiles.slice(0, 8);
    setPhotoBatchResults([]);
    setPhotoBatchTotal(limitedFiles.length);
    setPhotoBatchMessage(selectedFiles.length > limitedFiles.length ? 'Выбраны первые 8 файлов.' : 'Проверяем фото локально на устройстве.');
    setPhotoBatchBusy(true);
    const results = [];

    for (let index = 0; index < limitedFiles.length; index += 1) {
      const file = limitedFiles[index];
      let objectUrl = '';
      try {
        const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
        const hasJpegSignature = signature.length === 3 && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
        const hasJpegName = /\.(jpe?g)$/i.test(file.name || '');
        let image = null;
        if (hasJpegSignature && hasJpegName && file.size <= 25 * 1024 * 1024) {
          objectUrl = URL.createObjectURL(file);
          image = await new Promise(resolve => {
            const candidate = new Image();
            candidate.onload = () => resolve(candidate);
            candidate.onerror = () => resolve(null);
            candidate.src = objectUrl;
          });
        }

        const analysis = image ? await analyzeDvSmartPhoto({
          image,
          fileName: file.name || '',
          fileSizeBytes: file.size,
          jpegSignature: hasJpegSignature && hasJpegName,
        }) : null;
        const technical = analysis?.technicalReport || evaluatePhotoMetadata({
          jpegSignature: hasJpegSignature && hasJpegName,
          sizeBytes: file.size,
          width: image?.naturalWidth || null,
          height: image?.naturalHeight || null,
          readable: Boolean(image),
        });
        const visual = analysis?.visualReport || null;
        const vision = analysis?.faceDetection || { available: false, faceCount: 0 };

        results.push({
          id: file.name + '-' + index,
          name: file.name || ('Фото ' + (index + 1)),
          size: file.size,
          width: image?.naturalWidth || null,
          height: image?.naturalHeight || null,
          technicalStatus: technical.technicalStatus,
          technicalPassed: technical.passedCount,
          technicalTotal: technical.checks.length,
          visualStatus: visual?.visualStatus || 'unknown',
          visualPassed: visual?.passedCount || 0,
          visualWarnings: visual?.warningCount || 0,
          visualUnknown: visual?.unknownCount || 0,
          checks: visual?.checks || [],
          note: image
            ? (vision.available ? (vision.faceCount === 1 ? 'Одно лицо.' : vision.faceCount > 1 ? 'Несколько лиц.' : 'Лицо не распознано.') : 'Модель лица недоступна.')
            : 'Файл не удалось прочитать как JPEG.',
          technicalIssues: technical.checks.filter(item => !item.passed).map(item => item.detail),
        });
      } catch {
        results.push({
          id: file.name + '-' + index,
          name: file.name || ('Фото ' + (index + 1)),
          size: file.size,
          technicalStatus: 'fail',
          technicalPassed: 0,
          technicalTotal: 4,
          technicalIssues: ['Ошибка чтения.'],
          visualStatus: 'unknown',
          visualPassed: 0,
          visualWarnings: 0,
          visualUnknown: 0,
          checks: [],
          note: 'Ошибка браузера при чтении файла.',
        });
      } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
      setPhotoBatchResults([...results]);
    }

    setPhotoBatchBusy(false);
    setPhotoBatchMessage('Проверка завершена: ' + results.length + ' фото.');
  }

  async function downloadDvPhoto() {
    if (!hasPhotoPassAccess) { setPhotoDownloadMessage('Экспорт доступен в тарифе Photo Pass или выше.'); return; }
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
    if (!hasPhotoPassAccess) { setPhotoExportMessage('Формирование файла доступно в тарифе Photo Pass или выше.'); return; }
    setPhotoExportMessage(''); setPhotoExportUrl(''); setPhotoExportMeta(null);
    if (!photoPreviewUrl || !photoMeta?.readable || !photoVisualReport?.landmarks) { setPhotoExportMessage('Нужно распознать одно лицо.'); return; }
    if (photoMeta.width < 600 || photoMeta.height < 600) { setPhotoExportMessage('Исходник меньше 600 px.'); return; }

    try {
      const image = await new Promise((resolve, reject) => { const loaded = new Image(); loaded.onload = () => resolve(loaded); loaded.onerror = () => reject(new Error('Не удалось переоткрыть фото.')); loaded.src = photoPreviewUrl; });
      const crop = getPhotoCropPlan(photoVisualReport.landmarks, image.naturalWidth, image.naturalHeight, photoVisualReport.segmentation);
      if (!crop) { setPhotoExportMessage('Не хватает фона вокруг головы.'); return; }

      const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 600;
      const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
      if (!context) throw new Error('Браузер не поддерживает JPEG.');
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, 600, 600);
      context.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, 600, 600);

      let outputBlob = null; let outputQuality = 0.94;
      for (const quality of [0.94, 0.9, 0.86, 0.82, 0.78, 0.74, 0.7]) {
        outputBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        outputQuality = quality;
        if (outputBlob && outputBlob.size <= PHOTO_MAX_BYTES) break;
      }
      if (!outputBlob || outputBlob.size > PHOTO_MAX_BYTES) { setPhotoExportMessage('Не удалось сжать до 240 kB.'); return; }

      const header = new Uint8Array(await outputBlob.slice(0, 3).arrayBuffer());
      const jpegSignature = header.length === 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
      const technicalReport = evaluatePhotoMetadata({ jpegSignature, sizeBytes: outputBlob.size, width: 600, height: 600, readable: true });
      if (technicalReport.technicalStatus !== 'pass') { setPhotoExportMessage('Файл не прошёл финальную автопроверку.'); return; }

      const auditUrl = URL.createObjectURL(outputBlob);
      let exportedImage;
      try { exportedImage = await new Promise((resolve, reject) => { const loaded = new Image(); loaded.onload = () => resolve(loaded); loaded.onerror = () => reject(new Error('Ошибка аудита.')); loaded.src = auditUrl; }); } finally { URL.revokeObjectURL(auditUrl); }

      const outputAnalysis = await analyzeDvSmartPhoto({
        image: exportedImage,
        fileName: 'dv-photo-600x600.jpg',
        fileSizeBytes: outputBlob.size,
        jpegSignature: true,
      });
      const compressionRatio = (600 * 600 * 3) / outputBlob.size;
      const audit = buildPhotoExportAudit({
        technicalReport: outputAnalysis.technicalReport,
        visualReport: outputAnalysis.visualReport,
        compressionRatio,
      });
      const downloadAllowed = canDownloadPhotoExport({ audit, compressionRatio });

      setPhotoExportBlob(downloadAllowed ? outputBlob : null); setPhotoDownloadMessage(''); setPhotoExportUrl(URL.createObjectURL(outputBlob));
      setPhotoExportMeta({ size: outputBlob.size, quality: outputQuality, width: 600, height: 600, compressionRatio, downloadAllowed, ...audit });
      if (!downloadAllowed) setPhotoExportMessage('Файл сформирован, но содержит предупреждения (см. ниже).');
    } catch (error) { setPhotoExportMessage(error?.message || 'Ошибка обработки.'); }
  }

  function togglePhotoSelfCheck(checkId) { triggerHaptic(); setPhotoSelfChecks(current => current.includes(checkId) ? current.filter(item => item !== checkId) : [...current, checkId]); }
  function resetPhotoCheck() { triggerHaptic(); setPhotoResult(null); setPhotoMeta(null); setPhotoPreviewUrl(''); setPhotoVisualReport(null); setPhotoVisionMessage(''); setPhotoExportUrl(''); setPhotoExportMeta(null); setPhotoExportMessage(''); setPhotoSelfChecks([]); }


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
                    <input type="file" accept="image/*" onChange={e => inspectPhoto(e.target.files?.[0])}/>
                  </label>
                  
                  <section className="photo-batch-card" aria-label="Семейная проверка фото">
                    <div className="photo-batch-card-heading">
                      <span className="list-icon"><Icon name="users" size={19}/></span>
                      <span><strong>Семейный режим</strong><small>До 8 фотографий одновременно · одна локальная проверка на каждого</small></span>
                    </div>
                    {hasPremiumAccess ? (
                      <label className="native-list-item">
                        <div className="list-icon"><Icon name="upload" size={18}/></div>
                        <div className="list-body"><strong>Выбрать фотографии семьи</strong><span>JPEG · до 8 файлов · анализ выполняется на устройстве</span></div>
                        <Icon name="arrow" size={16} className="chevron"/>
                        <input type="file" accept=".jpg,.jpeg,image/jpeg" multiple style={{ display: 'none' }} onChange={e => { inspectPhotoBatch(e.target.files); e.target.value = ''; }}/>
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
                  {photoBatchMessage && <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--muted)' }}>{photoBatchMessage}</p>}
                  
                  {photoBatchResults.length > 0 && <section className="photo-family-results" aria-labelledby="photo-family-results-title">
                    <div className="photo-family-results-heading">
                      <div><span className="photo-family-eyebrow">DV SMART PHOTO VALIDATOR</span><h3 id="photo-family-results-title">Результаты семьи</h3></div>
                      <span className="photo-family-count">{photoBatchResults.length} / {photoBatchTotal}</span>
                    </div>
                    <div className="photo-family-result-list">
                      {photoBatchResults.map((item, index) => {
                        const passed = item.technicalStatus === 'pass' && item.visualStatus === 'pass';
                        const hasIssues = (item.technicalIssues?.length || 0) > 0;
                        return <article className={`photo-family-result-card ${passed ? 'is-pass' : 'needs-review'}`} key={item.id}>
                          <div className="photo-family-result-top">
                            <div className="photo-family-person">
                              <span className="photo-family-avatar">{index + 1}</span>
                              <div><span className="photo-family-person-label">ЗАЯВИТЕЛЬ {index + 1}</span><strong>{item.name}</strong></div>
                            </div>
                            <span className={`photo-family-status ${passed ? 'is-pass' : 'needs-review'}`}><i aria-hidden="true"/>{passed ? 'Готово' : 'Проверить'}</span>
                          </div>
                          <div className="photo-family-metrics">
                            <span><small>Техника</small><strong>{item.technicalPassed}/{item.technicalTotal}</strong></span>
                            <span><small>AI-анализ</small><strong>{item.visualPassed} <em>OK</em></strong></span>
                          </div>
                          {item.note && <p className="photo-family-note">{item.note}</p>}
                          {hasIssues && <div className="photo-family-issues"><strong>Технические замечания</strong>{item.technicalIssues.map((detail, idx) => <p key={`tech-${idx}`}>{detail}</p>)}</div>}
                          {item.checks.length > 0 && <div className="photo-family-checks">
                            <h4>Результаты AI-проверки</h4>
                            {item.checks.map(check => <div className={`photo-family-check status-${check.status}`} key={check.id}>
                              <span className="photo-family-check-icon" aria-hidden="true">{check.status === 'pass' ? '✓' : check.status === 'warning' ? '!' : 'i'}</span>
                              <div><strong>{check.status === 'pass' ? 'Без замечаний' : check.status === 'warning' ? 'Предупреждение' : 'Нужна ручная проверка'}</strong><p>{check.label}</p><small>{check.detail}</small></div>
                            </div>)}
                          </div>}
                        </article>;
                      })}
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
                       <span style={{ fontSize: '13px', color: 'var(--muted)' }}>{(photoMeta.size / 1000).toFixed(1)} Кб • {photoMeta.width || '?'}x{photoMeta.height || '?'}</span>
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
                      <div className="result-content"><h3>{photoVisualReport.visualStatus === 'pass' ? 'Композиция в норме' : 'Требуется внимание'}</h3><p>{photoVisionMessage || 'Проверьте предупреждения ниже'}</p></div>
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

                  <div className="photo-manual-review" style={{ marginTop: '32px' }}>
                    <h3 style={{ fontSize: '20px', margin: '0 0 16px 16px', color: 'var(--ink)' }}>Ручная сверка (9 пунктов)</h3>
                    <p style={{ padding: '0 16px', fontSize: '13px', color: 'var(--muted)', marginBottom: '16px' }}>Ручная сверка обязательна для даты съёмки, отсутствия ретуши, повседневной одежды и религиозных исключений. AI не может надёжно доказать эти обстоятельства по пикселям.</p>
                    {PHOTO_SELF_CHECKS.map(item => (
                      <label className="native-checkbox-label" key={item.id}>
                        <input type="checkbox" checked={photoSelfChecks.includes(item.id)} onChange={() => togglePhotoSelfCheck(item.id)} />
                        <span><b>{item.title}</b><small>{item.detail}</small></span>
                      </label>
                    ))}
                  </div>

                  {photoExportUrl && photoExportMeta && <>
                     <div style={{ marginTop: '32px', padding: '24px', background: 'var(--surface)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--success)', textAlign: 'center' }}>
                        <h3 style={{ margin: '0 0 20px', color: 'var(--success)' }}>Файл DV подготовлен (600x600)</h3>
                        <div className="photo-before-after-grid">
                          <figure><img src={photoPreviewUrl} alt="Исходник"/><figcaption>Оригинал</figcaption></figure>
                          <figure><img src={photoExportUrl} alt="Кадрировано"/><figcaption>DV Формат (600x600)</figcaption></figure>
                        </div>
                        <p style={{ fontSize: '14px', color: 'var(--ink-soft)', marginTop: '20px' }}>{(photoExportMeta.size / 1000).toFixed(1)} Кб • JPEG • Качество {Math.round(photoExportMeta.quality * 100)}%</p>
                        
                        {photoExportMeta.downloadAllowed ? (
                           <button className="btn-primary" style={{ width: '100%', marginTop: '20px', minHeight: '52px', borderRadius: '14px', background: 'var(--brand-blue)', color: '#fff', border: 'none', fontWeight: '600' }} onClick={downloadDvPhoto}>Сохранить фото</button>
                        ) : <p style={{ fontSize: '13px', color: 'var(--danger)', marginTop: '16px' }}>Сохранение заблокировано: проверьте технические предупреждения в аудите.</p>}
                        {photoDownloadMessage && <p style={{ fontSize: '13px', color: 'var(--success)', marginTop: '12px' }}>{photoDownloadMessage}</p>}
                     </div>

                     <div className="photo-export-audit" style={{ marginTop: '24px' }}>
                       <div className="photo-export-audit-heading"><h3>Повторный аудит готового JPEG</h3><strong className={`audit-status status-${photoExportMeta.finalStatus}`}>{photoExportMeta.finalStatus === 'pass' ? 'Автопроверка без замечаний' : photoExportMeta.finalStatus === 'warning' ? 'Есть предупреждения' : 'Нужна ручная проверка'}</strong></div>
                       <div className="photo-audit-summary"><span><b>{photoExportMeta.passedCount}</b> без замечаний</span><span><b>{photoExportMeta.warningCount}</b> предупреждений</span><span><b>{photoExportMeta.unknownCount}</b> не определено</span><span><b>{photoExportMeta.compressionRatio?.toFixed(1) || '—'}:1</b> сжатие JPEG</span></div>
                       <div className="native-list-group">{photoExportMeta.checks.map(item => <div className="native-list-item" key={item.id}><div className={`list-icon audit-icon status-${item.status}`}><Icon name={item.status === 'pass' ? 'check' : item.status === 'warning' ? 'info' : 'clock'} size={16}/></div><div className="list-body"><strong>{item.label}</strong><span>{item.detail}</span></div></div>)}</div>
                       <p className="photo-audit-note">Автоматическая проверка не определяет дату съёмки и отсутствие цифровой ретуши. Перед отправкой сравните файл с официальным шаблоном.</p>
                     </div>
                  </>}
                  {photoExportMessage && !photoExportUrl && <div className="native-info-box error native-inline-error" role="alert"><Icon name="info" size={18}/><p>{photoExportMessage}</p></div>}
                </>
              )}
            </div>

            <div className="bottom-action-bar">
              {photoMeta && <>
                <button className="btn-secondary" onClick={resetPhotoCheck}>Заменить</button>
                {hasPhotoPassAccess && (
                  <button className="btn-primary" onClick={exportDvPhoto} disabled={!photoVisualReport?.landmarks || photoMeta.width < 600 || photoMeta.height < 600 || photoExportUrl}>
                    {photoExportUrl ? 'Готово' : 'Кадрировать для DV'}
                  </button>
                )}
              </>}
            </div>
          </div>
  );
}
