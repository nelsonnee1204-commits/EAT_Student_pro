/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  TRAINING_CEFR_LEVELS,
  type TrainingCefrLevel,
  type TrainingProgressStatus,
} from '../../services/trainingService';
import type { ThemeStyle } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import { Play } from 'lucide-react';

interface TrainingLevelFilterBarProps {
  theme: ThemeStyle;
  title?: string;
  selectedLevel: TrainingCefrLevel | 'all';
  profileLevel: TrainingCefrLevel;
  savingProfile?: boolean;
  onSelectLevel: (level: TrainingCefrLevel | 'all') => void;
  onSaveProfileLevel: (level: TrainingCefrLevel) => void;
  progressFilter: TrainingProgressStatus | 'all';
  onProgressFilterChange: (status: TrainingProgressStatus | 'all') => void;
  resumeLabel?: string | null;
  onResume?: () => void;
  rightSlot?: React.ReactNode;
}

const PROGRESS_OPTIONS: Array<{ id: TrainingProgressStatus | 'all'; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'not_started', label: '未开始' },
  { id: 'in_progress', label: '进行中' },
  { id: 'completed', label: '已完成' },
];

export const TrainingLevelFilterBar: React.FC<TrainingLevelFilterBarProps> = ({
  theme,
  selectedLevel,
  profileLevel,
  savingProfile = false,
  onSelectLevel,
  onSaveProfileLevel,
  progressFilter,
  onProgressFilterChange,
  resumeLabel,
  onResume,
  rightSlot,
}) => {
  const currentTheme = themeMap[theme];
  const canPinAsTarget = selectedLevel !== 'all' && selectedLevel !== profileLevel;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {/* Left: A1~C2 Level Capsules + Pin-as-target */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-0.5 bg-black/5 dark:bg-white/5 p-0.5 rounded-lg">
          <button
            type="button"
            onClick={() => onSelectLevel('all')}
            className={`px-2 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all ${
              selectedLevel === 'all'
                ? `${currentTheme.accentBtn} shadow-xs`
                : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            全部
          </button>
          {TRAINING_CEFR_LEVELS.map((lvl) => {
            const active = selectedLevel === lvl;
            const isTarget = profileLevel === lvl;
            return (
              <button
                key={lvl}
                type="button"
                onClick={() => onSelectLevel(lvl)}
                className={`px-2 py-1 rounded-md text-xs font-mono font-bold cursor-pointer transition-all inline-flex items-center gap-0.5 ${
                  active
                    ? `${currentTheme.accentBtn} shadow-xs`
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <span>{lvl}</span>
                {isTarget && <span className="text-[10px]">★</span>}
              </button>
            );
          })}
        </div>

        {canPinAsTarget && (
          <button
            type="button"
            disabled={savingProfile}
            onClick={() => onSaveProfileLevel(selectedLevel)}
            className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 cursor-pointer disabled:opacity-50"
          >
            {savingProfile ? '保存中…' : `设 ${selectedLevel} 为目标`}
          </button>
        )}
      </div>

      {/* Right: Optional Genre + Progress Status + Quick Resume */}
      <div className="flex flex-wrap items-center gap-1.5">
        {resumeLabel && onResume && (
          <button
            type="button"
            onClick={onResume}
            className="px-2 py-1 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer shadow-xs"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>{resumeLabel}</span>
          </button>
        )}

        {rightSlot}

        <div className="flex items-center gap-0.5 bg-black/5 dark:bg-white/5 p-0.5 rounded-lg">
          {PROGRESS_OPTIONS.map((opt) => {
            const active = progressFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onProgressFilterChange(opt.id)}
                className={`px-2 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-slate-800/50'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
