/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ThemeStyle = 'minimal' | 'playful' | 'adventure' | 'modern';
export type DeviceType = 'pad' | 'phone' | 'responsive';

import type {
  ThreeLayerBackboneRole,
  ThreeLayerModifierKind,
  ThreeLayerClauseTokenRole,
  ThreeLayerSegment,
  ThreeLayerBackboneNode,
  ThreeLayerModifier,
  ThreeLayerClauseToken,
  ThreeLayerClauseDetail,
  ThreeLayerWalkthroughStep,
  ThreeLayerNarrationAudio,
  ThreeLayerAnalysis,
} from '../contracts/backend/contentSchema';
export type ActiveView = 'reading' | 'vocabulary' | 'listening' | 'structure' | 'patterns' | 'writing' | 'workbench' | 'review';
export type ReadingSubView = 'article' | 'difficult' | 'structure' | 'quiz'; // 文章听读 (article) | 难句精解 (difficult) | 结构导读 (structure) | 阅读测验 (quiz)
export type VocabSubView = 'learn' | 'autoFlash' | 'spaced' | 'quiz' | 'expansion';
export type ListeningSubView = 'fill' | 'spell'; // 填空 (fill) | 拼写 (spell)
export type WritingSubView = 'patterns' | 'structure'; // 句型仿写 (patterns) | 结构仿写 (structure)
export type WorkbenchSubView = 'articles' | 'courses' | 'lexicon' | 'audit'; // Articles 教案库 | Courses 课程管理 | 云字典 | 本地时间轴审计

export interface SemanticMark {
  type: 'vocab' | 'phrase' | 'pattern' | 'blank';
  instanceId: string;
  ref: string;
}

export interface TextNode {
  type: 'text';
  text: string;
  marks?: SemanticMark[];
}

export interface SentenceNode {
  type: 'sentence';
  id: string; // e.g. "s001"
  audioSegmentKey: string; // e.g. "seg001"
  content: TextNode[];
}

export interface ParagraphNode {
  type: 'paragraph';
  id: string; // e.g. "p001"
  structureRole: string; // e.g. "提出论点", "例证1：学生备考"
  content: SentenceNode[];
}

export interface ArticleAST {
  schemaVersion: string;
  type: string;
  articleId: string;
  articleVersionId: string;
  title: string;
  transcriptReviewStatus: string;
  content: ParagraphNode[];
}

export interface StructureTreeNode {
  id: string;
  role: 'thesis' | 'evidence_group' | 'example' | 'extension' | 'conclusion';
  label: string;
  paragraphRefs?: string[];
  children?: StructureTreeNode[];
}

export interface StructureData {
  schemaVersion: string;
  resourceId: string;
  articleVersionId: string;
  type: string;
  label: string;
  root: StructureTreeNode;
}

export interface PatternItem {
  id: string;
  sourceSentenceId: string;
  sourceText: string;
  chineseTranslation: string;
  grammarHighlight: string;
  template: string;
  example: string;
  reviewStatus: string;
  practicePrompt: string;
}

export type {
  ThreeLayerBackboneRole,
  ThreeLayerModifierKind,
  ThreeLayerClauseTokenRole,
  ThreeLayerSegment,
  ThreeLayerBackboneNode,
  ThreeLayerModifier,
  ThreeLayerClauseToken,
  ThreeLayerClauseDetail,
  ThreeLayerWalkthroughStep,
  ThreeLayerNarrationAudio,
  ThreeLayerAnalysis,
};

export interface DifficultSentence {
  id: string;
  sentenceId: string;
  text: string;
  translation: string;
  highlight: string;
  notes: string;
  detailHtmlView?: string;
  threeLayerAnalysis?: ThreeLayerAnalysis;
}

export interface SimilarWord {
  word: string;
  meaning: string;
  difference: string;
}

export interface SynonymItem {
  word: string;
  meaning: string;
  nuance: string;
}

export interface WordDerivative {
  word: string;
  pos: string;
  meaning: string;
}

export interface WordFamily {
  root: string;
  rootMeaning: string;
  derivatives: WordDerivative[];
}

export interface CollocationItem {
  phrase: string;
  translation: string;
}

export interface VocabExpansionData {
  similarWords?: SimilarWord[];
  synonyms?: SynonymItem[];
  wordFamily?: WordFamily;
  collocationsList?: CollocationItem[];
}

export interface VocabItem {
  id: string; // ref: e.g. "voc_retention"
  word: string;
  phonetic: string;
  pos: string; // part of speech
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  level: '初中' | '高中' | '四级' | '雅思' | string;
  expansion?: VocabExpansionData;
}

export type ReviewRating = 'forgot' | 'hard' | 'good' | 'easy';
export type RecognitionStatus = 'unlearned' | 'forgot' | 'hard' | 'good' | 'easy';

export interface VocabReviewProgress {
  wordId: string;
  box: 1 | 2 | 3 | 4; // 1: 忘记, 2: 模糊, 3: 认识, 4: 熟知
  status: 'unlearned' | 'learning' | 'mastered';
  recognitionStatus: RecognitionStatus; // 当前认识状态: 忘记 / 模糊 / 认识 / 熟知 / 未学
  recognitionLabel: string; // 显示文案: e.g. "认识 (第3盒)"
  lastRating?: ReviewRating;
  lastReviewedAt: number;
  nextReviewAt: number;
  streak: number;
  mistakes: number;
}

export interface AudioCue {
  sentenceId: string;
  segmentKey: string;
  text: string;
  startMs: number | null;
  endMs: number | null;
}

export interface AudioTimeline {
  schemaVersion: string;
  articleId: string;
  articleVersionId: string;
  audioAssetId: string;
  audioSha256: string;
  sourceFile: string;
  durationMs: number;
  status: 'NOT_ALIGNED' | 'TRANSCRIPT_PENDING' | 'ALIGNED_NEEDS_REVIEW' | 'APPROVED' | 'FAILED';
  method: string | null;
  cues: AudioCue[];
}

export interface ClozeItem {
  sentenceId: string;
  word: string;
  blankIndex: number;
  hint: string;
  options: string[];
}

export interface ReadingQuizOption {
  label: string;
  text: string;
}

export interface ReadingQuizItem {
  id: string;
  questionNumber: number;
  question: string;
  options: ReadingQuizOption[];
  correctAnswer: string;
  relatedParagraphId?: string;
  relatedSentenceId?: string;
  explanation?: string;
}
