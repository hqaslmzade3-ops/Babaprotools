import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Archive, Check, Copy, Download, File as FileIcon, FileText, Image as ImageIcon, Link2, Loader2, LogOut, Music, QrCode, RotateCcw, Send, Trash2, Upload, Video, Wifi, WifiOff, X,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { useI18n } from '../i18n/I18nProvider';
import { Link, useRouter } from '../router/Router';
import { PageShell, Spinner, usePageTitle } from '../ui/Common';
import { useToast } from '../ui/Toast';
import { ApiError } from './api';
import type { Item, Session } from './api';
import { formatBytes, inviteLink, loadSession } from './identity';
import QrCodeBox from './QrCodeBox';
import { errorKey } from './TransferHome';
import { useRoom } from './useRoom';
import type { LocalUpload } from './useRoom';

const URL_RE = /(https?:\/\/[^\s<>"']+)/g;

function fileIcon(name: string, type: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return ImageIcon;
  if (type.startsWith('video/') || ['mp4', 'mov', 'mkv', 'webm', 'avi'].includes(ext)) return Video;
  if (type.startsWith('audio/') || ['mp3', 'wav', 'flac', 'm4a', 'ogg'].includes(ext)) return Music;
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return Archive;
  if (['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx', 'ppt', 'pptx', 'md'].includes(ext)) return FileText;
  return FileIcon;
}

const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function TextBody({ text }: { text: string }) {
  const isCode = /```/.test(text) || (text.includes('\n') && /^( {2,}|\t)/m.test(text));
  if (isCode) return <pre className="mt-2 overflow-x-auto rounded-xl bg-black/50 p-3 font-mono text-xs text-neon">{text.replace(/```\w*\n?/g, '')}</pre>;
  const parts = text.split(URL_RE);
  return (
    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink">
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="text-neon underline underline-offset-2 hover:text-magenta">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </p>
  );
}

