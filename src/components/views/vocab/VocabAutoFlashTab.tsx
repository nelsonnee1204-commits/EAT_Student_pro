/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { VocabItem, ThemeStyle } from '../../../types/article';
import { themeMap } from '../../../utils/themeConfig';
import { speechEngine } from '../../../services/vocabService';
import { audioEngine } from '../../../services/audioEngine';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Volume2,
  Sparkles,
  Zap,
  Repeat,
} from 'lucide-react';

interface VocabAutoFlashTabProps {
  vocabList: VocabItem[];
  theme: ThemeStyle;
  reducedMotion?: boolean;
}

export const VocabAutoFlashTab: React.FC<VocabAutoFlashTabProps> = ({
  vocabList,
  theme,
  reducedMotion = false,
}) => {
  const currentTheme = themeMap[theme];
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isRevealed, setIsRevealed] = useState(false); // 1秒后自动揭开词意
  const [progressPercent, setProgressPercent] = useState(0);
  const [speedMode, setSpeedMode] = useState<'fast' | 'normal' | 'slow'>('normal');

  // Memoize timing configuration based on speed mode
  const config = useMemo(() => {
    switch (speedMode) {
      case 'fast':
        return { revealDelay: 700, totalCardTime: 2200 };
      case 'slow':
        return { revealDelay: 1500, totalCardTime: 4200 };
      case 'normal':
      default:
        return { revealDelay: 1000, totalCardTime: 3000 };
    }
  }, [speedMode]);

  const currentItem = vocabList[currentIndex] || vocabList[0];
  const elapsedRef = useRef<number>(0);
  const configRef = useRef(config);
  const isPausedRef = useRef(isPaused);

  // Debounce & auto-advance audio timer refs
  const debounceAudioTimerRef = useRef<number | null>(null);
  const autoSpeechTimerRef = useRef<number | null>(null);

  const clearAllAudio = useCallback(() => {
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    if (debounceAudioTimerRef.current) {
      clearTimeout(debounceAudioTimerRef.current);
      debounceAudioTimerRef.current = null;
    }
    if (autoSpeechTimerRef.current) {
      clearTimeout(autoSpeechTimerRef.current);
      autoSpeechTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  // Clean up any playing audio or pending timers when unmounting
  useEffect(() => {
    return () => {
      clearAllAudio();
    };
  }, [clearAllAudio]);

  // Safe Audio Playback with 300ms Debounce Strategy:
  // When user clicks Next/Prev rapidly, previous audio is stopped immediately,
  // and audio submission is delayed by 300ms so only the settled word plays.
  const triggerDebouncedSpeech = useCallback(
    (word: string) => {
      clearAllAudio();
      debounceAudioTimerRef.current = window.setTimeout(() => {
        debounceAudioTimerRef.current = null;
        if (!isPausedRef.current) {
          speechEngine.speak(word, 1.0);
        }
      }, 300);
    },
    [clearAllAudio],
  );

  // Normal Auto-Advance to Next Word (when countdown naturally finishes)
  const autoAdvanceToNext = useCallback(() => {
    clearAllAudio();
    elapsedRef.current = 0;
    setIsRevealed(false);
    setProgressPercent(0);

    setCurrentIndex((prev) => {
      const nextIdx = (prev + 1) % vocabList.length;
      // Immediate clean speech for auto-advance (with 80ms breathing room, tracked for cancellation)
      autoSpeechTimerRef.current = window.setTimeout(() => {
        autoSpeechTimerRef.current = null;
        if (!isPausedRef.current && vocabList[nextIdx]) {
          speechEngine.speak(vocabList[nextIdx].word, 1.0);
        }
      }, 80);
      return nextIdx;
    });
  }, [vocabList, clearAllAudio]);

  // Manual Next Word (Skip Forward) with 300ms Debounce Safety
  const goToNext = useCallback(() => {
    clearAllAudio();
    elapsedRef.current = 0;
    setIsRevealed(false);
    setProgressPercent(0);

    setCurrentIndex((prev) => {
      const nextIdx = (prev + 1) % vocabList.length;
      if (!isPausedRef.current && vocabList[nextIdx]) {
        triggerDebouncedSpeech(vocabList[nextIdx].word);
      }
      return nextIdx;
    });
  }, [vocabList, triggerDebouncedSpeech, clearAllAudio]);

  // Manual Previous Word (Skip Back) with 300ms Debounce Safety
  const goToPrev = useCallback(() => {
    clearAllAudio();
    elapsedRef.current = 0;
    setIsRevealed(false);
    setProgressPercent(0);

    setCurrentIndex((prev) => {
      const prevIdx = (prev - 1 + vocabList.length) % vocabList.length;
      if (!isPausedRef.current && vocabList[prevIdx]) {
        triggerDebouncedSpeech(vocabList[prevIdx].word);
      }
      return prevIdx;
    });
  }, [vocabList, triggerDebouncedSpeech, clearAllAudio]);

  // Replay Current Word and restart its countdown:
  // "每次暂定后“重放”先将该单词重放一次后再继续到下一个单词"
  const handleReplayAndResume = useCallback(() => {
    clearAllAudio();
    elapsedRef.current = 0;
    setIsRevealed(false);
    setProgressPercent(0);
    setIsPaused(false);

    if (currentItem) {
      // Replay current word audio immediately
      speechEngine.speak(currentItem.word, 1.0);
    }
  }, [currentItem, clearAllAudio]);

  // Toggle Pause/Play
  const handleTogglePause = useCallback(() => {
    if (isPaused) {
      // When paused, resuming first replays the current word once and restarts countdown from 0
      handleReplayAndResume();
    } else {
      // Pause: stop current audio immediately and freeze timer
      clearAllAudio();
      setIsPaused(true);
    }
  }, [isPaused, handleReplayAndResume, clearAllAudio]);

  // Play audio on initial load
  const initialPlayedRef = useRef(false);
  useEffect(() => {
    if (!initialPlayedRef.current && currentItem && !isPaused) {
      initialPlayedRef.current = true;
      const t = setTimeout(() => {
        speechEngine.speak(currentItem.word, 1.0);
      }, 300);
      return () => clearTimeout(t);
    }
  }, [currentItem, isPaused]);

  // Dedicated Countdown & Reveal Loop: runs when not paused
  useEffect(() => {
    if (isPaused || !currentItem) return;

    const startTime = Date.now() - elapsedRef.current;

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startTime;
      elapsedRef.current = elapsed;
      const { revealDelay, totalCardTime } = configRef.current;

      // 1. Reveal Chinese definition after 1 second (or config delay)
      if (elapsed >= revealDelay) {
        setIsRevealed(true);
      }

      // 2. Progress percentage
      const percent = Math.min(100, (elapsed / totalCardTime) * 100);
      setProgressPercent(percent);

      // 3. Switch to next word upon completion
      if (elapsed >= totalCardTime) {
        autoAdvanceToNext();
      }
    }, 40);

    return () => {
      window.clearInterval(interval);
    };
  }, [currentIndex, isPaused, autoAdvanceToNext, currentItem]);

  // Hotkeys: Spacebar (pause/resume with replay) and Arrow keys (fast skip with debounce)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePause();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        goToNext();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        goToPrev();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleTogglePause, goToNext, goToPrev]);

  if (!currentItem) {
    return <div className="p-8 text-center text-slate-400">词库暂无单词</div>;
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-between p-4 md:p-8 max-w-4xl mx-auto w-full h-full">
      {/* Top Bar: Progress and Speed Control */}
      <div className="w-full flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl shadow-xs">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-amber-500 fill-current" />
          <span className="font-bold text-xs text-slate-800 dark:text-slate-200">
            自动闪记忆
          </span>
          <span className="font-mono text-xs text-slate-400">
            {currentIndex + 1} / {vocabList.length}
          </span>
        </div>

        {/* Speed Toggles */}
        <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs font-semibold">
          <span className="text-[10px] text-slate-400 px-1.5">节奏:</span>
          {(['fast', 'normal', 'slow'] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => {
                setSpeedMode(mode);
                elapsedRef.current = 0;
                setIsRevealed(false);
              }}
              className={`px-2 py-0.5 rounded-lg text-[11px] transition-all cursor-pointer ${
                speedMode === mode
                  ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 font-bold shadow-xs'
                  : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
              }`}
            >
              {mode === 'fast' ? '极速 0.7s' : mode === 'normal' ? '标准 1.0s' : '慢速 1.5s'}
            </button>
          ))}
        </div>
      </div>

      {/* Main Flashcard Viewport (Click to Pause/Resume with Replay) */}
      <div
        onClick={handleTogglePause}
        className={`w-full max-w-2xl flex-1 my-4 bg-white dark:bg-slate-900 border-2 rounded-3xl p-8 flex flex-col items-center justify-between shadow-xl cursor-pointer select-none transition-all relative overflow-hidden group ${
          isPaused
            ? 'border-amber-400 dark:border-amber-500 ring-4 ring-amber-400/20'
            : 'border-slate-200 dark:border-slate-800 hover:border-indigo-400'
        }`}
        title="点击卡片或按空格键：暂停 / 重放继续"
      >
        {/* Card Countdown Top Loading Bar */}
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-slate-100 dark:bg-slate-800">
          <div
            className={`h-full transition-all duration-75 ${
              isPaused
                ? 'bg-amber-400'
                : 'bg-gradient-to-r from-indigo-500 to-emerald-500'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Top Kicker in Card: Pause State Indicator */}
        <div className="w-full flex items-center justify-between text-xs">
          <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-bold font-mono text-[11px]">
            {currentItem.level} · {currentItem.pos}
          </span>

          <div className="flex items-center gap-1.5 text-xs font-semibold">
            {isPaused ? (
              <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-full border border-amber-300">
                <Pause className="w-3.5 h-3.5" />
                <span>已暂停 (点击重放本词并继续)</span>
              </span>
            ) : (
              <span className="text-slate-400 flex items-center gap-1">
                <span>点击屏幕即可暂停</span>
              </span>
            )}
          </div>
        </div>

        {/* Center: English Word Display */}
        <div className="flex flex-col items-center justify-center my-auto text-center">
          <div className="flex items-center gap-3">
            <h2 className="text-4xl md:text-6xl font-black font-display tracking-tight text-slate-900 dark:text-white">
              {currentItem.word}
            </h2>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleReplayAndResume();
              }}
              className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-indigo-600 dark:text-indigo-400 transition-colors cursor-pointer"
              title="重听本词发音并重新倒计时"
            >
              <Volume2 className="w-6 h-6" />
            </button>
          </div>
          <p className="font-mono text-lg text-slate-500 dark:text-slate-400 mt-2">
            {currentItem.phonetic}
          </p>

          {/* 1s Delay Meaning Reveal Section */}
          <div className="mt-8 min-h-[90px] flex flex-col items-center justify-center">
            {isRevealed ? (
              <div className="flex flex-col items-center animate-in fade-in zoom-in-95 duration-200">
                <div className="text-2xl md:text-3xl font-extrabold text-indigo-600 dark:text-indigo-400 tracking-tight">
                  {currentItem.chinese}
                </div>
                <div className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-2 max-w-md text-center italic">
                  "{currentItem.collocation}"
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-slate-400 text-xs py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800">
                <Sparkles className="w-3.5 h-3.5 animate-pulse text-indigo-500" />
                <span>回忆释义中 (1秒后自动浮现)...</span>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Helper Hint */}
        <div className="text-[11px] text-slate-400 flex items-center gap-2">
          <span>提示：不按自动闪 · 按动即暂停 · 空格键控制</span>
        </div>
      </div>

      {/* Bottom Manual Controls Bar */}
      <div className="flex items-center gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-6 py-2.5 rounded-2xl shadow-xs">
        {/* Previous (快退) with 300ms Debounce */}
        <button
          onClick={goToPrev}
          className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          title="快退上一个 (← 方向键，连续按防重音)"
        >
          <SkipBack className="w-5 h-5" />
        </button>

        {/* Pause / Resume with Replay */}
        <button
          onClick={handleTogglePause}
          className={`w-12 h-12 rounded-full flex items-center justify-center text-white shadow-md transition-all cursor-pointer ${
            isPaused
              ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/20'
              : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/20'
          }`}
          title={isPaused ? '重放当前单词并继续播放 (空格键)' : '暂停 (空格键)'}
        >
          {isPaused ? <Play className="w-5 h-5 ml-0.5" /> : <Pause className="w-5 h-5" />}
        </button>

        {/* Next (快进) with 300ms Debounce */}
        <button
          onClick={goToNext}
          className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          title="快进下一个 (→ 方向键，连续按防重音)"
        >
          <SkipForward className="w-5 h-5" />
        </button>

        <div className="w-px h-6 bg-slate-200 dark:bg-slate-800 mx-1" />

        {/* Replay Current Word explicitly */}
        <button
          onClick={handleReplayAndResume}
          className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
          title="重放本词发音并重新计时"
        >
          <Repeat className="w-4 h-4" />
        </button>

        {/* Restart from beginning */}
        <button
          onClick={() => {
            clearAllAudio();
            setCurrentIndex(0);
            setIsRevealed(false);
            setProgressPercent(0);
            elapsedRef.current = 0;
            if (!isPaused && vocabList[0]) {
              autoSpeechTimerRef.current = window.setTimeout(() => {
                autoSpeechTimerRef.current = null;
                if (!isPausedRef.current) {
                  speechEngine.speak(vocabList[0].word, 1.0);
                }
              }, 100);
            }
          }}
          className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          title="重新从头自动闪"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
