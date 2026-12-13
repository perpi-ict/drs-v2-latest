import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
export default defineConfig(({ mode, command }) => {
  const plugins = [react(), tailwind()];
  if (command !== 'serve') return { plugins };
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const { DEV_LAN_ORIGIN, PORT } = loadEnv(mode, root, ['DEV_LAN_ORIGIN', 'PORT']);
  return {
    plugins,
    server: {
      host: DEV_LAN_ORIGIN ? '0.0.0.0' : '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': 'http://127.0.0.1:' + (PORT || '3001') },
    },
  };
});
