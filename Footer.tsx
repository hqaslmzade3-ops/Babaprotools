import { Globe } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useI18n } from '../i18n/I18nProvider';
import { Link } from '../router/Router';
import { CATEGORIES } from '../data/formats';
import { POPULAR_PAIRS } from '../data/popular';

export function Footer() {
  const { t, lang, setLang } = useI18n();
  const year = new Date().getFullYear();

  const helpLinks = [
    { to: '/help', key: 'nav.help' },
    { to: '/contact', key: 'page.contact.title' },
    { to: '/faq', key: 'home.faq.title' },
  ];
  const legalLinks = [
    { to: '/privacy', key: 'page.privacy.title' },
    { to: '/terms', key: 'page.terms.title' },
    { to: '/about', key: 'nav.about' },
  ];

  return (
    <footer className="border-t border-line/60 bg-bg-soft/60">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Link to="/" className="flex items-center gap-2.5">
            <Logo className="h-16 w-16" />
            <span className="font-display text-xl font-extrabold tracking-wide text-ink">
              BaBa<span className="text-neon">Pro</span> Tools
            </span>
          </Link>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">{t('footer.desc')}</p>
          <p className="mt-3 text-xs font-bold uppercase tracking-[0.2em] text-neon/80">{t('footer.tagline')}</p>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-ink">{t('footer.cats')}</h3>
          <ul className="mt-4 space-y-2">
            {CATEGORIES.slice(0, 6).map((c) => (
              <li key={c.id}>
                <Link to={`/categories#${c.id}`} className="text-sm text-muted transition-colors hover:text-neon">
                  {t(`cat.${c.id}`)}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-ink">{t('footer.popular')}</h3>
          <ul className="mt-4 space-y-2">
            {POPULAR_PAIRS.slice(0, 6).map((p) => (
              <li key={`${p.from}-${p.to}`}>
                <Link to={`/convert/${p.from}-to-${p.to}`} className="text-sm text-muted transition-colors hover:text-neon">
                  {p.from.toUpperCase()} → {p.to.toUpperCase()}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-ink">{t('footer.help')}</h3>
          <ul className="mt-4 space-y-2">
            {helpLinks.concat(legalLinks).map((l) => (
              <li key={l.to + l.key}>
                <Link to={l.to} className="text-sm text-muted transition-colors hover:text-neon">
                  {t(l.key)}
                </Link>
              </li>
            ))}
          </ul>
          <div className="relative mt-5 max-w-[160px]">
            <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <select
              aria-label={t('nav.language')}
              value={lang}
              onChange={(e) => setLang(e.target.value as 'tr' | 'en')}
              className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-bg py-2 pl-9 pr-4 text-sm font-semibold text-ink outline-none hover:border-neon/60"
            >
              <option value="tr">Türkçe</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>
      </div>
      <div className="border-t border-line/60 py-5 text-center text-xs text-muted">
        {t('footer.rights', { year })}
      </div>
    </footer>
  );
}
