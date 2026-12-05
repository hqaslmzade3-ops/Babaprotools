import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Hash, Link2, Loader2, Plus, QrCode, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useI18n } from '../i18n/I18nProvider';
import { useRouter } from '../router/Router';
import { PageShell, usePageTitle } from '../ui/Common';
import { useToast } from '../ui/Toast';
import { ApiError, createRoom, health, joinRoom } from './api';
import type { Limits } from './api';
import { formatBytes, parseTarget, saveName, savedName, storeSession } from './identity';
const QrScanner = lazy(() => import('./QrScanner'));


export function errorKey(e: unknown): string {
  const code = e instanceof ApiError ? e.code : 'network';
  const known = ['room_not_found', 'rate_limited', 'room_full', 'server_busy', 'unauthorized', 'file_too_large', 'file_blocked', 'storage_full', 'room_limit', 'network', 'empty_file'];
  return `tf.err.${known.includes(code) ? code : 'generic'}`;
}

export default function TransferHome() {
  const { t, lang } = useI18n();
  const { navigate } = useRouter();
  const { push } = useToast();
  usePageTitle(lang, t('tf.title'));
  const [name, setName] = useState(savedName);
  const [server, setServer] = useState<'checking' | 'online' | 'offline'>('checking');
  const [limits, setLimits] = useState<Limits | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [link, setLink] = useState('');
  const [scan, setScan] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    health(ctrl.signal)
      .then((h) => {
        setServer('online');
        setLimits(h.limits);
      })
      .catch(() => !ctrl.signal.aborted && setServer('offline'));
    return () => ctrl.abort();
  }, []);

  const finish = useCallback(
    (s: Awaited<ReturnType<typeof createRoom>>) => {
      storeSession(s);
      navigate(`/transfer/room/${s.room.id}`);
    },
    [navigate],
  );

  const run = useCallback(
    async (kind: string, fn: () => Promise<Awaited<ReturnType<typeof createRoom>>>) => {
      const clean = name.trim() || savedName();
      saveName(clean);
      setBusy(kind);
      setError('');
      try {
        finish(await fn());
      } catch (e) {
        const msg = t(errorKey(e));
        setError(msg);
        push('error', msg);
        setBusy(null);
      }
    },
    [name, finish, push, t],
  );

  const joinTarget = useCallback(
    (raw: string, kind: string) => {
      const target = parseTarget(raw);
      if (!target) {
        setError(t('tf.err.badInput'));
        return;
      }
      void run(kind, () => joinRoom(target, name.trim() || savedName()));
    },
    [run, name, t],
  );

  const onScan = useCallback(
    (text: string) => {
      setScan(false);
      joinTarget(text, 'scan');
    },
    [joinTarget],
  );

  const offline = server === 'offline';
  return (
    <PageShell>
      <div className="mx-auto max-w-5xl">
        <div className="animate-fadeUp text-center">
          <Logo variant="transfer" className="floaty mx-auto h-40 w-40 shadow-[0_0_60px_-6px_rgba(255,43,214,0.55)] sm:h-52 sm:w-52" />
          <h1 className="neon-shimmer mt-6 text-3xl sm:text-5xl">{t('tf.title')}</h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">{t('hub.transfer.desc')}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
                server === 'online' ? 'border-success/40 bg-success/10 text-success' : server === 'offline' ? 'border-danger/40 bg-danger/10 text-danger' : 'border-line text-muted'
              }`}
            >
              {server === 'online' ? <Wifi className="h-3.5 w-3.5" /> : server === 'offline' ? <WifiOff className="h-3.5 w-3.5" /> : <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t(`tf.server.${server}`)}
            </span>
            {limits && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-muted">
                <ShieldCheck className="h-3.5 w-3.5 text-neon" />
                {t('tf.limits', { size: formatBytes(limits.maxFileBytes) })}
              </span>
            )}
          </div>
        </div>

        {offline && (
          <div className="mx-auto mt-8 flex max-w-2xl items-start gap-3 rounded-2xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger" role="alert">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-bold">{t('tf.server.offlineTitle')}</p>
              <p className="mt-1 text-danger/90">{t('tf.server.offlineHelp')}</p>
            </div>
          </div>
        )}

        <div className="mx-auto mt-8 max-w-md">
          <label htmlFor="tf-name" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">
            {t('tf.name.label')}
          </label>
          <input id="tf-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder={t('tf.name.placeholder')} className="input-dark" autoComplete="nickname" />
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          {/* create */}
          <section className="glass-card flex flex-col items-center rounded-3xl p-6 text-center sm:p-8">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-neon/40 bg-neon/10 shadow-neonSoft">
              <Plus className="h-7 w-7 text-neon" />
            </span>
            <h2 className="section-title mt-4">{t('tf.create')}</h2>
            <p className="mt-2 max-w-sm text-sm text-muted">{t('tf.create.hint')}</p>
            <button type="button" onClick={() => run('create', () => createRoom(name.trim() || savedName()))} disabled={offline || busy !== null} className="btn-primary mt-8 w-full max-w-xs !py-4 text-base">
              {busy === 'create' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
              {t('tf.create')}
            </button>
          </section>

          {/* join */}
          <section className="glass-card rounded-3xl p-6 sm:p-8">
            <div className="flex flex-col items-center text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-magenta/40 bg-magenta/10 shadow-[0_0_20px_rgba(255,43,214,0.25)]">
                <ArrowRight className="h-7 w-7 text-magenta" />
              </span>
              <h2 className="section-title mt-4">{t('tf.join')}</h2>
            </div>

            <form
              className="mt-6"
              onSubmit={(e) => {
                e.preventDefault();
                joinTarget(code, 'code');
              }}
            >
              <label htmlFor="tf-code" className="mb-1.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
                <Hash className="h-3.5 w-3.5 text-neon" />
                {t('tf.join.code')}
              </label>
              <div className="flex gap-2">
                <input
                  id="tf-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]*"
                  value={code}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setCode(v);
                    if (v.length === 6) joinTarget(v, 'code');
                  }}
                  placeholder="000000"
                  className="input-dark text-center font-mono text-2xl tracking-[0.4em]"
                />
                <button type="submit" disabled={offline || busy !== null || code.length !== 6} className="btn-primary shrink-0">
                  {busy === 'code' ? <Loader2 className="h-4 w-4 animate-spin" /> : t('tf.join.btn')}
                </button>
              </div>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs text-muted">
              <span className="h-px flex-1 bg-line" />
              {t('tf.or')}
              <span className="h-px flex-1 bg-line" />
            </div>

            <button type="button" onClick={() => setScan(true)} disabled={offline || busy !== null} className="btn-ghost w-full">
              <QrCode className="h-4 w-4 text-neon" />
              {t('tf.join.scan')}
            </button>

            <form
              className="mt-4"
              onSubmit={(e) => {
                e.preventDefault();
                joinTarget(link, 'link');
              }}
            >
              <label htmlFor="tf-link" className="mb-1.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
                <Link2 className="h-3.5 w-3.5 text-neon" />
                {t('tf.join.link')}
              </label>
              <div className="flex gap-2">
                <input id="tf-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…/#/transfer/join/…" className="input-dark" />
                <button type="submit" disabled={offline || busy !== null || !link.trim()} className="btn-ghost shrink-0">
                  {busy === 'link' ? <Loader2 className="h-4 w-4 animate-spin" /> : t('tf.join.btn')}
                </button>
              </div>
            </form>
          </section>
        </div>

        {error && (
          <p className="mx-auto mt-6 max-w-xl rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-center text-sm font-semibold text-danger" role="alert">
            {error}
          </p>
        )}
        <p className="mt-8 text-center text-xs text-muted">{t('tf.privacy')}</p>
      </div>
      {scan && (
        <Suspense fallback={null}>
          <QrScanner onResult={onScan} onClose={() => setScan(false)} />
        </Suspense>
      )}
    </PageShell>
  );
}
