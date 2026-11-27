'use client';
import { useEffect, useRef, useState } from 'react';
import { createPhotoVideoDetector } from '../lib/photo-vision.mjs';
import { getPhotoLiveGuidance } from '../lib/photo-checker.mjs';

function sampleBrightness(video, canvas) {
  if (!video?.videoWidth || !video?.videoHeight) return null;
  try {
    canvas.width = 24; canvas.height = 24;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(video, 0, 0, 24, 24);
    const pixels = context.getImageData(0, 0, 24, 24).data;
    let total = 0;
    for (let i = 0; i < pixels.length; i += 4) total += 0.2126*pixels[i] + 0.7152*pixels[i+1] + 0.0722*pixels[i+2];
    return total / (pixels.length / 4);
  } catch { return null; }
}

export default function PhotoLiveGuide({ onCapture }) {
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [guidance, setGuidance] = useState({ status:'waiting', message:'Расположите лицо внутри овала', detail:'В кадре должен находиться один человек.' });
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const detectorRef = useRef(null);
  const brightnessCanvasRef = useRef(null);
  const brightnessRef = useRef(null);

  function stopCamera() {
    if (rafRef.current !== null) { window.cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach(track => track.stop()); streamRef.current = null; }
    if (videoRef.current) { videoRef.current.pause(); videoRef.current.srcObject = null; }
    detectorRef.current = null;
    setActive(false); setBusy(false);
  }

  useEffect(() => () => {
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (videoRef.current) { videoRef.current.pause(); videoRef.current.srcObject = null; }
  }, []);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage('Браузер не предоставляет доступ к камере. Откройте DV Navigator по HTTPS или загрузите JPEG-файл.');
      return;
    }
    setBusy(true); setMessage('Запрашиваем разрешение на использование камеры…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio:false,
        video:{ facingMode:{ ideal:'user' }, width:{ ideal:1280 }, height:{ ideal:1280 } },
      });
      streamRef.current = stream;
      setActive(true);
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      const video = videoRef.current;
      if (!video) throw new Error('Не удалось открыть окно камеры.');
      video.srcObject = stream; video.muted = true; video.playsInline = true;
      await video.play();
      setMessage('Загружаем модель распознавания на устройстве…');
      const detector = await createPhotoVideoDetector();
      if (!streamRef.current) return;
      detectorRef.current = detector;
      setBusy(false); setMessage('Камера активна. Наведите лицо на овал.');
      let lastInference = 0, lastBrightness = 0;
      const processFrame = timestamp => {
        if (!streamRef.current || !videoRef.current || !detectorRef.current) return;
        if (timestamp-lastInference >= 180 && video.readyState >= 2) {
          lastInference = timestamp;
          try {
            const result = detectorRef.current.detect(video, timestamp);
            if (timestamp-lastBrightness >= 1100) {
              lastBrightness = timestamp;
              brightnessRef.current = sampleBrightness(video, brightnessCanvasRef.current);
            }
            const faces = Array.isArray(result.faceLandmarks) ? result.faceLandmarks : [];
            setGuidance(getPhotoLiveGuidance({
              faceCount:faces.length, landmarks:faces.length===1 ? faces[0] : null,
              frameAspectRatio:video.videoWidth/Math.max(1,video.videoHeight),
              brightness:brightnessRef.current,
            }));
          } catch { setMessage('Не удалось обработать видеокадр. Закройте камеру и попробуйте ещё раз.'); }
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
      else setMessage(error?.message || 'Не удалось запустить камеру. Используйте загрузку JPEG-файла.');
    }
  }

  async function capturePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth || !video?.videoHeight || busy || !detectorRef.current) return;
    setBusy(true); setMessage('Готовим снимок для полной проверки…');
    try {
      const canvas = document.createElement('canvas');
      canvas.width=video.videoWidth; canvas.height=video.videoHeight;
      const context=canvas.getContext('2d',{alpha:false});
      if (!context) throw new Error('Браузер не поддерживает сохранение снимка.');
      context.drawImage(video,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.94));
      if (!blob) throw new Error('Не удалось сохранить снимок. Попробуйте ещё раз.');
      const file=new File([blob],'dv-camera-capture.jpg',{type:'image/jpeg'});
      stopCamera();
      setMessage('Снимок передан в полную проверку. Камера выключена.');
      await onCapture(file);
    } catch(error) { setBusy(false); setMessage(error?.message || 'Не удалось подготовить снимок.'); }
  }

  return (
    <section className="photo-live-card" aria-label="Live Camera Guide">
      <div className="photo-live-heading">
        <div><span className="section-label">LIVE CAMERA GUIDE</span><h2>Сделайте фото прямо в приложении</h2><p>Камера подсказывает положение лица в реальном времени, затем снимок проходит полную проверку.</p></div>
        <span className="photo-live-device"><i/> Обработка на устройстве</span>
      </div>
      {active ? <>
        <div className="photo-camera-stage">
          <video ref={videoRef} autoPlay muted playsInline aria-label="Предпросмотр камеры"/>
          <div className="photo-camera-oval" aria-hidden="true"/>
          <span className="photo-camera-frame-label">ДЕРЖИТЕ ЛИЦО ВНУТРИ ОВАЛА</span>
        </div>
        <div className={'photo-live-feedback '+(guidance.status==='ready'?'is-ready':guidance.status==='warning'?'is-warning':'')} aria-live="polite">
          <span className="photo-live-indicator"/><div><strong>{guidance.message}</strong><small>{guidance.detail}</small></div>
        </div>
        <div className="photo-live-actions">
          <button type="button" className="button-secondary" onClick={()=>{stopCamera();setMessage('Камера выключена.');}}>Выключить камеру</button>
          <button type="button" className="button-primary" onClick={capturePhoto} disabled={busy || !detectorRef.current}>{busy?'Подготовка…':'Сделать снимок'} <span aria-hidden="true">→</span></button>
        </div>
      </> : <div className="photo-live-start">
        <div className="photo-live-preview-icon" aria-hidden="true">◎</div>
        <div><strong>Включите фронтальную камеру</strong><small>Нужен доступ к камере. Видео анализируется локально и не отправляется на сервер.</small></div>
        <button type="button" className="button-primary" onClick={startCamera} disabled={busy}>{busy?'Запускаем…':'Открыть камеру'}</button>
      </div>}
      {message && <p className="photo-live-message" aria-live="polite">{message}</p>}
      <p className="photo-live-disclaimer">Овал и подсказки помогают сориентироваться, но не измеряют макушку и фон с точностью официального шаблона. После снимка обязательно проверьте результат ниже. Камера прекращает работу после снимка или закрытия этого раздела.</p>
      <canvas ref={brightnessCanvasRef} className="photo-live-hidden-canvas" aria-hidden="true"/>
    </section>
  );
}
