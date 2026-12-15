/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import JSZip from 'jszip';
import type {
  ArticleAST,
  AudioTimeline,
  Cloze,
  DifficultSentence,
  Pattern,
  ReadingQuiz,
  SentenceTranslations,
  Structure,
} from '../contracts/backend/contentSchema';
import type { ImportEightResourcesInput } from '../types/workbench';
import {
  arrayBufferToRawBase64,
  triggerBlobDownload,
} from '../utils/workbenchExport';

import { buildDifficultSentencesNarrationScript } from '../utils/difficultNarrationScript';

export interface VocabAudioAssetClient {
  id: string;
  word: string;
  filename: string;
  mimeType: string;
  base64: string;
  source: 'dictvoice_us' | 'dictvoice_uk' | 'gemini_tts' | 'failed';
  sizeBytes: number;
  error?: string;
}

export interface GeneratedLessonClientResult {
  articleId: string;
  articleVersionId: string;
  title: string;
  folderName: string;
  audioFilename: string;
  durationMs: number;
  audioSha256: string;
  alignMethod: string;
  resources: {
    article_ast: ArticleAST;
    structure_mindmap: Structure;
    vocab_dictionary: Record<string, unknown>;
    difficult_sentences: DifficultSentence[];
    patterns: {
      schemaVersion: string;
      articleId: string;
      articleVersionId: string;
      patterns: Pattern[];
    };
    cloze_exercises: Cloze[];
    reading_quiz: ReadingQuiz[];
    audio_timeline: AudioTimeline;
    sentence_translations: SentenceTranslations;
  };
  vocabAudioFiles: VocabAudioAssetClient[];
  difficultNarrationScript?: string;
  difficultNarrationScriptFilename?: string;
  stats: {
    paragraphCount: number;
    sentenceCount: number;
    vocabCount: number;
    vocabAudioOkCount: number;
    difficultCount: number;
    patternCount: number;
    clozeCount: number;
    quizCount: number;
  };
  warnings: string[];
}

export interface LessonGenerationProgress {
  stage: string;
  progressMessage: string;
  elapsedMs: number;
}

export async function parseLessonApiResponse<T = Record<string, unknown>>(
  response: Pick<Response, 'ok' | 'status' | 'text'> & { headers?: Pick<Headers, 'get'> }
): Promise<T> {
  const text = await response.text();
  let parsed: unknown = null;
  let parseError = false;
  try {
    parsed = JSON.parse(text);
  } catch {
    parseError = true;
  }

  if (!response.ok) {
    const errMsg =
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      typeof (parsed as Record<string, unknown>).error === 'string' &&
      ((parsed as Record<string, unknown>).error as string)
        ? ((parsed as Record<string, unknown>).error as string)
        : `生成失败 (HTTP ${response.status})`;
    throw new Error(errMsg);
  }

  if (parseError || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const contentType = response.headers?.get?.('content-type') || 'unknown';
    const preview = text.trim().slice(0, 120).replace(/\s+/g, ' ');
    throw new Error(
      `服务端返回了非 JSON 响应 (HTTP ${response.status}, ${contentType})${
        preview ? `：${preview}` : ''
      }`
    );
  }

  return parsed as T;
}

export function assertValidGeneratedLessonResult(raw: unknown): GeneratedLessonClientResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('生成结果格式异常：服务端未返回有效对象。');
  }
  const obj = raw as Record<string, unknown>;
  const resources = obj.resources;
  if (!resources || typeof resources !== 'object' || Array.isArray(resources)) {
    const serverErr = typeof obj.error === 'string' && obj.error ? `（${obj.error}）` : '';
    throw new Error(`生成结果缺少 resources 数据结构${serverErr}，请重新点击生成。`);
  }
  const resObj = resources as Record<string, unknown>;
  const ast = resObj.article_ast;
  if (
    !ast ||
    typeof ast !== 'object' ||
    Array.isArray(ast) ||
    !Array.isArray((ast as Record<string, unknown>).content)
  ) {
    throw new Error('生成的 article_ast.json 结构不完整或缺失 content 段落数组，请重新生成。');
  }
  return raw as GeneratedLessonClientResult;
}

