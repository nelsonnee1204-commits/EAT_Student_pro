/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { VocabItem, ThemeStyle, VocabReviewProgress } from '../../../types/article';
import { themeMap } from '../../../utils/themeConfig';
import { speechEngine } from '../../../services/vocabService';
import { audioEngine } from '../../../services/audioEngine';
import {
  Volume2,
  Search,
  BookOpen,
  Sparkles,
  CheckCircle2,
  HelpCircle,
  Quote,
  Lightbulb,
} from 'lucide-react';

interface VocabLearnTabProps {
  vocabList: VocabItem[];
  reviewProgress: Record<string, VocabReviewProgress>;
  theme: ThemeStyle;
  reducedMotion?: boolean;
}

export const VocabLearnTab: React.FC<VocabLearnTabProps> = ({
  vocabList,
  reviewProgress,
  theme,
  reducedMotion = false,
}) => {
  const currentTheme = themeMap[theme];
  const [selectedWordId, setSelectedWordId] = useState<string>(vocabList[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<string>('all');

  const filteredList = vocabList.filter((item) => {
    const matchesSearch =
      item.word.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.chinese.includes(searchQuery);
    const matchesLevel = levelFilter === 'all' || item.level === levelFilter;
    return matchesSearch && matchesLevel;
  });

  const selectedItem =
    vocabList.find((item) => item.id === selectedWordId) || filteredList[0] || vocabList[0];

  const currentProgress = selectedItem ? reviewProgress[selectedItem.id] : null;
  const [playingState, setPlayingState] = useState<'normal' | 'slow' | 'sentence' | null>(null);
  const speechReqRef = useRef(0);
  const lastAutoSpokenIdRef = useRef<string | null>(null);

  const speakClean = useCallback(
    async (text: string, speed: number, type: 'normal' | 'slow' | 'sentence') => {
      const reqId = ++speechReqRef.current;
      audioEngine.clearPlaybackCache();
      speechEngine.stop();
      setPlayingState(type);
      try {
        await speechEngine.speak(text, speed);
      } finally {
        if (reqId === speechReqRef.current) {
          setPlayingState(null);
        }
      }
    },
    [],
  );

  // Auto-pronounce when entering the Learn tab or when selectedItem changes via filter/reset
  useEffect(() => {
    if (!selectedItem) return;
    if (lastAutoSpokenIdRef.current === selectedItem.id) return;

    lastAutoSpokenIdRef.current = selectedItem.id;
    speechEngine.stop();
    const timer = window.setTimeout(() => {
      void speakClean(selectedItem.word, 1.0, 'normal');
    }, 60);

    return () => {
      window.clearTimeout(timer);
    };
  }, [selectedItem?.id, speakClean]);

  // Clear all playback cache on unmount
  useEffect(() => {
    return () => {
      speechReqRef.current++;
      speechEngine.stop();
    };
  }, []);

  const handleSelectWord = (item: VocabItem) => {
    lastAutoSpokenIdRef.current = item.id;
    setSelectedWordId(item.id);
    void speakClean(item.word, 1.0, 'normal');
  };

  const handlePlayWord = async (speed: number = 1.0, type: 'normal' | 'slow' = 'normal') => {
    if (selectedItem) {
      await speakClean(selectedItem.word, speed, type);
    }
  };

  const handlePlaySentence = async (sentence: string) => {
    await speakClean(sentence, 0.9, 'sentence');
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row overflow-hidden h-full">
      {/* Left Column: Word Index with Search & Filter */}
      <div className="w-full md:w-80 lg:w-96 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 flex flex-col bg-slate-50/50 dark:bg-slate-900/40 shrink-0">
        {/* Search & Level Filter */}
        <div className="p-3 border-b border-slate-200/80 dark:border-slate-800 flex flex-col gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索英文单词或中文..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none text-[11px]">
            {['all', '初中', '高中', '四级', '雅思'].map((lvl) => (
              <button
                key={lvl}
                onClick={() => setLevelFilter(lvl)}
                className={`px-2 py-0.5 rounded-lg font-medium transition-colors cursor-pointer shrink-0 ${
                  levelFilter === lvl
                    ? 'bg-indigo-600 text-white font-bold'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                {lvl === 'all' ? '全部难度' : lvl}
              </button>
            ))}
          </div>
        </div>

        {/* Word List Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60 p-1">
          {filteredList.map((item) => {
            const isSelected = selectedItem?.id === item.id;
            const prog = reviewProgress[item.id];
            return (
              <button
                key={item.id}
                onClick={() => handleSelectWord(item)}
                className={`w-full text-left p-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  isSelected
                    ? `${currentTheme.accentBtn} shadow-sm font-semibold`
                    : 'hover:bg-black/5 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm tracking-tight truncate">{item.word}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.2 rounded font-semibold shrink-0 ${
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-black/5 dark:bg-white/10 text-slate-500'
                      }`}
                    >
                      {item.pos}
                    </span>
                  </div>
                  <div className={`text-xs truncate mt-0.5 ${isSelected ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'}`}>
                    {item.chinese}
                  </div>
                </div>

                <div className="flex flex-col items-end shrink-0 gap-1">
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                    }`}
                  >
                    {item.level}
                  </span>
                  {prog?.status === 'mastered' && (
                    <span className={`text-[10px] flex items-center gap-0.5 ${isSelected ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      <CheckCircle2 className="w-3 h-3" />
                      <span>已熟知</span>
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Column: Detailed Word Presentation Deck */}
      {selectedItem ? (
        <div className="flex-1 overflow-y-auto p-4 md:p-8 flex flex-col gap-6">
          {/* Header Card: Word, Phonetic, POS, Speech Controls */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs relative overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-3">
                  <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight font-display text-slate-900 dark:text-white">
                    {selectedItem.word}
                  </h1>
                  <span className="px-2.5 py-1 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
                    {selectedItem.pos}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/5 text-slate-500 font-mono">
                    {selectedItem.level}
                  </span>
                </div>

                {/* Phonetic & Speech Buttons */}
                <div className="flex items-center gap-3 mt-3">
                  <span className="font-mono text-base text-indigo-600 dark:text-indigo-400 font-medium">
                    {selectedItem.phonetic}
                  </span>
                  <button
                    onClick={() => handlePlayWord(1.0, 'normal')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer ${
                      playingState === 'normal'
                        ? 'bg-indigo-700 text-white ring-2 ring-indigo-400'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    }`}
                    title="标准原声发音 (1.0x)"
                  >
                    <Volume2 className={`w-4 h-4 ${playingState === 'normal' ? 'animate-pulse' : ''}`} />
                    <span>{playingState === 'normal' ? '朗读中...' : '朗读'}</span>
                  </button>
                  <button
                    onClick={() => handlePlayWord(0.75, 'slow')}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      playingState === 'slow'
                        ? 'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 ring-2 ring-indigo-400'
                        : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-300'
                    }`}
                    title="慢速发音 (0.75x)"
                  >
                    <span>{playingState === 'slow' ? '慢速播放中' : '0.75x 慢速'}</span>
                  </button>
                </div>
              </div>

              {/* Status Badge */}
              <div className="flex flex-col items-end gap-1">
                <span className="text-xs font-medium text-slate-400">学习掌握度</span>
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                  {currentProgress?.status === 'mastered' ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>第 4 记忆盒 · 已完全熟知</span>
                    </>
                  ) : currentProgress?.status === 'learning' ? (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      <span>第 {currentProgress.box} 记忆盒 · 积极复习中</span>
                    </>
                  ) : (
                    <>
                      <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                      <span>未加入复习池</span>
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* Chinese & English Definition */}
            <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-3">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider shrink-0">
                  中文解释
                </span>
                <span className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {selectedItem.chinese}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider shrink-0">
                  英文双解
                </span>
                <span className="text-sm italic text-slate-600 dark:text-slate-300">
                  {selectedItem.englishDef}
                </span>
              </div>
            </div>
          </div>

          {/* Collocation & Real Context Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Collocations */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider mb-2">
                  <Lightbulb className="w-4 h-4" />
                  <span>核心固定搭配 (Collocations)</span>
                </div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 mt-2">
                  {selectedItem.collocation}
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
                地道表达习惯，常考写作与高分口语
              </div>
            </div>

            {/* Context Origin Sentence */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-2">
                  <div className="flex items-center gap-2">
                    <Quote className="w-4 h-4" />
                    <span>课文语境例句</span>
                  </div>
                  <button
                    onClick={() => handlePlaySentence(selectedItem.exampleSentence)}
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      playingState === 'sentence'
                        ? 'bg-emerald-100 text-emerald-800 ring-2 ring-emerald-400 animate-pulse'
                        : 'hover:bg-black/5 dark:hover:bg-white/10 text-emerald-600 dark:text-emerald-400'
                    }`}
                    title="播放例句发音"
                  >
                    <Volume2 className={`w-4 h-4 ${playingState === 'sentence' ? 'animate-bounce' : ''}`} />
                  </button>
                </div>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 italic mt-2">
                  "{selectedItem.exampleSentence}"
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
                出处：本课原文典型原句，加深课内理解
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-slate-400">
          请从左侧选择单词进行学习
        </div>
      )}
    </div>
  );
};
