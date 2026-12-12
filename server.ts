/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import crypto from 'node:crypto';
import {
  formatGeminiFriendlyError,
  GeminiConfigError,
  hasGeminiApiKey,
} from './server/geminiClient.ts';
import {
  generateLessonResourcesFromTextAndAudio,
  type GeneratedLessonResponse,
  type GenerateLessonRequest,
  type LessonGenerationStage,
} from './server/lessonGenerator.ts';
import { createTrainingRouter } from './server/trainingRouter.ts';
import { translateDictionaryEntry } from './server/dictionaryTranslator.ts';
import { getAzureTtsStatus, synthesizeWithAzureTts } from './server/azureTtsClient.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface LessonJobRecord {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  stage: LessonGenerationStage | 'queued';
  progressMessage: string;
  createdAt: number;
  updatedAt: number;
  result?: GeneratedLessonResponse;
  error?: string;
  statusCode?: number;
}

const LESSON_JOB_TTL_MS = 15 * 60 * 1000;
const lessonJobs = new Map<string, LessonJobRecord>();

function pruneExpiredLessonJobs() {
  const now = Date.now();
  for (const [id, job] of lessonJobs.entries()) {
    if (job.status !== 'running' && now - job.updatedAt > LESSON_JOB_TTL_MS) {
      lessonJobs.delete(id);
    }
  }
}

