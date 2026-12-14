import { defineConfig, type Connect } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

// These four contact sheets are for the art review tools, never the runtime.
const reviewSheets = new Set([
  '/assets/game/units/contact-sheet.jpg',
  '/assets/game/units/enemy-contact-sheet.jpg',
  '/assets/game/units/grade-11/asset-preview.jpg',
  '/assets/game/units/grade-12/asset-preview.jpg',
]);

const guardAssets: Connect.NextHandleFunction = (req, res, next) => {
  let rawUrl: string;
  try {
    rawUrl = path.posix.normalize(decodeURIComponent(req.url?.split('?')[0] || '').replace(/\\/g, '/'));
  } catch {
    res.statusCode = 400;
    res.end('Malformed URL.');
    return;
  }
  if (/(?:^|\/)assets\/(?:references|source)(?:\/|$)/i.test(rawUrl)) {
    res.statusCode = 403;
    res.end('Access to raw reference and source assets is forbidden.');
    return;
  }
  next();
};

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'serve-local-assets',
      // Never copy the project-level source/reference archives. Keep review
      // sheets in the checkout, but omit them from the static deployment.
      writeBundle({ dir }) {
        if (!dir) return;
        const root = path.resolve(__dirname, 'public');
        fs.cpSync(path.join(root, 'assets/game'), path.join(dir, 'assets/game'), {
          recursive: true,
          filter(file) {
            const url = '/' + path.relative(root, file).split(path.sep).join('/');
            return !reviewSheets.has(url) && !fs.lstatSync(file).isSymbolicLink();
          },
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use(guardAssets);
        server.middlewares.use((req, res, next) => {
          if (reviewSheets.has(req.url?.split('?')[0] || '')) {
            res.statusCode = 404;
            res.end();
            return;
          }
          next();
        });
      },
      configureServer(server) {
        server.middlewares.use(guardAssets);

        server.middlewares.use('/assets/game', (req, res, next) => {
          const cleanUrl = decodeURIComponent(req.url?.split('?')[0] || '');
          const gameRoot = path.resolve(__dirname, 'assets', 'game');
          const assetPath = path.join(gameRoot, cleanUrl);
          if (!assetPath.startsWith(gameRoot + path.sep) && assetPath !== gameRoot) {
            res.statusCode = 403;
            res.end('Only game assets are served.');
            return;
          }
          if (fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
            const ext = path.extname(assetPath).toLowerCase();
            const mimeTypes: Record<string, string> = {
              '.png': 'image/png',
              '.jpg': 'image/jpeg',
              '.jpeg': 'image/jpeg',
              '.webp': 'image/webp',
              '.svg': 'image/svg+xml',
              '.json': 'application/json',
              '.mp3': 'audio/mpeg',
              '.wav': 'audio/wav',
              '.glb': 'model/gltf-binary',
              '.gltf': 'model/gltf+json',
              '.hdr': 'image/vnd.radiance',
              '.ktx2': 'image/ktx2',
            };
            res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
            return fs.createReadStream(assetPath).pipe(res);
          }
          next();
        });
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    copyPublicDir: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          'three-addons': [
            'three/examples/jsm/postprocessing/EffectComposer.js',
            'three/examples/jsm/postprocessing/RenderPass.js',
            'three/examples/jsm/postprocessing/UnrealBloomPass.js',
            'three/examples/jsm/postprocessing/OutputPass.js',
            'three/examples/jsm/renderers/CSS2DRenderer.js',
          ],
          'curriculum-data': ['./content/global-success/index.ts'],
        },
      },
    },
  },
  server: {
    port: 3000,
    host: true,
  },
});
