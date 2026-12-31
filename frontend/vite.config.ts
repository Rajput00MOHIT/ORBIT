import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const port = Number(process.env.PORT || 5173);

export default defineConfig(({ mode, command }) => {
  if (mode === 'mock' && command !== 'serve') throw Error('Mock mode is dev-only');
  return {
    define: mode === 'mock' ? { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('') } : {},
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-icons': ['lucide-react'],
            'vendor-xlsx': ['xlsx'],
          },
        },
      },
    },
    server: {
      host: true,
      port,
      strictPort: true,
      allowedHosts: true,
      proxy: {
        '/api': {
          target:
            mode === 'mock'
              ? 'http://127.0.0.1:4100'
              : process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:4000',
          changeOrigin: true,
        },
      },
    },
  };
});
