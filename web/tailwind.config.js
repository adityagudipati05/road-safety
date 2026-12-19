/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        panel: 'var(--panel)',
        panelRaised: 'var(--panel-raised)',
        panelInset: 'var(--panel-inset)',
        borderTone: 'var(--border)',
        borderStrong: 'var(--border-strong)',
        gridline: 'var(--gridline)',
        textPrimary: 'var(--text)',
        textSecondary: 'var(--text-secondary)',
        textMuted: 'var(--text-muted)',
        gold: {
          DEFAULT: 'var(--gold)',
          soft: 'var(--gold-soft)',
          line: 'var(--gold-line)',
          ink: 'var(--gold-ink)',
        },
        amberAccent: {
          DEFAULT: 'var(--amber)',
          soft: 'var(--amber-soft)',
          line: 'var(--amber-line)',
          ink: 'var(--amber-ink)',
        },
        orangeAccent: {
          DEFAULT: 'var(--orange)',
          soft: 'var(--orange-soft)',
          line: 'var(--orange-line)',
          ink: 'var(--orange-ink)',
        },
        redDanger: {
          DEFAULT: 'var(--red)',
          soft: 'var(--red-soft)',
          line: 'var(--red-line)',
          ink: 'var(--red-ink)',
        },
        tealSafe: {
          DEFAULT: 'var(--teal)',
          soft: 'var(--teal-soft)',
          line: 'var(--teal-line)',
          ink: 'var(--teal-ink)',
        },
        blueGeom: {
          DEFAULT: 'var(--blue)',
          soft: 'var(--blue-soft)',
          line: 'var(--blue-line)',
          ink: 'var(--blue-ink)',
        },
        indigoMl: {
          DEFAULT: 'var(--indigo)',
          soft: 'var(--indigo-soft)',
          line: 'var(--indigo-line)',
          ink: 'var(--indigo-ink)',
        },
        violetSim: {
          DEFAULT: 'var(--violet)',
          soft: 'var(--violet-soft)',
          line: 'var(--violet-line)',
          ink: 'var(--violet-ink)',
        },
        slateCalc: {
          DEFAULT: 'var(--slate)',
          soft: 'var(--slate-soft)',
          line: 'var(--slate-line)',
          ink: 'var(--slate-ink)',
        },
        magentaSurface: {
          DEFAULT: 'var(--magenta)',
          soft: 'var(--magenta-soft)',
          line: 'var(--magenta-line)',
          ink: 'var(--magenta-ink)',
        },
      },
      fontSize: {
        title: ['var(--type-title)', { lineHeight: '1.35' }],
        body: ['var(--type-body)', { lineHeight: '1.5' }],
        caption: ['var(--type-caption)', { lineHeight: '1.35' }],
      },
      fontFamily: {
        outfit: ['Outfit', 'system-ui', 'sans-serif'],
        kalam: ['Kalam', 'cursive', 'system-ui'],
      },
    },
  },
  plugins: [],
};
