/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArticleAST,
  StructureData,
  PatternItem,
  DifficultSentence,
  VocabItem,
  AudioTimeline,
  ClozeItem,
  ReadingQuizItem,
} from '../types/article';
import { ActiveArticleBundle } from '../types/console';
import type { SentenceTranslation, SentenceTranslations } from '../contracts/backend/contentSchema';
import { mockRepository } from '../services/mockRepository';

/**
 * 动态教案数据访问门面 (Live Data Facade)
 * 默认由 mockRepository 提供《Method Over Effort》完整示例数据；
 * 当学生在「学习控制台」选择某课程下的真实文章后，通过 setActiveArticleData() 实时切换为对应 OSS 教案包内容。
 */

// 1. 文章权威 AST
export let articleASTData: ArticleAST = mockRepository.getArticleAST();

// 2. 文章思维导图与论证结构
export let structureData: StructureData = mockRepository.getStructure();

// 3. A类典型句型仿写
export let patternList: PatternItem[] = mockRepository.getPatterns();

// 4. B类难句解析
export let difficultSentenceList: DifficultSentence[] = mockRepository.getDifficultSentences();

// 5. 核心词汇词典
export let vocabDictionary: Record<string, VocabItem> = mockRepository.getVocabDictionary();

// 6. 已核验批准的音频时间轴
export let audioTimelineApproved: AudioTimeline = mockRepository.getAudioTimeline(true);

// 7. 未对齐草稿 (用于测试安全降级逻辑)
export const audioTimelineRawMock: AudioTimeline = mockRepository.getAudioTimeline(false);

// 8. 听力留白题目配置
export let clozeExerciseList: ClozeItem[] = mockRepository.getClozeExercises();

// 9. 阅读理解测验题目
export let readingQuizList: ReadingQuizItem[] = mockRepository.getReadingQuiz();

// 10. 第 9 类独立资源：基于 sentenceId 的逐句中文译文
export let sentenceTranslationsData: SentenceTranslations | null =
  mockRepository.getSentenceTranslations();

export function setActiveArticleData(bundle: ActiveArticleBundle): void {
  articleASTData = bundle.articleAST;
  structureData = bundle.structureData;
  patternList = bundle.patterns;
  difficultSentenceList = bundle.difficultSentences;
  vocabDictionary = bundle.vocabDictionary;
  audioTimelineApproved = bundle.audioTimeline;
  clozeExerciseList = bundle.clozeExercises;
  readingQuizList = bundle.readingQuiz;
  sentenceTranslationsData = bundle.sentenceTranslations ?? null;
}

export function resetActiveArticleDataToMock(): void {
  articleASTData = mockRepository.getArticleAST();
  structureData = mockRepository.getStructure();
  patternList = mockRepository.getPatterns();
  difficultSentenceList = mockRepository.getDifficultSentences();
  vocabDictionary = mockRepository.getVocabDictionary();
  audioTimelineApproved = mockRepository.getAudioTimeline(true);
  clozeExerciseList = mockRepository.getClozeExercises();
  readingQuizList = mockRepository.getReadingQuiz();
  sentenceTranslationsData = mockRepository.getSentenceTranslations();
}

export function getSentenceTranslation(sentenceId: string | null): SentenceTranslation | null {
  if (!sentenceId || !sentenceTranslationsData?.items) return null;
  return sentenceTranslationsData.items.find((item) => item.sentenceId === sentenceId) ?? null;
}

// Helper to extract full sentence plain text by sentenceId
export function getSentencePlainText(sentenceId: string): string {
  for (const p of articleASTData.content || []) {
    for (const s of p.content || []) {
      if (s.id === sentenceId) {
        return (s.content || []).map((t) => t.text).join('').trim();
      }
    }
  }
  return '';
}
