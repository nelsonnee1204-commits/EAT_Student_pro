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

export interface DictionaryPolyphoneGroup {
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef?: string;
  collocation?: string;
  audioUrl?: string;
}

export interface DictionaryResult {
  word: string;
  vocabId?: string;
  resolvedLemma?: string;
  level?: string;
  phonetic: string;
  audioUrl?: string;
  audioUrls?: string[];
  isPolyphone?: boolean;
  polyphoneGroups?: DictionaryPolyphoneGroup[];
  collocation?: string;
  meanings: DictionaryDefinition[];
  primaryDefinition: string;
  primaryExample?: string;
  chinese?: string;
  chineseDefinition?: string;
  isTranslating?: boolean;
  contextSentence?: string;
  source: 'api' | 'local' | 'hybrid' | 'cloud-l2' | 'cloud-l3';
  isLoading?: boolean;
  error?: string;
}

export interface PopupPosition {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
}
