/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'metadata.google.internal' ||
    lower === 'metadata' ||
    lower === '0.0.0.0' ||
    lower.startsWith('169.254.')
  ) {
    return true;
  }
  return false;
}

async function startServer() {
  const app = express();

  /**
   * Same-origin OSS / media proxy to bypass missing Aliyun OSS Bucket CORS
   * or Mixed-Content restrictions when downloading signed packages & audio.
   */
  app.get('/api/oss-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ message: 'Missing required "url" query parameter.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ message: 'Invalid "url" parameter.' });
      return;
    }

    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || isBlockedHost(parsed.hostname)) {
      res.status(403).json({ message: 'Target URL protocol or host is not allowed.' });
      return;
    }

    const safeDisplayUrl = `${parsed.origin}${parsed.pathname}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);

    try {
      const forwardHeaders: Record<string, string> = {};
      if (typeof req.headers.range === 'string' && req.headers.range) {
        forwardHeaders.Range = req.headers.range;
      }

      const upstream = await fetch(parsed.toString(), {
        method: 'GET',
        headers: forwardHeaders,
        signal: controller.signal,
      });

      const arrayBuf = await upstream.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);

      res.status(upstream.status);
      const passHeaders = ['content-type', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control'];
      for (const h of passHeaders) {
        const val = upstream.headers.get(h);
        if (val) {
          res.setHeader(h, val);
        }
      }
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error(`[oss-proxy] failed fetching ${safeDisplayUrl}: ${detail}`);
      res.status(502).json({
        message: `同源代理拉取 OSS 资源失败 (${safeDisplayUrl})：${detail}`,
      });
    } finally {
      clearTimeout(timer);
    }
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT} (prod=${IS_PROD})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
