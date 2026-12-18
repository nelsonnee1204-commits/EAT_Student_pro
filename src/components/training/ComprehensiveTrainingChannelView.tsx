/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import type { ClozePassage, SingleChoiceItem } from '../../contracts/backend/clozeSchema';
import { trainingRepository } from '../../data/training/trainingRepository';
import {
  trainingService,
  type ClozePassageWithProgress,
  type SingleChoiceSetSummary,
  type UserTrainingProfile,
} from '../../services/trainingService';
import type { ThemeStyle } from '../../types/article';
import type { TrainingGradeFilter, TrainingModuleTab } from '../../types/console';
import { themeMap } from '../../utils/themeConfig';
import { TRAINING_MODULE_TABS } from './trainingNavigation';
import { SingleChoiceWorkspaceView } from './SingleChoiceWorkspaceView';
import { ClozeWorkspaceView } from './ClozeWorkspaceView';
import { TrainingDiagnosisView } from './TrainingDiagnosisView';
import { TrainingSrsReviewView } from './TrainingSrsReviewView';
import { Activity, CalendarClock, CheckSquare, FileText, Target } from 'lucide-react';

interface ComprehensiveTrainingChannelViewProps {
  theme: ThemeStyle;
  authUid?: string;
  activeTab: TrainingModuleTab;
  selectedClozePassageId: string | null;
  onTabChange: (tab: TrainingModuleTab) => void;
  onSelectClozePassageId: (id: string | null) => void;
}

type TrainingWorkspacePanel = 'module' | 'diagnosis' | 'srs';

export const ComprehensiveTrainingChannelView: React.FC<
  ComprehensiveTrainingChannelViewProps