function parseLessonRequestBody(
  body: unknown
): { ok: true; data: GenerateLessonRequest } | { ok: false; status: number; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: '请求体必须为合法 JSON 对象。' };
  }
  const obj = body as Record<string, unknown>;
  const englishText = typeof obj.englishText === 'string' ? obj.englishText : '';
  const chineseText = typeof obj.chineseText === 'string' ? obj.chineseText : '';
  const articleTitle = typeof obj.articleTitle === 'string' ? obj.articleTitle : '';
  const audioFilename = typeof obj.audioFilename === 'string' ? obj.audioFilename : 'audio.m4a';
  const audioBase64 = typeof obj.audioBase64 === 'string' ? obj.audioBase64 : '';
  const clientDurationMs =
    typeof obj.clientDurationMs === 'number' && Number.isFinite(obj.clientDurationMs)
      ? obj.clientDurationMs
      : null;

  if (!englishText.trim()) {
    return { ok: false, status: 400, error: '请提供有效的英文正文文本 (englishText)。' };
  }
  if (!audioBase64.trim()) {
    return { ok: false, status: 400, error: '请提供有效的 M4A 音频数据 (audioBase64)。' };
  }

  return {
    ok: true,
    data: {
      englishText,
      chineseText,
      articleTitle,
      audioFilename,
      audioBase64,
      clientDurationMs,
    },
  };
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '80mb' }));

  app.get('/api/lesson/generator-health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: hasGeminiApiKey(),
    });
  });

  app.get('/api/local-lexicon/manifest', async (_req: Request, res: Response) => {
    try {
      const manifestPath = path.resolve(__dirname, 'dataset', 'lexicon-output', 'lexicon_batch_manifest.json');
      const raw = await fs.readFile(manifestPath, 'utf8');
      res.json(JSON.parse(raw));
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : '未找到本地 dataset/lexicon-output/lexicon_batch_manifest.json',
      });
    }
  });

  app.get('/api/local-lexicon/volume-index', async (_req: Request, res: Response) => {
    try {
      const manifestPath = path.resolve(__dirname, 'dataset', 'lexicon-output', 'lexicon_batch_manifest.json');
      const seedPath = path.resolve(__dirname, 'dataset', 'lexicon-seed', 'eat_core_seed_7071.json');
      const [manifestRaw, seedRaw] = await Promise.all([
        fs.readFile(manifestPath, 'utf8'),
        fs.readFile(seedPath, 'utf8'),
      ]);
      const manifest = JSON.parse(manifestRaw) as {
        promptVersion?: string;
        totalSeeds?: number;
        totalVolumes?: number;
        completedVolumes?: number;
        completedWords?: number;
        volumes?: Array<{
          volumeId: string;
          letter: string;
          dayIndex: number;
          startWordIndex: number;
          endWordIndex: number;
          wordCount: number;
          firstLemma: string;
          lastLemma: string;
          filename: string;
          status: string;
          completedCount: number;
          failedCount: number;
        }>;
      };
      const seedPayload = JSON.parse(seedRaw) as {
        items: Array<{ vocabId?: string; lemma?: string; rawWord?: string; mergedInto?: string }>;
      };
      const allSeeds = Array.isArray(seedPayload.items) ? seedPayload.items : [];
      const volumes = (manifest.volumes || []).map((v) => {
        const startIdx = Math.max(0, Number(v.startWordIndex || 1) - 1);
        const endIdx = Math.max(startIdx, Number(v.endWordIndex || startIdx));
        const seedEntries = allSeeds
          .slice(startIdx, endIdx)
          .filter((s) => !s.mergedInto)
          .map((s) => ({
            vocabId: String(s.vocabId || ''),
            lemma: String(s.lemma || s.rawWord || ''),
          }));
        return {
          ...v,
          wordCount: seedEntries.length || v.wordCount,
          seedEntries,
        };
      });

      res.json({
        promptVersion: manifest.promptVersion || 'v2.1',
        totalSeeds: Number(manifest.totalSeeds || allSeeds.length),
        totalVolumes: Number(manifest.totalVolumes || volumes.length),
        completedVolumes: Number(manifest.completedVolumes || 0),
        completedWords: Number(manifest.completedWords || 0),
        volumes,
      });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : '读取本地分卷索引失败',
      });
    }
  });

  app.get('/api/local-lexicon/volume/:volumeId', async (req: Request, res: Response) => {
    try {
      const volumeId = String(req.params.volumeId || '').trim().toUpperCase();
      if (!/^(?:SYLLABUS|[A-Z]{1,5}\d{2})$/.test(volumeId)) {
        res.status(400).json({ error: '无效分卷标识，仅支持 A01/A02 或 SYLLABUS。' });
        return;
      }

      const outputRoot = path.resolve(__dirname, 'dataset', 'lexicon-output');
      const seedPath = path.resolve(__dirname, 'dataset', 'lexicon-seed', 'eat_core_seed_7071.json');
      const seedPayload = JSON.parse(await fs.readFile(seedPath, 'utf8')) as {
        items: Array<Record<string, unknown>>;
      };
      const seedByClientId = new Map(seedPayload.items.map((s) => [String(s.clientItemId), s]));
      const seedByVocabId = new Map(seedPayload.items.map((s) => [String(s.vocabId), s]));

      let chunkItems: Array<Record<string, unknown>> = [];
      let syllabusItems: Array<Record<string, unknown>> = [];
      let filename = '';

      if (volumeId === 'SYLLABUS') {
        filename = 'eat_lexicon_core_7071.syllabus.json';
        syllabusItems = JSON.parse(await fs.readFile(path.join(outputRoot, filename), 'utf8'));
      } else {
        const manifest = JSON.parse(
          await fs.readFile(path.join(outputRoot, 'lexicon_batch_manifest.json'), 'utf8')
        ) as { volumes?: Array<{ volumeId: string; filename: string }> };
        const vol = (manifest.volumes || []).find((v) => v.volumeId === volumeId);
        if (!vol) {
          res.status(404).json({ error: `分卷 ${volumeId} 不存在于清单中。` });
          return;
        }
        filename = vol.filename;
        chunkItems = JSON.parse(
          await fs.readFile(path.join(outputRoot, 'by-letter', filename), 'utf8')
        );
        // Also try matching entries from syllabus file
        try {
          const allSyl = JSON.parse(
            await fs.readFile(path.join(outputRoot, 'eat_lexicon_core_7071.syllabus.json'), 'utf8')
          ) as Array<Record<string, unknown>>;
          const sylByVocab = new Map(allSyl.map((item) => [String(item.vocabId), item]));
          syllabusItems = chunkItems.map((c) => {
            const matched = sylByVocab.get(String(c.vocabId));
            if (matched) return matched;
            const s = seedByVocabId.get(String(c.vocabId));
            const copy = { ...c };
            delete copy.clientItemId;
            return { ...copy, aliases: Array.isArray(s?.aliases) ? s.aliases : [] };
          });
        } catch {
          syllabusItems = [];
        }
      }

      const sourceList = chunkItems.length > 0 ? chunkItems : syllabusItems;
      const seedProvenance = sourceList
        .map((it) => {
          const s =
            (it.clientItemId ? seedByClientId.get(String(it.clientItemId)) : undefined) ||
            seedByVocabId.get(String(it.vocabId));
          if (!s) return null;
          return {
            clientItemId: s.clientItemId,
            vocabId: s.vocabId,
            lemma: s.lemma,
            rawWord: s.rawWord,
            displayWord: s.displayWord,
            seedPos: s.seedPos,
            seedPhonetic: s.seedPhonetic,
            seedChinese: s.seedChinese,
            level: s.level,
            aliases: Array.isArray(s.aliases) ? s.aliases : [],
            sourceTag: s.sourceTag || '',
            sourceRowNumbers: Array.isArray(s.sourceRowNumbers) ? s.sourceRowNumbers : [],
            isPolyphoneHint: Boolean(s.isPolyphoneHint),
          };
        })
        .filter(Boolean);

      res.json({
        volumeId,
        filename,
        chunkItems,
        syllabusItems,
        seedProvenance,
      });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : '读取本地分卷文件失败',
      });
    }
  });

  app.get('/api/local-lexicon/azure-tts/status', (_req: Request, res: Response) => {
    res.json(getAzureTtsStatus());
  });

  app.post('/api/local-lexicon/azure-tts/synthesize', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await synthesizeWithAzureTts({
        text: typeof body.text === 'string' ? body.text : '',
        ipa: typeof body.ipa === 'string' ? body.ipa : undefined,
        voiceName: typeof body.voiceName === 'string' ? body.voiceName : undefined,
        region: typeof body.region === 'string' ? body.region : undefined,
        proxyUrl: typeof body.proxyUrl === 'string' ? body.proxyUrl : undefined,
        usePhoneme: Boolean(body.usePhoneme),
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status = message.includes('AZURE_SPEECH_KEY') ? 503 : 400;
      res.status(status).json({ error: message });
    }
  });

  app.use('/api/training', createTrainingRouter(__dirname));

  app.post('/api/dictionary/translate', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown> | null;
      const word = typeof body?.word === 'string' ? body.word.trim() : '';
      if (!word) {
        res.status(400).json({ error: '请提供有效的英文单词或词组 (word)。' });
        return;
      }
      const result = await translateDictionaryEntry({
        word,
        partOfSpeech: typeof body?.partOfSpeech === 'string' ? body.partOfSpeech : undefined,
        definition: typeof body?.definition === 'string' ? body.definition : undefined,
        contextSentence: typeof body?.contextSentence === 'string' ? body.contextSentence : undefined,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message || '词典翻译失败，请稍后重试。' });
    }
  });

  app.post('/api/lesson/generate-resources/start', (req: Request, res: Response) => {
    pruneExpiredLessonJobs();
    const parsed = parseLessonRequestBody(req.body);
    if (!parsed.ok) {
      res.status(parsed.status).json({ error: parsed.error });
      return;
    }

    if (!hasGeminiApiKey()) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY。请在 AI Studio「Settings > Secrets」或本地项目根目录 .env 文件中设置 GEMINI_API_KEY 后重试。',
      });
      return;
    }

    const jobId = crypto.randomUUID();
    const now = Date.now();
    const job: LessonJobRecord = {
      jobId,
      status: 'running',
      stage: 'queued',
      progressMessage: '已提交任务，正在初始化服务端教案生成器…',
      createdAt: now,
      updatedAt: now,
    };
    lessonJobs.set(jobId, job);

    void generateLessonResourcesFromTextAndAudio(parsed.data, __dirname, {
      onProgress: (stage, message) => {
        job.stage = stage;
        job.progressMessage = message;
        job.updatedAt = Date.now();
      },
    })
      .then((result) => {
        job.status = 'completed';
        job.stage = 'completed';
        job.progressMessage = '全部 9 类结构化资源与音频资产生成完成。';
        job.result = result;
        job.updatedAt = Date.now();
      })
      .catch((err) => {
        const { status, message } = formatGeminiFriendlyError(err);
        console.error(
          `[POST /api/lesson/generate-resources/start job=${jobId}] error:`,
          err instanceof Error ? err.message : String(err)
        );
        job.status = 'failed';
        job.statusCode = status;
        job.error = message;
        job.updatedAt = Date.now();
      });

    res.status(202).json({
      jobId,
      status: job.status,
      stage: job.stage,
      progressMessage: job.progressMessage,
    });
  });

  app.get('/api/lesson/generate-resources/status/:jobId', (req: Request, res: Response) => {
    pruneExpiredLessonJobs();
    const jobId = String(req.params.jobId || '');
    const job = lessonJobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: '生成任务不存在或已过期，请重新发起生成。' });
      return;
    }

    const elapsedMs = Date.now() - job.createdAt;
    if (job.status === 'completed') {
      res.json({
        jobId: job.jobId,
        status: job.status,
        stage: job.stage,
        progressMessage: job.progressMessage,
        elapsedMs,
        result: job.result,
      });
      return;
    }
    if (job.status === 'failed') {
      res.json({
        jobId: job.jobId,
        status: job.status,
        stage: job.stage,
        progressMessage: job.progressMessage,
        elapsedMs,
        statusCode: job.statusCode ?? 500,
        error: job.error || '生成教案资源失败，请稍后重试。',
      });
      return;
    }

    res.json({
      jobId: job.jobId,
      status: job.status,
      stage: job.stage,
      progressMessage: job.progressMessage,
      elapsedMs,
    });
  });

  app.post('/api/lesson/generate-resources', async (req: Request, res: Response) => {
    req.setTimeout(300_000);
    res.setTimeout(300_000);
    try {
      const parsed = parseLessonRequestBody(req.body);
      if (!parsed.ok) {
        res.status(parsed.status).json({ error: parsed.error });
        return;
      }

      const result = await generateLessonResourcesFromTextAndAudio(parsed.data, __dirname);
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

  // Serve dynamically downloaded vocab & synthesized difficult-sentence audio files in both dev & prod
  app.use('/audio/vocab', express.static(path.resolve(__dirname, '.generated-audio', 'vocab')));
  app.use('/audio/vocab', express.static(path.resolve(__dirname, 'public', 'audio', 'vocab')));
  app.use('/audio/difficult', express.static(path.resolve(__dirname, '.generated-audio', 'difficult')));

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
