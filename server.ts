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
import { enrichSeedBatchResilient, type LexiconSeedItem } from './server/lexiconEnricher.ts';
import {
  listLlmProviderStatuses,
  resolveDefaultProvider,
  type LlmProviderId,
} from './server/llmAdapter.ts';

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

  const rawTargetLevel = typeof obj.targetLevel === 'string' ? obj.targetLevel.trim() : '';
  const targetLevel = (
    ['auto', 'none', '小高', '初中', '高中', '四级', '六级'].includes(rawTargetLevel)
      ? rawTargetLevel
      : 'auto'
  ) as GenerateLessonRequest['targetLevel'];
  const generationMode = (
    obj.generationMode === 'single' ? 'single' : 'cross_validate'
  ) as GenerateLessonRequest['generationMode'];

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
      targetLevel,
      generationMode,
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

  const loadCombinedLocalSeeds = async (): Promise<Array<Record<string, unknown>>> => {
    const coreSeedPath = path.resolve(__dirname, 'dataset', 'lexicon-seed', 'eat_core_seed_7071.json');
    const phrasesSeedPath = path.resolve(__dirname, 'dataset', 'lexicon-seed', 'eat_phrases_seed.json');
    const irregularSeedPath = path.resolve(__dirname, 'dataset', 'lexicon-seed', 'eat_irregular_seed.json');
    const corePayload = JSON.parse(await fs.readFile(coreSeedPath, 'utf8')) as {
      items?: Array<Record<string, unknown>>;
    };
    const coreItems = Array.isArray(corePayload.items) ? corePayload.items : [];
    const readOptional = async (p: string): Promise<Array<Record<string, unknown>>> => {
      try {
        const payload = JSON.parse(await fs.readFile(p, 'utf8')) as {
          items?: Array<Record<string, unknown>>;
        };
        return Array.isArray(payload.items) ? payload.items : [];
      } catch {
        return [];
      }
    };
    const [phraseItems, irregularItems] = await Promise.all([
      readOptional(phrasesSeedPath),
      readOptional(irregularSeedPath),
    ]);
    return [...coreItems, ...phraseItems, ...irregularItems];
  };

  app.get('/api/local-lexicon/aliases-patch', async (_req: Request, res: Response) => {
    try {
      const patchPath = path.resolve(__dirname, 'dataset', 'lexicon-seed', 'eat_aliases_patch.json');
      const raw = await fs.readFile(patchPath, 'utf8');
      res.json(JSON.parse(raw));
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : '未找到 dataset/lexicon-seed/eat_aliases_patch.json',
      });
    }
  });

  app.get('/api/local-lexicon/volume-index', async (_req: Request, res: Response) => {
    try {
      const manifestPath = path.resolve(__dirname, 'dataset', 'lexicon-output', 'lexicon_batch_manifest.json');
      const [manifestRaw, allSeeds] = await Promise.all([
        fs.readFile(manifestPath, 'utf8'),
        loadCombinedLocalSeeds(),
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

      const totalAliases = allSeeds.reduce((sum, s) => {
        if (s.mergedInto) return sum;
        const al = Array.isArray(s.aliases) ? s.aliases : [];
        return sum + al.length;
      }, 0);

      res.json({
        promptVersion: manifest.promptVersion || 'v2.1',
        totalSeeds: Number(manifest.totalSeeds || allSeeds.length),
        totalVolumes: Number(manifest.totalVolumes || volumes.length),
        completedVolumes: Number(manifest.completedVolumes || 0),
        completedWords: Number(manifest.completedWords || 0),
        totalAliases,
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
      const combinedSeeds = await loadCombinedLocalSeeds();
      const seedByClientId = new Map(combinedSeeds.map((s) => [String(s.clientItemId), s]));
      const seedByVocabId = new Map(combinedSeeds.map((s) => [String(s.vocabId), s]));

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
            return {
              ...copy,
              aliases: Array.isArray(c.aliases)
                ? c.aliases
                : Array.isArray(s?.aliases)
                  ? s.aliases
                  : [],
            };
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

  app.get('/api/local-lexicon/llm-providers', (_req: Request, res: Response) => {
    const providers = listLlmProviderStatuses();
    const deepseekReady = providers.find((p) => p.provider === 'deepseek' && p.configured);
    const preferred = deepseekReady ? 'deepseek' : resolveDefaultProvider();
    res.json({ preferred, providers });
  });

  app.post('/api/local-lexicon/quick-enrich-extended', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const rawWord = typeof body.word === 'string' ? body.word.trim() : '';
      if (!rawWord || rawWord.length > 80) {
        res.status(400).json({ error: '请提供有效的英文单词或词组 (1~80 字符)。' });
        return;
      }
      const lemma = rawWord.replace(/\s+/g, ' ').toLowerCase();
      const slug = lemma.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      if (!slug) {
        res.status(400).json({ error: '词条须包含英文字母或数字。' });
        return;
      }
      const vocabId = `voc_${slug}`;
      const isPhrase = lemma.includes(' ');
      const levelRaw = typeof body.level === 'string' && body.level.trim() ? body.level.trim() : '扩展';
      const isCoreDict = levelRaw !== '扩展';
      const rawProvider = typeof body.provider === 'string' ? body.provider.trim().toLowerCase() : '';
      const providers = listLlmProviderStatuses();
      let provider: LlmProviderId =
        rawProvider === 'deepseek' || rawProvider === 'gemini' || rawProvider === 'openai' || rawProvider === 'openai_compatible'
          ? rawProvider
          : providers.find((p) => p.provider === 'deepseek' && p.configured)
          ? 'deepseek'
          : resolveDefaultProvider();
      const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined;

      const seed: LexiconSeedItem = {
        clientItemId: `ext_${Date.now().toString(36)}`,
        rawWord,
        lemma,
        vocabId,
        displayWord: rawWord,
        seedPos: isPhrase ? 'phrase' : '',
        seedPhonetic: '',
        seedChinese: typeof body.hintChinese === 'string' ? body.hintChinese.trim() : '',
        level: levelRaw,
        dictTier: isCoreDict ? 'core' : 'extended',
        isCoreDict,
        isPolyphoneHint: false,
        aliases: [],
        sourceTag: 'quick_extended',
        needsLlmEnrich: true,
      };

      const result = await enrichSeedBatchResilient([seed], {
        provider,
        model,
        label: `quickExtended.${vocabId}`,
      });

      if (result.items.length === 0) {
        const failDetail = result.failures[0]?.issues?.map((i) => i.message).join('; ') || result.failures[0]?.error || 'LLM 校验未通过';
        res.status(422).json({ error: `生成扩展词失败：${failDetail}` });
        return;
      }

      res.json({
        provider: result.provider,
        model: result.model,
        item: result.items[0],
        isCoreDict,
        dictTier: isCoreDict ? 'core' : 'extended',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message || '快速建词失败，请检查 LLM 配置。' });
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

  // Serve synthesized difficult-sentence audio files in dev & prod (vocab audio is served by Cloud Lexicon OSS)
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
