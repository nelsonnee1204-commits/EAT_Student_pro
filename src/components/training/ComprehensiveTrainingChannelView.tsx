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

  const activeProfileLevel =
    activeTab === 'cloze'
      ? trainingProfile?.clozeLevel ?? 'B1'
      : trainingProfile?.singleChoiceLevel ?? 'B1';

  return (
    <div className="w-full flex flex-col">
      {/* Slim Sub-Menu Bar (~42px, mirrors 全面学习 sub-nav) */}
      <div
        className={`w-full border-b ${currentTheme.cardBorder} ${currentTheme.cardBg} px-3 md:px-6 py-1.5`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 overflow-x-auto whitespace-nowrap">
          <div className="flex items-center gap-1 text-xs">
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    active
                      ? `${currentTheme.accentBtn} shadow-xs`
                      : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                  title={tab.subtitle}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setWorkspacePanel('diagnosis')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                workspacePanel === 'diagnosis'
                  ? `${currentTheme.accentBtn} shadow-xs`
                  : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>薄弱诊断{weakTopCount > 0 ? ` (${weakTopCount})` : ''}</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspacePanel('srs')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                workspacePanel === 'srs'
                  ? `${currentTheme.accentBtn} shadow-xs`
                  : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span>错题复习</span>
              <span className="px-1.5 py-0.2 rounded-full bg-black/10 dark:bg-white/10 font-mono text-[11px] tabular-nums">
                {srsSummaryCounts.due > 0 ? srsSummaryCounts.due : srsSummaryCounts.active}
              </span>
            </button>
          </div>

          <div className={`text-xs ${currentTheme.textMuted} hidden sm:flex items-center gap-1 shrink-0`}>
            <span>当前档案目标：</span>
            <span className={`font-mono font-bold ${currentTheme.textHeading}`}>
              {activeProfileLevel}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content Area (maximized vertical space for answering) */}
      <div className="max-w-7xl mx-auto w-full px-3 md:px-6 py-3 space-y-3">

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
    </div>
  );
};
