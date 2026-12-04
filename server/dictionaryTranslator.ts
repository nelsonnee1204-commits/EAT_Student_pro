/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThinkingLevel } from '@google/genai';
import {
  generateContentResilient,
  hasGeminiApiKey,
  parseJsonResponse,
  requireGeminiClient,
} from './geminiClient.ts';

export interface TranslateDictionaryRequest {
  word: string;
  partOfSpeech?: string;
  definition?: string;
  contextSentence?: string;
}

export interface TranslateDictionaryResponse {
  wordChinese: string;
  definitionChinese: string;
  source: 'gemini' | 'mymemory';
}

const MAX_CACHE_ENTRIES = 2000;
const translationCache = new Map<string, TranslateDictionaryResponse>();

function buildCacheKey(req: TranslateDictionaryRequest): string {
  return [
    req.word.trim().toLowerCase(),
    (req.partOfSpeech || '').trim().toLowerCase(),
    (req.definition || '').trim().slice(0, 180),
  ].join('::');
}

function setCachedTranslation(key: string, value: TranslateDictionaryResponse): void {
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey !== undefined) {
      translationCache.delete(oldestKey);
    }
  }
  translationCache.set(key, value);
}

async function translateWithMyMemory(text: string): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(trimmed)}&langpair=en|zh-CN`;
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return '';
    const json = (await resp.json()) as {
      responseData?: { translatedText?: string };
      responseStatus?: number;
    };
    const translated = (json.responseData?.translatedText || '').trim();
    if (!translated || /MYMEMORY WARNING/i.test(translated)) {
      return '';
    }
    return translated;
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export async function translateDictionaryEntry(
  rawReq: TranslateDictionaryRequest
): Promise<TranslateDictionaryResponse> {
  const word = (rawReq.word || '').trim().slice(0, 80);
  const partOfSpeech = (rawReq.partOfSpeech || '').trim().slice(0, 32);
  const definition = (rawReq.definition || '').trim().slice(0, 500);
  const contextSentence = (rawReq.contextSentence || '').trim().slice(0, 400);

  if (!word) {
    throw new Error('请提供需要翻译的英文词条 (word)。');
  }

  const cacheKey = buildCacheKey({ word, partOfSpeech, definition });
  const cached = translationCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (hasGeminiApiKey()) {
    try {
      const ai = requireGeminiClient();
      const prompt = [
        '你是一名面向中国中小学生的权威英汉词典编辑。请根据英文单词、词性、英文释义（以及可选原文例句），给出准确、地道、简洁的汉语翻译。',
        '请严格返回 JSON 对象，包含两个字符串字段：',
        '1. "wordChinese": 简明词性缩写 + 核心中文词义（例如："v. 优先处理；给予优先权" 或 "n. 保持力，记忆力"），不超过 24 个汉字。',
        '2. "definitionChinese": 对给定 English Definition 的流畅准确汉语翻译；若未提供英文释义，则结合词条与语境给出简明中文释义。',
        '',
        `Word: ${word}`,
        partOfSpeech ? `Part of Speech: ${partOfSpeech}` : '',
        definition ? `English Definition: ${definition}` : '',
        contextSentence ? `Context Sentence: ${contextSentence}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const resp = await generateContentResilient(
        ai,
        {
          model: 'gemini-3.1-flash-lite',
          timeoutMs: 8000,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        },
        'dictionary.translate'
      );

      const parsed = parseJsonResponse<{
        wordChinese?: string;
        definitionChinese?: string;
      }>(resp.text, 'dictionary.translate');

      const wordChinese = (parsed.wordChinese || '').trim();
      const definitionChinese = (parsed.definitionChinese || '').trim();
      if (definitionChinese || wordChinese) {
        const result: TranslateDictionaryResponse = {
          wordChinese: wordChinese || definitionChinese,
          definitionChinese: definitionChinese || wordChinese,
          source: 'gemini',
        };
        setCachedTranslation(cacheKey, result);
        return result;
      }
    } catch (err) {
      console.warn(
        '[dictionaryTranslator] Gemini translation failed, falling back to MyMemory:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  const [wordCn, defCn] = await Promise.all([
    translateWithMyMemory(word),
    definition ? translateWithMyMemory(definition) : Promise.resolve(''),
  ]);

  const fallback: TranslateDictionaryResponse = {
    wordChinese: wordCn || defCn,
    definitionChinese: defCn || wordCn,
    source: 'mymemory',
  };

  if (fallback.definitionChinese || fallback.wordChinese) {
    setCachedTranslation(cacheKey, fallback);
  }
  return fallback;
}
