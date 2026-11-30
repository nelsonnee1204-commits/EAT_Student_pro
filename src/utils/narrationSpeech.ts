/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type NarrationPaceMode = 'slow' | 'normal';

export interface NarrationSpeechChunk {
  text: string;
  lang: 'zh-CN' | 'en-US';
  pauseAfterMs: number;
}

const MAJOR_BREAK_RE = /^(?:[。！？!?]+|——+|……+|\.{3,})$/;
const MEDIUM_BREAK_RE = /^[：；:;]$/;
const MINOR_BREAK_RE = /^[，,、]$/;

const CLAUSE_SPLIT_RE = /(——+|……+|\.{3,}|[。！？!?；：，,;:])/g;
const ENGLISH_SPAN_RE = /[A-Za-z][A-Za-z0-9'’-]*(?:\s+[A-Za-z][A-Za-z0-9'’-]*)*/g;

function cleanSpokenChunkText(raw: string): string {
  return raw
    .replace(/[“”"「」『』（）()【】\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitEnglishAndChinese(
  clauseText: string,
  trailingBreakMs: number,
  pace: NarrationPaceMode
): NarrationSpeechChunk[] {
  const bilingualGapMs = pace === 'slow' ? 360 : 180;
  const cleaned = cleanSpokenChunkText(clauseText);
  if (!cleaned) return [];

  const chunks: NarrationSpeechChunk[] = [];
  let cursor = 0;
  ENGLISH_SPAN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = ENGLISH_SPAN_RE.exec(cleaned)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (start > cursor) {
      const zhText = cleanSpokenChunkText(cleaned.slice(cursor, start));
      if (zhText) {
        chunks.push({
          text: zhText,
          lang: 'zh-CN',
          pauseAfterMs: bilingualGapMs,
        });
      }
    }
    const enText = cleanSpokenChunkText(match[0]);
    if (enText) {
      chunks.push({
        text: enText,
        lang: 'en-US',
        pauseAfterMs: bilingualGapMs,
      });
    }
    cursor = end;
  }

  if (cursor < cleaned.length) {
    const tailZh = cleanSpokenChunkText(cleaned.slice(cursor));
    if (tailZh) {
      chunks.push({
        text: tailZh,
        lang: 'zh-CN',
        pauseAfterMs: bilingualGapMs,
      });
    }
  }

  if (chunks.length > 0) {
    chunks[chunks.length - 1].pauseAfterMs = Math.max(
      chunks[chunks.length - 1].pauseAfterMs,
      trailingBreakMs
    );
  }

  return chunks;
}

/**
 * Splits bilingual (Chinese + English) narration text into language-tagged
 * sense-group chunks with explicit inter-clause and bilingual transition pauses.
 */
export function parseNarrationSpeechChunks(
  narrationText: string,
  pace: NarrationPaceMode = 'slow'
): NarrationSpeechChunk[] {
  const raw = (narrationText || '').trim();
  if (!raw) return [];

  const majorPause = pace === 'slow' ? 760 : 380;
  const mediumPause = pace === 'slow' ? 540 : 280;
  const minorPause = pace === 'slow' ? 420 : 210;
  const stepEndPause = pace === 'slow' ? 920 : 480;

  const tokens = raw.split(CLAUSE_SPLIT_RE);
  const allChunks: NarrationSpeechChunk[] = [];

  for (let i = 0; i < tokens.length; i += 2) {
    const segment = tokens[i] || '';
    const delimiter = tokens[i + 1] || '';

    let breakMs = 0;
    if (delimiter) {
      if (MAJOR_BREAK_RE.test(delimiter)) {
        breakMs = majorPause;
      } else if (MEDIUM_BREAK_RE.test(delimiter)) {
        breakMs = mediumPause;
      } else if (MINOR_BREAK_RE.test(delimiter)) {
        breakMs = minorPause;
      }
    }

    // If a punctuation/pause marker follows an empty segment (e.g. "：——"),
    // boost the previous chunk's trailing pause instead of creating a dead chunk.
    if (!cleanSpokenChunkText(segment)) {
      if (breakMs > 0 && allChunks.length > 0) {
        allChunks[allChunks.length - 1].pauseAfterMs = Math.max(
          allChunks[allChunks.length - 1].pauseAfterMs,
          breakMs
        );
      }
      continue;
    }

    const parsed = splitEnglishAndChinese(segment, breakMs, pace);
    allChunks.push(...parsed);
  }

  if (allChunks.length > 0) {
    allChunks[allChunks.length - 1].pauseAfterMs = stepEndPause;
  }

  return allChunks;
}

export function getSpeechSynthesisRate(pace: NarrationPaceMode): number {
  // Previously 1.08; slowing by ~1.5x yields 0.72 for calm pedagogical delivery.
  return pace === 'slow' ? 0.72 : 1.0;
}

/**
 * Estimates total step duration (including spoken chunks, bilingual gaps, and inter-step pause).
 */
export function estimateNarrationDurationMs(
  narrationText: string,
  pace: NarrationPaceMode = 'slow'
): number {
  const chunks = parseNarrationSpeechChunks(narrationText, pace);
  if (chunks.length === 0) {
    return pace === 'slow' ? 5400 : 3600;
  }

  const zhCharMs = pace === 'slow' ? 295 : 200;
  const enWordMs = pace === 'slow' ? 490 : 330;
  const chunkSetupMs = pace === 'slow' ? 140 : 90;

  let totalMs = 0;
  for (const chunk of chunks) {
    if (chunk.lang === 'en-US') {
      const wordCount = Math.max(1, chunk.text.split(/\s+/).filter(Boolean).length);
      totalMs += wordCount * enWordMs + chunkSetupMs + chunk.pauseAfterMs;
    } else {
      const charCount = Math.max(1, chunk.text.replace(/\s+/g, '').length);
      totalMs += charCount * zhCharMs + chunkSetupMs + chunk.pauseAfterMs;
    }
  }

  const minFloor = pace === 'slow' ? 5400 : 3600;
  const maxCeil = pace === 'slow' ? 18000 : 12000;
  return Math.max(minFloor, Math.min(maxCeil, Math.round(totalMs)));
}
