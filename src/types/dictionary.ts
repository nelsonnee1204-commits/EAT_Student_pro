/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface DictionaryDefinition {
  partOfSpeech: string;
  definition: string;
  example?: string;
  synonyms?: string[];
}

export interface DictionaryResult {
  word: string;
  phonetic: string;
  audioUrl?: string;
  meanings: DictionaryDefinition[];
  primaryDefinition: string;
  primaryExample?: string;
  chinese?: string;
  chineseDefinition?: string;
  isTranslating?: boolean;
  contextSentence?: string;
  source: 'api' | 'local' | 'hybrid';
  isLoading?: boolean;
  error?: string;
}

export interface PopupPosition {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
}
