/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        highway: {
          bg: '#0A0A0A',
          panel: '#151515',
          panelAlt: '#1D1D1F',
          gold: '#E8B923',
          text: '#E6E8EB',
          muted: '#9CA3AF',
          danger: '#E5484D',
        },
      },
      fontFamily: {
        outfit: ['Outfit', 'system-ui', 'sans-serif'],
        kalam: ['Kalam', 'cursive', 'system-ui'],
      },
    },
  },
  plugins: [],
};
