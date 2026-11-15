import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCAL_ADDRESS = /\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/;

/**
 * A production build must talk to the deployed backend. Hosting settings (e.g. Vercel environment variables)
 * override .env.production, and a copied VITE_API_BASE_URL=http://localhost:8000 once shipped a live site that
 * only worked on the developer's own computer and printed QR codes pointing at localhost.
 * Set ALLOW_LOCALHOST_API=true for a deliberate local production build.
 */
function assertDeployedBackend(mode) {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (process.env.ALLOW_LOCALHOST_API === 'true') return;
  const wrong = ['VITE_API_BASE_URL', 'VITE_WS_URL'].filter((k) => LOCAL_ADDRESS.test(env[k] || ''));
  if (wrong.length) {
    throw new Error(
      [
        `${wrong.map((k) => `${k}=${env[k]}`).join(', ')} points at this computer, so the live site would only work here.`,
        'Set them to the deployed backend in your hosting settings (Vercel: Project Settings > Environment Variables), e.g.',
        '  VITE_API_BASE_URL=https://ai-water-uvw6.onrender.com',
        '  VITE_WS_URL=wss://ai-water-uvw6.onrender.com',
        'or delete them there so frontend/.env.production is used. Then redeploy.',
      ].join('\n')
    );
  }
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  if (command === 'build' && mode === 'production') assertDeployedBackend(mode);
  return {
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
      '/api/v1': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/v1/, '/v1'),
      },
      '/uploads': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:8000',
        ws: true,
      },
    },
  },
};
});
