import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig(({ mode }) => ({
  define: {
    'process.env.SANDPACK_CLIENT_VERSION': JSON.stringify('2.19.8'),
    __CATALYST_APP_ORIGIN__: JSON.stringify(loadEnv(mode, process.cwd(), 'VITE_').VITE_APP_ORIGIN || process.env.APP_ORIGIN || ''),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'disable-preview-hmr-client',
      transformIndexHtml(html) {
        return html.replace(/<script\b[^>]*\bsrc=["'][^"']*\/@vite\/client(?:\?[^"']*)?["'][^>]*><\/script>/gi, '');
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    strictPort: true,
    allowedHosts: true,
    hmr: false,
  },
  preview: {
    port: 3000,
    host: '0.0.0.0',
    strictPort: true,
  },
  build: {
    manifest: true,
    outDir: 'dist/client',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/react-router/') ||
            id.includes('/react-router-dom/') ||
            id.includes('/scheduler/') ||
            id.includes('/use-sync-external-store/')
          ) return 'vendor-react';
          if (id.includes('/lucide-react/')) return 'vendor-icons';
        },
      },
    },
    minify: 'oxc',
    sourcemap: process.env.NODE_ENV !== 'production',
    cssCodeSplit: true,
    assetsInlineLimit: 4096,
  },
}));
