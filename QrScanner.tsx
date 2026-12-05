import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';

/** Camera QR scanner (jsQR) — works on every browser that allows camera access (HTTPS or localhost). */
export default function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stop) return stream.getTracks().forEach((tr) => tr.stop());
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const { default: jsQR } = await import('jsqr');
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        const tick = () => {
          if (stop) return;
          if (v.readyState >= 2 && v.videoWidth) {
            const k = Math.min(1, 640 / v.videoWidth);
            canvas.width = Math.round(v.videoWidth * k);
            canvas.height = Math.round(v.videoHeight * k);
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (r?.data) {
              onResult(r.data);
              return;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setError(true);
      }
    })();
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onResult]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="glass-card w-full max-w-sm rounded-3xl p-5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-extrabold text-ink">{t('tf.scan.title')}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted hover:text-ink" aria-label={t('tf.scan.close')}>
            <X className="h-5 w-5" />
          </button>
        </div>
        {error ? (
          <p className="mt-5 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">{t('tf.scan.denied')}</p>
        ) : (
          <>
            <div className="relative mt-4 aspect-square overflow-hidden rounded-2xl border border-neon/40 bg-black">
              <video ref={video} playsInline muted className="h-full w-full object-cover" />
              <span className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-neon/70 shadow-[0_0_30px_rgba(0,240,255,0.4)]" />
            </div>
            <p className="mt-3 text-center text-xs text-muted">{t('tf.scan.hint')}</p>
          </>
        )}
      </div>
    </div>
  );
}
