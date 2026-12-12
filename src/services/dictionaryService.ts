/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DictionaryResult, DictionaryDefinition, DictionaryPolyphoneGroup } from '../types/dictionary';
import { vocabDictionary } from '../data/articleData';
import { resolveVocabEntry } from '../utils/vocabLookup';
import { cloudDictService, type CloudDictEntry } from './cloudDictService';
import { speechEngine } from './vocabService';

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
      .replace(/^[^a-zA-Z0-9\u00C0-\u024F]+|[^a-zA-Z0-9\u00C0-\u024F]+$/g, '')
      .replace(/[.,/#!$%^&*;:{}=\-_`~()?"'“”‘’]/g, '');
    return cleaned;
  }

  private buildCloudDictionaryResult(
    entry: CloudDictEntry,
    audioUrls: string[],
    source: 'cloud-l2' | 'cloud-l3',
    queriedWord: string,
    contextSentence?: string
  ): DictionaryResult {
    const posParts = (entry.pos || '').split('|').map((s) => s.trim());
    const ipaParts = (entry.phonetic || '').split('|').map((s) => s.trim());
    const zhParts = (entry.chinese || '').split('|').map((s) => s.trim());
    const enParts = (entry.englishDef || '').split('|').map((s) => s.trim());
    const colParts = (entry.collocation || '').split('|').map((s) => s.trim());

    const isPolyphone = entry.isPolyphone && (ipaParts.length > 1 || posParts.length > 1);
    const polyphoneGroups: DictionaryPolyphoneGroup[] | undefined = isPolyphone
      ? [0, 1].map((idx) => ({
          pos: posParts[idx] || posParts[0] || '',
          phonetic: ipaParts[idx] || ipaParts[0] || '',
          chinese: zhParts[idx] || zhParts[0] || '',
          englishDef: enParts[idx] || enParts[0] || '',
          collocation: colParts[idx] || colParts[0] || '',
          audioUrl: audioUrls[idx] || audioUrls[0],
        }))
      : undefined;

    const meanings: DictionaryDefinition[] = isPolyphone
      ? (polyphoneGroups || []).map((g) => ({
          partOfSpeech: g.pos.replace(/\.$/, '') || 'word',
          definition: g.englishDef || entry.englishDef,
          example: entry.exampleSentence || undefined,
        }))
      : [
          {
            partOfSpeech: (entry.pos || 'word').replace(/\.$/, ''),
            definition: entry.englishDef || entry.chinese,
            example: entry.exampleSentence || undefined,
          },
        ];

    const resolvedLemma =
      entry.lemma.toLowerCase() !== queriedWord.toLowerCase() ? entry.lemma : undefined;

    return {
      word: entry.lemma,
      vocabId: entry.vocabId,
      resolvedLemma,
      level: entry.level || undefined,
      phonetic: entry.phonetic || `/${entry.lemma.toLowerCase()}/`,
      audioUrl: audioUrls[0],
      audioUrls,
      isPolyphone,
      polyphoneGroups,
      collocation: entry.collocation || undefined,
      meanings,
      primaryDefinition: enParts[0] || entry.englishDef || entry.chinese,
      primaryExample: entry.exampleSentence || contextSentence,
      chinese: entry.chinese,
      chineseDefinition: entry.chinese,
      isTranslating: false,
      contextSentence,
      source,
    };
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
    const cloudL2 = cloudDictService.lookupCloudLexicon(clean, localVocab?.id);

    // L1: Active article vocabDictionary hit (enriched with latest Cloud OSS audio URLs if available)
    if (localVocab) {
      const localAudioUrls = cloudL2?.audioUrls || [];
      const localResult: DictionaryResult = {
        word: localVocab.word || clean,
        vocabId: localVocab.id,
        resolvedLemma:
          localVocab.word && localVocab.word.toLowerCase() !== clean.toLowerCase()
            ? localVocab.word
            : undefined,
        phonetic: localVocab.phonetic || cloudL2?.entry.phonetic || `/${lower}/`,
        audioUrl: localAudioUrls[0],
        audioUrls: localAudioUrls,
        isPolyphone: cloudL2?.entry.isPolyphone,
        polyphoneGroups: cloudL2?.entry.isPolyphone
          ? this.buildCloudDictionaryResult(cloudL2.entry, localAudioUrls, 'cloud-l2', clean, contextSentence)
              .polyphoneGroups
          : undefined,
        collocation: localVocab.collocation || cloudL2?.entry.collocation,
        primaryDefinition: localVocab.englishDef || cloudL2?.entry.englishDef || '',
        primaryExample: localVocab.exampleSentence || cloudL2?.entry.exampleSentence || contextSentence,
        chinese: localVocab.chinese || cloudL2?.entry.chinese,
        chineseDefinition: localVocab.chinese || cloudL2?.entry.chinese,
        meanings: [
          {
            partOfSpeech: localVocab.pos.replace('.', ''),
            definition: localVocab.englishDef || cloudL2?.entry.englishDef || '',
            example: localVocab.exampleSentence,
          },
        ],
        source: 'local',
        contextSentence,
      };
      memoryCache.set(lower, localResult);
      return localResult;
    }

    // L2: Local IndexedDB 7,070-word Cloud Core Dictionary (0ms offline hit!)
    if (cloudL2) {
      const cloudResult = this.buildCloudDictionaryResult(
        cloudL2.entry,
        cloudL2.audioUrls,
        'cloud-l2',
        clean,
        contextSentence
      );
      memoryCache.set(lower, cloudResult);
      return cloudResult;
    }

    // L3: Backend Online Dictionary (POST /api/dictionary/lookup for extended/out-of-core words)
    const cloudL3 = await cloudDictService.lookupOnlineDictionary(clean, contextSentence);
    if (cloudL3) {
      const onlineResult = this.buildCloudDictionaryResult(
        cloudL3.entry,
        cloudL3.audioUrls,
        'cloud-l3',
        clean,
        contextSentence
      );
      memoryCache.set(lower, onlineResult);
      return onlineResult;
    }

    // Initial fallback constructed when L1/L2/L3 all miss
    const initialResult: DictionaryResult = {
      word: clean,
      phonetic: `/${lower}/`,
      primaryDefinition: `Looking up definition for "${clean}"...`,
      primaryExample: contextSentence ? contextSentence : undefined,
      meanings: [],
      source: 'api',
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

          const finalDef = apiPrimaryDef || 'Definition unavailable';
          const needsTranslation = true;
          const finalResult: DictionaryResult = {
            word: entry.word || clean,
            phonetic: phoneticText || `/${lower}/`,
            audioUrl: audioUrl,
            meanings: meanings.length > 0 ? meanings.slice(0, 4) : initialResult.meanings,
            primaryDefinition: finalDef,
            primaryExample: apiPrimaryExample || contextSentence,
            isTranslating: needsTranslation,
            contextSentence,
            source: 'api',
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
   * Pronounce word using unified AudioPronounceEngine (CacheStorage -> OSS CDN -> fallback)
   */
  public pronounceWord(
    word: string,
    audioUrl?: string,
    vocabId?: string,
    pronIndex?: 0 | 1
  ): Promise<boolean> {
    return speechEngine.speak(word, 1.0, { vocabId, audioUrl, pronIndex });
  }
}

export const dictionaryService = new DictionaryService();
