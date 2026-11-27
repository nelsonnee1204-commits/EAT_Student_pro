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
import type { SentenceTranslations } from '../contracts/backend/contentSchema';

// 引入纯 JSON Mock 资源（与后端数据库导出格式 100% 对应）
import articleAstJson from '../data/mock/article_ast_mock.json';
import audioTimelineApprovedJson from '../data/mock/audio_timeline_mock.json';
import audioTimelineUnalignedJson from '../data/mock/audio_timeline_unaligned_mock.json';
import patternJson from '../data/mock/pattern_mock.json';
import structureJson from '../data/mock/structure_mock.json';
import vocabJson from '../data/mock/vocab_mock.json';
import diffSentencesJson from '../data/mock/difficult_sentences_mock.json';
import clozeJson from '../data/mock/cloze_mock.json';
import readingQuizJson from '../data/mock/reading_quiz_mock.json';
import sentenceTranslationsJson from '../data/mock/sentence_translations_mock.json';

/**
 * MockRepository 数据仓储层
 * 
 * 职责：
 * 1. 隔离 UI 组件与底层数据来源。
 * 2. 当前阶段消费 /src/data/mock/*.json 纯数据文件。
 * 3. 产研后期接入 Spring Boot / Cloud RESTful API 时，
 *    只需在本文件将 JSON 返回替换为 fetch('/api/v1/articles/.../timeline')，
 *    所有前端组件、样式与交互代码 0 改动！
 */
class MockRepository {
  /**
   * 获取文章权威 AST 树结构
   */
  public getArticleAST(): ArticleAST {
    return articleAstJson as unknown as ArticleAST;
  }

  /**
   * 获取文章论证结构与思维导图
   */
  public getStructure(): StructureData {
    return structureJson as unknown as StructureData;
  }

  /**
   * 获取 A 类重点句型及仿写规范 (严格 3 条)
   */
  public getPatterns(): PatternItem[] {
    const raw = patternJson as any;
    const baseList: PatternItem[] = raw.patterns || [];
    
    // 补充教学辅助扩展字段（翻译与语法提示）
    const promptMap: Record<string, { trans: string; grammar: string; prompt: string }> = {
      pattern_01: {
        trans: "虽然努力无疑至关重要，但采用的方法可能更加重要。",
        grammar: "While ..., ... 让步转折结构；methods employed 为过去分词后置定语。",
        prompt: "仿写任务：谈谈“天赋 vs 持续练习”或“工具 vs 态度”的关系"
      },
      pattern_02: {
        trans: "采用有效策略不仅提高生产效率和质量，也能维持动力与身心健康。",
        grammar: "动名词短语作主语；not only ... but also ... 递进并列；单数谓语动词一致性 (enhances, sustains)。",
        prompt: "仿写任务：谈谈“早起晨跑”或“每日记单词习惯”带来的双重收获"
      },
      pattern_03: {
        trans: "没有这些方法上的保障，过度努力可能导致倦怠或受伤，从而抵消辛苦付出的好处。",
        grammar: "Without these 引导条件前提；现在分词短语 negating ... 作因果/伴随结果状语。",
        prompt: "仿写任务：谈谈“缺乏科学规划”或“缺少睡眠”对努力成果的抵消效应"
      }
    };

    return baseList.map(item => ({
      ...item,
      chineseTranslation: promptMap[item.id]?.trans || "",
      grammarHighlight: promptMap[item.id]?.grammar || "",
      practicePrompt: promptMap[item.id]?.prompt || ""
    }));
  }

  /**
   * 获取音频时间轴（支持已核验批准版 APPROVED 与未对齐降级版 NOT_ALIGNED）
   */
  public getAudioTimeline(approved = true): AudioTimeline {
    if (approved) {
      return audioTimelineApprovedJson as unknown as AudioTimeline;
    }
    return audioTimelineUnalignedJson as unknown as AudioTimeline;
  }

  /**
   * 获取核心词汇词典 (30+ 核心词与短语)
   */
  public getVocabDictionary(): Record<string, VocabItem> {
    return vocabJson as Record<string, VocabItem>;
  }

  /**
   * 获取 B 类结构难句详细解析 (严格 3 条)
   */
  public getDifficultSentences(): DifficultSentence[] {
    return diffSentencesJson as DifficultSentence[];
  }

  /**
   * 获取听力留白题目配置 (从 cloze_mock.json 载入)
   */
  public getClozeExercises(): ClozeItem[] {
    return clozeJson as ClozeItem[];
  }

  /**
   * 获取阅读理解测验题目 (从 reading_quiz_mock.json 载入)
   */
  public getReadingQuiz(): ReadingQuizItem[] {
    return readingQuizJson as ReadingQuizItem[];
  }

  /**
   * 获取第 9 类资源：基于 sentenceId 的逐句中文译文
   */
  public getSentenceTranslations(): SentenceTranslations {
    return sentenceTranslationsJson as unknown as SentenceTranslations;
  }
}

export const mockRepository = new MockRepository();
