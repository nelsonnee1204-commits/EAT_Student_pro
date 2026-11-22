/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { VocabItem, ThemeStyle } from '../../../types/article';
import { themeMap } from '../../../utils/themeConfig';
import { speechEngine } from '../../../services/vocabService';
import {
  CheckCircle2,
  XCircle,
  Volume2,
  HelpCircle,
  RotateCcw,
  Sparkles,
  Award,
  ArrowRight,
  Headphones,
  Check,
} from 'lucide-react';

interface VocabQuizTabProps {
  vocabList: VocabItem[];
  theme: ThemeStyle;
  reducedMotion?: boolean;
}

export const VocabQuizTab: React.FC<VocabQuizTabProps> = ({
  vocabList,
  theme,
  reducedMotion = false,
}) => {
  const currentTheme = themeMap[theme];
  const [quizMode, setQuizMode] = useState<'multipleChoice' | 'dictation'>('multipleChoice');
  const [questionIndex, setQuestionIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);

  // Mode 1: Multiple choice state
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [isChoiceEvaluated, setIsChoiceEvaluated] = useState(false);

  // Mode 2: Dictation state
  const [inputSpelling, setInputSpelling] = useState('');
  const [isDictationSubmitted, setIsDictationSubmitted] = useState(false);
  const [showSpellingHint, setShowSpellingHint] = useState(false);

  const currentWord = vocabList[questionIndex] || vocabList[0];

  // Play audio on new dictation question
  const playCurrentWordAudio = useCallback(
    (rate = 1.0) => {
      if (currentWord) {
        speechEngine.speak(currentWord.word, rate);
      }
    },
    [currentWord]
  );

  useEffect(() => {
    if (quizMode === 'dictation' && currentWord && !isDictationSubmitted) {
      playCurrentWordAudio();
    }
  }, [questionIndex, quizMode, currentWord, isDictationSubmitted, playCurrentWordAudio]);

  useEffect(() => {
    return () => {
      speechEngine.stop();
    };
  }, []);

  // Generate 4 choices for multiple choice mode
  const choices = useMemo(() => {
    if (!currentWord || vocabList.length < 4) return [];
    const correct = currentWord.chinese;
    const others = vocabList.filter((v) => v.id !== currentWord.id);
    // Shuffle and pick 3 distractors
    const shuffledOthers = [...others].sort(() => 0.5 - Math.random());
    const distractors = shuffledOthers.slice(0, 3).map((v) => v.chinese);
    const all = [correct, ...distractors].sort(() => 0.5 - Math.random());
    return all;
  }, [currentWord, vocabList]);

  // Handle multiple choice answer
  const handleSelectChoice = (choice: string) => {
    if (isChoiceEvaluated) return;
    setSelectedChoice(choice);
    setIsChoiceEvaluated(true);

    const isCorrect = choice === currentWord.chinese;
    if (isCorrect) {
      setScore((prev) => prev + 1);
      setStreak((prev) => prev + 1);
      speechEngine.speak(currentWord.word);
    } else {
      setStreak(0);
    }
  };

  // Handle dictation submit
  const handleDictationSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputSpelling.trim() || isDictationSubmitted) return;

    setIsDictationSubmitted(true);
    const isCorrect =
      inputSpelling.trim().toLowerCase() === currentWord.word.trim().toLowerCase();

    if (isCorrect) {
      setScore((prev) => prev + 1);
      setStreak((prev) => prev + 1);
      speechEngine.speak('Correct!');
    } else {
      setStreak(0);
      speechEngine.speak(currentWord.word);
    }
  };

  // Next question
  const handleNextQuestion = () => {
    speechEngine.stop();
    setSelectedChoice(null);
    setIsChoiceEvaluated(false);
    setInputSpelling('');
    setIsDictationSubmitted(false);
    setShowSpellingHint(false);

    if (questionIndex < vocabList.length - 1) {
      setQuestionIndex((prev) => prev + 1);
    } else {
      setQuestionIndex(0);
    }
  };

  // Restart quiz
  const handleRestart = () => {
    speechEngine.stop();
    setQuestionIndex(0);
    setScore(0);
    setStreak(0);
    setSelectedChoice(null);
    setIsChoiceEvaluated(false);
    setInputSpelling('');
    setIsDictationSubmitted(false);
    setShowSpellingHint(false);
  };

  if (!currentWord) {
    return <div className="p-8 text-center text-slate-400">词库暂无可测词汇</div>;
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-between p-4 md:p-8 max-w-3xl mx-auto w-full h-full">
      {/* Top Bar: Mode Switcher, Score, Streak */}
      <div className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl shadow-xs flex flex-wrap items-center justify-between gap-3">
        {/* Mode Selector */}
        <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs font-semibold">
          <button
            onClick={() => {
              setQuizMode('multipleChoice');
              handleRestart();
            }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              quizMode === 'multipleChoice'
                ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 font-bold shadow-xs'
                : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
            }`}
          >
            模式 1: 英选中 (4选1)
          </button>
          <button
            onClick={() => {
              setQuizMode('dictation');
              handleRestart();
            }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
              quizMode === 'dictation'
                ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 font-bold shadow-xs'
                : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>模式 2: 听音写字</span>
          </button>
        </div>

        {/* Score & Progress */}
        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-1">
            <span className="text-slate-400">连对:</span>
            <span className="font-bold font-mono text-amber-500 flex items-center">
              🔥 {streak}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-slate-400">正确率:</span>
            <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {score} / {Math.max(1, questionIndex + (isChoiceEvaluated || isDictationSubmitted ? 1 : 0))}
            </span>
          </div>
          <span className="font-mono text-slate-400 bg-black/5 dark:bg-white/5 px-2 py-0.5 rounded">
            题号 {questionIndex + 1}/{vocabList.length}
          </span>
        </div>
      </div>

      {/* Main Question Card */}
      <div className="w-full flex-1 my-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-lg flex flex-col justify-between">
        {quizMode === 'multipleChoice' ? (
          /* ================= MODE 1: 英选中 (Multiple Choice) ================= */
          <div className="flex flex-col flex-1 justify-between">
            {/* Word Prompt */}
            <div className="text-center py-4">
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-black/5 dark:bg-white/5 text-slate-400">
                请选出正确的中文释义
              </span>
              <div className="flex items-center justify-center gap-3 mt-4">
                <h2 className="text-3xl md:text-5xl font-black font-display tracking-tight text-slate-900 dark:text-white">
                  {currentWord.word}
                </h2>
                <button
                  onClick={() => speechEngine.speak(currentWord.word)}
                  className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-indigo-600 transition-colors cursor-pointer"
                  title="朗读"
                >
                  <Volume2 className="w-6 h-6" />
                </button>
              </div>
              <p className="font-mono text-slate-500 dark:text-slate-400 mt-2">
                {currentWord.phonetic} · <span className="font-bold">{currentWord.pos}</span>
              </p>
            </div>

            {/* 4 Choices */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 my-6">
              {choices.map((choice, idx) => {
                const isSelected = selectedChoice === choice;
                const isCorrect = choice === currentWord.chinese;

                let btnStyle =
                  'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-800 dark:text-slate-200';

                if (isChoiceEvaluated) {
                  if (isCorrect) {
                    btnStyle =
                      'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold ring-2 ring-emerald-400/30';
                  } else if (isSelected && !isCorrect) {
                    btnStyle =
                      'bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-800 dark:text-rose-200 ring-2 ring-rose-400/30';
                  } else {
                    btnStyle = 'opacity-40 border-slate-200 dark:border-slate-800 text-slate-400';
                  }
                }

                return (
                  <button
                    key={idx}
                    disabled={isChoiceEvaluated}
                    onClick={() => handleSelectChoice(choice)}
                    className={`p-4 rounded-2xl border-2 text-left font-semibold text-sm transition-all flex items-center justify-between cursor-pointer ${btnStyle}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-full bg-black/5 dark:bg-white/10 flex items-center justify-center font-mono text-xs font-bold shrink-0">
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span>{choice}</span>
                    </div>

                    {isChoiceEvaluated && isCorrect && (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                    )}
                    {isChoiceEvaluated && isSelected && !isCorrect && (
                      <XCircle className="w-5 h-5 text-rose-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Post-Choice Context Summary */}
            {isChoiceEvaluated && (
              <div className="p-3 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 text-xs text-indigo-900 dark:text-indigo-200 flex flex-col gap-1 animate-in fade-in duration-150">
                <span className="font-bold">例句搭配：</span>
                <span className="italic">"{currentWord.collocation}"</span>
              </div>
            )}
          </div>
        ) : (
          /* ================= MODE 2: 听音写字 (Audio Dictation) ================= */
          <div className="flex flex-col flex-1 justify-between">
            {/* Audio Prompt & Chinese Hint */}
            <div className="text-center py-6 flex flex-col items-center">
              <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 font-bold">
                🎧 听音拼写测试
              </span>

              {/* Play Audio Giant Buttons */}
              <div className="flex items-center gap-3 my-6">
                <button
                  onClick={() => playCurrentWordAudio(1.0)}
                  className="px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center gap-2 shadow-lg shadow-indigo-600/20 transition-all hover:scale-105 cursor-pointer"
                >
                  <Volume2 className="w-5 h-5" />
                  <span>播放读音</span>
                </button>
                <button
                  onClick={() => playCurrentWordAudio(0.75)}
                  className="px-3.5 py-3 rounded-2xl bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-300 font-semibold text-xs transition-colors cursor-pointer"
                  title="慢速播放"
                >
                  <span>0.75x 慢速</span>
                </button>
              </div>

              {/* Hints: Chinese & POS */}
              <div className="flex items-center gap-2 text-base font-bold text-slate-800 dark:text-slate-200">
                <span className="text-xs px-2 py-0.5 rounded bg-black/5 dark:bg-white/5 text-slate-500 font-mono">
                  {currentWord.pos}
                </span>
                <span>{currentWord.chinese}</span>
              </div>

              {/* Letter Count & First-Letter Hint Toggle */}
              <div className="flex items-center gap-3 mt-3 text-xs text-slate-400">
                <span className="font-mono">共 {currentWord.word.length} 个字母</span>
                <button
                  type="button"
                  onClick={() => setShowSpellingHint(!showSpellingHint)}
                  className="text-indigo-600 hover:underline cursor-pointer flex items-center gap-1"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{showSpellingHint ? `首字母: ${currentWord.word[0].toUpperCase()}` : '查看首字母提示'}</span>
                </button>
              </div>
            </div>

            {/* Spelling Input Form */}
            <form onSubmit={handleDictationSubmit} className="max-w-md mx-auto w-full my-4 flex flex-col gap-3">
              <div className="relative">
                <input
                  type="text"
                  autoFocus
                  disabled={isDictationSubmitted}
                  value={inputSpelling}
                  onChange={(e) => setInputSpelling(e.target.value)}
                  placeholder="在此输入听到的英文单词..."
                  className={`w-full px-4 py-3 text-center text-lg md:text-xl font-bold font-mono tracking-wider rounded-2xl border-2 outline-none transition-all ${
                    isDictationSubmitted
                      ? inputSpelling.trim().toLowerCase() === currentWord.word.trim().toLowerCase()
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                        : 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/20'
                  }`}
                />
              </div>

              {!isDictationSubmitted ? (
                <button
                  type="submit"
                  disabled={!inputSpelling.trim()}
                  className="w-full py-2.5 rounded-xl font-bold text-xs bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white shadow-md transition-all cursor-pointer"
                >
                  提交判卷 (Enter)
                </button>
              ) : (
                <div className="text-center animate-in fade-in duration-200">
                  {inputSpelling.trim().toLowerCase() === currentWord.word.trim().toLowerCase() ? (
                    <div className="text-emerald-600 dark:text-emerald-400 font-bold text-sm flex items-center justify-center gap-1">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>拼写完全正确！</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-xs">
                      <span className="text-rose-600 font-bold">拼写有误</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        正确拼写：<span className="font-mono font-bold text-indigo-600 text-sm">{currentWord.word}</span>
                      </span>
                    </div>
                  )}
                </div>
              )}
            </form>
          </div>
        )}

        {/* Card Footer: Next Question Button */}
        {(isChoiceEvaluated || isDictationSubmitted) && (
          <div className="w-full pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
            <button
              onClick={handleNextQuestion}
              className="px-5 py-2 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-bold text-xs flex items-center gap-2 hover:opacity-90 shadow-md transition-all cursor-pointer"
            >
              <span>下一题</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Restart Button */}
      <div className="text-xs text-slate-400 flex items-center gap-4">
        <button
          onClick={handleRestart}
          className="flex items-center gap-1 hover:text-indigo-600 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>重新开始测试</span>
        </button>
      </div>
    </div>
  );
};
