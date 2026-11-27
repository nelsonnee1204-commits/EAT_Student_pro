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

export async function requestGenerateLessonResources(params: {
  englishText: string;
  chineseText?: string;
  articleTitle?: string;
  audioFile: File;
  clientDurationMs?: number | null;
}): Promise<GeneratedLessonClientResult> {
  const audioBuffer = await params.audioFile.arrayBuffer();
  const audioBase64 = arrayBufferToRawBase64(audioBuffer);

  const response = await fetch('/api/lesson/generate-resources', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      englishText: params.englishText,
      chineseText: params.chineseText || '',
      articleTitle: params.articleTitle || '',
      audioFilename: params.audioFile.name || 'audio.m4a',
      audioBase64,
      clientDurationMs: params.clientDurationMs ?? null,
    }),
  });

  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Keep empty
  }

  if (!response.ok) {
    const errMsg =
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : `生成失败 (HTTP ${response.status})`;
    throw new Error(errMsg);
  }

  return parsed as unknown as GeneratedLessonClientResult;
}

export function toImportEightResourcesInput(
  generated: GeneratedLessonClientResult
): ImportEightResourcesInput {
  return {
    articleAst: generated.resources.article_ast as unknown as Record<string, unknown>,
    audioTimeline: generated.resources.audio_timeline as unknown as Record<string, unknown>,
    structure: generated.resources.structure_mindmap as unknown as Record<string, unknown>,
    vocabDictionary: generated.resources.vocab_dictionary,
    patterns: generated.resources.patterns,
    difficultSentences: generated.resources.difficult_sentences,
    clozeExercises: generated.resources.cloze_exercises,
    readingQuiz: generated.resources.reading_quiz,
    sentenceTranslations: generated.resources.sentence_translations,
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
  const zip = new JSZip();
  const folder = zip.folder(generated.folderName) || zip;

  const { resources } = generated;
  folder.file('article_ast.json', JSON.stringify(resources.article_ast, null, 2));
  folder.file('structure_mindmap.json', JSON.stringify(resources.structure_mindmap, null, 2));
  folder.file('vocab_dictionary.json', JSON.stringify(resources.vocab_dictionary, null, 2));
  folder.file('difficult_sentences.json', JSON.stringify(resources.difficult_sentences, null, 2));
  folder.file('patterns.json', JSON.stringify(resources.patterns, null, 2));
  folder.file('cloze_exercises.json', JSON.stringify(resources.cloze_exercises, null, 2));
  folder.file('reading_quiz.json', JSON.stringify(resources.reading_quiz, null, 2));
  folder.file('audio_timeline.json', JSON.stringify(resources.audio_timeline, null, 2));
  folder.file('sentence_translations.json', JSON.stringify(resources.sentence_translations, null, 2));

  const m4aBytes = await originalAudioFile.arrayBuffer();
  folder.file('audio.m4a', m4aBytes);

  const vocabDir = folder.folder('vocab_audio');
  if (vocabDir) {
    for (const v of generated.vocabAudioFiles) {
      if (v.base64 && v.source !== 'failed') {
        vocabDir.file(v.filename, base64ToUint8Array(v.base64));
      }
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const zipFilename = `${generated.folderName}_eat_resources.zip`;
  triggerBlobDownload(blob, zipFilename);
  return zipFilename;
}

export async function downloadVocabAudioOnlyZip(
  generated: GeneratedLessonClientResult
): Promise<string> {
  const zip = new JSZip();
  const vocabDir = zip.folder(`${generated.folderName}_vocab_audio`) || zip;
  for (const v of generated.vocabAudioFiles) {
    if (v.base64 && v.source !== 'failed') {
      vocabDir.file(v.filename, base64ToUint8Array(v.base64));
    }
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const zipFilename = `${generated.folderName}_vocab_audio.zip`;
  triggerBlobDownload(blob, zipFilename);
  return zipFilename;
}
