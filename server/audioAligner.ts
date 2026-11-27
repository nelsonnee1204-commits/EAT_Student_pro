/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Type } from '@google/genai';
import type { GoogleGenAI } from '@google/genai';
import type { AudioCue, AudioTimeline } from '../src/contracts/backend/contentSchema.ts';
import { generateContentResilient, parseJsonResponse } from './geminiClient.ts';

const execFileAsync = promisify(execFile);

export interface SentenceAlignMeta {
  sentenceId: string;
  segmentKey: string;
  text: string;
}

export function computeSha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function probeDurationMsFfprobe(audioPath: string): Promise<number | null> {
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
        audioPath,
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

async function generateGeminiCoarseCues(
  ai: GoogleGenAI,
  audioBuffer: Buffer,
  audioPath: string,
  mimeType: string,
  sentences: SentenceAlignMeta[],
  durationMs: number | null
): Promise<{ sentenceId: string; startMs: number; endMs: number }[] | null> {
  const sentenceLines = sentences
    .map((s) => `${s.sentenceId}: ${s.text}`)
    .join('\n');

  const prompt = `You are a precision speech-to-text forced-alignment engine.
Listen carefully to the attached English article audio${
    durationMs ? ` (total duration ≈ ${durationMs} ms)` : ''
  }.
Align EVERY sentence ID below to its exact spoken startMs and endMs in milliseconds.
Rules:
1. Return an array with one entry per sentenceId in exact order (${sentences[0]?.sentenceId} .. ${sentences.at(-1)?.sentenceId}).
2. startMs and endMs MUST be integers in milliseconds, with 0 <= startMs < endMs${
    durationMs ? ` <= ${durationMs}` : ''
  }.
3. Cues must be strictly sequential and non-overlapping (previous endMs < next startMs).

Sentences:
${sentenceLines}`;

  let uploadedFileName: string | null = null;
  try {
    let audioPart:
      | { inlineData: { mimeType: string; data: string } }
      | { fileData: { mimeType: string; fileUri: string } };

    if (audioBuffer.length <= 15 * 1024 * 1024) {
      audioPart = {
        inlineData: {
          mimeType,
          data: audioBuffer.toString('base64'),
        },
      };
    } else {
      const uploaded = await ai.files.upload({
        file: audioPath,
        config: { mimeType },
      });
      uploadedFileName = uploaded.name || null;
      if (!uploaded.uri) {
        return null;
      }
      audioPart = {
        fileData: {
          mimeType: uploaded.mimeType || mimeType,
          fileUri: uploaded.uri,
        },
      };
    }

    const response = await generateContentResilient(
      ai,
      {
        contents: {
          parts: [audioPart, { text: prompt }],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              cues: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sentenceId: { type: Type.STRING },
                    startMs: { type: Type.INTEGER },
                    endMs: { type: Type.INTEGER },
                  },
                  required: ['sentenceId', 'startMs', 'endMs'],
                },
              },
            },
            required: ['cues'],
          },
        },
      },
      'audioAligner.geminiCoarseCues'
    );

    const parsed = parseJsonResponse<{
      cues?: { sentenceId: string; startMs: number; endMs: number }[];
    }>(response.text, 'audioAligner');

    if (Array.isArray(parsed.cues) && parsed.cues.length > 0) {
      return parsed.cues;
    }
    return null;
  } catch (err) {
    console.warn('[audioAligner] Gemini audio alignment skipped, using fallback:', err);
    return null;
  } finally {
    if (uploadedFileName) {
      try {
        await ai.files.delete({ name: uploadedFileName });
      } catch {
        // Best-effort cleanup of temporary File API asset
      }
    }
  }
}

async function refineWithPythonAligner(params: {
  audioPath: string;
  sentences: SentenceAlignMeta[];
  seedCues: { sentenceId: string; startMs: number; endMs: number }[] | null;
  projectRoot: string;
}): Promise<{ cues: AudioCue[]; method: string } | null> {
  const script = `
import json, sys
from scripts.audio_pipeline.aligner import align_audio_to_sentences
payload = json.load(sys.stdin)
cues, report = align_audio_to_sentences(
    audio_path=payload["audioPath"],
    sentences=payload["sentences"],
    seed_cues=payload.get("seedCues"),
    use_whisper=False,
)
print(json.dumps({"cues": cues, "method": report.method}, ensure_ascii=False))
`.trim();

  return new Promise((resolve) => {
    const child = execFile(
      'python3',
      ['-c', script],
      { cwd: params.projectRoot, timeout: 45000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout.trim()) {
          resolve(null);
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim()) as { cues?: AudioCue[]; method?: string };
          if (Array.isArray(parsed.cues) && parsed.cues.length === params.sentences.length) {
            resolve({
              cues: parsed.cues,
              method: parsed.method || 'm4a-acoustic-5ms-vad-aligned-verified',
            });
            return;
          }
        } catch {
          // Fall through
        }
        resolve(null);
      }
    );

    if (child.stdin) {
      child.stdin.write(
        JSON.stringify({
          audioPath: params.audioPath,
          sentences: params.sentences,
          seedCues: params.seedCues,
        })
      );
      child.stdin.end();
    }
  });
}

