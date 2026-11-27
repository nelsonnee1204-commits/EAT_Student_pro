/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { ThemeStyle, DeviceType } from '../../types/article';
import { difficultSentenceList } from '../../data/articleData';
import { mockRepository } from '../../services/mockRepository';
import { themeMap } from '../../utils/themeConfig';
import { audioEngine } from '../../services/audioEngine';
import { speechEngine } from '../../services/vocabService';
import { ThreeLayerSentencePlayer } from './ThreeLayerSentencePlayer';
import { Volume2, Layers } from 'lucide-react';

interface DifficultSentencesViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  reducedMotion?: boolean;
  onSentenceClick?: (sentenceId: string) => void;
}

export const DifficultSentencesView: React.FC<DifficultSentencesViewProps> = ({
  theme,
  device,
  reducedMotion = false,
  onSentenceClick,
}) => {
  const currentTheme = themeMap[theme];
  const [selectedTabIndex, setSelectedTabIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [diagramMode, setDiagramMode] = useState<'animated' | 'legacy'>('animated');

  const rawCurrentDiff = difficultSentenceList[selectedTabIndex] || difficultSentenceList[0];
  const prototypeMatch =
    rawCurrentDiff && !rawCurrentDiff.threeLayerAnalysis
      ? mockRepository
          .getDifficultSentences()
          .find(
            (m) =>
              m.threeLayerAnalysis &&
              m.text.trim().toLowerCase() === rawCurrentDiff.text.trim().toLowerCase(),
          )
      : undefined;
  const currentDiff =
    rawCurrentDiff && !rawCurrentDiff.threeLayerAnalysis && prototypeMatch?.threeLayerAnalysis
      ? { ...rawCurrentDiff, threeLayerAnalysis: prototypeMatch.threeLayerAnalysis }
      : rawCurrentDiff;

  useEffect(() => {
    if (!currentDiff) {
      setIsPlaying(false);
      return;
    }
    const unsubscribe = audioEngine.subscribe((state) => {
      const isTargetSentence = state.activeSentenceId === currentDiff.sentenceId;
      setIsPlaying(state.status === 'playing' && isTargetSentence);
    });
    return unsubscribe;
  }, [currentDiff]);

  useEffect(() => {
    return () => {
      audioEngine.clearPlaybackCache();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
    };
  }, []);

  if (!currentDiff) {
    return (
      <div className="w-full flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
        当前教案暂未配置难句精解数据。
      </div>
    );
  }

  const hasThreeLayer = Boolean(currentDiff.threeLayerAnalysis);
  const hasLegacyHtml = Boolean(currentDiff.detailHtmlView);
  const showAnimated = hasThreeLayer && (diagramMode === 'animated' || !hasLegacyHtml);

  const stopAnyVoice = () => {
    speechEngine.stop();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  };

  const handleSelectTab = (index: number) => {
    stopAnyVoice();
    audioEngine.clearPlaybackCache();
    setSelectedTabIndex(index);
  };

  const handlePlayAudio = (sentenceId: string) => {
    stopAnyVoice();
    if (isPlaying) {
      audioEngine.clearPlaybackCache();
      setIsPlaying(false);
      return;
    }

    audioEngine.clearPlaybackCache();
    audioEngine.playSentenceSlice(sentenceId);
    if (onSentenceClick) {
      onSentenceClick(sentenceId);
    }
  };

  return (
    <div className="w-full flex-1 flex flex-col overflow-y-auto p-3.5 md:p-6 space-y-5 max-w-5xl mx-auto">
      {/* Top Header & Sentence Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-800">
        <div>
          <h2 className={`text-lg md:text-xl font-bold ${currentTheme.textHeading} font-display`}>
            难句精解 · 三层阅读法动态透视
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            主干 S-V-O → 修饰连线 → 从句内部主谓宾 → 合拢顺译
          </p>
        </div>

        {/* Dynamic Sentence Tabs */}
        <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800/80 p-1 rounded-xl shrink-0">
          {difficultSentenceList.map((item, index) => {
            const isTabActive = selectedTabIndex === index;
            return (
              <button
                key={item.id}
                onClick={() => handleSelectTab(index)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  isTabActive
                    ? `${currentTheme.accentBtn} shadow-xs font-bold`
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-white/10'
                }`}
                title={`查看难句 ${index + 1} (${item.sentenceId.toUpperCase()})`}
              >
                <span>难句 {index + 1}</span>
                <span
                  className={`text-[10px] font-mono tabular-nums ${
                    isTabActive ? 'opacity-90' : 'opacity-60'
                  }`}
                >
                  {item.sentenceId.toUpperCase()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. 原文卡片 */}
      <div
        className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-3`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
              难句 0{selectedTabIndex + 1}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              句段 {currentDiff.sentenceId.toUpperCase()}
            </span>
            {device === 'pad' && (
              <>
                <span aria-hidden="true">·</span>
                <span>点按片段可钻取从句结构</span>
              </>
            )}
          </div>

          <button
            onClick={() => handlePlayAudio(currentDiff.sentenceId)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all shadow-xs cursor-pointer ${
              isPlaying
                ? 'bg-emerald-600 text-white ring-2 ring-emerald-400/40'
                : `${currentTheme.accentBtn}`
            }`}
            title="播放本句标准英文原声"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{isPlaying ? '正在播放原声...' : '播放原声'}</span>
          </button>
        </div>

        <blockquote className="text-base md:text-lg font-medium text-slate-900 dark:text-slate-50 leading-relaxed font-display bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 rounded-xl px-4 py-3">
          “{currentDiff.text}”
        </blockquote>
      </div>

      {/* 2. 三层阅读法动画播放器（优先）或兼容静态图解 */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Layers className="w-3.5 h-3.5 text-indigo-500" />
            <span>
              {showAnimated
                ? 'V2.0 结构化动态精讲舞台（可逐步点击或自动语音同步演示）'
                : 'V1.0 静态分层结构图解（兼容模式）'}
            </span>
          </span>

          {hasThreeLayer && hasLegacyHtml && (
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setDiagramMode('animated')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  showAnimated
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                动态三层精讲
              </button>
              <button
                type="button"
                onClick={() => setDiagramMode('legacy')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  !showAnimated
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                静态全景图
              </button>
            </div>
          )}
        </div>

        {showAnimated ? (
          <ThreeLayerSentencePlayer
            key={`three-layer-${currentDiff.id}`}
            sentence={currentDiff}
            theme={theme}
            reducedMotion={reducedMotion}
            onStopExternalAudio={() => {
              audioEngine.clearPlaybackCache();
              speechEngine.stop();
            }}
          />
        ) : hasLegacyHtml ? (
          <div
            key={`detail-view-${currentDiff.id}`}
            className={`w-full rounded-2xl overflow-hidden border border-slate-200/90 dark:border-slate-800 shadow-md bg-white ${
              !reducedMotion ? 'animate-fade-in-slide-up' : ''
            }`}
          >
            <iframe
              srcDoc={currentDiff.detailHtmlView}
              title={`难句结构图-${currentDiff.id}`}
              className="w-full h-[620px] md:h-[680px] border-0 block bg-[#f7f8fa]"
              sandbox="allow-scripts allow-same-origin"
            />
          </div>
        ) : (
          <div className="p-8 text-center text-sm text-slate-400 bg-black/5 rounded-2xl">
            暂无当前句子的详细图解结构
          </div>
        )}
      </div>
    </div>
  );
};
