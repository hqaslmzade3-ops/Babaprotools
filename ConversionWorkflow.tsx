import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  UploadCloud, FolderOpen, X, Play, Download, FileArchive, CheckCircle2,
  XCircle, Clock, Loader2, RotateCcw, Trash2, ChevronDown, Info, Layers,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import { getConversionSpec, supportedTargetsFor } from '../data/conversions';
import { runConversion } from '../lib/converter';
import { createZip } from '../lib/zip';
import { mergeTargetsFor } from '../lib/merge_rules';
import { formatBytes, type PickedFile } from '../hooks/useFilePicker';
import { useToast } from '../ui/Toast';
import { addConversionRecord } from '../lib/conversionHistory';

export type JobStatus = 'waiting' | 'converting' | 'done' | 'failed' | 'cancelled';

export interface Job {
  id: number;
  file: File;
  status: JobStatus;
  progress: number;
  outputName?: string;
  outputBlob?: Blob;
  errorCode?: string;
}

interface Props {
  files: PickedFile[];
  onRemove: (id: number) => void;
  onClear: () => void;
  target: string;
  onTargetChange: (ext: string) => void;
  /** extra target options beyond defaults, keyed by ext */
  targetsOverride?: string[];
  browseSlot: ReactNode;
  /** opens the hidden file browser */
  onBrowse: () => void;
  dropHandlers: {
    dragging: boolean;
    onDrop: (e: DragEvent) => void;
    onDragOver: (e: DragEvent) => void;
    onDragLeave: () => void;
  };
}

