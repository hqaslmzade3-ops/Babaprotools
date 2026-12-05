import { useCallback, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { getFormat } from '../data/formats';

export const MAX_FILE_SIZE = 500 * 1024 * 1024;

export interface PickedFile {
  id: number;
  file: File;
}

let nextId = 1;

export function useFilePicker(onNotify?: (kind: 'error', msg: string) => void) {
  const { t } = useI18n();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const addFiles = useCallback(
    (incoming: FileList | File[]) => {
      const accepted: PickedFile[] = [];
      let errors = 0;
      for (const f of Array.from(incoming)) {
        const ext = f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase() : '';
        if (!getFormat(ext)) { errors++; continue; }
        if (f.size > MAX_FILE_SIZE) { errors++; onNotify?.('error', `${f.name}: ${t('upload.tooLarge')}`); continue; }
        accepted.push({ id: nextId++, file: f });
      }
      if (errors > 0 && !onNotify) console.warn(`${errors} file(s) rejected`);
      if (accepted.length) setFiles((prev) => [...prev, ...accepted]);
      return accepted.length;
    },
    [t, onNotify],
  );

  const removeFile = useCallback((id: number) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const clearFiles = useCallback(() => setFiles([]), []);

  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
    },
    [addFiles],
  );

  const onDragOver = useCallback((e: DragEvent) => {
    e.preventDefault();
    setDragging(true);
  }, []);

  const onDragLeave = useCallback(() => setDragging(false), []);

  const openBrowse = useCallback(() => inputRef.current?.click(), []);

  const input = (
    <input
      ref={inputRef}
      type="file"
      multiple
      className="hidden"
      onChange={(e) => {
        if (e.target.files?.length) addFiles(e.target.files);
        e.target.value = '';
      }}
    />
  );

  return { files, addFiles, removeFile, clearFiles, dragging, onDrop, onDragOver, onDragLeave, openBrowse, input, inputRef };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
