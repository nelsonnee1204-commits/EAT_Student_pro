/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { ThemeStyle, DeviceType, ActiveView, VocabSubView, VocabReviewProgress } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import { useLearningRecords } from '../LearningRecordsContext';
import { getAllVocabItems, getStoredReviewProgress, speechEngine } from '../../services/vocabService';
import { audioEngine } from '../../services/audioEngine';
import { VocabLearnTab } from './vocab/VocabLearnTab';
import { VocabAutoFlashTab } from './vocab/VocabAutoFlashTab';
import { VocabSpacedRepetitionTab } from './vocab/VocabSpacedRepetitionTab';
import { VocabQuizTab } from './vocab/VocabQuizTab';
import { VocabExpansionTab } from './vocab/VocabExpansionTab';

interface VocabularyMasterViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  subView?: VocabSubView;
  onSubViewChange?: (subView: VocabSubView) => void;
  reducedMotion?: boolean;
  onSentenceClick?: (sentenceId: string) => void;
  onNavigateView?: (view: ActiveView) => void;
}

export const VocabularyMasterView: React.FC<VocabularyMasterViewProps> = ({
  theme,
  device,
  subView = 'learn',
  onSubViewChange,
  reducedMotion = false,
  onSentenceClick,
  onNavigateView,
}) => {
  const currentTheme = themeMap[theme];
  const vocabList = getAllVocabItems();
  const { records, article, progress } = useLearningRecords();
  const [reviewProgress, setReviewProgress] = useState<Record<string, VocabReviewProgress>>(
    getStoredReviewProgress()
  );

  useEffect(() => {
    setReviewProgress(getStoredReviewProgress());
  }, []);

  // Clear ongoing speech/audio playback cache whenever switching subviews (e.g. from 自动闪 / 复习闪) or leaving
  useEffect(() => {
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    return () => {
      speechEngine.stop();
    };
  }, [subView]);

  return (
    <div className={`flex-1 flex flex-col h-full overflow-hidden ${currentTheme.containerBg} transition-colors`}>
      {/* Active Sub-View Content */}
      <div className="flex-1 flex overflow-hidden">
        {subView === 'learn' && (
          <VocabLearnTab
            vocabList={vocabList}
            reviewProgress={records && article ? progress : reviewProgress}
            theme={theme}
            reducedMotion={reducedMotion}
          />
        )}

        {subView === 'autoFlash' && (
          <VocabAutoFlashTab
            vocabList={vocabList}
            theme={theme}
            reducedMotion={reducedMotion}
          />
        )}

        {subView === 'spaced' && (
          <VocabSpacedRepetitionTab
            vocabList={vocabList}
            theme={theme}
            reducedMotion={reducedMotion}
            onProgressUpdated={setReviewProgress}
          />
        )}

        {subView === 'quiz' && (
          <VocabQuizTab
            vocabList={vocabList}
            theme={theme}
            reducedMotion={reducedMotion}
          />
        )}

        {subView === 'expansion' && (
          <VocabExpansionTab
            vocabList={vocabList}
            theme={theme}
            reducedMotion={reducedMotion}
          />
        )}
      </div>
    </div>
  );
};
