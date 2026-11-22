/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { ThemeStyle, DeviceType } from '../../types/article';
import { difficultSentenceList } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { audioEngine } from '../../services/audioEngine';
import { speechEngine } from '../../services/vocabService';
import { Volume2, Layers, BookOpen, Sparkles, CheckCircle2 } from 'lucide-react';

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

  const currentDiff = difficultSentenceList[selectedTabIndex] || difficultSentenceList[0];

  useEffect(() => {
    if (!currentDiff) {
      setIsPlaying(false);
      return;
    }
    const unsubscribe = audioEngine.subscribe(state => {
      const isTargetSentence = state.activeSentenceId === currentDiff.sentenceId;
      setIsPlaying(state.status === 'playing' && isTargetSentence);
    });
    return unsubscribe;
  }, [currentDiff]);

  useEffect(() => {
    return () => {
      audioEngine.clearPlaybackCache();
    };
  }, []);

  if (!currentDiff) {
    return (
      <div className="w-full flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
        当前教案暂未配置难句精解数据。
      </div>
    );
  }

  const handleSelectTab = (index: number) => {
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    setSelectedTabIndex(index);
  };

  const handlePlayAudio = (sentenceId: string) => {
    speechEngine.stop();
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
    <div className="w-full flex-1 flex flex-col overflow-y-auto p-3.5 md:p-6 space-y-4 max-w-5xl mx-auto">
      {/* Top Header & Page Tabs: 难句1, 难句2, 难句3 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-800">
        <div>
          <h2 className={`text-lg md:text-xl font-bold ${currentTheme.textHeading} flex items-center gap-2 font-display`}>
            <span>🧩</span>
            <span>难句精解 · 分层结构透析</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            采用三层阅读法剖析主干、修饰线与从句内部构造
          </p>
        </div>

        {/* Dynamic Sentence Tabs: 难句1, 难句2, 难句3 */}
        <div className="flex items-center gap-1.5 bg-black/5 dark:bg-white/5 p-1 rounded-xl shrink-0">
          {difficultSentenceList.map((item, index) => {
            const isTabActive = selectedTabIndex === index;
            return (
              <button
                key={item.id}
                onClick={() => handleSelectTab(index)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  isTabActive
                    ? `${currentTheme.accentBtn} shadow-sm font-bold scale-[1.02]`
                    : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
                title={`查看难句 ${index + 1} (${item.sentenceId.toUpperCase()})`}
              >
                <span>难句{index + 1}</span>
                <span className={`text-[10px] px-1 py-0.2 rounded font-mono ${isTabActive ? 'bg-white/20 text-white' : 'opacity-60'}`}>
                  {item.sentenceId.toUpperCase()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. 先显示：原文即 text */}
      <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-3`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/50">
              难句 0{selectedTabIndex + 1} 原文
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              对应文章句段 {currentDiff.sentenceId.toUpperCase()}
            </span>
          </div>

          {/* Audio Player Button */}
          <button
            onClick={() => handlePlayAudio(currentDiff.sentenceId)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer ${
              isPlaying
                ? 'bg-emerald-600 text-white ring-2 ring-emerald-400/40'
                : `${currentTheme.accentBtn}`
            }`}
            title="播放本句标准原声音频"
          >
            <Volume2 className={`w-3.5 h-3.5 ${isPlaying ? 'animate-pulse' : ''}`} />
            <span>{isPlaying ? '正在播放原声...' : '播放原声'}</span>
          </button>
        </div>

        {/* English Sentence Text */}
        <blockquote className="text-base md:text-lg font-medium text-slate-900 dark:text-slate-50 leading-relaxed font-display border-l-3 border-indigo-500 pl-3 py-0.5">
          "{currentDiff.text}"
        </blockquote>

        {/* Translation and Key Grammar Hint */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
          <div className="text-slate-600 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-white">中文意译：</strong>
            <span>{currentDiff.translation}</span>
          </div>
          <div className="text-slate-600 dark:text-slate-300">
            <strong className="text-indigo-600 dark:text-indigo-400">语法亮点：</strong>
            <span>{currentDiff.highlight}</span>
          </div>
        </div>
      </div>

      {/* 2. 然后在显示 detailHtmlView */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
          <span className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-indigo-500" />
            <span>定语从句分层结构与三层阅读解析图</span>
          </span>
          <span className="text-[11px] opacity-75">
            支持横向拖拽与手势平移查看完整逻辑链
          </span>
        </div>

        {/* Render HTML / SVG diagram inside isolated iframe with tab switch transition */}
        {currentDiff.detailHtmlView ? (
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
