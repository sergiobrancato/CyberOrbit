import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        orbit: {
          bg: '#06090f',
          panel: '#0d131f',
          line: '#263247',
          cyan: '#39d7f2',
          emerald: '#41e6ad',
          amber: '#f5bb4f',
          rose: '#fb6f86',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'Arial', 'sans-serif'],
        mono: ['JetBrains Mono', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      boxShadow: {
        panel: '0 18px 50px rgba(0, 0, 0, 0.22)',
      },
    },
  },
  plugins: [],
};

export default config;