function ItemCard({
  item, mine, upload, onDownload, onRemove, onRetry,
}: {
  item: Item; mine: boolean; upload?: LocalUpload; onDownload: (i: Item) => Promise<void>; onRemove: (i: Item) => void; onRetry: (id: string) => void;
}) {
  const { t } = useI18n();
  const { push } = useToast();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const accent = mine ? 'border-neon/25' : 'border-magenta/25';

  if (item.kind === 'text') {
    return (
      <article className={`glass-card rounded-2xl border p-4 ${accent}`}>
        <header className="flex items-center justify-between gap-2 text-xs text-muted">
          <span className="font-bold text-ink">{mine ? t('tf.you') : item.senderName}</span>
          <span>{time(item.createdAt)}</span>
        </header>
        <TextBody text={item.text ?? ''} />
        <footer className="mt-3 flex gap-2">
          <button
            className="btn-ghost !px-3 !py-1.5 text-xs"
            onClick={async () => {
              await navigator.clipboard?.writeText(item.text ?? '').catch(() => undefined);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? t('tf.copied') : t('tf.item.copy')}
          </button>
          {mine && (
            <button className="btn-ghost !px-3 !py-1.5 text-xs hover:!border-danger/60 hover:!text-danger" onClick={() => onRemove(item)} aria-label={t('tf.item.delete')}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </footer>
      </article>
    );
  }

  const f = item.file!;
  const Icon = fileIcon(f.name, f.type);
  const failed = upload?.status === 'failed' || f.status === 'failed';
  const uploading = upload ? upload.status === 'uploading' : f.status === 'uploading';
  const percent = upload && upload.status === 'uploading' ? upload.percent : f.percent;
  const ready = f.status === 'ready';
  return (
    <article className={`glass-card rounded-2xl border p-4 ${accent}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-black/40">
          <Icon className={`h-5 w-5 ${mine ? 'text-neon' : 'text-magenta'}`} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-ink" title={f.name}>
            {f.name}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {formatBytes(f.size)} · {mine ? t('tf.you') : t('tf.item.from', { name: item.senderName })} · {time(item.createdAt)}
          </p>
          <p className={`mt-1 text-xs font-semibold ${failed ? 'text-danger' : ready ? 'text-success' : 'text-warn'}`}>
            {failed ? t('tf.status.failed') : ready ? t('tf.status.ready') : t('tf.status.uploading', { pct: percent })}
          </p>
        </div>
      </div>
      {uploading && !failed && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/60" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-gradient-to-r from-neon via-violet to-magenta transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
      )}
      <footer className="mt-3 flex flex-wrap gap-2">
        {ready && (
          <button
            className="btn-primary !px-4 !py-2 text-xs"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onDownload(item);
              } catch (e) {
                push('error', t(errorKey(e)));
              }
              setBusy(false);
            }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {t('tf.item.download')}
          </button>
        )}
        {failed && mine && (
          <button className="btn-ghost !px-3 !py-2 text-xs" onClick={() => onRetry(item.id)}>
            <RotateCcw className="h-3.5 w-3.5" />
            {t('tf.item.retry')}
          </button>
        )}
        {mine && (
          <button className="btn-ghost !px-3 !py-2 text-xs hover:!border-danger/60 hover:!text-danger" onClick={() => onRemove(item)} aria-label={t('tf.item.delete')}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </footer>
    </article>
  );
}

function RoomView({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { navigate } = useRouter();
  const { push } = useToast();
  usePageTitle(lang, `${t('tf.title')} ${session.room.code}`);
  const [tab, setTab] = useState<'sent' | 'received'>('received');
  const [text, setText] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [leaving, setLeaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const link = useMemo(() => inviteLink(session.room.id), [session.room.id]);

  const room = useRoom(session, {
    onItem: (item, mine) => {
      if (!mine && item.kind === 'text') push('info', t('tf.notify.text', { name: item.senderName }));
    },
    onReady: (item, mine) => push('success', t(mine ? 'tf.notify.sent' : 'tf.notify.received', { name: item.file?.name ?? '' })),
    onPresence: (joined, left) => {
      joined.forEach((n) => push('info', t('tf.notify.joined', { name: n })));
      left.forEach((n) => push('info', t('tf.notify.left', { name: n })));
    },
  });

  const submitFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const max = session.limits.maxFileBytes;
      const ok = files.filter((f) => {
        if (f.size > max) {
          push('error', `${f.name}: ${t('tf.err.file_too_large', { size: formatBytes(max) })}`);
          return false;
        }
        if (f.size === 0) {
          push('error', `${f.name}: ${t('tf.err.empty_file')}`);
          return false;
        }
        return true;
      });
      if (ok.length) setTab('sent');
      const errors = await room.sendFiles(ok);
      errors.forEach((e) => push('error', `${e.file.name}: ${t(errorKey(new ApiError(0, e.code)))}`));
    },
    [room, session.limits.maxFileBytes, push, t],
  );

  const sendText = () => {
    if (room.sendText(text)) {
      setText('');
      setTab('sent');
    } else push('error', t('tf.err.network'));
  };

  const copy = async (what: 'code' | 'link') => {
    await navigator.clipboard?.writeText(what === 'code' ? session.room.code : link).catch(() => undefined);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };

  const leave = async () => {
    setLeaving(true);
    await room.leave();
    navigate('/transfer');
  };

  const sortedSent = useMemo(() => [...room.sent].reverse(), [room.sent]);
  const sortedReceived = useMemo(() => [...room.received].reverse(), [room.received]);
  const online = room.participants.filter((p) => p.online).length;

  if (room.conn === 'closed') {
    return (
      <PageShell>
        <div className="mx-auto max-w-md text-center">
          <Logo variant="transfer" className="mx-auto h-32 w-32 opacity-70" />
          <h1 className="neon-shimmer mt-6 text-3xl">{t('tf.closed.title')}</h1>
          <p className="mt-3 text-sm text-muted">{t('tf.closed.hint')}</p>
          <Link to="/transfer" className="btn-primary mt-8 inline-flex">
            {t('tf.closed.back')}
          </Link>
        </div>
      </PageShell>
    );
  }

  const list = (items: Item[], mine: boolean) =>
    items.length === 0 ? (
      <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">{t(mine ? 'tf.empty.sent' : 'tf.empty.received')}</p>
    ) : (
      <div className="space-y-3">
        {items.map((i) => (
          <ItemCard key={i.id} item={i} mine={mine} upload={room.uploads[i.id]} onDownload={room.download} onRemove={room.remove} onRetry={room.retryUpload} />
        ))}
      </div>
    );

  return (
    <PageShell>
      <div className="mx-auto max-w-6xl">
        {room.conn !== 'online' && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-2.5 text-sm font-semibold text-warn" role="status">
            {room.conn === 'connecting' ? <Loader2 className="h-4 w-4 animate-spin" /> : <WifiOff className="h-4 w-4" />}
            {navigator.onLine ? t(room.conn === 'connecting' ? 'tf.conn.connecting' : 'tf.conn.reconnecting') : t('tf.conn.offline')}
          </div>
        )}

        {/* header */}
        <section className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-4">
              <Logo variant="transfer" className="h-16 w-16 shrink-0 sm:h-20 sm:w-20" />
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted">{t('tf.room.code')}</p>
                <p className="font-display text-4xl font-extrabold tracking-[0.25em] text-ink sm:text-5xl" aria-label={session.room.code.split('').join(' ')}>
                  {session.room.code.slice(0, 3)} <span className="text-neon">{session.room.code.slice(3)}</span>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-ghost" onClick={() => copy('code')}>
                {copied === 'code' ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                {copied === 'code' ? t('tf.copied') : t('tf.room.copyCode')}
              </button>
              <button className="btn-ghost" onClick={() => copy('link')}>
                {copied === 'link' ? <Check className="h-4 w-4 text-success" /> : <Link2 className="h-4 w-4" />}
                {copied === 'link' ? t('tf.copied') : t('tf.room.copyLink')}
              </button>
              <button className="btn-ghost" onClick={() => setShowQr((v) => !v)} aria-expanded={showQr}>
                <QrCode className="h-4 w-4" />
                {t('tf.room.showQr')}
              </button>
              <button className="btn-ghost hover:!border-danger/60 hover:!text-danger" onClick={leave} disabled={leaving}>
                {leaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
                {t('tf.room.leave')}
              </button>
            </div>
          </div>

          {showQr && (
            <div className="mt-6 flex flex-col items-center gap-3 border-t border-line/60 pt-6 text-center">
              <QrCodeBox value={link} />
              <p className="max-w-md break-all text-xs text-muted">{link}</p>
              <p className="text-xs text-muted">{t('tf.room.qrHint')}</p>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line/60 pt-4">
            <span className="mr-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted">
              {room.conn === 'online' ? <Wifi className="h-3.5 w-3.5 text-success" /> : <WifiOff className="h-3.5 w-3.5 text-warn" />}
              {t('tf.room.participants')} ({online}/{room.participants.length})
            </span>
            {room.participants.map((p) => (
              <span key={p.id} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${p.online ? 'border-success/40 text-ink' : 'border-line text-muted'}`}>
                <span className={`h-2 w-2 rounded-full ${p.online ? 'bg-success shadow-[0_0_8px_#2dd4a7]' : 'bg-muted/50'}`} />
                {p.name}
                {p.id === session.me.id && <span className="text-neon">({t('tf.you')})</span>}
              </span>
            ))}
          </div>
        </section>

        {/* composer */}
        <section
          className={`glass-card mt-6 rounded-3xl p-5 transition-colors sm:p-6 ${dragging ? '!border-neon shadow-neon' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void submitFiles(Array.from(e.dataTransfer.files));
          }}
        >
          <div className="flex flex-col gap-3 sm:flex-row">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  sendText();
                }
              }}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files);
                if (files.length) {
                  e.preventDefault();
                  void submitFiles(files);
                }
              }}
              rows={3}
              maxLength={session.limits.maxTextChars}
              placeholder={t('tf.composer.placeholder')}
              aria-label={t('tf.composer.placeholder')}
              className="input-dark min-h-[88px] flex-1 resize-y"
            />
            <div className="flex gap-3 sm:w-48 sm:flex-col">
              <button className="btn-primary flex-1" onClick={sendText} disabled={!text.trim() || room.conn !== 'online'}>
                <Send className="h-4 w-4" />
                {t('tf.composer.send')}
              </button>
              <button className="btn-ghost flex-1" onClick={() => fileInput.current?.click()} disabled={room.conn !== 'online'}>
                <Upload className="h-4 w-4 text-neon" />
                {t('tf.composer.files')}
              </button>
            </div>
          </div>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              void submitFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          <p className="mt-3 text-xs text-muted">{t('tf.composer.drop')}</p>
        </section>

        {/* mobile tabs */}
        <div className="mt-6 grid grid-cols-2 gap-2 lg:hidden" role="tablist">
          {(['sent', 'received'] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`rounded-xl border px-3 py-3 text-xs font-bold uppercase tracking-wider transition-colors ${tab === k ? (k === 'sent' ? 'border-neon bg-neon/10 text-neon' : 'border-magenta bg-magenta/10 text-magenta') : 'border-line text-muted'}`}
            >
              {t(`tf.${k}`)} ({k === 'sent' ? room.sent.length : room.received.length})
            </button>
          ))}
        </div>

        {/* sent / received are two independent lists */}
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="sent-h" className={tab === 'sent' ? '' : 'hidden lg:block'}>
            <h2 id="sent-h" className="mb-3 flex items-center gap-2 font-display text-sm font-extrabold uppercase tracking-[0.18em] text-neon">
              <Upload className="h-4 w-4" />
              {t('tf.sent')} <span className="text-muted">({room.sent.length})</span>
            </h2>
            {list(sortedSent, true)}
          </section>
          <section aria-labelledby="recv-h" className={tab === 'received' ? '' : 'hidden lg:block'}>
            <h2 id="recv-h" className="mb-3 flex items-center gap-2 font-display text-sm font-extrabold uppercase tracking-[0.18em] text-magenta">
              <Download className="h-4 w-4" />
              {t('tf.received')} <span className="text-muted">({room.received.length})</span>
            </h2>
            {list(sortedReceived, false)}
          </section>
        </div>
        <p className="mt-8 flex items-center justify-center gap-2 text-center text-xs text-muted">
          <AlertTriangle className="h-3.5 w-3.5" />
          {t('tf.privacy')}
        </p>
        {showQr && <button className="sr-only" onClick={() => setShowQr(false)}><X /></button>}
      </div>
    </PageShell>
  );
}

export default function TransferRoom({ roomId = '' }: { roomId?: string }) {
  const { navigate } = useRouter();
  const session = useMemo(() => loadSession(roomId), [roomId]);
  useEffect(() => {
    if (!session) navigate(`/transfer/join/${roomId}`);
  }, [session, roomId, navigate]);
  if (!session) {
    return (
      <div className="flex flex-1 items-center justify-center py-24">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }
  return <RoomView key={session.room.id} session={session} />;
}
