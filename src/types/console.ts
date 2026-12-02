/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArticleAST,
  AudioTimeline,
  ClozeItem,
  DifficultSentence,
  PatternItem,
  ReadingQuizItem,
  StructureData,
  VocabItem,
} from './article';

import type { SentenceTranslations } from '../contracts/backend/contentSchema';

export type AppShellMode = 'login' | 'console' | 'article' | 'workbench';
export type ConsoleChannel = 'courses' | 'vocabulary' | 'training' | 'testing';
export type TrainingModuleTab = 'single_choice' | 'cloze';
export type TrainingGradeFilter = 'all' | 'J9' | 'H3';

export interface AuthActorSession {
  authUid: string;
  displayName: string;
  role: 'student' | 'teacher' | 'admin' | string;
  mode: 'backend' | 'offline_demo';
  loggedInAt: number;
}

export interface StudentCourseItem {
  id: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  gradeLevel: string | null;
  level: string | null;
  articleCount: number;
  updatedAt: string | null;
}

export interface StudentCourseArticleItem {
  articleId: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  difficulty: string | null;
  category: string | null;
  orderIndex: number;
  stage: string | null;
  isRequired: boolean;
  publishVersion: number | null;
  hasAudio: boolean;
  packageEndpoint: string | null;
}

export interface ActiveArticleBundle {
  articleId: string;
  title: string;
  courseId: string | null;
  courseTitle: string | null;
  publishVersion: number | null;
  source: 'mock' | 'backend';
  audioUrl: string;
  articleAST: ArticleAST;
  sentenceTranslations?: SentenceTranslations;
  structureData: StructureData;
  patterns: PatternItem[];
  difficultSentences: DifficultSentence[];
  vocabDictionary: Record<string, VocabItem>;
  audioTimeline: AudioTimeline;
  clozeExercises: ClozeItem[];
  readingQuiz: ReadingQuizItem[];
}
