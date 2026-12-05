/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: { DEFAULT: '#010206', soft: '#060912' },
        card: '#080C16',
        cardHover: '#0E1424',
        neon: '#00F0FF',
        electric: '#7C3AED',
        violet: '#8B5CF6',
        magenta: '#FF2BD6',
        ink: '#F2F7FF',
        muted: '#8696B3',
        line: '#10263A',
        success: '#2DD4A7',
        warn: '#F5B94B',
        danger: '#F0556B',
      },
      fontFamily: {
        sans: ['"Space Grotesk Variable"', 'Space Grotesk', 'Manrope', 'system-ui', 'sans-serif'],
        display: ['"Oxanium Variable"', 'Oxanium', 'Space Grotesk', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        neon: '0 0 28px rgba(0,240,255,0.45), 0 0 60px rgba(124,58,237,0.18)',
        neonSoft: '0 0 14px rgba(0,240,255,0.3)',
        glowIn: 'inset 0 0 24px rgba(0,240,255,0.08)',
      },
      keyframes: {
        floatSlow: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-14px)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        flicker: {
          '0%, 100%': { opacity: '1' },
          '92%': { opacity: '1' },
          '94%': { opacity: '0.55' },
          '96%': { opacity: '1' },
        },
        scan: {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(100vh)' },
        },
        fadeUp: {
          '0%': { opacity: '0', transform: 'translateY(12px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        floatSlow: 'floatSlow 7s ease-in-out infinite',
        shimmer: 'shimmer 2.2s linear infinite',
        fadeUp: 'fadeUp 0.45s ease-out both',
        flicker: 'flicker 6s linear infinite',
        scan: 'scan 7s linear infinite',
      },
    },
  },
  plugins: [],
};