export async function checkLessonGeneratorHealth(): Promise<{
  ok: boolean;
  geminiConfigured: boolean;
}> {
  const res = await fetch('/api/lesson/generator-health');
  if (!res.ok) {
    return { ok: false, geminiConfigured: false };
  }
  return (await res.json()) as { ok: boolean; geminiConfigured: boolean };
}

interface LessonJobStatusResponse {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  stage?: string;
  progressMessage?: string;
  elapsedMs?: number;
  statusCode?: number;
  error?: string;
  result?: unknown;
}

export type LessonTargetLevelOption = 'auto' | 'none' | '小高' | '初中' | '高中' | '四级' | '六级';
export type LessonGenerationModeOption = 'single' | 'cross_validate';

export async function requestGenerateLessonResources(params: {
  englishText: string;
  chineseText?: string;
  articleTitle?: string;
  audioFile: File;
  clientDurationMs?: number | null;
  targetLevel?: LessonTargetLevelOption;
  generationMode?: LessonGenerationModeOption;
  onProgress?: (progress: LessonGenerationProgress) => void;
}): Promise<GeneratedLessonClientResult> {
  const audioBuffer = await params.audioFile.arrayBuffer();
  const audioBase64 = arrayBufferToRawBase64(audioBuffer);
  const payload = {
    englishText: params.englishText,
    chineseText: params.chineseText || '',
    articleTitle: params.articleTitle || '',
    audioFilename: params.audioFile.name || 'audio.m4a',
    audioBase64,
    clientDurationMs: params.clientDurationMs ?? null,
    targetLevel: params.targetLevel ?? '初中',
    generationMode: params.generationMode ?? 'cross_validate',
  };

  const startResponse = await fetch('/api/lesson/generate-resources/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  // Backward-compatible fallback if an older server only exposes synchronous endpoint
  if (startResponse.status === 404) {
    const syncResponse = await fetch('/api/lesson/generate-resources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const syncParsed = await parseLessonApiResponse<unknown>(syncResponse);
    return assertValidGeneratedLessonResult(syncParsed);
  }

  const startData = await parseLessonApiResponse<{
    jobId?: string;
    stage?: string;
    progressMessage?: string;
  }>(startResponse);

  if (!startData.jobId) {
    throw new Error('服务端未返回有效的生成任务 ID (jobId)。');
  }

  params.onProgress?.({
    stage: startData.stage || 'queued',
    progressMessage:
      startData.progressMessage || '已提交任务，正在初始化服务端教案生成器…',
    elapsedMs: 0,
  });

  const pollDeadline = Date.now() + 420_000;
  let consecutivePollErrors = 0;

  while (Date.now() < pollDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 1500));

    let statusResp: Response;
    try {
      statusResp = await fetch(
        `/api/lesson/generate-resources/status/${encodeURIComponent(startData.jobId)}`
      );
    } catch (networkErr) {
      consecutivePollErrors += 1;
      if (consecutivePollErrors >= 5) {
        throw networkErr instanceof Error ? networkErr : new Error('轮询生成状态网络中断，请重试。');
      }
      continue;
    }

    if (statusResp.status === 404) {
      throw new Error('服务端生成任务已过期或服务已重启，请重新点击生成。');
    }

    let statusData: LessonJobStatusResponse;
    try {
      statusData = await parseLessonApiResponse<LessonJobStatusResponse>(statusResp);
      consecutivePollErrors = 0;
    } catch (pollErr) {
      consecutivePollErrors += 1;
      if (consecutivePollErrors >= 4) {
        throw pollErr;
      }
      continue;
    }

    if (statusData.progressMessage) {
      params.onProgress?.({
        stage: statusData.stage || 'running',
        progressMessage: statusData.progressMessage,
        elapsedMs: statusData.elapsedMs ?? 0,
      });
    }

    if (statusData.status === 'completed') {
      return assertValidGeneratedLessonResult(statusData.result);
    }
    if (statusData.status === 'failed') {
      throw new Error(statusData.error || '生成教案资源失败，请稍后重试。');
    }
  }

  throw new Error('生成教案资源超时（超过 5 分钟），请检查正文长度或稍后重试。');
}

