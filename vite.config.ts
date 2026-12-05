import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Optional: VITE_SITE_URL=https://your-domain.com makes social-share images absolute.
  const siteUrl = (loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL ?? '').replace(/\/$/, '');
  return {
    plugins: [
      react(),
      {
        // DWG/DXF support: LibreDWG's WebAssembly file is served from /wasm/ (fetched only when a CAD file is converted).
        name: 'libredwg-wasm',
        configureServer(server) {
          server.middlewares.use('/wasm/libredwg-web.wasm', (_req, res) => {
            const file = resolve('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm');
            if (!existsSync(file)) {
              res.statusCode = 404;
              res.end();
              return;
            }
            res.setHeader('Content-Type', 'application/wasm');
            res.end(readFileSync(file));
          });
        },
        generateBundle(_o, bundle) {
          // the package also emits its own copy of the 8 MB wasm; we serve one copy from /wasm/ instead
          for (const k of Object.keys(bundle)) if (/libredwg-web.*\.wasm$/.test(k) && !k.startsWith('wasm/')) delete bundle[k];
          const file = resolve('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm');
          if (existsSync(file)) this.emitFile({ type: 'asset', fileName: 'wasm/libredwg-web.wasm', source: readFileSync(file) });
        },
      },
      {
        name: 'site-url-in-html',
        transformIndexHtml: (html: string) => html.split('__SITE_URL__').join(siteUrl),
      },
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      // `npm run server` (port 8787) handles File Transfer during development
      proxy: { '/api': { target: 'http://localhost:8787', ws: true, changeOrigin: true } },
    },
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
  };
});
