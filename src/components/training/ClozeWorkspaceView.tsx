/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  GENRE_LABELS,
  type ClozeGenre,
} from '../../contracts/backend/clozeSchema';
import {
  trainingService,
  type ClozePassageWithProgress,
  type TrainingCefrLevel,
  type TrainingProgressStatus,
  type UserTrainingProfile,
} from '../../services/trainingService';
import type { ThemeStyle } from '../../types/article';
import type { TrainingGradeFilter } from '../../types/console';
import { themeMap } from '../../utils/themeConfig';
import { ClozeCoachSession } from './ClozeCoachSession';
import type { CoachStage } from './clozeCoachEngine';
import { filterClozePassages } from './trainingNavigation';
import { TrainingLevelFilterBar } from './TrainingLevelFilterBar';
import { RotateCcw } from 'lucide-react';

interface ClozeWorkspaceViewProps {
  theme: ThemeStyle;
  authUid?: string;
  gradeFilter: TrainingGradeFilter;
  sourcePassages?: ClozePassageWithProgress[];
  profile?: UserTrainingProfile | null;
  onProfileUpdated?: (profile: UserTrainingProfile) => void;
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
  sourcePassages = [],
  profile,
  onProfileUpdated,
  selectedPassageId,
  onSelectPassageId,
  initialBlankNo,
  initialStage,
  onAttemptRecorded,
}) => {
  const currentTheme = themeMap[theme];
  const profileLevel: TrainingCefrLevel = profile?.clozeLevel ?? 'B1';
  const [selectedLevel, setSelectedLevel] = useState<TrainingCefrLevel | 'all'>('all');
  const [levelInitialized, setLevelInitialized] = useState(false);
  const [progressFilter, setProgressFilter] = useState<TrainingProgressStatus | 'all'>('all');
  const [genreFilter, setGenreFilter] = useState<ClozeGenre | 'all'>('all');
  const [savingProfile, setSavingProfile] = useState(false);
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    if (!levelInitialized && profile && sourcePassages.length > 0) {
      const hasProfileMatches = sourcePassages.some((p) => p.cefrLevel === profile.clozeLevel);
      setSelectedLevel(hasProfileMatches ? profile.clozeLevel : 'all');
      setLevelInitialized(true);
    }
  }, [levelInitialized, profile, sourcePassages]);

  const passages: ClozePassageWithProgress[] = useMemo(() => {
    const byGradeAndGenre = filterClozePassages(sourcePassages, gradeFilter, genreFilter) as ClozePassageWithProgress[];
    return byGradeAndGenre.filter((p) => {
      if (selectedLevel !== 'all' && p.cefrLevel !== selectedLevel) return false;
      if (progressFilter !== 'all' && p.progress?.status !== progressFilter) return false;
      return true;
    });
  }, [sourcePassages, gradeFilter, genreFilter, selectedLevel, progressFilter]);

  useEffect(() => {
    if (passages.length === 0) return;
    if (!selectedPassageId || !passages.some((p) => p.id === selectedPassageId)) {
      onSelectPassageId(passages[0].id);
    }
  }, [passages, selectedPassageId, onSelectPassageId]);

  const activePassage =
    passages.find((p) => p.id === selectedPassageId) ?? passages[0] ?? null;

  const lastPassage = profile?.lastClozePassageId
    ? sourcePassages.find((p) => p.id === profile.lastClozePassageId)
    : undefined;

  const handleSaveProfileLevel = async (level: TrainingCefrLevel) => {
    setSavingProfile(true);
    try {
      const updated = await trainingService.updateProfile({ clozeLevel: level }, authUid);
      onProfileUpdated?.(updated);
    } catch {
      // Ignore transient offline save failure
    } finally {
      setSavingProfile(false);
    }
  };

  const handleResetPassage = async (e: React.MouseEvent, passageId: string) => {
    e.stopPropagation();
    try {
      await trainingService.resetSessionProgress('cloze_passage', passageId, authUid);
      setResetKey((k) => k + 1);
      onAttemptRecorded?.();
    } catch {
      // Ignore transient error
    }
  };

  return (
    <div className="space-y-4">
      {/* Unified A1~C2 Level + Progress + Genre Filter Strip */}
      <div
        className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-4 space-y-3.5`}
      >
        <TrainingLevelFilterBar
          theme={theme}
          title="完形填空篇目（按 A1~C2 难度与进度筛选）"
          selectedLevel={selectedLevel}
          profileLevel={profileLevel}
          savingProfile={savingProfile}
          onSelectLevel={setSelectedLevel}
          onSaveProfileLevel={(lvl) => void handleSaveProfileLevel(lvl)}
          progressFilter={progressFilter}
          onProgressFilterChange={setProgressFilter}
          resumeLabel={
            lastPassage && lastPassage.progress?.status === 'in_progress'
              ? `续练 ${lastPassage.setCode || lastPassage.id}`
              : null
          }
          onResume={
            lastPassage
              ? () => {
                  setSelectedLevel('all');
                  setProgressFilter('all');
                  onSelectPassageId(lastPassage.id);
                }
              : undefined
          }
          rightSlot={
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
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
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
          }
        />

        {passages.length === 0 ? (
          <div className={`py-6 text-center text-xs ${currentTheme.textMuted}`}>
            当前难度/进度筛选下暂无完形篇章，可切换至「全部」查看其它难度篇目。
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {passages.map((passage) => {
              const isSelected = activePassage?.id === passage.id;
              const genreMeta = GENRE_LABELS[passage.genre];
              const prog = passage.progress;
              const statusLabel =
                prog?.status === 'completed'
                  ? `已完成 · ${Math.round(prog.bestAccuracy ?? prog.lastAccuracy ?? 0)}%`
                  : prog?.status === 'in_progress'
                  ? `进行中 ${prog.answeredCount}/${prog.totalCount}`
                  : '未开始';
              const statusClass =
                prog?.status === 'completed'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : prog?.status === 'in_progress'
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';

              return (
                <div
                  key={passage.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectPassageId(passage.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onSelectPassageId(passage.id);
                  }}
                  className={`p-3 ${currentTheme.roundedSm} text-left transition-all cursor-pointer border flex flex-col justify-between gap-2 ${
                    isSelected
                      ? 'border-2 border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                      : `${currentTheme.cardBorder} hover:border-indigo-400 dark:hover:border-indigo-600 bg-black/[0.015] dark:bg-white/[0.02]`
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white font-mono text-[10px] font-bold shrink-0">
                          {passage.cefrLevel}
                        </span>
                        <span className={`text-xs font-bold ${currentTheme.textHeading} truncate`}>
                          {passage.title || passage.topic}
                        </span>
                      </div>
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap shrink-0 ${statusClass}`}>
                        {statusLabel}
                      </span>
                    </div>
                    <div className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted} truncate`}>
                      {passage.setCode || passage.id} · {passage.grade} · {genreMeta.label} · {passage.blanks.length} 空
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className={`truncate ${currentTheme.textMuted}`}>{passage.topic}</span>
                    {prog && prog.status !== 'not_started' && (
                      <button
                        type="button"
                        onClick={(e) => void handleResetPassage(e, passage.id)}
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                        title="重刷本篇（保留历史最高正确率）"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        <span>重刷</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Three-Stage Guided Cloze Coach */}
      {activePassage && (
        <ClozeCoachSession
          key={`${activePassage.id}-${resetKey}`}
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