export function toImportEightResourcesInput(
  generated: GeneratedLessonClientResult
): ImportEightResourcesInput {
  const valid = assertValidGeneratedLessonResult(generated);
  return {
    articleAst: valid.resources.article_ast as unknown as Record<string, unknown>,
    audioTimeline: valid.resources.audio_timeline as unknown as Record<string, unknown>,
    structure: valid.resources.structure_mindmap as unknown as Record<string, unknown>,
    vocabDictionary: valid.resources.vocab_dictionary,
    patterns: valid.resources.patterns,
    difficultSentences: valid.resources.difficult_sentences,
    clozeExercises: valid.resources.cloze_exercises,
    readingQuiz: valid.resources.reading_quiz,
    sentenceTranslations: valid.resources.sentence_translations,
  };
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function downloadCompleteLessonZip(
  generated: GeneratedLessonClientResult,
  originalAudioFile: File
): Promise<string> {
  const valid = assertValidGeneratedLessonResult(generated);
  const zip = new JSZip();
  const folder = zip.folder(valid.folderName) || zip;

  const { resources } = valid;
  folder.file('article_ast.json', JSON.stringify(resources.article_ast, null, 2));
  folder.file('structure_mindmap.json', JSON.stringify(resources.structure_mindmap, null, 2));
  folder.file('vocab_dictionary.json', JSON.stringify(resources.vocab_dictionary, null, 2));
  folder.file('difficult_sentences.json', JSON.stringify(resources.difficult_sentences, null, 2));
  folder.file('patterns.json', JSON.stringify(resources.patterns, null, 2));
  folder.file('cloze_exercises.json', JSON.stringify(resources.cloze_exercises, null, 2));
  folder.file('reading_quiz.json', JSON.stringify(resources.reading_quiz, null, 2));
  folder.file('audio_timeline.json', JSON.stringify(resources.audio_timeline, null, 2));
  folder.file('sentence_translations.json', JSON.stringify(resources.sentence_translations, null, 2));

  const scriptContent =
    valid.difficultNarrationScript ||
    buildDifficultSentencesNarrationScript({
      articleId: valid.articleId,
      title: valid.title,
      sentences: resources.difficult_sentences || [],
    });
  const scriptFilename = valid.difficultNarrationScriptFilename || 'difficult_narration_script.md';
  folder.file(scriptFilename, scriptContent);

  const m4aBytes = await originalAudioFile.arrayBuffer();
  folder.file('audio.m4a', m4aBytes);

  const vocabDir = folder.folder('vocab_audio');
  if (vocabDir) {
    for (const v of valid.vocabAudioFiles || []) {
      if (v.base64 && v.source !== 'failed') {
        vocabDir.file(v.filename, base64ToUint8Array(v.base64));
      }
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const zipFilename = `${valid.folderName}_eat_resources.zip`;
  triggerBlobDownload(blob, zipFilename);
  return zipFilename;
}

export function downloadDifficultNarrationScript(generated: GeneratedLessonClientResult): string {
  const scriptContent =
    generated.difficultNarrationScript ||
    buildDifficultSentencesNarrationScript({
      articleId: generated.articleId,
      title: generated.title,
      sentences: generated.resources?.difficult_sentences || [],
    });
  const filename = `${generated.folderName}_${
    generated.difficultNarrationScriptFilename || 'difficult_narration_script.md'
  }`;
  const blob = new Blob([scriptContent], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function downloadVocabAudioOnlyZip(
  generated: GeneratedLessonClientResult
): Promise<string> {
  const zip = new JSZip();
  const vocabDir = zip.folder(`${generated.folderName}_vocab_audio`) || zip;
  for (const v of generated.vocabAudioFiles || []) {
    if (v.base64 && v.source !== 'failed') {
      vocabDir.file(v.filename, base64ToUint8Array(v.base64));
    }
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const zipFilename = `${generated.folderName}_vocab_audio.zip`;
  triggerBlobDownload(blob, zipFilename);
  return zipFilename;
}
