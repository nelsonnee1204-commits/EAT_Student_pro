/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DictionaryResult, DictionaryDefinition } from '../types/dictionary';
import { getBrowserSpeechSynthesis } from './platform';
import { vocabDictionary } from '../data/articleData';
import { resolveVocabEntry } from '../utils/vocabLookup';

// In-memory cache for fast lookup during user session
const memoryCache = new Map<string, DictionaryResult>();

export class DictionaryService {
  /**
   * Clears in-memory lookup cache when switching active articles
   */
  public clearCache(): void {
    memoryCache.clear();
  }

  /**
   * Cleans highlighted text into a pure English word/stem
   */
  public cleanWord(rawText: string): string {
    if (!rawText) return '';
    // Strip quotes, punctuation, brackets, whitespace
    const cleaned = rawText
      .trim()
      .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '')
      .replace(/[.,/#!$%^&*;:{}=\-_`~()?"'“”‘’]/g, '');
    return cleaned;
  }

  /**
   * Find matching local article vocab by word string (supports inflected/plural forms)
   */
  private findLocalVocab(word: string) {
    return resolveVocabEntry(vocabDictionary, { surfaceText: word })?.item || null;
  }

  /**
   * Look up a word from the Dictionary API, enhanced with local context and Chinese translation
   */
  public async lookupWord(
    word: string,
    contextSentence?: string,
    onUpdate?: (updated: DictionaryResult) => void
  ): Promise<DictionaryResult> {
    const clean = this.cleanWord(word);
    if (!clean) {
      throw new Error('Invalid word selection');
    }

    const lower = clean.toLowerCase();
    if (memoryCache.has(lower)) {
      const cached = memoryCache.get(lower)!;
      const result: DictionaryResult = {
        ...cached,
        contextSentence: contextSentence || cached.contextSentence,
      };
      if (!result.chineseDefinition && !result.chinese && onUpdate) {
        void this.enrichWithChineseTranslation(lower, result, false, onUpdate);
      }
      return result;
    }

    const localVocab = this.findLocalVocab(clean);

    // Initial fallback constructed from local vocab if matched
    const initialResult: DictionaryResult = {
      word: clean,
      phonetic: localVocab?.phonetic || `/${lower}/`,
      primaryDefinition: localVocab?.englishDef || `Looking up definition for "${clean}"...`,
      primaryExample: localVocab?.exampleSentence || (contextSentence ? contextSentence : undefined),
      chinese: localVocab?.chinese,
      chineseDefinition: localVocab?.chinese,
      meanings: localVocab
        ? [
            {
              partOfSpeech: localVocab.pos.replace('.', ''),
              definition: localVocab.englishDef,
              example: localVocab.exampleSentence,
            },
          ]
        : [],
      source: localVocab ? 'local' : 'api',
      contextSentence,
    };

    try {
      // Query standard dictionary API with a timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);

      const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(lower)}`, {
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data) && data.length > 0) {
          const entry = data[0];

          // Extract best phonetic
          let phoneticText = entry.phonetic || '';
          let audioUrl: string | undefined = undefined;

          if (Array.isArray(entry.phonetics)) {
            for (const p of entry.phonetics) {
              if (!phoneticText && p.text) {
                phoneticText = p.text;
              }
              if (p.audio && !audioUrl) {
                audioUrl = p.audio;
              }
            }
          }

          // Extract meanings
          const meanings: DictionaryDefinition[] = [];
          let apiPrimaryDef = '';
          let apiPrimaryExample = '';

          if (Array.isArray(entry.meanings)) {
            for (const m of entry.meanings) {
              const pos = m.partOfSpeech || 'word';
              if (Array.isArray(m.definitions)) {
                for (const def of m.definitions) {
                  if (def.definition) {
                    if (!apiPrimaryDef) {
                      apiPrimaryDef = def.definition;
                    }
                    if (!apiPrimaryExample && def.example) {
                      apiPrimaryExample = def.example;
                    }
                    meanings.push({
                      partOfSpeech: pos,
                      definition: def.definition,
                      example: def.example,
                      synonyms: def.synonyms || [],
                    });
                  }
                }
              }
            }
          }

          const finalDef = apiPrimaryDef || localVocab?.englishDef || 'Definition unavailable';
          const needsTranslation = !localVocab?.chinese || Boolean(apiPrimaryDef);
          const finalResult: DictionaryResult = {
            word: entry.word || clean,
            phonetic: phoneticText || localVocab?.phonetic || `/${lower}/`,
            audioUrl: audioUrl,
            meanings: meanings.length > 0 ? meanings.slice(0, 4) : initialResult.meanings,
            primaryDefinition: finalDef,
            primaryExample: apiPrimaryExample || localVocab?.exampleSentence || contextSentence,
            chinese: localVocab?.chinese,
            chineseDefinition: localVocab?.chinese,
            isTranslating: needsTranslation,
            contextSentence,
            source: localVocab ? 'hybrid' : 'api',
          };

          if (needsTranslation) {
            if (onUpdate) {
              memoryCache.set(lower, finalResult);
              void this.enrichWithChineseTranslation(lower, finalResult, Boolean(apiPrimaryDef), onUpdate);
              return finalResult;
            }
            return await this.enrichWithChineseTranslation(lower, finalResult, Boolean(apiPrimaryDef));
          }

          memoryCache.set(lower, finalResult);
          return finalResult;
        }
      }
    } catch {
      // In case of network error, rate limit or offline mode, fall back smoothly
      console.warn(`[DictionaryService] Live API lookup timed out or failed for "${clean}", using fallback.`);
    }

    // If API failed but we have local vocab or sentence context
    if (localVocab) {
      memoryCache.set(lower, initialResult);
      return initialResult;
    }

    // Default graceful fallback (still translate the word itself for Chinese gloss)
    const fallbackResult: DictionaryResult = {
      word: clean,
      phonetic: `/${lower}/`,
      primaryDefinition: `A key vocabulary term highlighted from the text.`,
      primaryExample: contextSentence || `"${clean}" as used in the article.`,
      meanings: [
        {
          partOfSpeech: 'word',
          definition: `Term selected in reading context.`,
          example: contextSentence,
        },
      ],
      isTranslating: true,
      contextSentence,
      source: 'local',
    };

    if (onUpdate) {
      memoryCache.set(lower, fallbackResult);
      void this.enrichWithChineseTranslation(lower, fallbackResult, false, onUpdate);
      return fallbackResult;
    }

    return await this.enrichWithChineseTranslation(lower, fallbackResult, false);
  }

  private async enrichWithChineseTranslation(
    cacheKey: string,
    base: DictionaryResult,
    hasApiDefinition: boolean,
    onUpdate?: (updated: DictionaryResult) => void
  ): Promise<DictionaryResult> {
    const pos = base.meanings?.[0]?.partOfSpeech || '';
    const translated = await this.translateToChinese({
      word: base.word,
      partOfSpeech: pos,
      definition: hasApiDefinition ? base.primaryDefinition : undefined,
      contextSentence: base.contextSentence,
    });

    const enriched: DictionaryResult = {
      ...base,
      chinese: base.chinese || translated.wordChinese || undefined,
      chineseDefinition: translated.definitionChinese || base.chineseDefinition || translated.wordChinese || undefined,
      isTranslating: false,
    };

    memoryCache.set(cacheKey, enriched);
    onUpdate?.(enriched);
    return enriched;
  }

  private async translateToChinese(params: {
    word: string;
    partOfSpeech?: string;
    definition?: string;
    contextSentence?: string;
  }): Promise<{ wordChinese: string; definitionChinese: string }> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const resp = await fetch('/api/dictionary/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (resp.ok) {
        const json = (await resp.json()) as {
          wordChinese?: string;
          definitionChinese?: string;
        };
        const wordChinese = (json.wordChinese || '').trim();
        const definitionChinese = (json.definitionChinese || '').trim();
        if (wordChinese || definitionChinese) {
          return { wordChinese, definitionChinese };
        }
      }
    } catch {
      // Fall through to client-side public fallback
    }

    const [wordCn, defCn] = await Promise.all([
      this.translateWithMyMemory(params.word),
      params.definition ? this.translateWithMyMemory(params.definition) : Promise.resolve(''),
    ]);
    return {
      wordChinese: wordCn || defCn,
      definitionChinese: defCn || wordCn,
    };
  }

  private async translateWithMyMemory(text: string): Promise<string> {
    const trimmed = text.trim();
    if (!trimmed) return '';
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(trimmed)}&langpair=en|zh-CN`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (!resp.ok) return '';
      const json = (await resp.json()) as {
        responseData?: { translatedText?: string };
      };
      const translated = (json.responseData?.translatedText || '').trim();
      if (!translated || /MYMEMORY WARNING/i.test(translated)) {
        return '';
      }
      return translated;
    } catch {
      return '';
    }
  }

  /**
   * Pronounce word using audioUrl or SpeechSynthesis
   */
  public pronounceWord(word: string, audioUrl?: string): Promise<boolean> {
    return new Promise((resolve) => {
      if (audioUrl) {
        try {
          const audio = new Audio(audioUrl);
          audio.onended = () => resolve(true);
          audio.onerror = () => {
            this.speakWithSpeechSynthesis(word).then(resolve);
          };
          audio.play().catch(() => {
            this.speakWithSpeechSynthesis(word).then(resolve);
          });
          return;
        } catch {
          // Fall through
        }
      }

      this.speakWithSpeechSynthesis(word).then(resolve);
    });
  }

  private speakWithSpeechSynthesis(word: string): Promise<boolean> {
    return new Promise((resolve) => {
      const synth = getBrowserSpeechSynthesis();
      if (!synth) {
        resolve(false);
        return;
      }

      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.lang = 'en-US';
      utterance.rate = 0.9;
      utterance.onend = () => resolve(true);
      utterance.onerror = () => resolve(false);

      synth.speak(utterance);
    });
  }
}

export const dictionaryService = new DictionaryService();
