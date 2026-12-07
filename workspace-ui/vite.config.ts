import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // Preserve legacy root public/ widget, Vapi SDK, and static assets in dist/
          // so Vercel serves both workspace-ui and existing backend static routes.
          const rootPublic = path.resolve(__dirname, '../public');
          for (const entry of ['widget.js', 'vapi-sdk.js', 'vapi.js', 'vapi_web_sdk_test.html', 'static']) {
            const from = path.join(rootPublic, entry);
            const to = path.join(distDir, entry);
            if (fs.existsSync(from)) {
              fs.cpSync(from, to, {recursive: true, force: true});
            }
          }
        },
      },
      {
        name: 'workspace-mpa-dev-redirects',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const rawUrl = req.url || '/';
            const [pathname, search] = rawUrl.split('?');
            if (pathname === '/workspace' || pathname === '/workspace/') {
              res.statusCode = 302;
              res.setHeader('Location', '/workspace.html' + (search ? `?${search}` : ''));
              res.end();
              return;
            }
            if ((pathname === '/' || pathname === '/index.html') && search && /(?:^|&)data=/.test(search)) {
              res.statusCode = 302;
              res.setHeader('Location', `/workspace.html?${search}`);
              res.end();
              return;
            }
            next();
          });
        },
      },
    ],
    build: {
      assetsDir: 'app-assets',
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          workspace: path.resolve(__dirname, 'workspace.html'),
          privacy: path.resolve(__dirname, 'privacy.html'),
          terms: path.resolve(__dirname, 'terms.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
