import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from 'react';

interface RouterContext {
  path: string;
  navigate: (to: string) => void;
}

const Ctx = createContext<RouterContext | null>(null);

function currentPath(): string {
  const h = window.location.hash.replace(/^#/, '');
  return h || '/';
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(currentPath);

  useEffect(() => {
    const onHash = () => {
      setPath(currentPath());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (to: string) => {
    if (currentPath() === to) return;
    window.location.hash = to;
  };

  return <Ctx.Provider value={{ path, navigate }}>{children}</Ctx.Provider>;
}

export function useRouter(): RouterContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useRouter must be used inside RouterProvider');
  return ctx;
}

export function Link({ to, className, children, ariaLabel, style }: { to: string; className?: string; children: ReactNode; ariaLabel?: string; style?: CSSProperties }) {
  const { navigate } = useRouter();
  return (
    <a
      href={`#${to}`}
      aria-label={ariaLabel}
      className={className}
      style={style}
      onClick={(e) => {
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
