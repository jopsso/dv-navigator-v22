'use client';
import { useEffect, useRef, useState } from 'react';
import { createPhotoVideoDetector } from '../lib/photo-vision.mjs';
import { getPhotoLiveGuidance } from '../lib/photo-checker.mjs';
import { getFacePoseMetrics } from '../lib/dv-smart-photo-validator.mjs';
import { getPhotoLiveEyeLinePosition, getPhotoLiveFaceOutline, getPhotoLiveQualityGuidance, measurePhotoLiveFrame } from '../lib/photo-live-quality.mjs';

function sampleLiveFrame(video, canvas, landmarks) {
  if (!video?.videoWidth || !video?.videoHeight || !canvas) return null;
  try {
    const scale = 112 / Math.max(video.videoWidth, video.videoHeight);
    const width = Math.max(8, Math.round(video.videoWidth * scale));
    const height = Math.max(8, Math.round(video.videoHeight * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(video, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    return measurePhotoLiveFrame({
      pixelData: pixels,
      width,
      height,
      landmarks,
      frameAspectRatio: video.videoWidth / Math.max(1, video.videoHeight),
    });
  } catch {
    return null;
  }
}

async function requestContinuousCameraFocus(track) {
  if (!track?.getCapabilities || !track?.applyConstraints) return;
  try {
    const capabilities = track.getCapabilities();
    const advanced = {};
    if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes('continuous')) {
      advanced.focusMode = 'continuous';
    }
    if (Array.isArray(capabilities.exposureMode) && capabilities.exposureMode.includes('continuous')) {
      advanced.exposureMode = 'continuous';
    }
    if (Array.isArray(capabilities.whiteBalanceMode) && capabilities.whiteBalanceMode.includes('continuous')) {
      advanced.whiteBalanceMode = 'continuous';
    }
    if (Object.keys(advanced).length) await track.applyConstraints({ advanced: [advanced] });
  } catch {
    // Camera controls vary by browser/device; unsupported controls are optional.
  }
}

export default function PhotoLiveGuide({ onCapture }) {
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [guidance, setGuidance] = useState({ status:'waiting', message:'Расположите лицо внутри овала', detail:'В кадре должен находиться один человек.' });
  const [faceOutline, setFaceOutline] = useState('');
  const [eyeLinePosition, setEyeLinePosition] = useState(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const detectorRef = useRef(null);
  const brightnessCanvasRef = useRef(null);
  const liveFrameRef = useRef(null);
  const stableSinceRef = useRef(null);
  const stableAnchorRef = useRef(null);

  function stopCamera() {
    if (rafRef.current !== null) { window.cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach(track => track.stop()); streamRef.current = null; }
    if (videoRef.current) { videoRef.current.pause(); videoRef.current.srcObject = null; }
    detectorRef.current = null;
    stableSinceRef.current = null;
    stableAnchorRef.current = null;
    liveFrameRef.current = null;
    setFaceOutline('');
    setEyeLinePosition(null);
    setGuidance({ status:'waiting', message:'Расположите лицо внутри овала', detail:'В кадре должен находиться один человек.' });
    setActive(false);
    setBusy(false);
  }

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && streamRef.current) {
        stopCamera();
        setMessage('Камера выключена, поскольку приложение перешло в фон.');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach(track => track.stop());
      if (videoRef.current) { videoRef.current.pause(); videoRef.current.srcObject = null; }
    };
  }, []);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage('Браузер не предоставляет доступ к камере. Откройте DV Navigator по HTTPS или загрузите JPEG-файл.');
      return;
    }
    setBusy(true);
    setMessage('Запрашиваем разрешение на использование камеры…');
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio:false,
          video:{
            facingMode:{ ideal:'user' },
            width:{ ideal:1280, max:1920 },
            height:{ ideal:960, max:1440 },
            frameRate:{ ideal:24, max:30 },
          },
        });
      } catch (error) {
        if (error?.name !== 'OverconstrainedError') throw error;
        // Retry with browser defaults for older phones and embedded webviews.
        stream = await navigator.mediaDevices.getUserMedia({
          audio:false,
          video:{ facingMode:{ ideal:'user' } },
        });
      }
      streamRef.current = stream;
      setActive(true);
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      const video = videoRef.current;
      if (!video) throw new Error('Не удалось открыть окно камеры.');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      await requestContinuousCameraFocus(stream.getVideoTracks?.()[0]);
      setMessage('Загружаем модель распознавания на устройстве…');
      const detector = await createPhotoVideoDetector();
      if (!streamRef.current) return;
      detectorRef.current = detector;
      const settings = stream.getVideoTracks?.()[0]?.getSettings?.() || {};
      const resolution = settings.width && settings.height ? ` ${settings.width}×${settings.height}.` : '';
      setBusy(false);
      setMessage('Камера активна. Наведите лицо на овал.' + resolution);

      let lastInference = 0;
      let lastFrameSample = 0;
      const processFrame = timestamp => {
        if (!streamRef.current || !videoRef.current || !detectorRef.current) return;
        if (timestamp-lastInference >= 180 && video.readyState >= 2) {
          lastInference = timestamp;
          try {
            const result = detectorRef.current.detect(video, timestamp);
            const faces = Array.isArray(result.faceLandmarks) ? result.faceLandmarks : [];
            const landmarks = faces.length===1 ? faces[0] : null;
            const previewAspect = video.videoWidth/Math.max(1,video.videoHeight);
            setFaceOutline(landmarks ? getPhotoLiveFaceOutline(landmarks, previewAspect) : '');
            setEyeLinePosition(landmarks ? getPhotoLiveEyeLinePosition(landmarks, previewAspect) : null);
            if (timestamp-lastFrameSample >= 850) {
              lastFrameSample = timestamp;
              liveFrameRef.current = sampleLiveFrame(video, brightnessCanvasRef.current, landmarks);
            }

            const facePose = getFacePoseMetrics(result.facialTransformationMatrixes?.[0]);
            const baseCandidate = getPhotoLiveGuidance({
              faceCount:faces.length,
              landmarks,
              blendshapes:result.faceBlendshapes?.[0]?.categories || [],
              facePose,
              frameAspectRatio:video.videoWidth/Math.max(1,video.videoHeight),
              // Absolute exposure is assessed inside the face ROI below.
              // A white DV backdrop must not be mistaken for an overexposed face.
              brightness:null,
              backgroundMetrics:liveFrameRef.current,
            });
            const frameMetrics = liveFrameRef.current;
            const qualityHint = faces.length === 1 ? getPhotoLiveQualityGuidance({
              faceWidthRatio: frameMetrics?.faceWidthRatio,
              sharpnessScore: frameMetrics?.sharpnessScore,
              clippedDarkRatio: frameMetrics?.faceClippedDarkRatio,
              clippedLightRatio: frameMetrics?.faceClippedLightRatio,
              faceBrightness: frameMetrics?.faceBrightness,
              faceLightDifference: frameMetrics?.faceLightDifference,
            }) : null;
            const candidate = baseCandidate.status === 'ready' && qualityHint
              ? qualityHint
              : baseCandidate;

            if (candidate.status === 'ready' && landmarks) {
              const currentAnchor = {
                centerX:(landmarks[234].x+landmarks[454].x)/2,
                eyeY:(landmarks[33].y+landmarks[263].y)/2,
                pose:facePose?.available ? facePose : null,
              };
              if (stableSinceRef.current === null || !stableAnchorRef.current) {
                stableSinceRef.current = timestamp;
                stableAnchorRef.current = currentAnchor;
              } else {
                const anchor = stableAnchorRef.current;
                const positionMoved = Math.hypot(
                  currentAnchor.centerX-anchor.centerX,
                  currentAnchor.eyeY-anchor.eyeY
                ) > 0.018;
                const poseMoved = currentAnchor.pose && anchor.pose && (
                  Math.abs(currentAnchor.pose.yawDegrees-anchor.pose.yawDegrees) > 2.2
                  || Math.abs(currentAnchor.pose.pitchDegrees-anchor.pose.pitchDegrees) > 2.2
                  || Math.abs(currentAnchor.pose.rollDegrees-anchor.pose.rollDegrees) > 1.6
                );
                if (positionMoved || poseMoved) {
                  stableSinceRef.current = timestamp;
                  stableAnchorRef.current = currentAnchor;
                }
              }
              const heldFor = timestamp - stableSinceRef.current;
              setGuidance(heldFor >= 1100 ? candidate : {
                status:'waiting',
                message:'Почти готово — сохраняйте неподвижность',
                detail:'Проверяем устойчивость положения головы. Удерживайте позу ещё секунду.',
              });
            } else {
              stableSinceRef.current = null;
              stableAnchorRef.current = null;
              setGuidance(candidate);
            }
          } catch {
            setMessage('Не удалось обработать видеокадр. Закройте камеру и попробуйте ещё раз.');
          }
        }
        rafRef.current = window.requestAnimationFrame(processFrame);
      };
      rafRef.current = window.requestAnimationFrame(processFrame);
    } catch (error) {
      stopCamera();
      const name = error?.name || '';
      if (name==='NotAllowedError' || name==='SecurityError') setMessage('Нет разрешения на камеру. Разрешите доступ в настройках браузера или Telegram и запустите снова.');
      else if (name==='NotFoundError') setMessage('Камера не найдена. Вы можете загрузить фотографию в обычном режиме.');
      else if (name==='NotReadableError') setMessage('Камера занята другим приложением или недоступна системе. Закройте другие приложения с камерой.');
      else if (name==='OverconstrainedError') setMessage('Устройство не поддерживает запрошенный режим камеры. Закройте окно и попробуйте ещё раз.');
      else setMessage(error?.message || 'Не удалось запустить камеру. Используйте загрузку JPEG-файла.');
    }
  }

  async function capturePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth || !video?.videoHeight || busy || !detectorRef.current || guidance.status !== 'ready') return;
    setBusy(true);
    setMessage('Готовим снимок для полной проверки…');
    try {
      const canvas = document.createElement('canvas');
      canvas.width=video.videoWidth;
      canvas.height=video.videoHeight;
      const context=canvas.getContext('2d',{alpha:false});
      if (!context) throw new Error('Браузер не поддерживает сохранение снимка.');
      context.drawImage(video,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.94));
      if (!blob) throw new Error('Не удалось сохранить снимок. Попробуйте ещё раз.');
      const file=new File([blob],'dv-camera-capture.jpg',{type:'image/jpeg'});
      stopCamera();
      setMessage('Снимок передан в полную проверку. Камера выключена.');
      await onCapture(file);
    } catch(error) {
      setBusy(false);
      setMessage(error?.message || 'Не удалось подготовить снимок.');
    }
  }

  return (
    <section className="photo-live-card photo-live-card--modern" aria-label="Live Camera Guide">
      <div className="photo-live-heading">
        <div><span className="section-label">DV SMART CAMERA</span><h2>Сделайте фото прямо в приложении</h2><p>Камера в реальном времени проверяет кадрирование, 3D-положение головы, резкость, экспозицию и равномерность света. Итоговый JPEG проходит полную проверку.</p></div>
        <span className="photo-live-device"><i/> Обработка на устройстве</span>
      </div>
      {active ? <>
        <div className="photo-camera-stage">
          <video ref={videoRef} autoPlay muted playsInline aria-label="Предпросмотр камеры"/>
          <div className="photo-camera-oval" aria-hidden="true"/>
          <div className="photo-camera-eye-zone" aria-hidden="true"/>
          {eyeLinePosition !== null && <div className="photo-camera-eye-guide" style={{ top: `${eyeLinePosition}%` }} aria-hidden="true"><span>ЛИНИЯ ГЛАЗ</span></div>}
          {faceOutline && <svg className="photo-camera-outline" viewBox="0 0 1000 1000" aria-hidden="true" focusable="false"><polyline points={faceOutline}/></svg>}
          <span className="photo-camera-frame-label">ДЕРЖИТЕ ЛИЦО ВНУТРИ ОВАЛА</span>
        </div>
        <div className={'photo-live-feedback '+(guidance.status==='ready'?'is-ready':guidance.status==='warning'?'is-warning':'')} aria-live="polite">
          <span className="photo-live-indicator"/><div><strong>{guidance.message}</strong><small>{guidance.detail}</small></div>
        </div>
        <div className="photo-live-actions">
          <button type="button" className="button-secondary" onClick={()=>{stopCamera();setMessage('Камера выключена.');}}>Выключить камеру</button>
          <button type="button" className="button-primary" onClick={capturePhoto} disabled={busy || !detectorRef.current || guidance.status !== 'ready'}>{busy?'Подготовка…':'Сделать снимок'} <span aria-hidden="true">→</span></button>
        </div>
      </> : <div className="photo-live-start">
        <div className="photo-live-preview-icon" aria-hidden="true">◎</div>
        <div><strong>Включите фронтальную камеру</strong><small>Нужен доступ к камере. Видео и контрольные кадры анализируются локально и не отправляются на сервер.</small></div>
        <button type="button" className="button-primary" onClick={startCamera} disabled={busy}>{busy?'Запускаем…':'Открыть камеру'}</button>
      </div>}
      {message && <p className="photo-live-message" aria-live="polite">{message}</p>}
      <p className="photo-live-disclaimer">Масштаб лица в Live Camera — это подсказка по кадрированию, а не официальное измерение роста головы. Макушка и точные пропорции проверяются на итоговом фото после сегментации. Автоматические оценки резкости и света являются вспомогательными; перед отправкой проверьте результат и официальный шаблон. Камера выключается после снимка, при переходе приложения в фон или закрытии раздела.</p>
      <canvas ref={brightnessCanvasRef} className="photo-live-hidden-canvas" aria-hidden="true"/>
    </section>
  );
}
