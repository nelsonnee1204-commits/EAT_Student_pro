/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  GENRE_LABELS,
  type ClozeGenre,
  type ClozePassage,
} from '../../contracts/backend/clozeSchema';
import { trainingRepository } from '../../data/training/trainingRepository';
import type { ThemeStyle } from '../../types/article';
import type { TrainingGradeFilter } from '../../types/console';
import { themeMap } from '../../utils/themeConfig';
import { ClozeCoachSession } from './ClozeCoachSession';
import type { CoachStage } from './clozeCoachEngine';
import { filterClozePassages } from './trainingNavigation';
import { Compass } from 'lucide-react';

interface ClozeWorkspaceViewProps {
  theme: ThemeStyle;
  authUid?: string;
  gradeFilter: TrainingGradeFilter;
  sourcePassages?: ClozePassage[];
  selectedPassageId: string | null;
  onSelectPassageId: (id: string | null) => void;
  initialBlankNo?: number;
  initialStage?: CoachStage;
  onAttemptRecorded?: () => void;
}

export const ClozeWorkspaceView: React.FC<ClozeWorkspaceViewProps> = ({
  theme,
  authUid = 'student.local',
  gradeFilter,
  sourcePassages,
  selectedPassageId,
  onSelectPassageId,
  initialBlankNo,
  initialStage,
  onAttemptRecorded,
}) => {
  const currentTheme = themeMap[theme];
  const [genreFilter, setGenreFilter] = useState<ClozeGenre | 'all'>('all');

  const passages: ClozePassage[] = useMemo(() => {
    const raw = sourcePassages ?? trainingRepository.getClozePassages();
    return filterClozePassages(raw, gradeFilter, genreFilter);
  }, [sourcePassages, gradeFilter, genreFilter]);

  useEffect(() => {
    if (passages.length === 0) return;
    if (!selectedPassageId || !passages.some((p) => p.id === selectedPassageId)) {
      onSelectPassageId(passages[0].id);
    }
  }, [passages, selectedPassageId, onSelectPassageId]);

  const activePassage =
    passages.find((p) => p.id === selectedPassageId) ?? passages[0] ?? null;

  return (
    <div className="space-y-5">
      {/* Passage Selector & Genre Filter Strip */}
      <div
        className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-4 md:p-5 space-y-4`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={`text-sm font-bold ${currentTheme.textHeading} flex items-center gap-2`}>
              <Compass className="w-4 h-4 text-indigo-500" />
              <span>双体裁完形训练篇章</span>
            </h3>
            <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
              选择记叙文或说明文，进入「通读定脉络 → 四分支引导解题 → 线索链复盘」完整教练流程。
            </p>
          </div>

          <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl">
            {(
              [
                { id: 'all', label: '全部体裁' },
                { id: 'narrative', label: '记叙文' },
                { id: 'expository', label: '说明文' },
              ] as const
            ).map((item) => {
              const active = genreFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setGenreFilter(item.id)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    active
                      ? `${currentTheme.accentBtn} shadow-xs`
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {passages.length === 0 ? (
          <div className={`py-6 text-center text-xs ${currentTheme.textMuted}`}>
            当前学段与体裁筛选下暂无完形篇章，请调整上方筛选条件。
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {passages.map((passage) => {
              const isSelected = activePassage?.id === passage.id;
              const genreMeta = GENRE_LABELS[passage.genre];
              return (
                <button
                  key={passage.id}
                  type="button"
                  onClick={() => onSelectPassageId(passage.id)}
                  className={`p-4 ${currentTheme.roundedSm} text-left transition-all cursor-pointer border ${
                    isSelected
                      ? 'border-2 border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                      : `${currentTheme.cardBorder} hover:border-indigo-400 dark:hover:border-indigo-600 bg-black/[0.015] dark:bg-white/[0.02]`
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className={`text-sm font-bold ${currentTheme.textHeading} truncate`}>
                        {passage.title || passage.topic}
                      </div>
                      <div className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted} mt-1`}>
                        {passage.id} · {passage.grade === 'J9' ? '中考 J9' : '高考 H3'} ·{' '}
                        {genreMeta.label} · {passage.wordCount} 词 · {passage.blanks.length} 空 · 难度{' '}
                        {passage.difficulty}/5
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'text-indigo-700 dark:text-indigo-300'
                          : currentTheme.textMuted
                      }`}
                    >
                      {isSelected ? '当前训练' : '开始本篇'}
                    </span>
                  </div>
                  <p className={`text-xs mt-2 ${currentTheme.textBody}`}>
                    {passage.topic} · {genreMeta.scaffoldHint}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Three-Stage Guided Cloze Coach */}
      {activePassage && (
        <ClozeCoachSession
          key={activePassage.id}
          theme={theme}
          authUid={authUid}
          passage={activePassage}
          initialStage={initialStage}
          initialBlankNo={initialBlankNo}
          onAttemptRecorded={onAttemptRecorded}
        />
      )}
    </div>
  );
};
