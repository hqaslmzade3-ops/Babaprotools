/** Maps a sign-in failure to a translation key. */
export function authErrorKey(e: unknown): string {
  const msg = e instanceof Error ? e.message : '';
  if (msg === 'auth_not_configured') return 'auth.notConfigured';
  if (/not enabled|unsupported provider/i.test(msg)) return 'auth.providerOff';
  return 'auth.error';
}
