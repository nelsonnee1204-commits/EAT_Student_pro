/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ActiveArticleBundle } from '../types/console';
import { mockRepository } from './mockRepository';
import { setActiveArticleData } from '../data/articleData';
import { setActiveVocabDictionary } from './vocabService';
import { audioEngine } from './audioEngine';
import { dictionaryService } from './dictionaryService';

export function buildDefaultMockBundle(): ActiveArticleBundle {
  const ast = mockRepository.getArticleAST();
  return {
    articleId: ast.articleId || 'methods-over-effort',
    title: ast.title,
    courseId: 'demo-course-b1',
    courseTitle: '英语学习方法与议论文精读 (示例课程)',
    publishVersion: 1,
    source: 'mock',
    audioUrl: '/audio/MethodoverEffort.m4a',
    articleAST: ast,
    sentenceTranslations: mockRepository.getSentenceTranslations(),
    structureData: mockRepository.getStructure(),
    patterns: mockRepository.getPatterns(),
    difficultSentences: mockRepository.getDifficultSentences(),
    vocabDictionary: mockRepository.getVocabDictionary(),
    audioTimeline: mockRepository.getAudioTimeline(true),
    clozeExercises: mockRepository.getClozeExercises(),
    readingQuiz: mockRepository.getReadingQuiz(),
  };
}

class ActiveArticleStore {
  private bundle: ActiveArticleBundle = buildDefaultMockBundle();
  private version = 0;
  private listeners = new Set<() => void>();

  public getBundle(): ActiveArticleBundle {
    return this.bundle;
  }

  public getVersion(): number {
    return this.version;
  }

  public activateBundle(next: ActiveArticleBundle): number {
    const previousAudioUrl = this.bundle.audioUrl;
    this.bundle = next;
    this.version += 1;
    dictionaryService.clearCache();
    setActiveArticleData(next);
    setActiveVocabDictionary(next.vocabDictionary);
    audioEngine.loadExternalSource(next.audioUrl, next.audioTimeline);
    if (previousAudioUrl !== next.audioUrl && previousAudioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previousAudioUrl);
    }
    this.listeners.forEach((fn) => fn());
    return this.version;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const activeArticleStore = new ActiveArticleStore();
