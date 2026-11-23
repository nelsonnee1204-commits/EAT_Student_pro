/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { usePracticeAttempt } from '../LearningRecordsContext';
import { ThemeStyle, DeviceType, ActiveView, ListeningSubView } from '../../types/article';
import { articleASTData, clozeExerciseList, getSentencePlainText } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { audioEngine } from '../../services/audioEngine';
import { speechEngine } from '../../services/vocabService';
import confetti from 'canvas-confetti';
import {
  Headphones,
  CheckCircle,
  RotateCcw,
  Eye,
  HelpCircle,
  Volume2,
  Sparkles,
  Trophy,
  Shuffle,
  ChevronRight,
  ChevronLeft,
  Check,
  ListOrdered,
  Layers,
  ArrowRight,
} from 'lucide-react';

interface ListeningClozeViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  subView?: ListeningSubView; // 'fill' (填空) | 'spell' (拼写)
  onSubViewChange?: (subView: ListeningSubView) => void;
  onSentenceClick: (sentenceId: string) => void;
  onNavigateView: (view: ActiveView) => void;
}

export const ListeningClozeView: React.FC<ListeningClozeViewProps> = ({
  theme,
  device,
  subView = 'fill',
  onSubViewChange,
  onSentenceClick,
  onNavigateView,
}) => {
  const currentTheme = themeMap[theme];

  // Answers state for 'fill' and 'spell'
  const fill = usePracticeAttempt('cloze_fill');
  const spell = usePracticeAttempt('cloze_spell');
  const { answers: fillAnswers, edit: setFillAnswers } = fill;
  const { answers: spellAnswers, edit: setSpellAnswers } = spell;
  const [showFillResults, setShowFillResults] = useState(fill.submitted);
  const [showSpellResults, setShowSpellResults] = useState(spell.submitted);
  const grade = (answers: Record<string, string>) => clozeExerciseList.filter(
    item => (answers[item.word] ?? '').trim().toLowerCase() === item.word.toLowerCase()
  ).length;
  const [fillScore, setFillScore] = useState<number | null>(() => fill.submitted ? grade(fillAnswers) : null);
  const [spellScore, setSpellScore] = useState<number | null>(() => spell.submitted ? grade(spellAnswers) : null);
  const [showHints, setShowHints] = useState<Record<string, boolean>>({});

  // Active blank index in 'fill' mode (1..8)
  const [activeBlankIndex, setActiveBlankIndex] = useState<number>(1);

  // Requirement 2: Shuffled options for each blank in 'fill' mode
  const [shuffledOptionsMap, setShuffledOptionsMap] = useState<Record<number, string[]>>(() => {
    const map: Record<number, string[]> = {};
    clozeExerciseList.forEach((item) => {
      map[item.blankIndex] = [...item.options].sort(() => Math.random() - 0.5);
    });
    return map;
  });

  const reshuffleAllOptions = useCallback(() => {
    const map: Record<number, string[]> = {};
    clozeExerciseList.forEach((item) => {
      map[item.blankIndex] = [...item.options].sort(() => Math.random() - 0.5);
    });
    setShuffledOptionsMap(map);
  }, []);

  const activeItem = useMemo(() => {
    return clozeExerciseList.find((c) => c.blankIndex === activeBlankIndex) || clozeExerciseList[0];
  }, [activeBlankIndex]);

  const activeShuffledOptions = useMemo(() => {
    if (!activeItem) return [];
    return (
      shuffledOptionsMap[activeItem.blankIndex] ||
      activeItem.options
    );
  }, [shuffledOptionsMap, activeItem]);

  // Handle Fill Mode Option Selection
  const handleSelectOption = useCallback(
    (optionWord: string) => {
      if (!activeItem) return;

      // 1. Play pronunciation of the chosen option
      speechEngine.stop();
      speechEngine.speak(optionWord, 1.0);

      // 2. Set answer for current blank
      setFillAnswers((prev) => ({
        ...prev,
        [activeItem.word]: optionWord,
      }));

      // 3. Find next unfilled blank to auto-advance
      const currentIndex = clozeExerciseList.findIndex(
        (c) => c.blankIndex === activeItem.blankIndex
      );
      if (currentIndex !== -1) {
        // Look for next blank that is not yet answered
        for (let i = 1; i <= clozeExerciseList.length; i++) {
          const nextIdx = (currentIndex + i) % clozeExerciseList.length;
          const candidate = clozeExerciseList[nextIdx];
          if (!fillAnswers[candidate.word] || i === 1) {
            // Give 200ms smooth feedback before advancing
            window.setTimeout(() => {
              setActiveBlankIndex(candidate.blankIndex);
            }, 220);
            break;
          }
        }
      }
    },
    [activeItem, fillAnswers]
  );

  // Check Answers for Fill Mode
  const handleCheckFillAnswers = () => {
    if (showFillResults || !Object.values(fillAnswers).some(answer => answer.trim()) || !fill.submit()) return;
    let correct = 0;
    clozeExerciseList.forEach((item) => {
      const ans = (fillAnswers[item.word] || '').trim().toLowerCase();
      if (ans === item.word.toLowerCase()) {
        correct++;
      }
    });
    setFillScore(correct);
    setShowFillResults(true);

    if (correct >= clozeExerciseList.length * 0.7) {
      try {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
        });
      } catch (_) {}
    }
  };

  // Reset Fill Mode
  const handleResetFill = () => {
    fill.reset();
    setShowFillResults(false);
    setFillScore(null);
    setShowHints({});
    setActiveBlankIndex(1);
    reshuffleAllOptions();
  };

  // Reveal All Fill Mode
  const handleRevealAllFill = () => {
    const revealed: Record<string, string> = {};
    clozeExerciseList.forEach((item) => {
      revealed[item.word] = item.word;
    });
    fill.preview(revealed);
    setShowFillResults(true);
    setFillScore(clozeExerciseList.length);
  };

  // Check Answers for Spell Mode
  const handleCheckSpellAnswers = () => {
    if (showSpellResults || !Object.values(spellAnswers).some(answer => answer.trim()) || !spell.submit()) return;
    let correct = 0;
    clozeExerciseList.forEach((item) => {
      const input = (spellAnswers[item.word] || '').trim().toLowerCase();
      if (input === item.word.toLowerCase()) {
        correct++;
      }
    });
    setSpellScore(correct);
    setShowSpellResults(true);

    if (correct >= clozeExerciseList.length * 0.7) {
      try {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
        });
      } catch (_) {}
    }
  };

  // Reset Spell Mode
  const handleResetSpell = () => {
    spell.reset();
    setShowSpellResults(false);
    setSpellScore(null);
    setShowHints({});
  };

  // Reveal All Spell Mode
  const handleRevealAllSpell = () => {
    const revealed: Record<string, string> = {};
    clozeExerciseList.forEach((item) => {
      revealed[item.word] = item.word;
    });
    spell.preview(revealed);
    setShowSpellResults(true);
    setSpellScore(clozeExerciseList.length);
  };

  const playSentenceAudio = (sentenceId: string) => {
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    audioEngine.playSentenceSlice(sentenceId);
    onSentenceClick(sentenceId);
  };

  // Answered tally for 'fill'
  const fillAnsweredCount = Object.keys(fillAnswers).filter(
    (k) => (fillAnswers[k] || '').trim() !== ''
  ).length;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden w-full">
      {(fill.error || spell.error) && <p role="alert" className="px-4 py-2 text-xs text-rose-600">{fill.error || spell.error}</p>}
      {/* =========================================================================
          MODE 1: 填空 (Fill) — Two Column Layout with Right Shuffled Options Sidebar
         ========================================================================= */}
      {subView === 'fill' ? (
        <div className="flex-1 flex flex-col md:flex-row h-full overflow-hidden">
          {/* Left Column: Passage with Interactive Clickable Blanks */}
          <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 space-y-6">
            {/* Header Banner */}
            <div
              className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${currentTheme.accentBadge} flex items-center gap-1`}
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      <span>听力练习 · 选项填空</span>
                    </span>
                    <span className="text-xs text-slate-400">
                      共 {clozeExerciseList.length} 处留白 · 已作答 {fillAnsweredCount} 空
                    </span>
                  </div>
                  <h2 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading}`}>
                    听力选词填空（右侧选项栏乱序选择）
                  </h2>
                  <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
                    点击句子中任意留白处，右侧边栏将乱序展示对应选项；仔细辨音并在右侧点选单词作答。
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCheckFillAnswers}
                    disabled={showFillResults || !Object.values(fillAnswers).some(answer => answer.trim())}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold ${currentTheme.accentBtn} flex items-center gap-1.5 transition-all shadow-md cursor-pointer`}
                  >
                    <CheckCircle className="w-4 h-4" />
                    <span>提交批改</span>
                  </button>
                  <button
                    onClick={handleRevealAllFill}
                    className="px-3 py-2 rounded-xl text-xs font-semibold bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-300 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>看答案</span>
                  </button>
                  <button
                    onClick={handleResetFill}
                    className="p-2 rounded-xl text-xs font-semibold bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-500 transition-colors cursor-pointer"
                    title="重置练习并重新打乱选项"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Score Tally Board */}
              {showFillResults && fillScore !== null && (
                <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between animate-in fade-in">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-lg">
                      <Trophy className="w-5 h-5 text-amber-500" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        本次填空得分：{fillScore} / {clozeExerciseList.length} 词 (
                        {Math.round((fillScore / clozeExerciseList.length) * 100)}%)
                      </div>
                      <div className="text-xs text-slate-500">
                        {fillScore === clozeExerciseList.length
                          ? '🎉 完美听辨！全部填空词汇选择准确无误！'
                          : fillScore >= 5
                          ? '👍 表现优秀！建议针对红色错项点击右侧重听原句。'
                          : '💪 继续加油！反复多听两遍原声，对照提示补全。'}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      if (onSubViewChange) onSubViewChange('spell');
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${currentTheme.accentBtn} cursor-pointer flex items-center gap-1`}
                  >
                    <span>进阶：盲听拼写挑战</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Paragraphs with Interactive Blanks */}
            <div className="space-y-6">
              {articleASTData.content.map((paragraph, pIdx) => {
                const paraCloze = clozeExerciseList.filter((c) =>
                  paragraph.content.some((s) => s.id === c.sentenceId)
                );

                return (
                  <div
                    key={paragraph.id}
                    className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-4`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-500 dark:text-slate-400">
                        段落 0{pIdx + 1} · {paragraph.structureRole}
                      </span>
                      {paraCloze.length > 0 && (
                        <span className="text-[11px] font-mono text-indigo-500 dark:text-indigo-400 font-medium">
                          本段含 {paraCloze.length} 处留白
                        </span>
                      )}
                    </div>

                    {/* Sentences with blanks */}
                    <div className="text-base md:text-lg leading-loose text-slate-800 dark:text-slate-200">
                      {paragraph.content.map((sentence) => {
                        const clozeItem = clozeExerciseList.find(
                          (c) => c.sentenceId === sentence.id
                        );

                        return (
                          <div
                            key={sentence.id}
                            className="inline mr-2"
                          >
                            {/* Audio listen button for this sentence */}
                            <button
                              onClick={() => playSentenceAudio(sentence.id)}
                              className="inline-flex items-center align-middle p-1 mr-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 transition-colors cursor-pointer"
                              title="反复试听本句"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>

                            {sentence.content.map((chunk, cIdx) => {
                              if (
                                clozeItem &&
                                chunk.text
                                  .toLowerCase()
                                  .includes(clozeItem.word.toLowerCase())
                              ) {
                                const selectedAnswer = fillAnswers[clozeItem.word] || '';
                                const isActive = activeBlankIndex === clozeItem.blankIndex;
                                const isCorrect =
                                  showFillResults &&
                                  selectedAnswer.trim().toLowerCase() ===
                                    clozeItem.word.toLowerCase();
                                const isWrong =
                                  showFillResults &&
                                  selectedAnswer.trim().toLowerCase() !==
                                    clozeItem.word.toLowerCase();
                                const showHint = showHints[clozeItem.word];

                                return (
                                  <span
                                    key={cIdx}
                                    className="inline-flex flex-col items-center mx-1 align-baseline relative"
                                  >
                                    <span className="inline-flex items-center gap-1">
                                      {/* Interactive Blank Pill (Click to select & open right options) */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveBlankIndex(clozeItem.blankIndex);
                                        }}
                                        className={`px-3 py-0.5 text-sm font-semibold rounded-lg border-2 transition-all cursor-pointer min-w-28 md:min-w-32 text-center ${
                                          isActive
                                            ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/80 text-indigo-800 dark:text-indigo-200 ring-4 ring-indigo-500/20 shadow-xs'
                                            : isCorrect
                                            ? 'border-emerald-500 bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200'
                                            : isWrong
                                            ? 'border-rose-500 bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-200'
                                            : selectedAnswer
                                            ? 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold'
                                            : 'border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-500 dark:text-indigo-400 hover:border-indigo-500'
                                        }`}
                                        title={`点击聚焦[留白 ${clozeItem.blankIndex}]，在右侧边栏选择答案`}
                                      >
                                        {selectedAnswer || `[留白 ${clozeItem.blankIndex}]`}
                                      </button>

                                      <button
                                        onClick={() =>
                                          setShowHints((prev) => ({
                                            ...prev,
                                            [clozeItem.word]: !prev[clozeItem.word],
                                          }))
                                        }
                                        className="text-slate-400 hover:text-indigo-500 text-xs p-0.5 cursor-pointer"
                                        title="查看释义提示"
                                      >
                                        <HelpCircle className="w-3.5 h-3.5" />
                                      </button>
                                    </span>

                                    {/* Hint or Correction Tooltip */}
                                    {showHint && (
                                      <span className="text-[11px] text-indigo-600 dark:text-indigo-300 font-mono mt-0.5 animate-in fade-in">
                                        {clozeItem.hint}
                                      </span>
                                    )}
                                    {isWrong && (
                                      <span className="text-[11px] text-rose-600 dark:text-rose-400 font-bold mt-0.5">
                                        正解: {clozeItem.word}
                                      </span>
                                    )}
                                  </span>
                                );
                              }

                              return <React.Fragment key={cIdx}>{chunk.text}</React.Fragment>;
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* =========================================================================
              Right Column: Shuffled Options Sidebar ("填空"页的右侧边栏)
             ========================================================================= */}
          <div className="w-full md:w-80 lg:w-96 border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex flex-col shrink-0 overflow-y-auto p-4 md:p-5 space-y-4 shadow-xl z-20">
            {/* Sidebar Top: Title and Shuffle Button */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ListOrdered className="w-4 h-4 text-indigo-500" />
                  <span>留白选项栏 (填空模式)</span>
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  已填 {fillAnsweredCount} / {clozeExerciseList.length} 空
                </div>
              </div>

              <button
                onClick={reshuffleAllOptions}
                className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-600 dark:text-slate-300 transition-colors flex items-center gap-1 cursor-pointer"
                title="打乱全部题目的选项顺序"
              >
                <Shuffle className="w-3 h-3 text-indigo-500" />
                <span>乱序重排</span>
              </button>
            </div>

            {/* Active Blank Focus Area */}
            {activeItem && (
              <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 space-y-3 animate-in fade-in">
                {/* Active Blank Title and Sentence Sound */}
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-mono font-bold text-xs shadow-xs">
                    当前做答：[留白 {activeItem.blankIndex}]
                  </span>

                  <button
                    onClick={() => playSentenceAudio(activeItem.sentenceId)}
                    className="p-1.5 rounded-lg bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 shadow-xs transition-colors flex items-center gap-1 text-xs font-medium cursor-pointer"
                    title="听所在原句录音"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>听原句</span>
                  </button>
                </div>

                {/* Hint text */}
                <div className="text-xs text-slate-600 dark:text-slate-300 bg-white/70 dark:bg-slate-900/70 p-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/40">
                  <span className="font-bold text-indigo-600 dark:text-indigo-400 mr-1.5">
                    提示:
                  </span>
                  <span>{activeItem.hint}</span>
                </div>

                {/* 4 Shuffled Options for Active Blank */}
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                    <span>备选单词（乱序）：</span>
                    <span className="text-[10px] text-slate-400 font-normal">点击即填入</span>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    {activeShuffledOptions.map((opt, optIdx) => {
                      const letter = String.fromCharCode(65 + optIdx); // A, B, C, D
                      const isSelected = fillAnswers[activeItem.word] === opt;

                      return (
                        <button
                          key={opt}
                          onClick={() => handleSelectOption(opt)}
                          className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer border ${
                            isSelected
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-md ring-2 ring-indigo-400/40'
                              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:bg-indigo-50/40 dark:hover:bg-slate-700/60 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`w-6 h-6 rounded-lg flex items-center justify-center font-mono font-bold text-xs ${
                                isSelected
                                  ? 'bg-white/20 text-white'
                                  : 'bg-black/5 dark:bg-white/10 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {letter}
                            </span>
                            <span className="text-sm font-bold tracking-tight">{opt}</span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                speechEngine.speak(opt, 1.0);
                              }}
                              className={`p-1 rounded-md hover:bg-black/10 transition-colors ${
                                isSelected ? 'text-white' : 'text-slate-400 hover:text-indigo-500'
                              }`}
                              title="试听发音"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </span>
                            {isSelected && <Check className="w-4 h-4 text-white" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Clear Answer for this Blank */}
                {fillAnswers[activeItem.word] && (
                  <div className="pt-1 flex justify-end">
                    <button
                      onClick={() =>
                        setFillAnswers((prev) => {
                          const next = { ...prev };
                          delete next[activeItem.word];
                          return next;
                        })
                      }
                      className="text-[11px] text-slate-400 hover:text-rose-500 underline transition-colors cursor-pointer"
                    >
                      清空当前空作答
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* All Blanks Summary Checklist */}
            <div className="flex-1 space-y-2">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center justify-between">
                <span>全部留白清单 ({clozeExerciseList.length})</span>
                <span className="text-[10px] text-slate-400">点击切换作答</span>
              </div>

              <div className="space-y-1.5">
                {clozeExerciseList.map((item) => {
                  const isCurrent = activeBlankIndex === item.blankIndex;
                  const answer = fillAnswers[item.word];
                  const isCorrect =
                    showFillResults && answer?.toLowerCase() === item.word.toLowerCase();
                  const isWrong =
                    showFillResults && answer && answer.toLowerCase() !== item.word.toLowerCase();

                  return (
                    <button
                      key={item.blankIndex}
                      onClick={() => setActiveBlankIndex(item.blankIndex)}
                      className={`w-full px-3 py-2 rounded-xl text-left text-xs transition-all flex items-center justify-between cursor-pointer border ${
                        isCurrent
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 text-indigo-700 dark:text-indigo-300 font-bold'
                          : 'bg-white dark:bg-slate-800/80 border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs opacity-75">
                          [留白 {item.blankIndex}]
                        </span>
                        <span
                          className={`truncate max-w-[120px] ${
                            answer ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-400 italic'
                          }`}
                        >
                          {answer || '待作答'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isCorrect && (
                          <span className="w-2 h-2 rounded-full bg-emerald-500" title="正确" />
                        )}
                        {isWrong && (
                          <span className="w-2 h-2 rounded-full bg-rose-500" title="错误" />
                        )}
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom Navigation between Blanks */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                onClick={() =>
                  setActiveBlankIndex((prev) => (prev > 1 ? prev - 1 : clozeExerciseList.length))
                }
                className="flex-1 py-1.5 px-3 rounded-xl bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>上一空</span>
              </button>
              <button
                onClick={() =>
                  setActiveBlankIndex((prev) => (prev < clozeExerciseList.length ? prev + 1 : 1))
                }
                className="flex-1 py-1.5 px-3 rounded-xl bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <span>下一空</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* =========================================================================
            MODE 2: 拼写 (Spell) — Blind Listen & Type (原“听力留白”功能)
           ========================================================================= */
        <div className="w-full flex-1 overflow-y-auto p-4 md:p-8 max-w-4xl mx-auto space-y-6">
          {/* Header Banner */}
          <div
            className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${currentTheme.accentBadge} flex items-center gap-1`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>听力练习 · 盲听拼写挑战</span>
                  </span>
                  <span className="text-xs text-slate-400">共 8 个关键学术实词空缺</span>
                </div>
                <h2 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading}`}>
                  沉浸式听力挖空与盲听拼写
                </h2>
                <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
                  点击句子播放键反复辨音，在留白处直接敲入所听到的核心单词；支持提示与答题评估。
                </p>
              </div>

              {/* Action Tools */}
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCheckSpellAnswers}
                    disabled={showSpellResults || !Object.values(spellAnswers).some(answer => answer.trim())}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold ${currentTheme.accentBtn} flex items-center gap-1.5 transition-all shadow-md cursor-pointer`}
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>提交批改</span>
                </button>
                <button
                  onClick={handleRevealAllSpell}
                  className="px-3 py-2 rounded-xl text-xs font-semibold bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-300 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>看答案</span>
                </button>
                <button
                  onClick={handleResetSpell}
                  className="p-2 rounded-xl text-xs font-semibold bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-500 transition-colors cursor-pointer"
                  title="重置练习"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Score Tally Board */}
            {showSpellResults && spellScore !== null && (
              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between animate-in fade-in">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-lg">
                    <Trophy className="w-5 h-5 text-amber-500" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      本次拼写得分：{spellScore} / {clozeExerciseList.length} 词 (
                      {Math.round((spellScore / clozeExerciseList.length) * 100)}%)
                    </div>
                    <div className="text-xs text-slate-500">
                      {spellScore === clozeExerciseList.length
                        ? '🎉 完美听辨！全部核心词汇拼写无误！'
                        : spellScore >= 5
                        ? '👍 表现优秀！建议针对红色错词做单句循环重听。'
                        : '💪 继续加油！多听两遍原声，对照提示补全单词。'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => onNavigateView('structure')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${currentTheme.accentBtn} cursor-pointer`}
                >
                  下一步：文章结构导读 &rarr;
                </button>
              </div>
            )}
          </div>

          {/* Paragraphs with Typing Cloze Inputs */}
          <div className="space-y-6">
            {articleASTData.content.map((paragraph, pIdx) => {
              const paraCloze = clozeExerciseList.filter((c) =>
                paragraph.content.some((s) => s.id === c.sentenceId)
              );

              return (
                <div
                  key={paragraph.id}
                  className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-4`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-500 dark:text-slate-400">
                      段落 0{pIdx + 1} · {paragraph.structureRole}
                    </span>
                    {paraCloze.length > 0 && (
                      <span className="text-[11px] font-mono text-indigo-500 dark:text-indigo-400 font-medium">
                        本段含 {paraCloze.length} 处留白
                      </span>
                    )}
                  </div>

                  {/* Sentences with blanks */}
                  <div className="text-base md:text-lg leading-relaxed space-y-2 text-slate-800 dark:text-slate-200">
                    {paragraph.content.map((sentence) => {
                      const clozeItem = clozeExerciseList.find(
                        (c) => c.sentenceId === sentence.id
                      );

                      return (
                        <div key={sentence.id} className="inline leading-loose mr-2">
                          {/* Audio listen button for this sentence */}
                          <button
                            onClick={() => playSentenceAudio(sentence.id)}
                            className="inline-flex items-center align-middle p-1 mr-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 transition-colors cursor-pointer"
                            title="反复试听本句"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>

                          {sentence.content.map((chunk, cIdx) => {
                            if (
                              clozeItem &&
                              chunk.text
                                .toLowerCase()
                                .includes(clozeItem.word.toLowerCase())
                            ) {
                              const inputVal = spellAnswers[clozeItem.word] || '';
                              const isCorrect =
                                showSpellResults &&
                                inputVal.trim().toLowerCase() ===
                                  clozeItem.word.toLowerCase();
                              const isWrong =
                                showSpellResults &&
                                inputVal.trim().toLowerCase() !==
                                  clozeItem.word.toLowerCase();
                              const showHint = showHints[clozeItem.word];

                              return (
                                <span
                                  key={cIdx}
                                  className="inline-flex flex-col items-center mx-1 align-baseline"
                                >
                                  <span className="inline-flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={inputVal}
                                      placeholder={`[留白 ${clozeItem.blankIndex}]`}
                                      onChange={(e) =>
                                        setSpellAnswers((prev) => ({
                                          ...prev,
                                          [clozeItem.word]: e.target.value,
                                        }))
                                      }
                                      className={`px-2 py-0.5 text-sm font-semibold text-center border-b-2 rounded-t transition-all w-28 md:w-36 focus:outline-none ${
                                        isCorrect
                                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border-emerald-500'
                                          : isWrong
                                          ? 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-200 border-rose-500'
                                          : 'bg-indigo-50/60 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 border-indigo-400 focus:border-indigo-600 focus:bg-white dark:focus:bg-slate-900'
                                      }`}
                                    />
                                    <button
                                      onClick={() =>
                                        setShowHints((prev) => ({
                                          ...prev,
                                          [clozeItem.word]: !prev[clozeItem.word],
                                        }))
                                      }
                                      className="text-slate-400 hover:text-indigo-500 text-xs p-0.5 cursor-pointer"
                                      title="查看释义提示"
                                    >
                                      <HelpCircle className="w-3.5 h-3.5" />
                                    </button>
                                  </span>

                                  {/* Hint or Correction Tooltip */}
                                  {showHint && (
                                    <span className="text-[11px] text-indigo-600 dark:text-indigo-300 font-mono mt-0.5 animate-in fade-in">
                                      {clozeItem.hint}
                                    </span>
                                  )}
                                  {isWrong && (
                                    <span className="text-[11px] text-rose-600 dark:text-rose-400 font-bold mt-0.5">
                                      正解: {clozeItem.word}
                                    </span>
                                  )}
                                </span>
                              );
                            }

                            return <React.Fragment key={cIdx}>{chunk.text}</React.Fragment>;
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
