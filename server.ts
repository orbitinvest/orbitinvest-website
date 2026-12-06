import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createApiRouter } from './server/routes';
import { startAutomaticSyncScheduler, stopAutomaticSyncScheduler } from './server/marketData';
import { validateProductionSecurityEnvironment } from './server/security';
import { warmFirebasePublicCerts } from './server/firebaseAuthVerify';

// In production hosting (Render, Railway, Cloud Run), honor injected PORT; in dev bind port 3000 cleanly
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.APP_PORT) || (IS_PROD && Number(process.env.PORT)) || 3000;

function resolveTrustProxySetting(): boolean | number {
  const raw = (process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (raw === 'false' || raw === '0') return false;
  if (raw === 'true') return 1;
  if (raw && /^\d+$/.test(raw)) {
    const hops = Number(raw);
    return hops > 0 ? hops : false;
  }
  if (process.env.K_SERVICE || process.env.RENDER) return 1;
  return false;
}

async function startServer() {
  validateProductionSecurityEnvironment();
  warmFirebasePublicCerts();
  startAutomaticSyncScheduler();

  const isProd = process.env.NODE_ENV === 'production';
  const app = express();
  app.disable('x-powered-by');
  const trustProxy = resolveTrustProxySetting();
  if (trustProxy !== false) {
    app.set('trust proxy', trustProxy);
  }
  if (isProd) {
    app.use((req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
      if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
      next();
    });
  }
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use('/api', createApiRouter());
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = (err as Error & { status?: number }).status || 400;
    const safeMsg = status >= 500 && isProd ? 'Internal server error.' : err.message || 'Request error.';
    if (status >= 500) {
      console.error(`[http ${status}] ${req.method} ${req.path}: ${err.message}`);
    }
    res.status(status).json({ error: safeMsg });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return { data: {}, accept: noop, acceptExports: noop, dispose: noop, prune: noop, invalidate: noop, decline: noop, on: noop, off: noop, send: noop };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) {}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}aistudio${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );
    app.get('/assets/*', (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found.');
    });
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build artifacts missing. Run npm run build.');
      }
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`ORBITINVEST server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    stopAutomaticSyncScheduler();
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start ORBITINVEST server:', err);
  process.exit(1);
});
