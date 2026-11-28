/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DictionaryResult, DictionaryDefinition } from '../types/dictionary';
import { getBrowserSpeechSynthesis } from './platform';
import { vocabDictionary } from '../data/articleData';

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
   * Find matching local article vocab by word string
   */
  private findLocalVocab(word: string) {
    const lower = word.toLowerCase();
    for (const key of Object.keys(vocabDictionary)) {
      const item = vocabDictionary[key];
      if (item.word.toLowerCase() === lower || item.id.toLowerCase() === `voc_${lower}`) {
        return item;
      }
    }
    return null;
  }

  /**
   * Look up a word from the Dictionary API, enhanced with local context if present
   */
  public async lookupWord(word: string, contextSentence?: string): Promise<DictionaryResult> {
    const clean = this.cleanWord(word);
    if (!clean) {
      throw new Error('Invalid word selection');
    }

    const lower = clean.toLowerCase();
    if (memoryCache.has(lower)) {
      const cached = memoryCache.get(lower)!;
      return {
        ...cached,
        contextSentence: contextSentence || cached.contextSentence,
      };
    }

    const localVocab = this.findLocalVocab(clean);

    // Initial fallback constructed from local vocab if matched
    let initialResult: DictionaryResult = {
      word: clean,
      phonetic: localVocab?.phonetic || `/${lower}/`,
      primaryDefinition: localVocab?.englishDef || `Looking up definition for "${clean}"...`,
      primaryExample: localVocab?.exampleSentence || (contextSentence ? contextSentence : undefined),
      chinese: localVocab?.chinese,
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

          const finalResult: DictionaryResult = {
            word: entry.word || clean,
            phonetic: phoneticText || localVocab?.phonetic || `/${lower}/`,
            audioUrl: audioUrl,
            meanings: meanings.length > 0 ? meanings.slice(0, 4) : initialResult.meanings,
            primaryDefinition: apiPrimaryDef || localVocab?.englishDef || 'Definition unavailable',
            primaryExample: apiPrimaryExample || localVocab?.exampleSentence || contextSentence,
            chinese: localVocab?.chinese,
            contextSentence,
            source: localVocab ? 'hybrid' : 'api',
          };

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

    // Default graceful fallback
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
      contextSentence,
      source: 'local',
    };

    memoryCache.set(lower, fallbackResult);
    return fallbackResult;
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
