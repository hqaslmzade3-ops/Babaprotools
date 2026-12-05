import { useState, type FormEvent } from 'react';
import { Loader2, Mail } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import { useAuth } from '../lib/auth';

export function EmailAuthForm({ onCancel, notice }: { onCancel: () => void; notice?: string }) {
  const { t } = useI18n();
  const { signInWithEmail, signUpWithEmail } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const switchMode = (next: 'signin' | 'signup') => {
    setMode(next);
    setError('');
    setPassword('');
    setConfirm('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError(t('auth.emailError'));
      return;
    }
    if (password.length < 8) {
      setError(t('auth.passwordLengthError'));
      return;
    }
    if (mode === 'signup') {
      if (!name.trim()) {
        setError(t('auth.nameError'));
        return;
      }
      if (password !== confirm) {
        setError(t('auth.passwordMatchError'));
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email.trim(), password);
      } else {
        await signUpWithEmail(email.trim(), password, name.trim());
      }
    } catch {
      setError(mode === 'signin' ? t('auth.signInError') : t('auth.signUpError'));
      setBusy(false);
    }
  };

  const isSignup = mode === 'signup';

  return (
    <form onSubmit={submit} className="mt-4 border-t border-line pt-6">
      <p className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-muted">
        <Mail className="h-3.5 w-3.5" />
        {isSignup ? t('auth.emailSignUpTitle') : t('auth.emailSignInTitle')}
      </p>

      {notice && !isSignup && (
        <p className="mt-4 rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-center text-sm font-semibold text-success">
          {notice}
        </p>
      )}

      {isSignup && (
        <label className="mt-5 block text-sm font-semibold text-ink">
          {t('auth.name')}
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="input-dark mt-2"
            placeholder={t('auth.namePlaceholder')}
            autoComplete="name"
          />
        </label>
      )}

      <label className="mt-4 block text-sm font-semibold text-ink">
        {t('auth.email')}
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="input-dark mt-2"
          placeholder="name@example.com"
          autoComplete="email"
        />
      </label>

      <label className="mt-4 block text-sm font-semibold text-ink">
        {t('auth.password')}
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="input-dark mt-2"
          placeholder="••••••••"
          autoComplete={isSignup ? 'new-password' : 'current-password'}
        />
      </label>

      {isSignup && (
        <label className="mt-4 block text-sm font-semibold text-ink">
          {t('auth.confirmPassword')}
          <input
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            className="input-dark mt-2"
            placeholder="••••••••"
            autoComplete="new-password"
          />
        </label>
      )}

      {error && <p className="mt-4 text-center text-sm font-semibold text-danger">{error}</p>}

      <button
        type="submit"
        disabled={busy}
        className="btn-primary mt-6 w-full justify-center disabled:opacity-50"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {isSignup ? t('auth.emailSignUp') : t('auth.emailSignIn')}
      </button>

      <div className="mt-4 flex flex-col items-center gap-2 text-center text-xs font-semibold">
        <button
          type="button"
          onClick={() => switchMode(isSignup ? 'signin' : 'signup')}
          className="text-neon transition-colors hover:text-neon/80"
        >
          {isSignup ? t('auth.haveAccount') : t('auth.needAccount')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="text-muted transition-colors hover:text-ink"
        >
          {t('auth.backToOptions')}
        </button>
      </div>
    </form>
  );
}
