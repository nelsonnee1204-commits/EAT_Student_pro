/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useLearningRecords } from '../../LearningRecordsContext';
import { formatEatApiError } from '../../../services/apiClient';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { VocabItem, ThemeStyle, VocabReviewProgress, ReviewRating } from '../../../types/article';
import { themeMap } from '../../../utils/themeConfig';
import {
  speechEngine,
  updateWordRating,
  getStoredReviewProgress,
  resetAllReviewProgress,
} from '../../../services/vocabService';
import { audioEngine } from '../../../services/audioEngine';
import {
  Brain,
  RotateCw,
  Volume2,
  CheckCircle,
  HelpCircle,
  AlertCircle,
  Sparkles,
  Award,
  Clock,
  Tag,
  ListFilter,
} from 'lucide-react';

interface VocabSpacedRepetitionTabProps {
  vocabList: VocabItem[];
  theme: ThemeStyle;
  reducedMotion?: boolean;
  onProgressUpdated?: (newProgress: Record<string, VocabReviewProgress>) => void;
}

export const VocabSpacedRepetitionTab: React.FC<VocabSpacedRepetitionTabProps> = ({
  vocabList,
  theme,
  reducedMotion = false,
  onProgressUpdated,
}) => {
  const currentTheme = themeMap[theme];
  const { records, article, progress: cloudProgress, changed } = useLearningRecords();
  const isCloud = !!(records && article);
  const [localProgress, setProgress] = useState<Record<string, VocabReviewProgress>>(
    getStoredReviewProgress()
  );
  const progress = isCloud ? cloudProgress : localProgress;
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'unlearned' | 'learning' | 'mastered'>('all');

  // Filter word list based on recognition status
  const filteredWords = useMemo(() => {
    return vocabList.filter((item) => {
      const p = progress[item.id];
      const status = p?.recognitionStatus || 'unlearned';

      if (filterMode === 'unlearned') return status === 'unlearned';
      if (filterMode === 'learning') return status === 'forgot' || status === 'hard' || status === 'good';
      if (filterMode === 'mastered') return status === 'easy';
      return true; // 'all'
    });
  }, [vocabList, progress, filterMode]);

  const currentItem = filteredWords[currentIndex] || filteredWords[0] || vocabList[0];
  const currentProgress = currentItem ? progress[currentItem.id] : null;

  // Requirement 3: Strict counts based purely on user's last pressed rating ("每个单词以最后按的状态为准")
  const stats = useMemo(() => {
    const counts = {
      forgot: 0,    // 忘记 (第1盒)
      hard: 0,      // 模糊 (第2盒)
      good: 0,      // 认识 (第3盒)
      easy: 0,      // 熟知 (第4盒)
      unlearned: 0, // 尚未评定
    };

    vocabList.forEach((item) => {
      const p = progress[item.id];
      const status = p?.recognitionStatus || 'unlearned';
      if (status in counts) {
        counts[status as keyof typeof counts] += 1;
      } else {
        counts.unlearned += 1;
      }
    });

    const ratedCount = counts.forgot + counts.hard + counts.good + counts.easy;
    const masteryPercent = vocabList.length > 0 ? Math.round((counts.easy / vocabList.length) * 100) : 0;

    return {
      ...counts,
      ratedCount,
      masteryPercent,
      total: vocabList.length,
    };
  }, [vocabList, progress]);

  // Requirement 2: Automatically play pronunciation when entering each new word in Spaced Repetition
  useEffect(() => {
    if (!currentItem) return;

    audioEngine.clearPlaybackCache();
    speechEngine.stop();
    const timer = setTimeout(() => {
      speechEngine.speak(currentItem.word, 1.0);
    }, 120);

    return () => {
      clearTimeout(timer);
      speechEngine.stop();
    };
  }, [currentItem?.id]);

  // Cleanup on tab unmount
  useEffect(() => {
    return () => {
      speechEngine.stop();
    };
  }, []);

  const handleFlip = useCallback(() => {
    setIsFlipped((prev) => !prev);
  }, []);

  // Handle rating choice: strictly updates this word's recognition status and advances to next
  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentItem) return;

      speechEngine.stop();
      audioEngine.clearPlaybackCache();
      try {
        if (records && article) {
          records.addReview({
            kind: 'review', id: crypto.randomUUID(), lexicalId: currentItem.id,
            contentId: article.articleId, rating, createdAt: Date.now(),
          });
          changed();
        } else {
          const updated = updateWordRating(currentItem.id, rating);
          const newProgress = { ...progress, [currentItem.id]: updated };
          setProgress(newProgress);
          onProgressUpdated?.(newProgress);
        }
        setRatingError(null);
      } catch (error) {
        setRatingError(`无法保存复习评分：${formatEatApiError(error)}`);
        return;
      }

      // Advance to next card smoothly
      setIsFlipped(false);
      if (currentIndex < filteredWords.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      } else {
        setCurrentIndex(0);
      }
    },
    [currentItem, progress, currentIndex, filteredWords.length, onProgressUpdated, records, article, changed]
  );

  const handleReset = useCallback(() => {
    if (window.confirm('确定要清空并重置所有单词的“认识状态”与复习记录吗？')) {
      speechEngine.stop();
      resetAllReviewProgress();
      const fresh = {};
      setProgress(fresh);
      if (onProgressUpdated) onProgressUpdated(fresh);
      setCurrentIndex(0);
      setIsFlipped(false);
    }
  }, [onProgressUpdated]);

  // Visual helper for recognition status badge
  const renderRecognitionBadge = (p: VocabReviewProgress | null | undefined) => {
    if (isCloud && p) {
      return <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-700 dark:bg-indigo-950 dark:text-indigo-200">云端第 {p.box} 盒</span>;
    }
    const status = p?.recognitionStatus || 'unlearned';
    switch (status) {
      case 'forgot':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 shadow-xs">
            <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
            <span>认识状态: 忘记 (第1盒)</span>
          </span>
        );
      case 'hard':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60 shadow-xs">
            <HelpCircle className="w-3.5 h-3.5 text-amber-500" />
            <span>认识状态: 模糊 (第2盒)</span>
          </span>
        );
      case 'good':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900/60 shadow-xs">
            <Sparkles className="w-3.5 h-3.5 text-blue-500" />
            <span>认识状态: 认识 (第3盒)</span>
          </span>
        );
      case 'easy':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60 shadow-xs">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
            <span>认识状态: 熟知 (第4盒)</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 shadow-xs">
            <Tag className="w-3.5 h-3.5 text-slate-400" />
            <span>认识状态: 尚未评定 (未学)</span>
          </span>
        );
    }
  };

  if (!currentItem) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
        <Award className="w-16 h-16 text-emerald-500 mb-3" />
        <h3 className="text-xl font-bold text-slate-800 dark:text-white">该分类已全部完成！</h3>
        <p className="text-sm text-slate-500 mt-1">
          当前分类中暂无可复习的词条，可切换到“全部”以继续温故知新。
        </p>
        <button
          onClick={() => {
            setFilterMode('all');
            setCurrentIndex(0);
          }}
          className="mt-4 px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm cursor-pointer transition-all"
        >
          查看全部词条 ({vocabList.length})
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-between p-4 md:p-8 max-w-4xl mx-auto w-full h-full">
      {/* Top Header: Leitner 4 Boxes & Status Statistics */}
      <div className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-3xl shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Left: Overall Mastery Meter */}
        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex flex-col items-center justify-center shrink-0">
            <span className="font-extrabold text-sm text-indigo-600 dark:text-indigo-400 font-mono">
              {stats.masteryPercent}%
            </span>
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Brain className="w-4 h-4 text-indigo-500" />
              <span>复习闪 · 认识状态统计</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              已评定 {stats.ratedCount} / {stats.total} 词 · 待评定 {stats.unlearned} 词
            </div>
          </div>
        </div>

        {/* Center: 4 Status Boxes (Strict Counts based on Last Pressed Status) */}
        <div className="grid grid-cols-4 gap-2 w-full md:w-auto text-center">
          {/* Box 1: 忘记 */}
          <div className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60">
            <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400">盒 1: 忘记</div>
            <div className="font-mono font-black text-sm text-rose-700 dark:text-rose-300">
              {stats.forgot}
            </div>
          </div>

          {/* Box 2: 模糊 */}
          <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60">
            <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">盒 2: 模糊</div>
            <div className="font-mono font-black text-sm text-amber-700 dark:text-amber-300">
              {stats.hard}
            </div>
          </div>

          {/* Box 3: 认识 */}
          <div className="px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60">
            <div className="text-[10px] font-bold text-blue-600 dark:text-blue-400">盒 3: 认识</div>
            <div className="font-mono font-black text-sm text-blue-700 dark:text-blue-300">
              {stats.good}
            </div>
          </div>

          {/* Box 4: 熟知 */}
          <div className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60">
            <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">盒 4: 熟知</div>
            <div className="font-mono font-black text-sm text-emerald-700 dark:text-emerald-300">
              {stats.easy}
            </div>
          </div>
        </div>

        {/* Right: Filters */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'unlearned', label: '未评' },
                { id: 'learning', label: '温故' },
                { id: 'mastered', label: '熟知' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  speechEngine.stop();
                  setFilterMode(item.id);
                  setCurrentIndex(0);
                  setIsFlipped(false);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                  filterMode === item.id
                    ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Flashcard with Flip Interaction */}
      <div
        onClick={handleFlip}
        className={`w-full max-w-2xl flex-1 my-4 bg-white dark:bg-slate-900 border-2 rounded-3xl p-8 flex flex-col justify-between shadow-xl cursor-pointer select-none transition-all duration-300 relative ${
          isFlipped
            ? 'border-indigo-500 shadow-indigo-500/10'
            : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
        }`}
        title="点击卡片翻转：查看中英双解与搭配例句"
      >
        {/* Card Header Info: Progress, Level, and Current Recognition Status */}
        <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-lg bg-black/5 dark:bg-white/5 font-mono text-slate-500 font-bold">
              {currentIndex + 1} / {filteredWords.length}
            </span>
            <span className="font-mono text-indigo-600 dark:text-indigo-400 font-bold">
              {currentItem.level} · {currentItem.pos}
            </span>
          </div>

          {/* Current Word Recognition Status Badge */}
          <div>{renderRecognitionBadge(currentProgress)}</div>
        </div>

        {/* Card Center: Front (Recall) vs Back (Revealed Details) */}
        {!isFlipped ? (
          /* Card Front: Active Recall with Auto-Pronunciation */
          <div className="flex flex-col items-center justify-center my-auto text-center py-8">
            <div className="flex items-center gap-3">
              <h2 className="text-4xl md:text-5xl font-black font-display tracking-tight text-slate-900 dark:text-white">
                {currentItem.word}
              </h2>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  speechEngine.speak(currentItem.word, 1.0);
                }}
                className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-indigo-600 dark:text-indigo-400 transition-colors cursor-pointer"
                title="重新朗读发音"
              >
                <Volume2 className="w-6 h-6" />
              </button>
            </div>
            <p className="font-mono text-lg text-slate-500 dark:text-slate-400 mt-2">
              {currentItem.phonetic}
            </p>
            <div className="mt-8 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 flex items-center gap-2">
              <RotateCw className="w-3.5 h-3.5 text-indigo-500" />
              <span>大脑主动回忆释义（点击卡片翻看中英解析）</span>
            </div>
          </div>
        ) : (
          /* Card Back: Revealed Meaning & Collocation */
          <div className="flex flex-col my-auto py-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="text-2xl font-black text-slate-900 dark:text-white">
                  {currentItem.word}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 font-bold">
                  {currentItem.pos}
                </span>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  speechEngine.speak(currentItem.word, 1.0);
                }}
                className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 hover:bg-indigo-100 transition-colors"
                title="朗读发音"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>

            <div className="my-4">
              <div className="text-xl md:text-2xl font-extrabold text-indigo-600 dark:text-indigo-400">
                {currentItem.chinese}
              </div>
              <div className="text-xs italic text-slate-500 mt-1">
                {currentItem.englishDef}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-xs flex flex-col gap-2">
              <div>
                <span className="font-bold text-slate-400 mr-2">搭配:</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {currentItem.collocation}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200/40 dark:border-slate-700/60">
                <span className="font-bold text-slate-400 mr-2">例句:</span>
                <span className="italic text-slate-600 dark:text-slate-300">
                  "{currentItem.exampleSentence}"
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Card Footer: Detailed Recognition State Description */}
        <div className="w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <span>
              {currentProgress?.lastReviewedAt
                ? `上次评定: ${new Date(currentProgress.lastReviewedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : '尚未评定'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span>
              {currentProgress?.streak ? `连续正确: ${currentProgress.streak} 次` : '点击下方评级更新状态'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom 4 Spaced Repetition Rating Buttons */}
      <div className="w-full max-w-2xl grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {/* 1. 忘记 (Forgot) */}
        <button
          onClick={() => handleRate('forgot')}
          className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-700 dark:text-rose-400 transition-all flex flex-col items-center gap-1 shadow-xs cursor-pointer group hover:scale-[1.02]"
        >
          <div className="flex items-center gap-1 font-bold text-sm">
            <AlertCircle className="w-4 h-4 text-rose-500" />
            <span>忘记</span>
          </div>
          <span className="text-[10px] text-rose-500 font-mono">{isCloud ? '回到第1盒' : '归入第1盒 · 10分钟后'}</span>
        </button>

        {/* 2. 模糊 (Hard) */}
        <button
          onClick={() => handleRate('hard')}
          className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/60 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-400 transition-all flex flex-col items-center gap-1 shadow-xs cursor-pointer group hover:scale-[1.02]"
        >
          <div className="flex items-center gap-1 font-bold text-sm">
            <HelpCircle className="w-4 h-4 text-amber-500" />
            <span>模糊</span>
          </div>
          <span className="text-[10px] text-amber-500 font-mono">{isCloud ? '保留当前盒' : '归入第2盒 · 1天后'}</span>
        </button>

        {/* 3. 认识 (Good) */}
        <button
          onClick={() => handleRate('good')}
          className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-700 dark:text-blue-400 transition-all flex flex-col items-center gap-1 shadow-xs cursor-pointer group hover:scale-[1.02]"
        >
          <div className="flex items-center gap-1 font-bold text-sm">
            <Sparkles className="w-4 h-4 text-blue-500" />
            <span>认识</span>
          </div>
          <span className="text-[10px] text-blue-500 font-mono">{isCloud ? '升一盒' : '归入第3盒 · 3天后'}</span>
        </button>

        {/* 4. 熟知 (Easy) */}
        <button
          onClick={() => handleRate('easy')}
          className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 transition-all flex flex-col items-center gap-1 shadow-xs cursor-pointer group hover:scale-[1.02]"
        >
          <div className="flex items-center gap-1 font-bold text-sm">
            <CheckCircle className="w-4 h-4 text-emerald-500" />
            <span>熟知</span>
          </div>
          <span className="text-[10px] text-emerald-500 font-mono">{isCloud ? '升一盒' : '归入第4盒 · 7天后'}</span>
        </button>
      </div>

      {ratingError && <p role="alert" className="mt-2 text-xs text-rose-600">{ratingError}</p>}
      {!isCloud && <div className="mt-3 text-[11px] text-slate-400">
        <button
          onClick={handleReset}
          className="hover:text-rose-500 underline transition-colors cursor-pointer"
        >
          清空本地复习记录重来
        </button>
      </div>}
    </div>
  );
};
