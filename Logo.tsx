export type LogoVariant = 'tools' | 'converter' | 'transfer';

const SRC: Record<LogoVariant, string> = {
  tools: '/logo-tools-sm.webp',
  converter: '/logo-converter.webp',
  transfer: '/logo-transfer.webp',
};

const ALT: Record<LogoVariant, string> = {
  tools: 'BaBaPro Tools',
  converter: 'BaBaPro File Converter',
  transfer: 'BaBaPro File Transfer',
};

interface LogoProps {
  className?: string;
  variant?: LogoVariant;
  /** Use the large artwork (hub / hero) instead of the small one. */
  large?: boolean;
}

export function Logo({ className = 'h-14 w-14', variant = 'tools', large = false }: LogoProps) {
  const src = variant === 'tools' && large ? '/logo-tools.webp' : SRC[variant];
  return (
    <img
      src={src}
      alt={ALT[variant]}
      draggable={false}
      className={`rounded-full object-cover ring-1 ring-neon/40 ${className}`}
    />
  );
}
