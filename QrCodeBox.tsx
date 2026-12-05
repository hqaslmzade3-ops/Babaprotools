import { useEffect, useState } from 'react';

/** Renders a QR code for `value` (white background so every scanner can read it). */
export default function QrCodeBox({ value, size = 220 }: { value: string; size?: number }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let alive = true;
    import('qrcode').then((Q) => Q.toDataURL(value, { width: size * 2, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#050816', light: '#ffffff' } })).then((u) => alive && setSrc(u));
    return () => {
      alive = false;
    };
  }, [value, size]);
  return (
    <div className="rounded-2xl bg-white p-2 shadow-[0_0_40px_-6px_rgba(0,240,255,0.6)]" style={{ width: size, height: size }}>
      {src && <img src={src} alt="QR code" width={size - 16} height={size - 16} className="h-full w-full" />}
    </div>
  );
}
