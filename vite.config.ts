/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `base: './'` keeps every asset path relative so the build runs as-is on GitHub Pages.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5190, fs: { allow: ['..', '/Volumes/2TB X5/Medias/360'] } },
  build: { chunkSizeWarningLimit: 1200 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
