import { useMemo } from 'react';
import { ArrowRight, Lock, Search, Layers, ShieldCheck } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import { Link } from '../router/Router';
import { FORMATS, CATEGORIES, formatIcon, formatColor, type FormatCategory } from '../data/formats';
import { isSupported } from '../data/conversions';
import { POPULAR_PAIRS } from '../data/popular';
import { Icon } from './Icon';

export interface Pair {
  from: string;
  to: string;
  supported: boolean;
}

export function ConverterCard({ from, to, supported }: Pair) {
  const { t } = useI18n();
  const slug = `${from}-to-${to}`;
  return (
    <Link
      to={`/convert/${slug}`}
      className="group glass-card relative flex items-center justify-between gap-3 overflow-hidden rounded-2xl p-4 transition-all duration-300 hover:-translate-y-1 hover:border-neon/60 hover:shadow-neonSoft"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 min-w-[3.6rem] items-center justify-center rounded-lg border border-line bg-bg-soft px-2 text-xs font-bold tracking-wide text-ink">
          {from.toUpperCase()}
        </span>
        <ArrowRight className="h-4 w-4 shrink-0 text-neon transition-transform duration-300 group-hover:translate-x-1" />
        <span className="flex h-10 min-w-[3.6rem] items-center justify-center rounded-lg border border-neon/40 bg-neon/10 px-2 text-xs font-bold tracking-wide text-neon">
          {to.toUpperCase()}
        </span>
      </div>
      {supported ? (
        <span className="shrink-0 rounded-full border border-success/40 bg-success/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-success">
          {t('all.supported')}
        </span>
      ) : (
        <span className="flex shrink-0 items-center gap-1 rounded-full border border-warn/40 bg-warn/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warn">
          <Lock className="h-3 w-3" />
          {t('all.unsupported')}
        </span>
      )}
    </Link>
  );
}

export function CategoryCard({ id }: { id: FormatCategory }) {
  const { t } = useI18n();
  const count = FORMATS.filter((f) => f.category === id).length;
  const meta = CATEGORIES.find((c) => c.id === id)!;
  return (
    <Link
      to={`/categories#${id}`}
        className={`group glass-card relative overflow-hidden rounded-2xl p-5 transition-all duration-300 hover:-translate-y-1 hover:shadow-neonSoft`}
      style={{ borderColor: `${meta.color}33` }}
    >
      <div
        className="absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-10 blur-2xl transition-opacity group-hover:opacity-25"
        style={{ backgroundColor: meta.color }}
      />
      <span
        className="flex h-11 w-11 items-center justify-center rounded-xl border"
        style={{ borderColor: `${meta.color}55`, backgroundColor: `${meta.color}14` }}
      >
        <Icon name={meta.icon} className="h-5 w-5" style={{ color: meta.color }} />
      </span>
      <h3 className="mt-3 text-base font-bold text-ink">{t(`cat.${id}`)}</h3>
      <p className="mt-1 text-xs text-muted">{t('cats.count', { n: count })}</p>
    </Link>
  );
}

export function FormatIcon({ category, className }: { category: FormatCategory; className?: string }) {
  return <Icon name={formatIcon(category)} className={className} style={{ color: formatColor(category) }} />;
}

export function SearchIcon() {
  return <Search className="h-4 w-4" />;
}

export function TrustRow() {
  const { t } = useI18n();
  const items = [
    { icon: ShieldCheck, title: t('home.feat.private.title'), desc: t('home.feat.private.desc') },
    { icon: Layers, title: t('home.feat.batch.title'), desc: t('home.feat.batch.desc') },
    { icon: Lock, title: t('home.feat.honest.title'), desc: t('home.feat.honest.desc') },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {items.map((it) => (
        <div key={it.title} className="glass-card rounded-2xl p-5 transition-colors hover:border-neon/40">
          <it.icon className="h-6 w-6 text-neon" />
          <h3 className="mt-3 text-sm font-bold text-ink">{it.title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">{it.desc}</p>
        </div>
      ))}
    </div>
  );
}

export function usePairSearch(query: string, pairs: Pair[]) {
  const { t } = useI18n();
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return pairs;
    const dir = q.match(/^(\w+)\s*(?:to|>|->|→)\s*(\w+)$/);
    if (dir) {
      const [, f, tt] = dir;
      return pairs.filter((p) => p.from === f && p.to === tt);
    }
    return pairs.filter((p) => {
      const fromName = FORMATS.find((x) => x.ext === p.from)?.name.toLowerCase() ?? '';
      const toName = FORMATS.find((x) => x.ext === p.to)?.name.toLowerCase() ?? '';
      const cat = FORMATS.find((x) => x.ext === p.from)?.category ?? '';
      return (
        p.from.includes(q) ||
        p.to.includes(q) ||
        fromName.includes(q) ||
        toName.includes(q) ||
        t(`cat.${cat}`).toLowerCase().includes(q)
      );
    });
  }, [query, pairs, t]);
}

export function PopularGrid() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {POPULAR_PAIRS.map((p) => (
        <ConverterCard key={`${p.from}-${p.to}`} from={p.from} to={p.to} supported={p.supported} />
      ))}
    </div>
  );
}

export function isPair(from: string, to: string): boolean {
  return isSupported(from, to);
}
