import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createServer as createViteServer } from 'vite';
import { initDatabase, db } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { attachChatWebSocket } from './server/chatWs.ts';
import { PORT, PUBLIC_BASE_URL, SERVER_DOMAIN, UPLOADS_DIR } from './server/config.ts';

async function bootstrapServer() {
  initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers compatible with iframe preview
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(express.json({ limit: '5mb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiados intentos. Espera unos minutos antes de reintentar.' },
  });

  app.use('/api/v1/auth/login', authLimiter);
  app.use('/api/v1/auth/register', authLimiter);
  app.use('/api/v1/auth/mfa/challenge', authLimiter);

  // Static public portfolio uploads
  app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

  // Centralized REST API
  app.use('/api/v1', createApiRouter());

  // SEO robots.txt & dynamic sitemap.xml
  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /api/v1/superadmin\nSitemap: ${PUBLIC_BASE_URL}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (_req, res) => {
    const shops = db.prepare("SELECT slug FROM barbershops WHERE status = 'active'").all() as Array<{ slug: string }>;
    const pros = db.prepare('SELECT slug FROM professionals').all() as Array<{ slug: string }>;
    const urls = [
      `${PUBLIC_BASE_URL}/`,
      `${PUBLIC_BASE_URL}/explorar`,
      `${PUBLIC_BASE_URL}/portfolio`,
      `${PUBLIC_BASE_URL}/planes`,
      ...shops.map((s) => `${PUBLIC_BASE_URL}/barberia/${s.slug}`),
      ...pros.map((p) => `${PUBLIC_BASE_URL}/profesional/${p.slug}`),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${u}</loc></url>`)
      .join('\n')}\n</urlset>`;
    res.type('application/xml').send(xml);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const httpServer = http.createServer(app);
  attachChatWebSocket(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MYBARBER server listening on http://0.0.0.0:${PORT} (domain: ${SERVER_DOMAIN})`);
  });
}

bootstrapServer();
