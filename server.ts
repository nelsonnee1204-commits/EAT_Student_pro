/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  formatGeminiFriendlyError,
  GeminiConfigError,
  hasGeminiApiKey,
} from './server/geminiClient.ts';
import { generateLessonResourcesFromTextAndAudio } from './server/lessonGenerator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '80mb' }));

  app.get('/api/lesson/generator-health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: hasGeminiApiKey(),
    });
  });

  app.post('/api/lesson/generate-resources', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: '请求体必须为合法 JSON 对象。' });
        return;
      }

      const englishText = typeof body.englishText === 'string' ? body.englishText : '';
      const chineseText = typeof body.chineseText === 'string' ? body.chineseText : '';
      const articleTitle = typeof body.articleTitle === 'string' ? body.articleTitle : '';
      const audioFilename = typeof body.audioFilename === 'string' ? body.audioFilename : 'audio.m4a';
      const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
      const clientDurationMs =
        typeof body.clientDurationMs === 'number' && Number.isFinite(body.clientDurationMs)
          ? body.clientDurationMs
          : null;

      if (!englishText.trim()) {
        res.status(400).json({ error: '请提供有效的英文正文文本 (englishText)。' });
        return;
      }
      if (!audioBase64.trim()) {
        res.status(400).json({ error: '请提供有效的 M4A 音频数据 (audioBase64)。' });
        return;
      }

      const result = await generateLessonResourcesFromTextAndAudio(
        {
          englishText,
          chineseText,
          articleTitle,
          audioFilename,
          audioBase64,
          clientDurationMs,
        },
        __dirname
      );

      res.json(result);
    } catch (err) {
      if (err instanceof GeminiConfigError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const { status, message } = formatGeminiFriendlyError(err);
      console.error('[POST /api/lesson/generate-resources] error:', err instanceof Error ? err.message : String(err));
      res.status(status).json({ error: message });
    }
  });

  // Serve dynamically downloaded vocab audio files in both dev & prod
  app.use('/audio/vocab', express.static(path.resolve(__dirname, 'public', 'audio', 'vocab')));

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
