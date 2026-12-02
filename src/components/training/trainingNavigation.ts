/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ClozeGenre,
  ClozePassage,
  SingleChoiceItem,
} from '../../contracts/backend/clozeSchema';
import type {
  ConsoleChannel,
  TrainingGradeFilter,
  TrainingModuleTab,
} from '../../types/console';

export interface ConsoleChannelDefinition {
  id: ConsoleChannel;
  label: string;
  subtitle: string;
}

export const CONSOLE_CHANNEL_ORDER: readonly ConsoleChannelDefinition[] = [
  { id: 'courses', label: '课程', subtitle: '全部课程与文章目录' },
  { id: 'vocabulary', label: '背单词', subtitle: 'SRS 词汇调度' },
  { id: 'training', label: '综合训练', subtitle: '单项填空 · 完形填空' },
  { id: 'testing', label: '综合测试', subtitle: '跨文章强化训练' },
] as const;

export interface TrainingModuleDefinition {
  id: TrainingModuleTab;
  label: string;
  subtitle: string;
}

export const TRAINING_MODULE_TABS: readonly TrainingModuleDefinition[] = [
  { id: 'single_choice', label: '单项填空', subtitle: '语法搭配 · 熟词僻义微练' },
  { id: 'cloze', label: '完形填空', subtitle: '语篇脉络 · 线索推理教练' },
] as const;

export function filterSingleChoiceItems(
  items: readonly SingleChoiceItem[],
  grade: TrainingGradeFilter
): SingleChoiceItem[] {
  if (grade === 'all') return [...items];
  return items.filter((item) => item.grade === grade);
}

export function filterClozePassages(
  passages: readonly ClozePassage[],
  grade: TrainingGradeFilter,
  genre: ClozeGenre | 'all' = 'all'
): ClozePassage[] {
  return passages.filter((p) => {
    if (grade !== 'all' && p.grade !== grade) return false;
    if (genre !== 'all' && p.genre !== genre) return false;
    return true;
  });
}
