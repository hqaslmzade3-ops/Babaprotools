import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useI18n } from '../i18n/I18nProvider';
import { Link, useRouter } from '../router/Router';
import { PageShell, usePageTitle } from '../ui/Common';
import { joinRoom } from './api';
import { loadSession, saveName, savedName, storeSession } from './identity';
import { errorKey } from './TransferHome';

/** Opened from a share link / QR code: pick a display name, then join. */
export default function TransferJoin({ roomId = '' }: { roomId?: string }) {
  const { t, lang } = useI18n();
  const { navigate } = useRouter();
  usePageTitle(lang, t('tf.joinPage.title'));
  const [name, setName] = useState(savedName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (loadSession(roomId)) navigate(`/transfer/room/${roomId}`);
  }, [roomId, navigate]);

  const go = async () => {
    setBusy(true);
    setError('');
    const clean = name.trim() || savedName();
    saveName(clean);
    try {
      const s = await joinRoom({ roomId }, clean);
      storeSession(s);
      navigate(`/transfer/room/${s.room.id}`);
    } catch (e) {
      setError(t(errorKey(e)));
      setBusy(false);
    }
  };

  return (
    <PageShell>
      <div className="mx-auto max-w-md text-center">
        <Logo variant="transfer" className="floaty mx-auto h-36 w-36 shadow-[0_0_50px_-6px_rgba(255,43,214,0.5)]" />
        <h1 className="neon-shimmer mt-6 text-3xl">{t('tf.joinPage.title')}</h1>
        <p className="mt-3 text-sm text-muted">{t('tf.joinPage.hint')}</p>
        <div className="glass-card mt-8 rounded-3xl p-6 text-left">
          <label htmlFor="jn" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">
            {t('tf.name.label')}
          </label>
          <input id="jn" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} className="input-dark" autoFocus onKeyDown={(e) => e.key === 'Enter' && go()} />
          <button type="button" onClick={go} disabled={busy} className="btn-primary mt-5 w-full">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('tf.join')}
          </button>
          {error && <p className="mt-4 text-sm font-semibold text-danger">{error}</p>}
        </div>
        <Link to="/transfer" className="mt-6 inline-block text-sm text-muted hover:text-neon">
          ← {t('tf.title')}
        </Link>
      </div>
    </PageShell>
  );
}
