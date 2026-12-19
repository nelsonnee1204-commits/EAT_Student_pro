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
    <div className="space-y-3">
      {/* Compact Two-Row Filter + Horizontal Passage Pill Strip */}
      <div
        className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} px-3 py-2.5 space-y-2`}
      >
        <TrainingLevelFilterBar
          theme={theme}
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
            <div className="flex items-center gap-0.5 bg-black/5 dark:bg-white/5 p-0.5 rounded-lg">
              {(
                [
                  { id: 'all', label: '全部体裁' },
                  { id: 'narrative', label: '记叙' },
                  { id: 'expository', label: '说明' },
                ] as const
              ).map((item) => {
                const active = genreFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setGenreFilter(item.id)}
                    className={`px-2 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-slate-800/50'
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
          <div className={`py-1.5 text-xs ${currentTheme.textMuted}`}>
            当前难度/进度筛选下暂无完形篇章，点击「全部」查看其它档位。
          </div>
        ) : (
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 whitespace-nowrap">
            {passages.map((passage) => {
              const isSelected = activePassage?.id === passage.id;
              const prog = passage.progress;
              const statusText =
                prog?.status === 'completed'
                  ? `✓ ${Math.round(prog.bestAccuracy ?? prog.lastAccuracy ?? 0)}%`
                  : prog?.status === 'in_progress'
                  ? `${prog.answeredCount}/${prog.totalCount}`
                  : '未开始';

              return (
                <div
                  key={passage.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectPassageId(passage.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onSelectPassageId(passage.id);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs inline-flex items-center gap-2 cursor-pointer transition-all shrink-0 ${
                    isSelected
                      ? `${currentTheme.accentBtn} border-transparent shadow-xs font-bold`
                      : `${currentTheme.cardBorder} bg-black/[0.015] dark:bg-white/[0.02] hover:border-indigo-400 ${currentTheme.textHeading}`
                  }`}
                >
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-bold ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-indigo-600 text-white'
                    }`}
                  >
                    {passage.setCode || passage.id}
                  </span>
                  <span>{passage.title || passage.topic}</span>
                  <span className="font-mono text-[11px] opacity-80">· {statusText}</span>
                  {prog && prog.status !== 'not_started' && (
                    <button
                      type="button"
                      onClick={(e) => void handleResetPassage(e, passage.id)}
                      className={`p-0.5 rounded cursor-pointer ${
                        isSelected
                          ? 'hover:bg-white/20 text-white'
                          : 'hover:bg-indigo-50 text-slate-400 hover:text-indigo-600'
                      }`}
                      title="重刷本篇（保留历史最高正确率）"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Three-Stage Guided Cloze Coach (1. 通读定脉络 | 2. 引导式解题 | 3. 线索链复盘) */}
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