> = ({
  theme,
  authUid = 'student.local',
  activeTab,
  selectedClozePassageId,
  onTabChange,
  onSelectClozePassageId,
}) => {
  const currentTheme = themeMap[theme];
  const [gradeFilter, setGradeFilter] = useState<TrainingGradeFilter>('all');
  const [workspacePanel, setWorkspacePanel] = useState<TrainingWorkspacePanel>('module');
  const [passages, setPassages] = useState<ClozePassageWithProgress[]>([]);
  const [singleChoiceItems, setSingleChoiceItems] = useState<SingleChoiceItem[]>(() =>
    trainingRepository.getSingleChoiceItems()
  );
  const [singleChoiceSets, setSingleChoiceSets] = useState<SingleChoiceSetSummary[]>([]);
  const [trainingProfile, setTrainingProfile] = useState<UserTrainingProfile | null>(null);
  const [statsVersion, setStatsVersion] = useState<number>(0);
  const [weakTopCount, setWeakTopCount] = useState<number>(0);
  const [srsSummaryCounts, setSrsSummaryCounts] = useState<{ due: number; active: number }>({
    due: 0,
    active: 0,
  });

  // Jump-to-item targets from Diagnosis / SRS panels
  const [jumpSingleChoiceId, setJumpSingleChoiceId] = useState<string | null>(null);
  const [jumpClozeTarget, setJumpClozeTarget] = useState<{
    passageId: string;
    blankNo: number;
  } | null>(null);

  const refreshMetrics = useCallback(() => {
    setStatsVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      trainingService.listClozePassages(undefined, authUid),
      trainingService.listSingleChoiceItems(),
      trainingService.listSingleChoiceSets(undefined, authUid),
      trainingService.getProfile(authUid),
    ]).then(([loadedPassages, loadedSingleChoice, loadedSets, loadedProfile]) => {
      if (!active) return;
      setPassages(loadedPassages);
      if (loadedSingleChoice.length > 0) setSingleChoiceItems(loadedSingleChoice);
      setSingleChoiceSets(loadedSets);
      setTrainingProfile(loadedProfile);
    });
    return () => {
      active = false;
    };
  }, [authUid, statsVersion]);

  useEffect(() => {
    let active = true;
    Promise.all([
      trainingService.getDiagnosis(undefined, authUid),
      trainingService.getDueSrsCards(true, authUid),
    ])
      .then(([diag, srs]) => {
        if (!active) return;
        setWeakTopCount(diag.weakestTop3.length);
        setSrsSummaryCounts({ due: srs.dueCount, active: srs.activeCount });
      })
      .catch(() => {
        // Ignore transient offline counts
      });
    return () => {
      active = false;
    };
  }, [authUid, statsVersion]);

  const handleJumpToClozeBlank = (passageId: string, blankNo: number) => {
    setGradeFilter('all');
    onSelectClozePassageId(passageId);
    setJumpClozeTarget({ passageId, blankNo });
    onTabChange('cloze');
    setWorkspacePanel('module');
  };

  const handleJumpToSingleChoice = (itemId: string) => {
    setGradeFilter('all');
    setJumpSingleChoiceId(itemId);
    onTabChange('single_choice');
    setWorkspacePanel('module');
  };

  const totalBlanks = passages.reduce((sum, p) => sum + p.blanks.length, 0);

  return (
    <div className="max-w-7xl mx-auto w-full p-4 md:p-6 space-y-5">
      {/* Top Unified Header & Module Switcher */}
      <div
        className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-4`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2
              className={`text-base md:text-lg font-bold tracking-tight ${currentTheme.textHeading} flex items-center gap-2`}
            >
              <Target className="w-5 h-5 text-indigo-500 shrink-0" />
              <span>综合训练 · 单项填空与完形填空教练</span>
            </h2>
            <p className={`text-xs ${currentTheme.textMuted} mt-1 font-mono tabular-nums`}>
              单项填空 {singleChoiceItems.length} 题 · 完形填空 {passages.length} 篇{' '}
              {totalBlanks} 空 · K1–K4 / C1–C8 / D1–D6 诊断模型
            </p>
          </div>

          {/* Grade Filter Segmented Control */}
          <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl">
            {(
              [
                { id: 'all', label: '全部学段' },
                { id: 'J9', label: '中考 J9' },
                { id: 'H3', label: '高考 H3' },
              ] as const
            ).map((g) => {
              const active = gradeFilter === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGradeFilter(g.id)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    active
                      ? `${currentTheme.accentBtn} shadow-xs`
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sub-module Segmented Switcher + Step 4 Diagnosis & SRS Queue Controls */}
        <div
          className={`pt-3 border-t ${currentTheme.cardBorder} flex flex-wrap items-center justify-between gap-3`}
        >
          <div className="flex flex-wrap items-center gap-1.5 bg-black/5 dark:bg-white/5 p-1 rounded-xl">
            {TRAINING_MODULE_TABS.map((tab) => {
              const active = workspacePanel === 'module' && activeTab === tab.id;
              const Icon = tab.id === 'single_choice' ? CheckSquare : FileText;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setWorkspacePanel('module');
                    onTabChange(tab.id);
                  }}
                  className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    active
                      ? `${currentTheme.accentBtn} shadow-xs`
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
                  }`}
                  title={tab.subtitle}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWorkspacePanel('diagnosis')}
              className={`min-h-[38px] px-3.5 py-1.5 ${currentTheme.roundedSm} border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                workspacePanel === 'diagnosis'
                  ? `${currentTheme.accentBtn} border-transparent`
                  : `${currentTheme.cardBorder} hover:border-indigo-400 ${currentTheme.textHeading}`
              }`}
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono tabular-nums">
                薄弱诊断 (K/C/D){weakTopCount > 0 ? ` · ${weakTopCount}` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspacePanel('srs')}
              className={`min-h-[38px] px-3.5 py-1.5 ${currentTheme.roundedSm} border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                workspacePanel === 'srs'
                  ? `${currentTheme.accentBtn} border-transparent`
                  : `${currentTheme.cardBorder} hover:border-indigo-400 ${currentTheme.textHeading}`
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono tabular-nums">
                单空错题复习 · {srsSummaryCounts.due > 0 ? `到期 ${srsSummaryCounts.due}` : `队列 ${srsSummaryCounts.active}`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Sub-module Body */}
      {workspacePanel === 'diagnosis' ? (
        <TrainingDiagnosisView
          theme={theme}
          authUid={authUid}
          gradeFilter={gradeFilter}
          refreshKey={statsVersion}
          onJumpToClozeBlank={handleJumpToClozeBlank}
          onJumpToSingleChoice={handleJumpToSingleChoice}
        />
      ) : workspacePanel === 'srs' ? (
        <TrainingSrsReviewView
          theme={theme}
          authUid={authUid}
          passages={passages}
          singleChoiceItems={singleChoiceItems}
          refreshKey={statsVersion}
          onJumpToClozeBlank={handleJumpToClozeBlank}
          onJumpToSingleChoice={handleJumpToSingleChoice}
          onSrsMutated={refreshMetrics}
        />
      ) : activeTab === 'single_choice' ? (
        <SingleChoiceWorkspaceView
          theme={theme}
          authUid={authUid}
          gradeFilter={gradeFilter}
          sourceItems={singleChoiceItems}
          sets={singleChoiceSets}
          profile={trainingProfile}
          onProfileUpdated={setTrainingProfile}
          requestedItemId={jumpSingleChoiceId}
          onAttemptRecorded={refreshMetrics}
        />
      ) : (
        <ClozeWorkspaceView
          theme={theme}
          authUid={authUid}
          gradeFilter={gradeFilter}
          sourcePassages={passages}
          profile={trainingProfile}
          onProfileUpdated={setTrainingProfile}
          selectedPassageId={selectedClozePassageId}
          onSelectPassageId={onSelectClozePassageId}
          initialBlankNo={
            jumpClozeTarget && jumpClozeTarget.passageId === selectedClozePassageId
              ? jumpClozeTarget.blankNo
              : undefined
          }
          initialStage={
            jumpClozeTarget && jumpClozeTarget.passageId === selectedClozePassageId
              ? 'replay'
              : undefined
          }
          onAttemptRecorded={refreshMetrics}
        />
      )}
    </div>
  );
};
