import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Globe, History, Loader2, LogOut, Menu, Settings, UserRound, X } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useI18n } from '../i18n/I18nProvider';
import { Link, useRouter } from '../router/Router';
import { useAuth, appleEnabled } from '../lib/auth';
import { authErrorKey } from '../lib/authErrors';
import { useToast } from './Toast';
import { AccountButton, AppleGlyph, GoogleGlyph } from './AccountButton';

type Section = 'hub' | 'converter' | 'transfer' | 'static';

function sectionOf(path: string): Section {
  if (path === '/') return 'hub';
  if (path.startsWith('/transfer')) return 'transfer';
  if (/^\/(about|help|faq|contact|privacy|terms|signin)/.test(path)) return 'static';
  return 'converter';
}

const SWITCH = [
  { to: '/', key: 'nav.tools' },
  { to: '/converter', key: 'nav.converter' },
  { to: '/transfer', key: 'nav.transfer' },
];

const CONVERTER_LINKS = [
  { to: '/converters', key: 'nav.converters' },
  { to: '/categories', key: 'nav.categories' },
];

const COMMON_LINKS = [
  { to: '/about', key: 'nav.about' },
  { to: '/help', key: 'nav.help' },
];

export function Navbar() {
  const { t, lang, setLang } = useI18n();
  const { path } = useRouter();
  const section = sectionOf(path);
  const NAV = [...SWITCH, ...(section === 'converter' ? CONVERTER_LINKS : []), ...COMMON_LINKS];
  const isActive = (to: string) => (to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`));
  const logoVariant = section === 'converter' ? 'converter' : section === 'transfer' ? 'transfer' : 'tools';
  const { session, loading, signInWithProvider, signOut } = useAuth();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const [signingIn, setSigningIn] = useState<'google' | 'apple' | null>(null);

  const handleSignIn = async (provider: 'google' | 'apple') => {
    setSigningIn(provider);
    try {
      await signInWithProvider(provider);
    } catch (e) {
      push('error', t(authErrorKey(e)));
    } finally {
      setSigningIn(null);
    }
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
    setAccountOpen(false);
  }, [path]);

  useEffect(() => {
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (accountRef.current && !accountRef.current.contains(event.target as Node)) setAccountOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 border-b transition-colors duration-300 ${
        scrolled ? 'border-line/70 bg-bg/85 backdrop-blur-xl' : 'border-transparent bg-transparent'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center gap-2.5">
          <Logo variant={logoVariant} className="h-12 w-12 drop-shadow-[0_0_16px_rgba(0,240,255,0.45)] sm:h-14 sm:w-14" />
          <span className="font-display text-lg font-extrabold tracking-wide text-ink sm:text-xl">
            BaBa<span className="text-neon">Pro</span>
            <span className="ml-1.5 hidden text-ink/90 min-[420px]:inline">{section === 'converter' ? 'Converter' : section === 'transfer' ? 'Transfer' : 'Tools'}</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                isActive(item.to) ? 'bg-neon/10 text-neon' : 'text-muted hover:text-ink'
              }`}
            >
              {t(item.key)}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <div ref={accountRef} className="relative flex items-center gap-2">
          {section !== 'transfer' && session && <AccountButton />}
          {section !== 'transfer' && !session && !loading && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSignIn('google')}
                className="flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 text-xs font-bold text-[#1f2430] transition-colors hover:bg-white/90"
              >
                {signingIn === 'google' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GoogleGlyph />}
                <span className="hidden sm:inline">{t('auth.google')}</span>
              </button>
              {appleEnabled && (
<button
                type="button"
                onClick={() => handleSignIn('apple')}
                className="flex items-center gap-1.5 rounded-xl border border-line bg-black px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-black/85"
              >
                {signingIn === 'apple' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AppleGlyph />}
                {t('auth.apple')}
              </button>
)}
            </div>
          )}
          <button
            type="button"
            onClick={() => setAccountOpen((value) => !value)}
            className="flex items-center gap-1.5 rounded-xl border border-line bg-card/70 p-2 text-muted transition-colors hover:border-neon/60 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-neon"
            aria-label={t('account.menu')}
            aria-expanded={accountOpen}
            aria-haspopup="menu"
          >
            <UserRound className="h-5 w-5" />
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${accountOpen ? 'rotate-180' : ''}`} />
          </button>
          {accountOpen && (
            <div className="absolute right-0 top-full z-50 mt-3 w-64 rounded-2xl border border-line bg-card p-2 shadow-2xl shadow-black/40" role="menu">
              <div className="border-b border-line/70 px-3 pb-3 pt-2">
                <p className="text-sm font-bold text-ink">{t('account.menu')}</p>
                <p className="mt-1 text-xs text-muted">{t('account.menuHint')}</p>
              </div>
              <Link to="/profile" className="mt-2 flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-muted transition-colors hover:bg-neon/10 hover:text-ink" ariaLabel={t('account.profile.title')}>
                <Settings className="h-4 w-4 text-neon" />
                {t('account.profile.title')}
              </Link>
              <Link to="/history" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-muted transition-colors hover:bg-neon/10 hover:text-ink" ariaLabel={t('account.history.title')}>
                <History className="h-4 w-4 text-neon" />
                {t('account.history.title')}
              </Link>
              {session && (
                <button
                  type="button"
                  onClick={() => { void signOut(); }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-danger transition-colors hover:bg-danger/10"
                >
                  <LogOut className="h-4 w-4" />
                  {t('account.signOut')}
                </button>
              )}
              {section !== 'transfer' && !session && !loading && (
                <>
                  <button type="button" onClick={() => handleSignIn('google')} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-muted transition-colors hover:bg-neon/10 hover:text-ink">
                    <GoogleGlyph />
                    {t('auth.google')}
                  </button>
                  {appleEnabled && (
<button type="button" onClick={() => handleSignIn('apple')} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-muted transition-colors hover:bg-neon/10 hover:text-ink">
                    <AppleGlyph />
                    {t('auth.apple')}
                  </button>
)}
                </>
              )}
            </div>
          )}
        </div>


          <div className="relative hidden sm:block">
            <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <select
              aria-label={t('nav.language')}
              value={lang}
              onChange={(e) => setLang(e.target.value as 'tr' | 'en')}
              className="cursor-pointer appearance-none rounded-xl border border-line bg-bg-soft py-2 pl-9 pr-8 text-sm font-semibold text-ink outline-none transition-colors hover:border-neon/60 focus:border-neon"
            >
              <option value="tr">TR</option>
              <option value="en">EN</option>
            </select>
          </div>
          <button
            className="rounded-lg p-2 text-muted hover:text-ink lg:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? t('common.close') : 'Menu'}
            aria-expanded={open}
          >
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-line/60 bg-bg/95 px-4 pb-4 pt-2 backdrop-blur-xl lg:hidden" aria-label="Mobile">
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`block rounded-lg px-3 py-2.5 text-sm font-semibold ${
                isActive(item.to) ? 'bg-neon/10 text-neon' : 'text-muted hover:text-ink'
              }`}
            >
              {t(item.key)}
            </Link>
          ))}
          <div className="mt-2 flex items-center gap-2 border-t border-line/60 pt-3">
            <Globe className="h-4 w-4 text-muted" />
            <select
              aria-label={t('nav.language')}
              value={lang}
              onChange={(e) => setLang(e.target.value as 'tr' | 'en')}
              className="rounded-lg border border-line bg-bg-soft px-3 py-2 text-sm font-semibold text-ink"
            >
              <option value="tr">Türkçe</option>
              <option value="en">English</option>
            </select>
          </div>
        </nav>
      )}
    </header>
  );
}
