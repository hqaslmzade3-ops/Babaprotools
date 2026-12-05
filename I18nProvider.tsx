import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { translate, type Lang } from './translations';

interface I18nContext {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Friendly message for a conversion error code (never shows a raw translation key). */
  err: (code?: string) => string;
}

const Ctx = createContext<I18nContext | null>(null);

const STORAGE_KEY = 'bpc_lang';

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'en' || saved === 'tr' ? saved : 'tr';
    } catch {
      return 'tr';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* private mode: ignore */
    }
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars),
    [lang],
  );

  const err = useCallback(
    (code?: string) => {
      const key = `errors.${code ?? 'generic'}`;
      const v = translate(lang, key);
      return v === key ? translate(lang, 'errors.generic') : v;
    },
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t, err }), [lang, setLang, t, err]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