export function ConversionWorkflow({ files, onRemove, onClear, target, onTargetChange, targetsOverride, browseSlot, onBrowse, dropHandlers }: Props) {
  const { t, err: errText } = useI18n();
  const { push } = useToast();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef(false);
  const [merge, setMerge] = useState(false);

  const pickerBrowse = onBrowse;

  const fromExt = files.length ? (files[0].file.name.split('.').pop() ?? '').toLowerCase() : '';
  const fromMixed = useMemo(() => new Set(files.map((f) => (f.file.name.split('.').pop() ?? '').toLowerCase())).size > 1, [files]);

  const targets = useMemo(() => {
    if (targetsOverride) return targetsOverride;
    const set = new Set<string>();
    for (const f of files) {
      const ext = (f.file.name.split('.').pop() ?? '').toLowerCase();
      for (const to of supportedTargetsFor(ext)) set.add(to);
    }
    return Array.from(set);
  }, [files, targetsOverride]);

  const mergeTargets = useMemo(
    () => mergeTargetsFor(files.map((f) => (f.file.name.split('.').pop() ?? '').toLowerCase())),
    [files],
  );
  const mergeOn = merge && mergeTargets.length > 0;
  const shownTargets = mergeOn ? mergeTargets : targets;

  useEffect(() => {
    if (!target && shownTargets.length) onTargetChange(shownTargets[0]);
  }, [target, shownTargets, onTargetChange]);

  useEffect(() => {
    if (mergeOn && target && !mergeTargets.includes(target)) onTargetChange(mergeTargets[0]);
  }, [mergeOn, target, mergeTargets, onTargetChange]);

  // sync jobs with file list (remove jobs whose file was removed)
  useEffect(() => {
    setJobs((prev) => prev.filter((j) => j.id === -1 || files.some((f) => f.id === j.id)));
  }, [files]);

  const supported = fromExt ? Boolean(getConversionSpec(fromExt, target || '?')) : false;
  const showSupported = files.length > 0 && !fromMixed && Boolean(target) && supported && !mergeOn;

  const startConversion = useCallback(async () => {
    if (!files.length) { push('error', t('notify.noFiles')); return; }
    if (!target) { push('error', t('notify.noTarget')); return; }
    cancelRef.current = false;
    setBusy(true);
    if (mergeOn) {
      const placeholder = new File([], `babapro-merged.${target}`);
      setJobs([{ id: -1, file: placeholder, status: 'converting', progress: 5 }]);
      try {
        const { runMerge } = await import('../lib/merge_engine');
        const res = await runMerge(files.map((f) => f.file), target, (pct) => {
          setJobs((prev) => prev.map((j) => (j.id === -1 ? { ...j, progress: pct } : j)));
        });
        setJobs([{ id: -1, file: placeholder, status: 'done', progress: 100, outputName: res.name, outputBlob: res.blob }]);
        push('success', t('notify.converted', { name: res.name }));
      } catch (err) {
        const code = err instanceof Error ? err.message : 'generic';
        setJobs([{ id: -1, file: placeholder, status: 'failed', progress: 0, errorCode: code }]);
        push('error', `${t('notify.failed', { name: placeholder.name })} — ${errText(code)}`);
      }
      setBusy(false);
      return;
    }
    const made: { name: string; blob: Blob }[] = [];
    for (const pf of files) {
      if (cancelRef.current) break;
      const ext = (pf.file.name.split('.').pop() ?? '').toLowerCase();
      const spec = getConversionSpec(ext, target);
      if (!spec) {
        setJobs((prev) => [
          ...prev.filter((j) => j.id !== pf.id),
          { id: pf.id, file: pf.file, status: 'failed', progress: 0, errorCode: 'unsupported_conversion' },
        ]);
        push('error', t('notify.failed', { name: pf.file.name }));
        continue;
      }
      setJobs((prev) => [
        ...prev.filter((j) => j.id !== pf.id),
        { id: pf.id, file: pf.file, status: 'converting', progress: 5 },
      ]);
      try {
        const res = await runConversion(pf.file, target, (pct) => {
          setJobs((prev) => prev.map((j) => (j.id === pf.id ? { ...j, progress: pct } : j)));
        });
        void addConversionRecord({ fileName: pf.file.name, outputName: res.name, from: ext, to: target }, res.blob).then((r) => r === 'too_big' && push('info', t('history.tooBig')));
        made.push({ name: res.name, blob: res.blob });
        setJobs((prev) => prev.map((j) =>
          j.id === pf.id ? { ...j, status: 'done', progress: 100, outputName: res.name, outputBlob: res.blob } : j));
        push('success', t('notify.converted', { name: pf.file.name }));
      } catch (err) {
        const code = err instanceof Error ? err.message : 'generic';
        setJobs((prev) => prev.map((j) => (j.id === pf.id ? { ...j, status: 'failed', progress: 0, errorCode: code } : j)));
        push('error', `${t('notify.failed', { name: pf.file.name })} — ${errText(code)}`);
      }
    }
    setBusy(false);
    if (made.length > 1) {
      const zip = await createZip(made.map((m) => ({ name: m.name, blob: m.blob })), { dedupe: true });
      triggerDownload(zip, `babaproconverter-${target}.zip`);
      push('info', t('notify.zipReady'));
    }
  }, [files, target, push, t, errText, mergeOn]);

  const retryJob = useCallback(async (jobId: number) => {
    if (jobId === -1) { void startConversion(); return; }
    const job = jobs.find((j) => j.id === jobId);
    if (!job) return;
    const ext = (job.file.name.split('.').pop() ?? '').toLowerCase();
    if (!getConversionSpec(ext, target)) { push('error', t('notify.invalidPair')); return; }
    setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, status: 'converting', progress: 5, errorCode: undefined } : j)));
    try {
      const res = await runConversion(job.file, target, (pct) => {
        setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, progress: pct } : j)));
      });
      void addConversionRecord({ fileName: job.file.name, outputName: res.name, from: ext, to: target }, res.blob).then((r) => r === 'too_big' && push('info', t('history.tooBig')));
      setJobs((prev) => prev.map((j) =>
        j.id === jobId ? { ...j, status: 'done', progress: 100, outputName: res.name, outputBlob: res.blob } : j));
      push('success', t('notify.converted', { name: job.file.name }));
    } catch (err) {
      const code = err instanceof Error ? err.message : 'generic';
      setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, status: 'failed', progress: 0, errorCode: code } : j)));
      push('error', `${t('notify.failed', { name: job.file.name })} — ${errText(code)}`);
    }
  }, [jobs, target, push, t, errText, startConversion]);

  const downloadJob = (job: Job) => {
    if (!job.outputBlob || !job.outputName) return;
    triggerDownload(job.outputBlob, job.outputName);
  };

  const downloadAllZip = async () => {
    const done = jobs.filter((j) => j.status === 'done' && j.outputBlob);
    if (!done.length) return;
    const zip = await createZip(done.map((j) => ({ name: j.outputName!, blob: j.outputBlob! })), { dedupe: true });
    triggerDownload(zip, `babaproconverter-${target}.zip`);
    push('info', t('notify.zipReady'));
  };

  const clearJobs = () => setJobs([]);

  const doneCount = jobs.filter((j) => j.status === 'done').length;
  const failCount = jobs.filter((j) => j.status === 'failed').length;

  return (
    <div className="space-y-6">
      {/* Dropzone */}
      <div
        role="button"
        tabIndex={0}
        aria-label={t('upload.title')}
        onClick={() => { if (!dropHandlers.dragging) onBrowse(); }}
        onDrop={dropHandlers.onDrop}
        onDragOver={dropHandlers.onDragOver}
        onDragLeave={dropHandlers.onDragLeave}
        className={`group relative flex min-h-[220px] cursor-pointer flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed p-8 text-center transition-all duration-300 ${
          dropHandlers.dragging
            ? 'border-neon bg-neon/10 shadow-neon'
            : 'border-line bg-card/50 hover:border-neon/50 hover:bg-card/80'
        }`}
      >
        {browseSlot}
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-neon/30 bg-neon/10 shadow-neonSoft transition-transform duration-300 group-hover:scale-110">
          <UploadCloud className="h-8 w-8 text-neon" />
        </span>
        <div>
          <p className="text-lg font-bold text-ink">{t('hero.dropzone')}</p>
          <p className="mt-1 text-sm text-muted">{t('hero.or')}</p>
        </div>
        <button type="button" onClick={(e) => { e.stopPropagation(); pickerBrowse(); }} className="btn-primary">
          <FolderOpen className="h-4 w-4" />
          {t('hero.browse')}
        </button>
        <p className="max-w-md text-xs text-muted/80">{t('hero.privacy')}</p>
      </div>

      {/* File list */}
      {files.length > 0 && (
        <div className="glass-card rounded-2xl p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-ink">
              {t('upload.selected')} · {files.length}
            </h3>
            <button onClick={onClear} className="btn-ghost !px-3 !py-1.5 text-xs" disabled={busy}>
              <Trash2 className="h-3.5 w-3.5" />
              {t('upload.confirmClear')}
            </button>
          </div>

          <ul className="divide-y divide-line/50">
            {files.map((pf) => {
              const ext = (pf.file.name.split('.').pop() ?? '').toLowerCase();
              const job = jobs.find((j) => j.id === pf.id);
              return (
                <li key={pf.id} className="flex items-center gap-3 py-3">
                  <span className="flex h-9 min-w-[3.5rem] items-center justify-center rounded-lg border border-line bg-bg-soft px-2 text-[11px] font-bold uppercase text-neon">
                    {ext || '???'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{pf.file.name}</p>
                    <p className="text-xs text-muted">{formatBytes(pf.file.size)}</p>
                  </div>
                  {job && <StatusChip job={job} />}
                  <button
                    onClick={() => onRemove(pf.id)}
                    className="rounded-lg p-1.5 text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                    aria-label={`${t('upload.remove')} ${pf.file.name}`}
                    disabled={busy}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>

          {mergeTargets.length > 0 && (
            <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-xl border border-neon/30 bg-neon/5 p-3 text-sm transition-colors hover:border-neon/60">
              <input
                type="checkbox"
                checked={mergeOn}
                onChange={(e) => setMerge(e.target.checked)}
                disabled={busy}
                className="mt-1 h-4 w-4 accent-[#00f0ff]"
              />
              <span>
                <span className="flex items-center gap-2 font-bold text-ink">
                  <Layers className="h-4 w-4 text-neon" />
                  {t('merge.toggle')}
                </span>
                <span className="mt-0.5 block text-xs text-muted">{t('merge.hint')}</span>
              </span>
            </label>
          )}

          {/* Target + action */}
          <div className="mt-5 flex flex-col gap-3 border-t border-line/50 pt-5 sm:flex-row sm:items-center">
            <label className="sr-only" htmlFor="target-format">{t('upload.target')}</label>
            <div className="relative flex-1">
              <select
                id="target-format"
                value={target}
                onChange={(e) => onTargetChange(e.target.value)}
                className="input-dark appearance-none pr-10 font-semibold"
              >
                <option value="">{t('convert.outputFormat')}…</option>
                {shownTargets.map((to) => (
                  <option key={to} value={to}>{to.toUpperCase()}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            </div>
            <button onClick={startConversion} disabled={busy || !target || !files.length} className="btn-primary min-w-[180px]">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {busy ? t('queue.converting') : t('upload.startAll')}
            </button>
            {busy && (
              <button onClick={() => {
                cancelRef.current = true;
                void import('../lib/media_engine').then((m) => m.cancelMedia());
              }} className="btn-ghost">
                {t('queue.cancel')}
              </button>
            )}
          </div>

          {fromMixed && !mergeOn && (
            <p className="mt-3 flex items-start gap-2 rounded-xl border border-warn/30 bg-warn/5 px-3 py-2 text-xs text-warn">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {t('workflow.mixed')}
            </p>
          )}
          {files.length > 0 && !fromMixed && target && !supported && !mergeOn && (
            <p className="mt-3 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {t('notify.invalidPair')}
            </p>
          )}
          {showSupported && getConversionSpec(fromExt, target)?.engine === 'media' && !['gif'].includes(fromExt) && target !== 'gif' && (
            <p className="mt-3 flex items-start gap-2 rounded-xl border border-neon/30 bg-neon/5 px-3 py-2 text-xs text-neon">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {t('workflow.realtime')}
            </p>
          )}
          {showSupported && (
            <p className="mt-3 flex items-start gap-2 rounded-xl border border-success/30 bg-success/5 px-3 py-2 text-xs text-success">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {fromExt.toUpperCase()} → {target.toUpperCase()} · {t('all.supported')}
            </p>
          )}
        </div>
      )}

      {/* Results */}
      {jobs.length > 0 && (
        <div className="glass-card rounded-2xl p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-ink">
              {t('queue.summary', { ok: doneCount, total: jobs.length })}
            </h3>
            <div className="flex gap-2">
              {doneCount > 0 && (
                <button onClick={downloadAllZip} className="btn-ghost text-xs">
                  <FileArchive className="h-3.5 w-3.5" />
                  {t('queue.downloadAll')}
                </button>
              )}
              <button onClick={clearJobs} className="btn-ghost text-xs">
                <Trash2 className="h-3.5 w-3.5" />
                {t('common.clear')}
              </button>
            </div>
          </div>
          <ul className="space-y-2">
            {jobs.map((job) => (
              <li key={job.id} className="rounded-xl border border-line/70 bg-bg-soft/60 p-3">
                <div className="flex items-center gap-3">
                  {job.status === 'done' ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
                  ) : job.status === 'failed' ? (
                    <XCircle className="h-5 w-5 shrink-0 text-danger" />
                  ) : job.status === 'converting' ? (
                    <Loader2 className="h-5 w-5 shrink-0 animate-spin text-neon" />
                  ) : (
                    <Clock className="h-5 w-5 shrink-0 text-muted" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {job.status === 'done' ? job.outputName : job.file.name}
                    </p>
                    {job.status === 'failed' && job.errorCode && (
                      <p className="text-xs text-danger">{errText(job.errorCode)}</p>
                    )}
                    {job.status === 'converting' && (
                      <p className="text-xs text-neon">{t('queue.converting')} {job.progress}%</p>
                    )}
                  </div>
                  {job.status === 'done' && (
                    <button onClick={() => downloadJob(job)} className="btn-ghost !px-3 !py-1.5 text-xs">
                      <Download className="h-3.5 w-3.5" />
                      {t('queue.download')}
                    </button>
                  )}
                  {job.status === 'failed' && (
                    <button onClick={() => retryJob(job.id)} className="btn-ghost !px-3 !py-1.5 text-xs">
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t('queue.retry')}
                    </button>
                  )}
                </div>
                {job.status === 'converting' && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line/60">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-electric to-neon transition-all duration-300"
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {failCount > 0 && (
            <p className="mt-3 text-xs text-muted">{t('queue.failedFiles')}</p>
          )}
        </div>
      )}
    </div>
  );
}

function StatusChip({ job }: { job: Job }) {
  const { t } = useI18n();
  const map: Record<JobStatus, { label: string; cls: string }> = {
    waiting: { label: t('queue.waiting'), cls: 'border-line text-muted' },
    converting: { label: t('queue.converting'), cls: 'border-neon/40 text-neon' },
    done: { label: t('queue.done'), cls: 'border-success/40 text-success' },
    failed: { label: t('queue.failed'), cls: 'border-danger/40 text-danger' },
    cancelled: { label: t('queue.cancel'), cls: 'border-line text-muted' },
  };
  const s = map[job.status];
  return (
    <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${s.cls}`}>
      {s.label}
    </span>
  );
}

function triggerDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
