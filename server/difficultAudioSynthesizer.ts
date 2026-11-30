/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GoogleGenAI } from '@google/genai';
import type { DifficultSentence } from '../src/contracts/backend/contentSchema.ts';
import { callWithRetry } from './geminiClient.ts';

const execFileAsync = promisify(execFile);

export interface DifficultAudioAsset {
  id: string;
  sentenceId: string;
  filename: string;
  mimeType: 'audio/mp4';
  base64: string;
  durationMs: number;
  sizeBytes: number;
  source: 'gemini_tts' | 'failed';
  error?: string;
}

function sanitizeArticlePathSegment(articleId: string): string {
  const clean = (articleId || 'article')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || 'article';
}

/**
 * Formats bilingual narrationText into clean prosody cues for Gemini TTS:
 * - Strips decorative quotes/brackets so TTS never reads "引号/括号"
 * - Converts major pause markers ("：——", "。——", "；——", "——") into natural
 *   breath breaks ("。 ... ") so bilingual chunks have clear breathing room.
 */
function formatStepTextForGeminiTts(narrationText: string): string {
  return (narrationText || '')
    .replace(/[“”"「」『』（）()【】\[\]]/g, ' ')
    .replace(/[：；。！？]?\s*——+\s*/g, '。 ... ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function probeWavOrM4aDurationMs(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 10000 }
    );
    const sec = parseFloat(stdout.trim());
    if (Number.isFinite(sec) && sec > 0) {
      return Math.round(sec * 1000);
    }
    return null;
  } catch {
    return null;
  }
}

async function synthesizeStepWav(ai: GoogleGenAI, spokenText: string): Promise<Buffer> {
  const style =
    '沉稳耐心的英语精讲男老师，整体语速放慢 1.5 倍（约 0.72 倍速）；中文解析从容圆润，英文意群使用标准地道美式发音并略微放慢重读，遇到逗号、句号或省略号时自然留出 350 到 750 毫秒的清晰停顿，切勿连读抢拍。';

  const response = await callWithRetry(
    () =>
      ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: spokenText,
                speechMetadata: { style },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Charon' },
            },
          },
        },
      }),
    'difficultAudio.stepTts',
    2
  );

  const base64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64) {
    throw new Error(`TTS returned empty audio for step "${spokenText.slice(0, 32)}"`);
  }
  return Buffer.from(base64, 'base64');
}

async function normalizeTrimAndPadStepWav(
  rawWavPath: string,
  silencePadPath: string,
  trimmedWavPath: string,
  finalStepWavPath: string
): Promise<void> {
  let trimmedOk = false;
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-i',
        rawWavPath,
        '-af',
        'aresample=44100,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04,areverse',
        '-ac',
        '1',
        '-ar',
        '44100',
        '-c:a',
        'pcm_s16le',
        trimmedWavPath,
      ],
      { timeout: 15000 }
    );
    const dur = await probeWavOrM4aDurationMs(trimmedWavPath);
    if (dur && dur >= 300) {
      trimmedOk = true;
    }
  } catch {
    // Fallback below
  }

  if (!trimmedOk) {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-i',
        rawWavPath,
        '-ac',
        '1',
        '-ar',
        '44100',
        '-c:a',
        'pcm_s16le',
        trimmedWavPath,
      ],
      { timeout: 15000 }
    );
  }

  // Append mandatory 920ms inter-step breathing silence per spec
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      trimmedWavPath,
      '-i',
      silencePadPath,
      '-filter_complex',
      '[0:a][1:a]concat=n=2:v=0:a=1[out]',
      '-map',
      '[out]',
      '-ac',
      '1',
      '-ar',
      '44100',
      '-c:a',
      'pcm_s16le',
      finalStepWavPath,
    ],
    { timeout: 15000 }
  );
}

async function createSilenceWav(silenceMs: number, outWavPath: string): Promise<void> {
  const sec = Math.max(0.05, silenceMs / 1000).toFixed(3);
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=mono',
      '-t',
      sec,
      '-ac',
      '1',
      '-ar',
      '44100',
      '-c:a',
      'pcm_s16le',
      outWavPath,
    ],
    { timeout: 10000 }
  );
}

