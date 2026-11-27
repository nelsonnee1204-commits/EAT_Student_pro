/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AudioCue } from '../types/article';
import type { ArticleAST, SentenceTranslation, SentenceTranslations } from '../contracts/backend/contentSchema';
import { validateArticleAST } from '../contracts/backend/contentSchema';
import { ArticleDetail, ImportEightResourcesInput } from '../types/workbench';
import { mockRepository } from '../services/mockRepository';

/**
 * Compute lowercase hex SHA-256 of an ArrayBuffer / Uint8Array using Web Crypto API.
 */
export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error('当前浏览器环境不支持 Web Crypto SHA-256 校验');
  }
  const digest = await window.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Convert ArrayBuffer to pure Base64 string WITHOUT any `data:audio/...;base64,` prefix (Doc 1 §4.1).
 */
export function arrayBufferToRawBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Probe local audio file duration in ms using a temporary HTMLAudioElement + Blob URL.
 */
export function probeAudioDurationMs(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio();
    const cleanup = () => URL.revokeObjectURL(objectUrl);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const ms = Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : null;
      cleanup();
      resolve(ms);
    };
    audio.onerror = () => {
      cleanup();
      resolve(null);
    };
    audio.src = objectUrl;
  });
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '--:--.---';
  const clamped = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const millis = clamped % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function formatVttTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3600000);
  const mins = Math.floor((clamped % 3600000) / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const millis = clamped % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(
    2,
    '0'
  )}.${String(millis).padStart(3, '0')}`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildEightResourceBundleObject(detail: ArticleDetail): Record<string, unknown> {
  return {
    exportedAt: new Date().toISOString(),
    articleId: detail.articleId,
    title: detail.title,
    status: detail.status,
    revision: detail.revision,
    publishVersion: detail.publishVersion,
    metadata: {
      description: detail.description,
      difficulty: detail.difficulty,
      category: detail.category,
      tags: detail.tags,
    },
    article_ast: detail.articleAst || {},
    structure_mindmap: detail.structureMindmap || {},
    vocab_dictionary: detail.vocabDictionary || [],
    difficult_sentences: detail.difficultSentences || [],
    patterns: detail.patterns || [],
    cloze_exercises: detail.clozeExercises || [],
    reading_quiz: detail.readingQuiz || [],
    audio_timeline: detail.audioTimeline || {},
    ...(detail.sentenceTranslations ? { sentence_translations: detail.sentenceTranslations } : {}),
  };
}

export function exportArticleBundleJson(detail: ArticleDetail): void {
  const payload = buildEightResourceBundleObject(detail);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, `${detail.articleId}_${detail.sentenceTranslations ? '9resources' : '8resources'}_bundle.json`);
}

export async function exportArticlePackageJsonGz(detail: ArticleDetail): Promise<void> {
  const payload = buildEightResourceBundleObject(detail);
  const jsonStr = JSON.stringify(payload);
  const encoded = new TextEncoder().encode(jsonStr);

  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('gzip');
    const stream = new Blob([encoded]).stream().pipeThrough(cs);
    const compressedBlob = await new Response(stream).blob();
    triggerBlobDownload(compressedBlob, `${detail.articleId}.package.json.gz`);
    return;
  }

  // Fallback if browser lacks CompressionStream
  const fallbackBlob = new Blob([encoded], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(fallbackBlob, `${detail.articleId}.package.json`);
}

export function exportArticleTimelineJson(detail: ArticleDetail): void {
  const timeline = detail.audioTimeline || {};
  const blob = new Blob([JSON.stringify(timeline, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, `${detail.articleId}_audio_timeline.json`);
}

export function exportResourceJson(articleId: string, filenameSuffix: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, `${articleId}_${filenameSuffix}.json`);
}

export function buildSentenceTranslationsFromAst(
  astInput: unknown,
  existing?: SentenceTranslations | null,
  preferMockForMethodsOverEffort = false
): SentenceTranslations | null {
  const astCheck = validateArticleAST(astInput);
  if (!astCheck.success) return null;
  const ast: ArticleAST = astCheck.data;

  const existingMap = new Map<string, SentenceTranslation>();
  if (existing?.items) {
    for (const item of existing.items) {
      existingMap.set(item.sentenceId, item);
    }
  }

  const mockMap = new Map<string, SentenceTranslation>();
  if (preferMockForMethodsOverEffort) {
    for (const item of mockRepository.getSentenceTranslations().items) {
      mockMap.set(item.sentenceId, item);
    }
  }

  const items: SentenceTranslation[] = [];
  for (const para of ast.content) {
    for (const sentence of para.content) {
      const matched = existingMap.get(sentence.id) ?? mockMap.get(sentence.id);
      items.push({
        sentenceId: sentence.id,
        translation: matched?.translation ?? '',
        ...(matched?.literalNote ? { literalNote: matched.literalNote } : {}),
      });
    }
  }

  return {
    schemaVersion: '1.0',
    articleId: ast.articleId,
    articleVersionId: ast.articleVersionId,
    language: 'zh-CN',
    items,
  };
}

export function isMethodsOverEffortAst(astInput: unknown): boolean {
  const astCheck = validateArticleAST(astInput);
  if (!astCheck.success) return false;
  const ast = astCheck.data;
  if (ast.articleId === 'methods-over-effort') return true;
  if (ast.title.toLowerCase().includes('methods over effort')) return true;
  const firstSentenceText = ast.content[0]?.content[0]?.content.map((c) => c.text).join('').trim() || '';
  return firstSentenceText.startsWith('In the pursuit of success');
}

export function exportArticleSentenceTranslationsJson(detail: ArticleDetail): boolean {
  const data =
    detail.sentenceTranslations ??
    (isMethodsOverEffortAst(detail.articleAst)
      ? buildSentenceTranslationsFromAst(detail.articleAst, null, true)
      : buildSentenceTranslationsFromAst(detail.articleAst, null, false));
  if (!data) return false;
  exportResourceJson(detail.articleId, 'sentence_translations', data);
  return true;
}

export function exportArticleVtt(detail: ArticleDetail): void {
  const timeline = detail.audioTimeline as { cues?: AudioCue[] } | null;
  const cues = Array.isArray(timeline?.cues) ? timeline.cues : [];
  const lines = ['WEBVTT', ''];
  cues.forEach((cue, idx) => {
    if (typeof cue.startMs === 'number' && typeof cue.endMs === 'number' && cue.endMs > cue.startMs) {
      lines.push(`${idx + 1} (${cue.sentenceId || cue.segmentKey})`);
      lines.push(`${formatVttTimestamp(cue.startMs)} --> ${formatVttTimestamp(cue.endMs)}`);
      lines.push(cue.text || '');
      lines.push('');
    }
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/vtt;charset=utf-8' });
  triggerBlobDownload(blob, `${detail.articleId}.vtt`);
}

const FILE_ROLE_PATTERNS: { key: keyof ImportEightResourcesInput; label: string; patterns: RegExp[]; optional?: boolean }[] = [
  { key: 'articleAst', label: 'article_ast.json', patterns: [/article[_-]?ast/i, /ast\.json$/i] },
  { key: 'audioTimeline', label: 'audio_timeline.json', patterns: [/audio[_-]?timeline/i, /timeline\.json$/i] },
  { key: 'structure', label: 'structure_mindmap.json', patterns: [/structure/i, /mindmap/i] },
  { key: 'vocabDictionary', label: 'vocab_dictionary.json', patterns: [/vocab/i, /dictionary/i] },
  { key: 'patterns', label: 'patterns.json', patterns: [/pattern/i] },
  { key: 'difficultSentences', label: 'difficult_sentences.json', patterns: [/difficult/i] },
  { key: 'clozeExercises', label: 'cloze_exercises.json', patterns: [/cloze/i] },
  { key: 'readingQuiz', label: 'reading_quiz.json', patterns: [/reading[_-]?quiz/i, /quiz/i] },
  { key: 'sentenceTranslations', label: 'sentence_translations.json', patterns: [/sentence[_-]?translations?/i, /translations?[_-]?mock/i], optional: true },
];

export interface ParsedDirectoryImport {
  matchedKeys: (keyof ImportEightResourcesInput)[];
  missingLabels: string[];
  payload: Partial<ImportEightResourcesInput>;
  warnings: string[];
}

export async function parseEightResourceFiles(fileList: FileList | File[]): Promise<ParsedDirectoryImport> {
  const files = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.json'));
  const payload: Partial<ImportEightResourcesInput> = {};
  const matchedKeys: (keyof ImportEightResourcesInput)[] = [];
  const warnings: string[] = [];

  for (const file of files) {
    let parsed: unknown;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch (e) {
      warnings.push(`文件 ${file.name} 不是合法 JSON：${e instanceof Error ? e.message : String(e)}`);
      continue;
    }

    // Check if it is an all-in-one bundle file
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      ('article_ast' in parsed || 'articleAst' in parsed) &&
      ('audio_timeline' in parsed || 'audioTimeline' in parsed)
    ) {
      const bundle = parsed as Record<string, unknown>;
      if (bundle.article_ast || bundle.articleAst) {
        payload.articleAst = (bundle.article_ast || bundle.articleAst) as Record<string, unknown>;
        matchedKeys.push('articleAst');
      }
      if (bundle.audio_timeline || bundle.audioTimeline) {
        payload.audioTimeline = (bundle.audio_timeline || bundle.audioTimeline) as Record<string, unknown>;
        matchedKeys.push('audioTimeline');
      }
      if (bundle.structure_mindmap || bundle.structureMindmap || bundle.structure) {
        payload.structure = (bundle.structure_mindmap || bundle.structureMindmap || bundle.structure) as Record<string, unknown>;
        matchedKeys.push('structure');
      }
      if (bundle.vocab_dictionary !== undefined || bundle.vocabDictionary !== undefined) {
        payload.vocabDictionary = bundle.vocab_dictionary ?? bundle.vocabDictionary;
        matchedKeys.push('vocabDictionary');
      }
      if (bundle.patterns !== undefined) {
        payload.patterns = bundle.patterns;
        matchedKeys.push('patterns');
      }
      if (bundle.difficult_sentences !== undefined || bundle.difficultSentences !== undefined) {
        payload.difficultSentences = bundle.difficult_sentences ?? bundle.difficultSentences;
        matchedKeys.push('difficultSentences');
      }
      if (bundle.cloze_exercises !== undefined || bundle.clozeExercises !== undefined) {
        payload.clozeExercises = bundle.cloze_exercises ?? bundle.clozeExercises;
        matchedKeys.push('clozeExercises');
      }
      if (bundle.reading_quiz !== undefined || bundle.readingQuiz !== undefined) {
        payload.readingQuiz = bundle.reading_quiz ?? bundle.readingQuiz;
        matchedKeys.push('readingQuiz');
      }
      if (bundle.sentence_translations !== undefined || bundle.sentenceTranslations !== undefined) {
        payload.sentenceTranslations = (bundle.sentence_translations ??
          bundle.sentenceTranslations) as ImportEightResourcesInput['sentenceTranslations'];
        matchedKeys.push('sentenceTranslations');
      }
      continue;
    }

    // Match individual file roles by filename (check sentence_translations before generic patterns)
    for (const rule of FILE_ROLE_PATTERNS) {
      if (rule.patterns.some((re) => re.test(file.name))) {
        (payload as Record<string, unknown>)[rule.key] = parsed;
        if (!matchedKeys.includes(rule.key)) {
          matchedKeys.push(rule.key);
        }
        break;
      }
    }
  }

  const missingLabels = FILE_ROLE_PATTERNS.filter((r) => !r.optional && !matchedKeys.includes(r.key)).map((r) => r.label);
  return { matchedKeys, missingLabels, payload, warnings };
}
