import { supabase } from './auth';

export interface ConversionRecord {
  id: string;
  fileName: string;
  outputName: string;
  from: string;
  to: string;
  completedAt: string;
  /** Present when the converted file is stored and can be downloaded again. */
  fileId?: string;
}

export type HistoryItem = ConversionRecord;

/** Converted files above this size are not stored (history keeps the entry only). */
export const MAX_STORED_BYTES = 8 * 1024 * 1024;

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

/** PostgREST expects bytea as a "\x…" hex string (JSON-encoding a Uint8Array would store garbage). */
export function bytesToPgHex(bytes: Uint8Array): string {
  let out = '\\x';
  for (let i = 0; i < bytes.length; i++) out += HEX[bytes[i]];
  return out;
}

/** PostgREST returns bytea as "\x…" hex. */
export function pgHexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith('\\x') ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function addConversionRecord(
  record: Omit<ConversionRecord, 'id' | 'completedAt' | 'fileId'>,
  outputBlob?: Blob,
): Promise<'saved' | 'too_big' | 'skipped' | 'failed'> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return 'skipped';

    const { data: inserted, error } = await supabase
      .from('conversion_history')
      .insert({
        file_name: record.fileName,
        output_name: record.outputName,
        from_format: record.from,
        to_format: record.to,
      })
      .select('id')
      .single();
    if (error || !inserted) return 'failed';

    if (!outputBlob) return 'saved';
    if (outputBlob.size > MAX_STORED_BYTES) return 'too_big';
    const bytes = new Uint8Array(await outputBlob.arrayBuffer());
    const { error: fileError } = await supabase.from('conversion_files').insert({
      history_id: inserted.id,
      file_name: record.outputName,
      mime_type: outputBlob.type || 'application/octet-stream',
      data: bytesToPgHex(bytes),
    });
    return fileError ? 'failed' : 'saved';
  } catch {
    return 'failed';
  }
}

/** Lists history entries (metadata only — file bytes are fetched on demand). */
export async function readConversionHistory(): Promise<HistoryItem[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return [];

  const { data: rows, error } = await supabase
    .from('conversion_history')
    .select('id, file_name, output_name, from_format, to_format, completed_at, conversion_files(id)')
    .order('completed_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);

  return (rows ?? []).map((row): HistoryItem => {
    const file = Array.isArray(row.conversion_files) ? row.conversion_files[0] : row.conversion_files;
    return {
      id: row.id,
      fileName: row.file_name,
      outputName: row.output_name,
      from: row.from_format,
      to: row.to_format,
      completedAt: row.completed_at,
      fileId: file?.id,
    };
  });
}

export async function clearConversionHistory(): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  const { error } = await supabase.from('conversion_history').delete().eq('user_id', session.user.id);
  if (error) throw new Error(error.message);
}

/** Fetches the stored bytes of one history entry and saves them. Returns false if nothing could be downloaded. */
export async function downloadHistoryItem(item: HistoryItem): Promise<boolean> {
  if (!item.fileId) return false;
  const { data, error } = await supabase.from('conversion_files').select('data, mime_type').eq('id', item.fileId).single();
  if (error || !data?.data) return false;
  const blob = new Blob([pgHexToBytes(data.data as unknown as string) as BlobPart], { type: data.mime_type || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = item.outputName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  return true;
}