function buildClampedFallbackCues(
  sentences: SentenceAlignMeta[],
  coarseCues: { sentenceId: string; startMs: number; endMs: number }[] | null,
  durationMs: number
): AudioCue[] {
  const map = new Map<string, { startMs: number; endMs: number }>();
  for (const c of coarseCues || []) {
    if (c.sentenceId && Number.isFinite(c.startMs) && Number.isFinite(c.endMs)) {
      map.set(c.sentenceId, { startMs: Math.round(c.startMs), endMs: Math.round(c.endMs) });
    }
  }

  const totalWords = sentences.reduce(
    (sum, s) => sum + Math.max(1, s.text.split(/\s+/).filter(Boolean).length),
    0
  );
  const cues: AudioCue[] = [];
  let propCursor = Math.min(800, Math.round(durationMs * 0.02));
  const usableSpan = Math.max(1000, durationMs - propCursor - 200);

  for (let i = 0; i < sentences.length; i++) {
    const meta = sentences[i];
    const words = Math.max(1, meta.text.split(/\s+/).filter(Boolean).length);
    const propDur = Math.max(400, Math.round((usableSpan * words) / totalWords));
    const seed = map.get(meta.sentenceId);

    const prevEnd = i > 0 ? cues[i - 1].endMs : 0;
    const minStart = i > 0 ? prevEnd + 20 : 0;
    const remainingCount = sentences.length - i;
    const maxEndAllowed = Math.max(minStart + 200, durationMs - (remainingCount - 1) * 220);

    let startMs = seed ? Math.max(minStart, seed.startMs) : Math.max(minStart, propCursor);
    if (startMs >= maxEndAllowed - 150) {
      startMs = Math.max(minStart, maxEndAllowed - 200);
    }

    let endMs = seed && seed.endMs > startMs ? seed.endMs : startMs + propDur;
    endMs = Math.min(maxEndAllowed, Math.max(startMs + 150, endMs));

    cues.push({
      sentenceId: meta.sentenceId,
      segmentKey: meta.segmentKey,
      text: meta.text,
      startMs,
      endMs,
    });

    propCursor = endMs + 20;
  }

  return cues;
}

export async function alignAudioForLesson(params: {
  ai: GoogleGenAI;
  audioBuffer: Buffer;
  audioFilename: string;
  articleId: string;
  articleVersionId: string;
  sentences: SentenceAlignMeta[];
  clientDurationMs?: number | null;
  projectRoot: string;
}): Promise<{
  timeline: AudioTimeline;
  durationMs: number;
  audioSha256: string;
  alignMethod: string;
}> {
  const audioSha256 = computeSha256Hex(params.audioBuffer);
  const cleanFilename = path.basename(params.audioFilename || 'audio.m4a').replace(/[^a-zA-Z0-9._-]/g, '_') || 'audio.m4a';
  const ext = path.extname(cleanFilename).toLowerCase();
  const mimeType = ext === '.mp3' ? 'audio/mp3' : ext === '.wav' ? 'audio/wav' : 'audio/mp4';

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eat-audio-'));
  const tempAudioPath = path.join(tempDir, cleanFilename);

  try {
    await fs.writeFile(tempAudioPath, params.audioBuffer);

    const probedMs = await probeDurationMsFfprobe(tempAudioPath);
    const coarseCues = await generateGeminiCoarseCues(
      params.ai,
      params.audioBuffer,
      tempAudioPath,
      mimeType,
      params.sentences,
      probedMs ?? params.clientDurationMs ?? null
    );

    const maxCoarseEnd =
      coarseCues?.reduce((m, c) => Math.max(m, Number(c.endMs) || 0), 0) || 0;
    const durationMs =
      probedMs ||
      (params.clientDurationMs && params.clientDurationMs > 0 ? Math.round(params.clientDurationMs) : null) ||
      Math.max(maxCoarseEnd + 500, params.sentences.length * 3000);

    const normalizedSeedCues = coarseCues
      ? buildClampedFallbackCues(params.sentences, coarseCues, durationMs).map((c) => ({
          sentenceId: c.sentenceId,
          startMs: c.startMs,
          endMs: c.endMs,
        }))
      : null;

    const pythonAligned = await refineWithPythonAligner({
      audioPath: tempAudioPath,
      sentences: params.sentences,
      seedCues: normalizedSeedCues,
      projectRoot: params.projectRoot,
    });

    const finalCuesRaw = pythonAligned
      ? pythonAligned.cues
      : buildClampedFallbackCues(params.sentences, normalizedSeedCues, durationMs);

    // Guarantee final strict boundaries 0 <= startMs < endMs <= durationMs
    const finalCues: AudioCue[] = [];
    for (let i = 0; i < finalCuesRaw.length; i++) {
      const cue = finalCuesRaw[i];
      const prevEnd = i > 0 ? finalCues[i - 1].endMs : 0;
      const minStart = i > 0 ? prevEnd + 20 : 0;
      const startMs = Math.min(durationMs - 150, Math.max(minStart, Math.round(cue.startMs)));
      const endMs = Math.min(durationMs, Math.max(startMs + 120, Math.round(cue.endMs)));
      finalCues.push({
        sentenceId: params.sentences[i].sentenceId,
        segmentKey: params.sentences[i].segmentKey,
        text: params.sentences[i].text,
        startMs,
        endMs,
      });
    }

    const alignMethod = pythonAligned
      ? normalizedSeedCues
        ? 'gemini-audio+5ms-vad-aligned-verified'
        : pythonAligned.method
      : normalizedSeedCues
      ? 'gemini-audio-aligned'
      : 'proportional-duration-fallback';

    const timeline: AudioTimeline = {
      schemaVersion: '1.0',
      articleId: params.articleId,
      articleVersionId: params.articleVersionId,
      audioAssetId: `audio-${params.articleId}-v1`,
      audioSha256,
      sourceFile: cleanFilename,
      durationMs,
      status: 'APPROVED',
      method: alignMethod,
      cues: finalCues,
    };

    return { timeline, durationMs, audioSha256, alignMethod };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
