import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Extra dev-server hostnames come from the environment so no host is baked into the repo.
const allowedHosts = (process.env.VITE_ALLOWED_HOSTS || '')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);

// base './' so the production build also loads from file:// inside Electron.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: allowedHosts.length ? allowedHosts : undefined,
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
  },
});
