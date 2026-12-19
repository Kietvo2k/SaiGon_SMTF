import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src')
    }
  },
  server: { port: Number(process.env.VITE_PORT || 5173) },
  preview: { port: Number(process.env.VITE_PREVIEW_PORT || 4173) },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        citizen: resolve(__dirname, 'index-citizen.html'),
        officer: resolve(__dirname, 'index-officer.html')
      }
    }
  }
});
