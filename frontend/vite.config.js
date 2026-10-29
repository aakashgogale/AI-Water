import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, './src') },
      { find: /^next\/navigation$/, replacement: path.resolve(__dirname, './src/shared/shims/next-shims.tsx') },
      { find: /^next\/link$/, replacement: path.resolve(__dirname, './src/shared/shims/next-shims.tsx') },
      { find: /^next\/image$/, replacement: path.resolve(__dirname, './src/shared/shims/next-shims.tsx') },
    ],
  },
  server: {
    port: 3000,
    open: true,
    proxy: {
      '/v1': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
});
