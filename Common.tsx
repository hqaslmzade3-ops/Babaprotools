import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useEffect } from 'react';

export function PageShell({ children }: { children: ReactNode }) {
  return <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6">{children}</main>;
}

export function PageHeader({ title, subtitle, icon: Icon }: { title: string; subtitle?: string; icon?: LucideIcon }) {
  return (
    <div className="animate-fadeUp mb-10 text-center">
      {Icon && (
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-neon/30 bg-neon/10 shadow-neonSoft">
          <Icon className="h-7 w-7 text-neon" />
        </span>
      )}
      <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">{title}</h1>
      {subtitle && <p className="mx-auto mt-3 max-w-2xl text-base leading-relaxed text-muted">{subtitle}</p>}
    </div>
  );
}

export function BackgroundFx() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#010206]">
      <div className="absolute -top-48 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-neon/10 blur-[150px]" />
      <div className="absolute -left-40 top-1/3 h-[420px] w-[420px] rounded-full bg-violet/10 blur-[140px]" />
      <div className="absolute bottom-0 right-0 h-[420px] w-[520px] rounded-full bg-magenta/[0.07] blur-[150px]" />
      <div
        className="absolute inset-0 opacity-[0.22]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(0,240,255,0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(0,240,255,0.16) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          maskImage: 'radial-gradient(ellipse 75% 60% at 50% 0%, black 25%, transparent 78%)',
          WebkitMaskImage: 'radial-gradient(ellipse 75% 60% at 50% 0%, black 25%, transparent 78%)',
        }}
      />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{ backgroundImage: 'repeating-linear-gradient(0deg, #fff 0, #fff 1px, transparent 1px, transparent 4px)' }}
      />
      <div className="absolute inset-x-0 top-0 h-40 animate-scan bg-gradient-to-b from-transparent via-neon/[0.05] to-transparent" />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.75) 100%)' }} />
    </div>
  );
}

export function usePageTitle(lang: 'tr' | 'en', title: string) {
  useEffect(() => {
    document.title = title ? `${title} — BaBaPro Tools` : 'BaBaPro Tools';
  }, [lang, title]);
}

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <span
      className={`inline-block animate-spin rounded-full border-2 border-neon/30 border-t-neon ${className}`}
      role="status"
      aria-label="loading"
    />
  );
}