function escapeConcatPath(p: string): string {
  return p.replace(/'/g, "'\\''");
}

async function saveDifficultAudioLocally(
  storageDir: string,
  articleId: string,
  filename: string,
  buffer: Buffer
): Promise<void> {
  const safeArticle = sanitizeArticlePathSegment(articleId);
  const safeName = path.basename(filename);
  if (!/^diff_\d+_explain\.m4a$/.test(safeName)) {
    return;
  }
  const articleDir = path.resolve(storageDir, safeArticle);
  await fs.mkdir(articleDir, { recursive: true });
  const baseWithSep = articleDir.endsWith(path.sep) ? articleDir : articleDir + path.sep;
  const target = path.resolve(articleDir, safeName);
  if (!target.startsWith(baseWithSep)) {
    throw new Error('Invalid target path for difficult sentence audio.');
  }
  await fs.writeFile(target, buffer);
}

/**
 * Synthesizes 0.72x bilingual slow-paced .m4a narration tracks per difficult sentence
 * (one TTS call per walkthroughStep + 920ms inter-step silence + ffprobe exact cue calibration),
 * matching EAT-难句精解TTS配音生成规范.md while keeping generation fast and resilient.
 */
export async function synthesizeDifficultSentenceAudios(params: {
  ai: GoogleGenAI;
  articleId: string;
  difficultSentences: DifficultSentence[];
  publicDifficultDir: string;
  saveLocalCopy?: boolean;
}): Promise<{
  sentences: DifficultSentence[];
  assets: DifficultAudioAsset[];
  warnings: string[];
}> {
  const safeArticle = sanitizeArticlePathSegment(params.articleId);
  const warnings: string[] = [];
  const assets: DifficultAudioAsset[] = [];

  const updatedSentences: DifficultSentence[] = params.difficultSentences.map((s) =>
    JSON.parse(JSON.stringify(s)) as DifficultSentence
  );

  // Collect all steps across all difficult sentences (~15-18 steps total)
  interface StepTask {
    sentenceIdx: number;
    stepIdx: number;
    stepId: string;
    spokenText: string;
  }
  const stepTasks: StepTask[] = [];
  for (let sIdx = 0; sIdx < updatedSentences.length; sIdx++) {
    const steps = updatedSentences[sIdx].threeLayerAnalysis?.walkthroughSteps || [];
    for (let stIdx = 0; stIdx < steps.length; stIdx++) {
      const spokenText = formatStepTextForGeminiTts(steps[stIdx].narrationText);
      if (spokenText) {
        stepTasks.push({
          sentenceIdx: sIdx,
          stepIdx: stIdx,
          stepId: steps[stIdx].stepId,
          spokenText,
        });
      }
    }
  }

  if (stepTasks.length === 0) {
    return { sentences: updatedSentences, assets: [], warnings };
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eat-diff-tts-'));
  try {
    const stepEndSilencePath = path.join(tmpDir, 'silence_920ms.wav');
    await createSilenceWav(920, stepEndSilencePath);

    // Synthesize all steps with bounded concurrency (4 workers -> ~15-18 calls finish in ~8-12s)
    const stepWavResultMap = new Map<string, { wavPath: string; durMs: number }>();
    let cursor = 0;
    const concurrency = Math.min(4, Math.max(1, stepTasks.length));

    const workers = Array.from({ length: concurrency }, async (_, workerIdx) => {
      while (cursor < stepTasks.length) {
        const idx = cursor++;
        const task = stepTasks[idx];
        const taskKey = `${task.sentenceIdx}:${task.stepIdx}`;
        try {
          const wavBuf = await synthesizeStepWav(params.ai, task.spokenText);
          const rawPath = path.join(tmpDir, `raw_${idx}_${workerIdx}.wav`);
          const trimmedPath = path.join(tmpDir, `trim_${idx}_${workerIdx}.wav`);
          const finalStepPath = path.join(tmpDir, `step_${task.sentenceIdx}_${task.stepIdx}.wav`);
          await fs.writeFile(rawPath, wavBuf);
          await normalizeTrimAndPadStepWav(rawPath, stepEndSilencePath, trimmedPath, finalStepPath);
          const durMs = await probeWavOrM4aDurationMs(finalStepPath);
          if (durMs && durMs > 0) {
            stepWavResultMap.set(taskKey, { wavPath: finalStepPath, durMs });
          }
        } catch (err) {
          console.warn(
            `[difficultAudioSynthesizer] step failed (${task.stepId}):`,
            err instanceof Error ? err.message : String(err)
          );
        }
      }
    });
    await Promise.all(workers);

    // Assemble each difficult sentence into .m4a and backfill ffprobe cues
    for (let sIdx = 0; sIdx < updatedSentences.length; sIdx++) {
      const sent = updatedSentences[sIdx];
      const analysis = sent.threeLayerAnalysis;
      const steps = analysis?.walkthroughSteps || [];
      const filename = `${sent.id}_explain.m4a`;

      if (!analysis || steps.length === 0) {
        assets.push({
          id: sent.id,
          sentenceId: sent.sentenceId,
          filename,
          mimeType: 'audio/mp4',
          base64: '',
          durationMs: 0,
          sizeBytes: 0,
          source: 'failed',
          error: '缺少 walkthroughSteps 分镜脚本',
        });
        continue;
      }

      try {
        const stepWavPaths: string[] = [];
        const stepCues: { stepId: string; startMs: number; endMs: number }[] = [];
        let cursorMs = 0;

        for (let stepIdx = 0; stepIdx < steps.length; stepIdx++) {
          const step = steps[stepIdx];
          const built = stepWavResultMap.get(`${sIdx}:${stepIdx}`);
          if (!built) {
            throw new Error(`步骤 ${step.stepId} TTS 音频生成失败`);
          }
          const startMs = cursorMs;
          const endMs = startMs + built.durMs;
          cursorMs = endMs;
          stepWavPaths.push(built.wavPath);
          stepCues.push({ stepId: step.stepId, startMs, endMs });
        }

        const fullListPath = path.join(tmpDir, `${sent.id}_full.txt`);
        await fs.writeFile(
          fullListPath,
          stepWavPaths.map((p) => `file '${escapeConcatPath(p)}'`).join('\n'),
          'utf8'
        );

        const outM4aPath = path.join(tmpDir, filename);
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-v',
            'error',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            fullListPath,
            '-af',
            'loudnorm=I=-16:TP=-1.5:LRA=11',
            '-c:a',
            'aac',
            '-b:a',
            '96k',
            '-ar',
            '44100',
            '-ac',
            '1',
            '-movflags',
            '+faststart',
            outM4aPath,
          ],
          { timeout: 30000 }
        );

        const m4aBuffer = await fs.readFile(outM4aPath);
        const finalM4aMs = (await probeWavOrM4aDurationMs(outM4aPath)) || cursorMs;

        if (stepCues.length > 0 && finalM4aMs > stepCues[stepCues.length - 1].endMs) {
          stepCues[stepCues.length - 1].endMs = finalM4aMs;
        }

        const totalDurationMs = stepCues[stepCues.length - 1]?.endMs || finalM4aMs;

        analysis.walkthroughSteps = steps.map((st, idx) => ({
          ...st,
          startMs: stepCues[idx].startMs,
          endMs: stepCues[idx].endMs,
        }));
        analysis.narrationAudio = {
          url: `/audio/difficult/${safeArticle}/${filename}`,
          durationMs: totalDurationMs,
          cues: stepCues,
        };

        if (params.saveLocalCopy) {
          await saveDifficultAudioLocally(params.publicDifficultDir, safeArticle, filename, m4aBuffer).catch(
            () => {}
          );
        }

        assets.push({
          id: sent.id,
          sentenceId: sent.sentenceId,
          filename,
          mimeType: 'audio/mp4',
          base64: m4aBuffer.toString('base64'),
          durationMs: totalDurationMs,
          sizeBytes: m4aBuffer.length,
          source: 'gemini_tts',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`难句 ${sent.id} 讲解配音合成失败（已保留校准时间轴）：${msg}`);
        assets.push({
          id: sent.id,
          sentenceId: sent.sentenceId,
          filename,
          mimeType: 'audio/mp4',
          base64: '',
          durationMs: 0,
          sizeBytes: 0,
          source: 'failed',
          error: msg,
        });
      }
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  return { sentences: updatedSentences, assets, warnings };
}
