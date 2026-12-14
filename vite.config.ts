import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { blogPlugins } from './blogs/src/lib/vitePlugin';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  define: {
    'process.env.SANDPACK_CLIENT_VERSION': JSON.stringify('2.19.8'),
  },
  plugins: [
    // Blog posts: .mdx bodies compile to lazy chunks; frontmatter is served
    // validated via virtual:blog-index (blogs/src/lib/vitePlugin.ts).
    ...blogPlugins(),
    react({ include: /\.(jsx|js|mdx|md|tsx|ts)$/ }),
    tailwindcss(),
    {
      name: 'disable-preview-hmr-client',
      transformIndexHtml(html) {
        return html.replace(/<script\b[^>]*\bsrc=["'][^"']*\/@vite\/client(?:\?[^"']*)?["'][^>]*><\/script>/gi, '');
      }
    }
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@blogs": path.resolve(import.meta.dirname, "./blogs"),
    },
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    strictPort: true,
    allowedHosts: true,
    hmr: false
  },
  preview: {
    port: 3000,
    host: '0.0.0.0',
    strictPort: true
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('/react-router/') ||
              id.includes('/react-router-dom/') ||
              id.includes('/scheduler/') ||
              id.includes('/use-sync-external-store/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/firebase/') || id.includes('/@firebase/') || id.includes('/idb/')) {
              return 'vendor-firebase';
            }
            if (
              id.includes('/recharts/') ||
              id.includes('/d3') ||
              id.includes('/internmap/') ||
              id.includes('/decimal.js-light/') ||
              id.includes('/react-is/') ||
              id.includes('/reselect/') ||
              id.includes('/redux/') ||
              id.includes('/@reduxjs/') ||
              id.includes('/react-redux/') ||
              id.includes('/immer/') ||
              id.includes('/eventemitter3/')
            ) {
              return 'vendor-charts';
            }
            if (id.includes('/motion') || id.includes('/framer-motion')) {
              return 'vendor-motion';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            if (
              id.includes('/zustand/') ||
              id.includes('/clsx/') ||
              id.includes('/tailwind-merge/') ||
              id.includes('/es-toolkit/') ||
              id.includes('/cobe/')
            ) {
              return 'vendor-utils';
            }
          }
        },
      },
    },
    // Vite 8 ships the rolldown/oxc minifier by default; it needs no extra
    // config and drops `debugger` statements out of the box.
    minify: 'oxc',
    sourcemap: process.env.NODE_ENV !== 'production',
    cssCodeSplit: true,
    assetsInlineLimit: 4096,
  },
});
