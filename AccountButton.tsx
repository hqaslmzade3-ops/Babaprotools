import { Loader2, LogOut, History } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import { useAuth } from '../lib/auth';
import { Link } from '../router/Router';

export function AccountButton() {
  const { t } = useI18n();
  const { session, loading, signOut } = useAuth();

  if (loading) {
    return (
      <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-card/70" aria-label="loading">
        <Loader2 className="h-5 w-5 animate-spin text-neon" />
      </span>
    );
  }

  if (!session) return null;

  const email = session.user.email ?? '';
  const initial = email.charAt(0).toUpperCase() || 'U';

  return (
    <div className="flex items-center gap-1">
      <Link to="/profile" className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-card/70 text-sm font-extrabold text-neon transition-colors hover:border-neon/60" ariaLabel={t('account.profile.title')}>
        {initial}
      </Link>
      <Link to="/history" className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-card/70 text-muted transition-colors hover:border-neon/60 hover:text-ink" ariaLabel={t('account.history.title')}>
        <History className="h-4 w-4" />
      </Link>
      <button
        type="button"
        onClick={() => { void signOut(); }}
        className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-card/70 text-muted transition-colors hover:border-danger/60 hover:text-danger"
        aria-label={t('account.signOut')}
      >
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );
}

export function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden>
      <path fill="#EA4335" d="M12 5.04c1.62 0 3.06.56 4.2 1.64l3.12-3.12C17.46 1.8 14.96.75 12 .75 7.62.75 3.84 3.28 2.04 6.96l3.66 2.84C6.56 7.13 9.02 5.04 12 5.04z" />
      <path fill="#4285F4" d="M23.25 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.32c-.27 1.48-1.12 2.73-2.39 3.58l3.57 2.77c2.09-1.93 3.75-4.77 3.75-8.59z" />
      <path fill="#FBBC05" d="M5.71 14.2a7.2 7.2 0 0 1 0-4.4L2.04 6.96a11.26 11.26 0 0 0 0 10.08l3.67-2.84z" />
      <path fill="#34A853" d="M12 23.25c3.04 0 5.6-1 7.46-2.72l-3.57-2.77c-.99.66-2.26 1.06-3.89 1.06-2.98 0-5.44-2.09-6.3-4.76l-3.66 2.84c1.8 3.68 5.58 6.35 9.96 6.35z" />
    </svg>
  );
}

export function AppleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-white" aria-hidden>
      <path d="M16.37 12.77c.03 3.26 2.86 4.34 2.89 4.36-.02.08-.45 1.55-1.49 3.06-.9 1.31-1.83 2.61-3.3 2.64-1.44.03-1.9-.86-3.55-.86-1.65 0-2.16.83-3.52.89-1.41.05-2.48-1.42-3.39-2.72-1.84-2.66-3.25-7.52-1.36-10.8.94-1.63 2.61-2.66 4.43-2.69 1.39-.03 2.7.93 3.55.93.85 0 2.44-1.15 4.11-.98.7.03 2.67.28 3.93 2.13-.1.06-2.34 1.37-2.3 4.04M13.66 3.5c.75-.91 1.25-2.17 1.12-3.42-1.08.04-2.38.72-3.16 1.62-.69.8-1.3 2.09-1.14 3.32 1.2.09 2.43-.61 3.18-1.52" />
    </svg>
  );
}
