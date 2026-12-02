/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CLUE_LABELS,
  DISTRACTOR_LABELS,
  GENRE_LABELS,
  KNOWLEDGE_LABELS,
  type ClozeBlank,
  type ClozePassage,
  type ClozeSentence,
} from '../../contracts/backend/clozeSchema';
import type { ThemeStyle } from '../../types/article';
import { createTrainingClientEventId, trainingService } from '../../services/trainingService';
import { themeMap } from '../../utils/themeConfig';
import {
  buildFarMissRemediation,
  buildL1Hint,
  buildL2Hint,
  buildL3NeutralEvaluations,
  canUnlockHintLevel,
  checkCircledEvidence,
  classifyAnswerBranch,
  computeClozeSessionSummary,
  createInitialBlankState,
  getHintBudget,
  validateReasoningAttempt,
  type BlankAttemptState,
  type CoachStage,
  type HintLevel,
} from './clozeCoachEngine';
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  GitBranch,
  HelpCircle,
  Layers,
  Lightbulb,
  Link2,
  MousePointerClick,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';

interface ClozeCoachSessionProps {
  theme: ThemeStyle;
  authUid?: string;
  passage: ClozePassage;
  initialStage?: CoachStage;
  initialBlankNo?: number;
  onAttemptRecorded?: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export const ClozeCoachSession: React.FC<ClozeCoachSessionProps> = ({
  theme,
  authUid = 'student.local',
  passage,
  initialStage = 'preRead',
  initialBlankNo,
  onAttemptRecorded,
}) => {
  const currentTheme = themeMap[theme];
  const hintBudget = useMemo(() => getHintBudget(passage), [passage]);

  const [stage, setStage] = useState<CoachStage>(initialStage);
  const [focusedBlankNo, setFocusedBlankNo] = useState<number>(
    initialBlankNo ?? passage.blanks[0]?.no ?? 1
  );
  const [hintsUsed, setHintsUsed] = useState<number>(0);

  // PreRead framework notes & outline reveal
  const [outlineNotes, setOutlineNotes] = useState<Record<string, string>>({});
  const [showAuthorOutline, setShowAuthorOutline] = useState<boolean>(false);

  // Per-blank attempt states
  const [attempts, setAttempts] = useState<Record<number, BlankAttemptState>>(() => {
    const init: Record<number, BlankAttemptState> = {};
    const now = Date.now();
    passage.blanks.forEach((b) => {
      init[b.no] = createInitialBlankState(b.no, now);
    });
    return init;
  });

  // UI transient feedback during Solve & Replay
  const [reasoningInput, setReasoningInput] = useState<string>('');
  const [hintWarning, setHintWarning] = useState<string | null>(null);
  const [showClueChainInSolve, setShowClueChainInSolve] = useState<boolean>(false);
  const [circlePracticeMode, setCirclePracticeMode] = useState<boolean>(false);
  const [circleFeedback, setCircleFeedback] = useState<{
    correct: boolean;
    message: string;
  } | null>(null);

  const autoAdvanceTimerRef = useRef<number | null>(null);
  const replayReaderRef = useRef<HTMLDivElement | null>(null);
  const replaySentenceRefs = useRef<Record<number, HTMLSpanElement | null>>({});
  const [connectorGeometry, setConnectorGeometry] = useState<{
    width: number;
    height: number;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
  } | null>(null);

  const clearAutoAdvance = () => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearAutoAdvance();
  }, []);

  // Reset when passage or requested jump target changes
  useEffect(() => {
    clearAutoAdvance();
    const now = Date.now();
    const init: Record<number, BlankAttemptState> = {};
    passage.blanks.forEach((b) => {
      init[b.no] = createInitialBlankState(b.no, now);
    });
    setAttempts(init);
    setStage(initialStage);
    setFocusedBlankNo(initialBlankNo ?? passage.blanks[0]?.no ?? 1);
    setHintsUsed(0);
    setOutlineNotes({});
    setShowAuthorOutline(false);
    setReasoningInput('');
    setHintWarning(null);
    setShowClueChainInSolve(false);
    setCirclePracticeMode(false);
    setCircleFeedback(null);
  }, [passage, initialStage, initialBlankNo]);

  // Update entry timestamp when switching blanks in Solve stage
  useEffect(() => {
    setHintWarning(null);
    setShowClueChainInSolve(false);
    setCircleFeedback(null);
    const current = attempts[focusedBlankNo];
    setReasoningInput(current?.reasoningText ?? '');

    if (stage === 'solve' && current && current.selectedIndices.length === 0) {
      setAttempts((prev) => ({
        ...prev,
        [focusedBlankNo]: {
          ...prev[focusedBlankNo],
          startedAt: Date.now(),
        },
      }));
    }
  }, [focusedBlankNo, stage]);

  const activeBlank: ClozeBlank = useMemo(() => {
    return (
      passage.blanks.find((b) => b.no === focusedBlankNo) ?? passage.blanks[0]
    );
  }, [passage.blanks, focusedBlankNo]);

  const activeAttempt: BlankAttemptState =
    attempts[activeBlank.no] ?? createInitialBlankState(activeBlank.no);

  const hintsRemaining = Math.max(0, hintBudget - hintsUsed);
  const summary = useMemo(
    () => computeClozeSessionSummary(passage, attempts, hintsUsed),
    [passage, attempts, hintsUsed]
  );

  // Measure Replay SVG color-coded connector line between blank sentence & evidence sentence (MVP §4)
  useEffect(() => {
    if (stage !== 'replay' || activeBlank.evidenceSentence === null) {
      setConnectorGeometry(null);
      return;
    }
    const showLine =
      !circlePracticeMode || activeAttempt.circledEvidenceSentence !== null;
    if (!showLine) {
      setConnectorGeometry(null);
      return;
    }

    const measure = () => {
      const container = replayReaderRef.current;
      const blankEl = replaySentenceRefs.current[activeBlank.sentenceNo];
      const evidenceEl =
        activeBlank.evidenceSentence !== null
          ? replaySentenceRefs.current[activeBlank.evidenceSentence]
          : null;
      if (!container || !blankEl || !evidenceEl) {
        setConnectorGeometry(null);
        return;
      }
      const cRect = container.getBoundingClientRect();
      const bRect = blankEl.getBoundingClientRect();
      const eRect = evidenceEl.getBoundingClientRect();
      if (cRect.width <= 0 || cRect.height <= 0) return;
      setConnectorGeometry({
        width: cRect.width,
        height: cRect.height,
        fromX: Math.max(12, bRect.left - cRect.left),
        fromY: bRect.top - cRect.top + bRect.height / 2,
        toX: Math.max(12, eRect.left - cRect.left),
        toY: eRect.top - cRect.top + eRect.height / 2,
      });
    };

    const raf = window.requestAnimationFrame(measure);
    const ro =
      typeof ResizeObserver !== 'undefined' && replayReaderRef.current
        ? new ResizeObserver(measure)
        : null;
    if (ro && replayReaderRef.current) {
      ro.observe(replayReaderRef.current);
    }
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [
    stage,
    activeBlank.sentenceNo,
    activeBlank.evidenceSentence,
    circlePracticeMode,
    activeAttempt.circledEvidenceSentence,
  ]);

  const groupedParagraphs = useMemo(() => {
    const groups = new Map<number, ClozeSentence[]>();
    passage.sentences.forEach((sent) => {
      const pNo = sent.paragraphNo ?? 1;
      const list = groups.get(pNo) ?? [];
      list.push(sent);
      groups.set(pNo, list);
    });
    return Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
  }, [passage.sentences]);

  const handleRestart = () => {
    clearAutoAdvance();
    const now = Date.now();
    const init: Record<number, BlankAttemptState> = {};
    passage.blanks.forEach((b) => {
      init[b.no] = createInitialBlankState(b.no, now);
    });
    setAttempts(init);
    setStage('preRead');
    setFocusedBlankNo(passage.blanks[0]?.no ?? 1);
    setHintsUsed(0);
    setOutlineNotes({});
    setShowAuthorOutline(false);
    setReasoningInput('');
    setHintWarning(null);
    setShowClueChainInSolve(false);
    setCirclePracticeMode(false);
    setCircleFeedback(null);
  };

  const handleToggleUnsure = () => {
    if (activeAttempt.finalCorrect) return;
    setAttempts((prev) => ({
      ...prev,
      [activeBlank.no]: {
        ...prev[activeBlank.no],
        unsure: !prev[activeBlank.no].unsure,
      },
    }));
  };

  const goToNextUnsolvedOrNext = (fromBlankNo: number) => {
    const idx = passage.blanks.findIndex((b) => b.no === fromBlankNo);
    const nextBlank = passage.blanks[idx + 1];
    if (nextBlank) {
      setFocusedBlankNo(nextBlank.no);
    } else {
      setStage('replay');
    }
  };

  const handleSelectOption = (optionIndex: number) => {
    clearAutoAdvance();
    setHintWarning(null);

    const prevState = attempts[activeBlank.no] ?? createInitialBlankState(activeBlank.no);
    if (prevState.finalCorrect) return;
    if (prevState.selectedIndices.includes(optionIndex)) return;

    const now = Date.now();
    const durationMs = Math.max(0, now - prevState.startedAt);
    const isCorrect = optionIndex === activeBlank.correctIndex;
    const isFirstTry = prevState.selectedIndices.length === 0;
    const branch = classifyAnswerBranch(
      activeBlank,
      optionIndex,
      durationMs,
      prevState.unsure
    );

    const nextSelected = [...prevState.selectedIndices, optionIndex];
    const nextUnlocked = new Set<HintLevel>(prevState.unlockedLevels);
    let nextHintLevel = prevState.hintLevel;

    if (!isCorrect && nextHintLevel === 'none') {
      nextHintLevel = 'L0';
      nextUnlocked.add('L0');
    }

    const nextState: BlankAttemptState = {
      ...prevState,
      selectedIndices: nextSelected,
      latestSelectedIndex: optionIndex,
      firstAttemptCorrect: isFirstTry ? isCorrect : prevState.firstAttemptCorrect,
      finalCorrect: isCorrect,
      branch,
      silentReviewFlag: prevState.silentReviewFlag || branch === 'lucky_guess',
      hintLevel: nextHintLevel,
      unlockedLevels: Array.from(nextUnlocked),
      remediationCompleted: branch === 'far_miss' ? false : prevState.remediationCompleted,
      durationMs,
    };

    setAttempts((prev) => ({
      ...prev,
      [activeBlank.no]: nextState,
    }));

    const distractorCode = isCorrect ? null : activeBlank.distractors[optionIndex] ?? null;
    void trainingService
      .recordAttempt(
        {
          clientEventId: createTrainingClientEventId(),
          itemType: 'cloze_blank',
          grade: passage.grade,
          passageId: passage.id,
          blankNo: activeBlank.no,
          itemId: `${passage.id}#${activeBlank.no}`,
          attemptSeq: nextSelected.length,
          chosenIndex: optionIndex as 0 | 1 | 2 | 3,
          isCorrect,
          firstTryCorrect: Boolean(nextState.firstAttemptCorrect),
          unsureFlag: prevState.unsure,
          durationMs,
          branch,
          hintLevelMax: nextHintLevel,
          clueType: activeBlank.clueType,
          knowledgeCodes: activeBlank.knowledge,
          distractorCode,
        },
        authUid
      )
      .then(() => {
        onAttemptRecorded?.();
      })
      .catch(() => {
        // Keep responsive client state if offline
      });

    // MVP §3.4: steady_correct -> calm 1s brief feedback, then advance smoothly
    if (branch === 'steady_correct') {
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        goToNextUnsolvedOrNext(activeBlank.no);
      }, 1150);
    }
  };

  const handleUnlockHint = (targetLevel: Exclude<HintLevel, 'none' | 'L0'>) => {
    clearAutoAdvance();
    setHintWarning(null);

    const result = canUnlockHintLevel({
      state: activeAttempt,
      targetLevel,
      hintsRemaining,
    });

    if (!result.allowed) {
      setHintWarning(result.reason ?? '暂时无法解锁该级提示。');
      return;
    }

    if (result.chargesBudget) {
      setHintsUsed((prev) => prev + 1);
    }

    setAttempts((prev) => {
      const curr = prev[activeBlank.no];
      const nextUnlocked = curr.unlockedLevels.includes(targetLevel)
        ? curr.unlockedLevels
        : [...curr.unlockedLevels, targetLevel];
      return {
        ...prev,
        [activeBlank.no]: {
          ...curr,
          hintLevel: targetLevel,
          unlockedLevels: nextUnlocked,
        },
      };
    });
  };

  const handleSubmitReasoning = (e: React.FormEvent) => {
    e.preventDefault();
    setHintWarning(null);

    const validation = validateReasoningAttempt(activeBlank, reasoningInput);
    if (!validation.accepted) {
      setHintWarning(validation.feedback);
      return;
    }

    const willCharge =
      !activeAttempt.unlockedLevels.includes('L3') && hintsRemaining > 0;
    if (!activeAttempt.unlockedLevels.includes('L3') && hintsRemaining <= 0) {
      setHintWarning('本篇提示额度已用尽，请直接查看完整解析。');
      return;
    }

    if (willCharge) {
      setHintsUsed((prev) => prev + 1);
    }

    setAttempts((prev) => {
      const curr = prev[activeBlank.no];
      const nextUnlocked = curr.unlockedLevels.includes('L3')
        ? curr.unlockedLevels
        : [...curr.unlockedLevels, 'L3' as HintLevel];
      return {
        ...prev,
        [activeBlank.no]: {
          ...curr,
          reasoningText: reasoningInput.trim(),
          reasoningAccepted: true,
          hintLevel: 'L3',
          unlockedLevels: nextUnlocked,
        },
      };
    });
  };

  const handleCompleteRemediation = () => {
    setAttempts((prev) => ({
      ...prev,
      [activeBlank.no]: {
        ...prev[activeBlank.no],
        remediationCompleted: true,
      },
    }));
  };

  const handleSentenceClickInReplay = (sentenceNo: number) => {
    if (stage !== 'replay' || !circlePracticeMode) return;
    const check = checkCircledEvidence(activeBlank, sentenceNo);
    setCircleFeedback(check);
    setAttempts((prev) => ({
      ...prev,
      [activeBlank.no]: {
        ...prev[activeBlank.no],
        circledEvidenceSentence: sentenceNo,
      },
    }));
  };

  const evidenceSpotlightActive =
    (stage === 'solve' &&
      (activeAttempt.unlockedLevels.includes('L1') || showClueChainInSolve)) ||
    stage === 'replay';

  const renderInlineBlanks = (sentence: ClozeSentence, interactive: boolean) => {
    const parts = sentence.text.split(/(\{\{\d+\}\})/g);
    return parts.map((part, idx) => {
      const m = part.match(/^\{\{(\d+)\}\}$/);
      if (!m) return <span key={idx}>{part}</span>;
      const bNo = Number(m[1]);
      const blankObj = passage.blanks.find((b) => b.no === bNo);
      const bState = attempts[bNo];
      const isFocused = bNo === activeBlank.no && stage !== 'preRead';
      const solvedWord =
        stage === 'replay' && blankObj
          ? blankObj.options[blankObj.correctIndex]
          : bState?.finalCorrect && blankObj
          ? blankObj.options[blankObj.correctIndex]
          : null;

      if (!interactive) {
        return (
          <span
            key={idx}
            className="inline-block mx-1 px-1.5 py-0.5 border-b border-dashed border-slate-400 dark:border-slate-500 font-mono text-xs opacity-80"
          >
            ({bNo}) ____
          </span>
        );
      }

      return (
        <button
          key={idx}
          type="button"
          onClick={() => {
            clearAutoAdvance();
            setFocusedBlankNo(bNo);
          }}
          className={`inline-flex items-center justify-center min-w-[58px] mx-1 px-2 py-0.5 rounded-md font-mono text-xs font-bold tabular-nums transition-all cursor-pointer align-baseline ${
            isFocused
              ? `${currentTheme.accentBtn} ring-2 ring-indigo-400/50`
              : solvedWord
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
              : bState && bState.selectedIndices.length > 0
              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
              : 'bg-black/[0.05] dark:bg-white/[0.09] text-indigo-700 dark:text-indigo-300 border border-indigo-300/60 dark:border-indigo-700/60 hover:bg-indigo-100/70'
          }`}
        >
          ({bNo}) {solvedWord ? solvedWord : '____'}
        </button>
      );
    });
  };

  const renderStageStepper = () => {
    const stages: { id: CoachStage; label: string; step: string }[] = [
      { id: 'preRead', step: '1', label: '通读定脉络' },
      { id: 'solve', step: '2', label: '引导式解题' },
      { id: 'replay', step: '3', label: '线索链复盘' },
    ];

    return (
      <div
        className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} px-4 py-3 flex flex-wrap items-center justify-between gap-3`}
      >
        <div className="flex items-center gap-1.5 bg-black/5 dark:bg-white/5 p-1 rounded-xl">
          {stages.map((st) => {
            const active = stage === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  clearAutoAdvance();
                  setStage(st.id);
                }}
                className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                  active
                    ? `${currentTheme.accentBtn} shadow-xs`
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <span className="font-mono tabular-nums opacity-75">{st.step}.</span>
                <span>{st.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className={`font-mono tabular-nums ${currentTheme.textMuted}`}>
            已完成 {summary.finalCorrectCount}/{summary.totalBlanks} 空 · 剩余提示{' '}
            <strong className={hintsRemaining <= 3 ? 'text-amber-600 dark:text-amber-400' : currentTheme.textHeading}>
              {hintsRemaining}
            </strong>
            /{hintBudget}
          </span>

          <button
            type="button"
            onClick={handleRestart}
            className={`min-h-[34px] px-2.5 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置本篇</span>
          </button>
        </div>
      </div>
    );
  };

  // ============================================================================
  // STAGE 1: PRE-READ (通读定脉络)
  // ============================================================================
  if (stage === 'preRead') {
    const genreMeta = GENRE_LABELS[passage.genre];
    return (
      <div className="space-y-4">
        {renderStageStepper()}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Clean Unmarked Passage */}
          <section
            className={`lg:col-span-7 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 md:p-6 space-y-4`}
          >
            <div className={`pb-3 border-b ${currentTheme.cardBorder} flex flex-wrap items-center justify-between gap-2`}>
              <div>
                <h4 className={`text-base font-bold ${currentTheme.textHeading}`}>
                  {passage.title || passage.topic}
                </h4>
                <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
                  第一步：先不看选项通读全文，抓准体裁脉络，再进入逐空引导解题。
                </p>
              </div>
              <span className={`text-xs font-mono tabular-nums ${currentTheme.textMuted}`}>
                {passage.wordCount} 词 · {passage.blanks.length} 空
              </span>
            </div>

            <div className="space-y-4">
              {groupedParagraphs.map(([paraNo, sents]) => (
                <p key={paraNo} className={`text-sm md:text-[15px] leading-relaxed ${currentTheme.textBody}`}>
                  {sents.map((sent) => (
                    <span key={sent.no} className="mr-1.5">
                      {renderInlineBlanks(sent, false)}
                    </span>
                  ))}
                </p>
              ))}
            </div>
          </section>

          {/* Right: Genre Scaffold & Pre-Read Target Words */}
          <aside
            className={`lg:col-span-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 space-y-4`}
          >
            <div className="space-y-1">
              <div className={`text-xs font-bold ${currentTheme.textHeading} flex items-center gap-1.5`}>
                <Compass className="w-4 h-4 text-indigo-500" />
                <span>{genreMeta.label}阅读抓手</span>
              </div>
              <p className={`text-xs leading-relaxed ${currentTheme.textMuted}`}>
                {genreMeta.scaffoldHint}
              </p>
            </div>

            {/* Interactive Outline Sketch */}
            <div className={`pt-3 border-t ${currentTheme.cardBorder} space-y-2.5`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-bold ${currentTheme.textHeading}`}>
                  脉络骨架填空（可选速记）
                </span>
                <button
                  type="button"
                  onClick={() => setShowAuthorOutline((prev) => !prev)}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer flex items-center gap-1"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showAuthorOutline ? '收起参考脉络' : '核对参考脉络'}</span>
                </button>
              </div>

              <div className="space-y-2">
                {passage.structureMap.map((node) => (
                  <div key={node.label} className="space-y-1">
                    <label className={`block text-[11px] font-bold font-mono text-indigo-600 dark:text-indigo-400`}>
                      {node.label}
                    </label>
                    <input
                      type="text"
                      value={outlineNotes[node.label] ?? ''}
                      onChange={(e) =>
                        setOutlineNotes((prev) => ({
                          ...prev,
                          [node.label]: e.target.value,
                        }))
                      }
                      placeholder={`用几个词概括「${node.label}」...`}
                      className={`w-full px-3 py-1.5 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} bg-black/[0.02] dark:bg-white/[0.03] text-xs ${currentTheme.textHeading} outline-none focus:border-indigo-500`}
                    />
                    {showAuthorOutline && (
                      <p className={`text-[11px] ${currentTheme.textMuted}`}>
                        参考：{node.value}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Pre-read Core Target Words */}
            {passage.targetWords && passage.targetWords.length > 0 && (
              <div className={`pt-3 border-t ${currentTheme.cardBorder} space-y-2`}>
                <div className={`text-xs font-bold ${currentTheme.textHeading} flex items-center gap-1.5`}>
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>读前扫障 · 核心短语与熟词僻义</span>
                </div>
                <div className="space-y-1.5">
                  {passage.targetWords.map((tw) => (
                    <div
                      key={tw.word}
                      className="flex items-baseline justify-between gap-2 text-xs"
                    >
                      <span className={`font-mono font-bold ${currentTheme.textHeading}`}>
                        {tw.word}
                      </span>
                      <span className={currentTheme.textMuted}>
                        {tw.kind === 'rare-sense' ? '熟词僻义 · ' : ''}
                        {tw.zh}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setFocusedBlankNo(passage.blanks[0]?.no ?? 1);
                setStage('solve');
              }}
              className={`w-full min-h-[44px] px-4 py-2.5 ${currentTheme.roundedSm} ${currentTheme.accentBtn} text-xs font-bold flex items-center justify-center gap-2 cursor-pointer`}
            >
              <span>带着脉络开始逐空解题</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </aside>
        </div>
      </div>
    );
  }

  // ============================================================================
  // STAGE 3: REPLAY (线索链复盘 ClueChainReplay)
  // ============================================================================
  if (stage === 'replay') {
    const clueMeta = CLUE_LABELS[activeBlank.clueType];
    return (
      <div className="space-y-4">
        {renderStageStepper()}

        {/* Replay Session Summary Bar */}
        <div
          className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-4 md:p-5 space-y-3`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className={`text-sm font-bold ${currentTheme.textHeading} flex items-center gap-2`}>
                <Link2 className="w-4 h-4 text-indigo-500" />
                <span>线索链复盘 · 把“找证据句”练成条件反射</span>
              </h4>
              <p className={`text-xs ${currentTheme.textMuted} mt-0.5 font-mono tabular-nums`}>
                首答正确 {summary.firstTryCorrectCount}/{summary.totalBlanks} · 最终完成{' '}
                {summary.finalCorrectCount}/{summary.totalBlanks} · 消耗提示{' '}
                {summary.hintsUsed}/{summary.hintBudget}
                {summary.silentReviewCount > 0
                  ? ` · 已静默收入单空复习 ${summary.silentReviewCount} 空`
                  : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setCircleFeedback(null);
                setCirclePracticeMode((prev) => !prev);
              }}
              className={`min-h-[38px] px-3 py-1.5 ${currentTheme.roundedSm} text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${
                circlePracticeMode
                  ? `${currentTheme.accentBtn} border-transparent`
                  : `${currentTheme.cardBorder} hover:bg-black/5 dark:hover:bg-white/5`
              }`}
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>{circlePracticeMode ? '退出“亲手圈证据句”自测' : '亲手圈出证据句自测'}</span>
            </button>
          </div>

          <div className={`pt-2 border-t ${currentTheme.cardBorder} flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
            {summary.clueBreakdown.map((item) => (
              <span key={item.clueType}>
                {item.clueType} {item.name}: {item.firstTryCorrect}/{item.total}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Dual-Anchor Passage Reader + Interactive Sentence Circling */}
          <section
            className={`lg:col-span-7 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 md:p-6 space-y-4`}
          >
            <div className={`pb-3 border-b ${currentTheme.cardBorder} flex flex-wrap items-center justify-between gap-2 text-xs`}>
              <span className={`font-bold ${currentTheme.textHeading}`}>
                {circlePracticeMode
                  ? '点击下方任意句子，检验它是不是本空的直接证据句'
                  : '原文双锚点联动高亮'}
              </span>
              <span className={currentTheme.textMuted}>
                S{activeBlank.sentenceNo} 设空句 ·{' '}
                {activeBlank.evidenceSentence !== null
                  ? `S${activeBlank.evidenceSentence} 证据句`
                  : 'L 型纯形式约束'}
              </span>
            </div>

            {circlePracticeMode && circleFeedback && (
              <div
                className={`p-3 ${currentTheme.roundedSm} text-xs font-semibold flex items-start gap-2 ${
                  circleFeedback.correct
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800'
                }`}
              >
                {circleFeedback.correct ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <HelpCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{circleFeedback.message}</span>
              </div>
            )}

            <div ref={replayReaderRef} className="relative pl-6 md:pl-8 space-y-4">
              {connectorGeometry && activeBlank.evidenceSentence !== null && (
                <svg
                  className="pointer-events-none absolute inset-0 overflow-visible z-10 hidden sm:block"
                  width={connectorGeometry.width}
                  height={connectorGeometry.height}
                  aria-hidden="true"
                >
                  <defs>
                    <marker
                      id={`clue-arrow-${activeBlank.clueType}`}
                      markerWidth="7"
                      markerHeight="7"
                      refX="6"
                      refY="3.5"
                      orient="auto"
                    >
                      <polygon
                        points="0 0.5, 7 3.5, 0 6.5"
                        fill={clueMeta.colorHex}
                      />
                    </marker>
                  </defs>
                  {(() => {
                    const gutterX = 8;
                    const y1 = connectorGeometry.fromY;
                    const y2 = connectorGeometry.toY;
                    const isSameSent = activeBlank.sentenceNo === activeBlank.evidenceSentence;
                    const pathD = isSameSent
                      ? `M ${connectorGeometry.fromX} ${y1 - 4} C ${gutterX} ${y1 - 14}, ${gutterX} ${y1 + 14}, ${connectorGeometry.fromX} ${y1 + 4}`
                      : `M ${connectorGeometry.fromX} ${y1} C ${gutterX} ${y1}, ${gutterX} ${y2}, ${connectorGeometry.toX - 2} ${y2}`;
                    const dashArray =
                      activeBlank.clueType === 'C3'
                        ? '5 3'
                        : activeBlank.clueType === 'C4' || activeBlank.clueType === 'C5'
                        ? '2 3'
                        : undefined;
                    return (
                      <g>
                        <circle
                          cx={connectorGeometry.fromX}
                          cy={y1}
                          r={3.5}
                          fill={clueMeta.colorHex}
                        />
                        <path
                          d={pathD}
                          fill="none"
                          stroke={clueMeta.colorHex}
                          strokeWidth={2}
                          strokeDasharray={dashArray}
                          strokeLinecap="round"
                          markerEnd={`url(#clue-arrow-${activeBlank.clueType})`}
                        />
                      </g>
                    );
                  })()}
                </svg>
              )}

              {groupedParagraphs.map(([paraNo, sents]) => (
                <p key={paraNo} className={`text-sm md:text-[15px] leading-relaxed ${currentTheme.textBody}`}>
                  {sents.map((sent) => {
                    const isBlankSent = sent.no === activeBlank.sentenceNo;
                    const isEvidenceSent =
                      !circlePracticeMode &&
                      activeBlank.evidenceSentence !== null &&
                      sent.no === activeBlank.evidenceSentence;
                    const isUserCircled =
                      circlePracticeMode &&
                      activeAttempt.circledEvidenceSentence === sent.no;

                    return (
                      <span
                        key={sent.no}
                        ref={(el) => {
                          replaySentenceRefs.current[sent.no] = el;
                        }}
                        data-sentence-no={sent.no}
                        onClick={() => handleSentenceClickInReplay(sent.no)}
                        className={`inline rounded px-1 py-0.5 mr-1 transition-colors ${
                          circlePracticeMode ? 'cursor-pointer hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40' : ''
                        } ${
                          isUserCircled
                            ? 'bg-indigo-100 dark:bg-indigo-900/55 ring-1 ring-indigo-500'
                            : isBlankSent
                            ? currentTheme.sentenceActive
                            : isEvidenceSent
                            ? 'bg-amber-100/90 dark:bg-amber-900/45 text-amber-950 dark:text-amber-100 ring-1 ring-amber-400/80'
                            : ''
                        }`}
                      >
                        <sup className="font-mono text-[10px] opacity-50 mr-1 select-none">
                          S{sent.no}
                        </sup>
                        {renderInlineBlanks(sent, true)}
                      </span>
                    );
                  })}
                </p>
              ))}
            </div>
          </section>

          {/* Right: 4-Step Vertical Clue Chain Card */}
          <aside
            className={`lg:col-span-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 space-y-4`}
          >
            <div className={`pb-3 border-b ${currentTheme.cardBorder} flex items-center justify-between gap-2`}>
              <div>
                <div className={`text-sm font-bold font-mono tabular-nums ${currentTheme.textHeading}`}>
                  线索链 · Blank #{activeBlank.no} / {passage.blanks.length}
                </div>
                <div className={`text-[11px] ${currentTheme.textMuted} mt-0.5`}>
                  {activeBlank.knowledge.map((k) => `${k} ${KNOWLEDGE_LABELS[k]}`).join(' · ')}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFocusedBlankNo((p) => Math.max(1, p - 1))}
                  disabled={activeBlank.no <= 1}
                  className={`min-h-[34px] px-2 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold cursor-pointer disabled:opacity-40`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFocusedBlankNo((p) => Math.min(passage.blanks.length, p + 1))}
                  disabled={activeBlank.no >= passage.blanks.length}
                  className={`min-h-[34px] px-2 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold cursor-pointer disabled:opacity-40`}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Quick Blank Number Grid */}
            <div className="grid grid-cols-5 gap-1.5">
              {passage.blanks.map((b) => {
                const st = attempts[b.no];
                const selected = b.no === activeBlank.no;
                const firstOk = st?.firstAttemptCorrect;
                return (
                  <button
                    key={b.no}
                    type="button"
                    onClick={() => setFocusedBlankNo(b.no)}
                    className={`min-h-[34px] rounded-lg font-mono text-xs font-bold tabular-nums cursor-pointer transition-all ${
                      selected
                        ? `${currentTheme.accentBtn}`
                        : firstOk === true
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : firstOk === false
                        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                        : `border ${currentTheme.cardBorder} ${currentTheme.textBody}`
                    }`}
                  >
                    #{b.no}
                  </button>
                );
              })}
            </div>

            {/* Vertical Clue Chain Diagram */}
            <div className="space-y-2.5 text-xs">
              <div className={`p-3 ${currentTheme.roundedSm} bg-black/[0.025] dark:bg-white/[0.03]`}>
                <div className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                  [ 设空句 S{activeBlank.sentenceNo} ] · 正解：{activeBlank.options[activeBlank.correctIndex]}
                </div>
                <div className={`mt-1 leading-relaxed ${currentTheme.textHeading}`}>
                  {passage.sentences
                    .find((s) => s.no === activeBlank.sentenceNo)
                    ?.text.replace(
                      `{{${activeBlank.no}}}`,
                      `[${activeBlank.options[activeBlank.correctIndex]}]`
                    )}
                </div>
              </div>

              <div className="flex items-center justify-center gap-2 py-0.5">
                <ArrowDown className="w-4 h-4 text-indigo-500" />
                <span
                  className="font-mono font-bold text-[11px] px-2 py-0.5 rounded"
                  style={{
                    color: clueMeta.colorHex,
                    backgroundColor: `${clueMeta.colorHex}18`,
                  }}
                >
                  {activeBlank.clueType} · {clueMeta.name}
                </span>
              </div>

              <div className={`p-3 ${currentTheme.roundedSm} bg-amber-50/70 dark:bg-amber-950/25`}>
                <div className="font-mono text-[11px] font-bold text-amber-800 dark:text-amber-300">
                  {activeBlank.evidenceSentence !== null
                    ? `[ 证据句 S${activeBlank.evidenceSentence} ]`
                    : '[ 纯形式约束 L ]'}
                </div>
                <div className={`mt-1 leading-relaxed ${currentTheme.textHeading}`}>
                  {activeBlank.evidenceSentence !== null
                    ? passage.sentences.find((s) => s.no === activeBlank.evidenceSentence)?.text
                    : activeBlank.knowledgePoint}
                </div>
                <p className={`mt-1.5 leading-relaxed ${currentTheme.textBody}`}>
                  {activeBlank.explain.clue} {activeBlank.explain.whyCorrect}
                </p>
              </div>

              <div className={`pt-2 border-t ${currentTheme.cardBorder} space-y-1.5`}>
                <div className={`font-bold ${currentTheme.textHeading}`}>干扰项排除</div>
                {activeBlank.options.map((opt, idx) => {
                  if (idx === activeBlank.correctIndex) return null;
                  const dCode = activeBlank.distractors[idx];
                  return (
                    <div key={opt} className={`leading-snug ${currentTheme.textBody}`}>
                      <span className="font-mono font-bold text-rose-700 dark:text-rose-300">
                        {OPTION_LETTERS[idx]}. {opt} ✗
                      </span>{' '}
                      {dCode ? `(${DISTRACTOR_LABELS[dCode]}) ` : ''}
                      {activeBlank.explain.whyWrong[opt]}
                    </div>
                  );
                })}
              </div>

              <div className={`pt-2 border-t ${currentTheme.cardBorder}`}>
                <span className={`font-bold ${currentTheme.textHeading}`}>迁移规律：</span>
                <span className={currentTheme.textMuted}>{activeBlank.explain.transfer}</span>
              </div>

              {passage.targetWords && passage.targetWords.length > 0 && (
                <div className={`pt-3 border-t ${currentTheme.cardBorder} space-y-1.5`}>
                  <div className={`text-xs font-bold ${currentTheme.textHeading} flex items-center gap-1.5`}>
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>本篇可迁移表达（建议收入复习队列）</span>
                  </div>
                  <div className="space-y-1">
                    {passage.targetWords.map((tw) => (
                      <div
                        key={tw.word}
                        className="flex items-baseline justify-between gap-2 text-xs"
                      >
                        <span className={`font-mono font-bold ${currentTheme.textHeading}`}>
                          {tw.word}
                        </span>
                        <span className={currentTheme.textMuted}>{tw.zh}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // ============================================================================
  // STAGE 2: SOLVE (解题 + 四分支分流 + L0-L3 渐进提示)
  // ============================================================================
  const isSolved = activeAttempt.finalCorrect;
  const branch = activeAttempt.branch;
  const l2Hint = buildL2Hint(activeBlank);
  const l3NeutralList = buildL3NeutralEvaluations(activeBlank);
  const farMissCard =
    branch === 'far_miss' && activeAttempt.latestSelectedIndex !== null
      ? buildFarMissRemediation(passage, activeBlank, activeAttempt.latestSelectedIndex)
      : null;

  return (
    <div className="space-y-4">
      {renderStageStepper()}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Zone (60%): Live Context Passage with Dynamic Blank & Evidence Highlighting */}
        <section
          className={`lg:col-span-7 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 md:p-6 space-y-4`}
        >
          <div className={`pb-3 border-b ${currentTheme.cardBorder} flex flex-wrap items-center justify-between gap-2`}>
            <h4 className={`text-sm font-bold ${currentTheme.textHeading}`}>
              {passage.title || passage.topic}
            </h4>
            <div className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
              正在作答 Blank #{activeBlank.no} · S{activeBlank.sentenceNo}
              {evidenceSpotlightActive && activeBlank.evidenceSentence !== null
                ? ` · 证据锚点 S${activeBlank.evidenceSentence}`
                : ''}
            </div>
          </div>

          <div className="space-y-4">
            {groupedParagraphs.map(([paraNo, sents]) => (
              <p key={paraNo} className={`text-sm md:text-[15px] leading-relaxed ${currentTheme.textBody}`}>
                {sents.map((sent) => {
                  const isBlankSentence = sent.no === activeBlank.sentenceNo;
                  const isEvidenceSentence =
                    evidenceSpotlightActive &&
                    activeBlank.evidenceSentence !== null &&
                    sent.no === activeBlank.evidenceSentence;

                  return (
                    <span
                      key={sent.no}
                      className={`inline rounded px-1 py-0.5 mr-1 transition-colors ${
                        isBlankSentence
                          ? currentTheme.sentenceActive
                          : isEvidenceSentence
                          ? 'bg-amber-100/90 dark:bg-amber-900/45 text-amber-950 dark:text-amber-100 ring-1 ring-amber-400/80'
                          : ''
                      }`}
                    >
                      <sup className="font-mono text-[10px] opacity-45 mr-1 select-none">
                        S{sent.no}
                      </sup>
                      {renderInlineBlanks(sent, true)}
                    </span>
                  );
                })}
              </p>
            ))}
          </div>
        </section>

        {/* Right Zone (40%): Coach Interaction Deck */}
        <aside
          className={`lg:col-span-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 space-y-4`}
        >
          {/* Blank Header & Stepper */}
          <div className={`pb-3 border-b ${currentTheme.cardBorder} flex items-center justify-between gap-2`}>
            <div>
              <div className={`text-sm font-bold font-mono tabular-nums ${currentTheme.textHeading}`}>
                Blank #{activeBlank.no} / {passage.blanks.length}
              </div>
              <div className={`text-[11px] ${currentTheme.textMuted} mt-0.5`}>
                所在句 S{activeBlank.sentenceNo} · 难度 {activeBlank.difficulty}/5
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  clearAutoAdvance();
                  setFocusedBlankNo((p) => Math.max(1, p - 1));
                }}
                disabled={activeBlank.no <= 1}
                className={`min-h-[34px] px-2.5 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>上一空</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  clearAutoAdvance();
                  setFocusedBlankNo((p) => Math.min(passage.blanks.length, p + 1));
                }}
                disabled={activeBlank.no >= passage.blanks.length}
                className={`min-h-[34px] px-2.5 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40`}
              >
                <span>下一空</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Uncertainty Toggle (only before solved) */}
          {!isSolved && (
            <div className="flex items-center justify-between gap-2">
              <span className={`text-xs ${currentTheme.textMuted}`}>点选即判对错（无多余确认）</span>
              <button
                type="button"
                onClick={handleToggleUnsure}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-all flex items-center gap-1.5 ${
                  activeAttempt.unsure
                    ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                    : `${currentTheme.cardBorder} ${currentTheme.textMuted} hover:bg-black/5 dark:hover:bg-white/5`
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{activeAttempt.unsure ? '已标：我不确定' : '我不确定'}</span>
              </button>
            </div>
          )}

          {/* Far-miss Remediation Interstitial (MVP §3.4: 不引导原题，先补知识/远句定位) */}
          {!isSolved && branch === 'far_miss' && !activeAttempt.remediationCompleted && farMissCard ? (
            <div className="p-4 rounded-xl border-2 border-amber-400/80 bg-amber-50/70 dark:bg-amber-950/30 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>{farMissCard.title}</span>
                </div>
                <span className="text-[11px] font-mono text-amber-700 dark:text-amber-300">
                  {farMissCard.reasonTag}
                </span>
              </div>

              <p className={`text-xs leading-relaxed ${currentTheme.textBody}`}>
                {farMissCard.body}
              </p>

              {farMissCard.targetWordCard && (
                <div className={`p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/70 text-xs flex items-baseline justify-between gap-2`}>
                  <span className={`font-mono font-bold ${currentTheme.textHeading}`}>
                    {farMissCard.targetWordCard.word}
                  </span>
                  <span className={currentTheme.textMuted}>
                    {farMissCard.targetWordCard.zh}
                  </span>
                </div>
              )}

              {farMissCard.anchorSentence && (
                <div className={`p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/70 text-xs space-y-1`}>
                  <div className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                    关键锚点句 S{farMissCard.anchorSentence.no}
                  </div>
                  <div className={currentTheme.textHeading}>{farMissCard.anchorSentence.text}</div>
                </div>
              )}

              <button
                type="button"
                onClick={handleCompleteRemediation}
                className={`w-full min-h-[40px] px-4 py-2 ${currentTheme.roundedSm} ${currentTheme.accentBtn} text-xs font-bold cursor-pointer`}
              >
                我已看懂锚点，返回重选
              </button>
            </div>
          ) : (
            /* 4 Instant Options */
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeBlank.options.map((opt, idx) => {
                const isAnswer = idx === activeBlank.correctIndex;
                const alreadyTriedWrong =
                  !isAnswer && activeAttempt.selectedIndices.includes(idx);

                let optClass = `border ${currentTheme.cardBorder} hover:border-indigo-400 bg-black/[0.015] dark:bg-white/[0.02]`;
                if (isSolved && isAnswer) {
                  optClass =
                    'border-2 border-emerald-500 bg-emerald-50/85 dark:bg-emerald-950/45 text-emerald-900 dark:text-emerald-100';
                } else if (alreadyTriedWrong) {
                  optClass =
                    'border border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/25 opacity-60 line-through';
                } else if (isSolved) {
                  optClass = `border ${currentTheme.cardBorder} opacity-55`;
                }

                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={isSolved || alreadyTriedWrong}
                    onClick={() => handleSelectOption(idx)}
                    className={`min-h-[46px] px-3.5 py-2 ${currentTheme.roundedSm} text-left transition-all cursor-pointer disabled:cursor-default flex items-center justify-between gap-2 ${optClass}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold opacity-70 shrink-0">
                        {OPTION_LETTERS[idx]}
                      </span>
                      <span className="text-sm font-semibold truncate">{opt}</span>
                    </div>
                    {isSolved && isAnswer && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    {alreadyTriedWrong && (
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* CORRECT FEEDBACK (MVP §3.5: 正确时不要打扰，只给一句线索提示 + 看线索链按钮) */}
          {isSolved && (
            <div className={`pt-3 border-t ${currentTheme.cardBorder} space-y-3`}>
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>这一空靠的是「{l2Hint.clueName}」</span>
                </span>
              </div>

              <div
                className="flex flex-wrap items-center gap-2"
                onMouseEnter={() => clearAutoAdvance()}
              >
                <button
                  type="button"
                  onClick={() => {
                    clearAutoAdvance();
                    setShowClueChainInSolve((prev) => !prev);
                  }}
                  className={`min-h-[38px] px-3 py-1.5 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5`}
                >
                  <GitBranch className="w-3.5 h-3.5 text-indigo-500" />
                  <span>{showClueChainInSolve ? '收起线索链' : '看线索链'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    clearAutoAdvance();
                    goToNextUnsolvedOrNext(activeBlank.no);
                  }}
                  className={`min-h-[38px] px-3.5 py-1.5 ${currentTheme.roundedSm} ${currentTheme.accentBtn} text-xs font-bold flex items-center gap-1.5 cursor-pointer`}
                >
                  <span>
                    {activeBlank.no >= passage.blanks.length
                      ? '进入线索链复盘'
                      : '下一空'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {showClueChainInSolve && (
                <div className={`p-3 ${currentTheme.roundedSm} bg-black/[0.025] dark:bg-white/[0.03] text-xs space-y-1.5`}>
                  <div className={`font-bold ${currentTheme.textHeading}`}>
                    {activeBlank.evidenceSentence !== null
                      ? `证据句 S${activeBlank.evidenceSentence}`
                      : '纯形式搭配约束'}
                  </div>
                  <p className={currentTheme.textBody}>{activeBlank.explain.clue}</p>
                  <p className={currentTheme.textMuted}>迁移：{activeBlank.explain.transfer}</p>
                </div>
              )}
            </div>
          )}

          {/* WRONG ATTEMPT: L0–L3 PROGRESSIVE HINT LADDER (Answer Key Concealed!) */}
          {!isSolved &&
            activeAttempt.hintLevel !== 'none' &&
            !(branch === 'far_miss' && !activeAttempt.remediationCompleted) && (
              <div className={`pt-3 border-t ${currentTheme.cardBorder} space-y-3`}>
                {/* L0 Status */}
                <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    L0 反馈：这个选项不太对（暂不公布答案，可借助线索再选一次）。
                  </span>
                </div>

                {/* Unlocked L1 */}
                {activeAttempt.unlockedLevels.includes('L1') && (
                  <div className="p-2.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/35 text-xs space-y-1">
                    <div className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                      L1 · 证据定位（已在左侧高亮）
                    </div>
                    <div className={currentTheme.textBody}>{buildL1Hint(activeBlank)}</div>
                  </div>
                )}

                {/* Unlocked L2 + Reasoning Gate ("不给白食") */}
                {activeAttempt.unlockedLevels.includes('L2') && (
                  <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/35 text-xs space-y-2">
                    <div
                      className="font-mono font-bold"
                      style={{ color: l2Hint.colorHex }}
                    >
                      L2 · 线索提示：{l2Hint.clueType} {l2Hint.clueName}
                    </div>
                    <div className={`font-medium ${currentTheme.textHeading}`}>
                      {l2Hint.question}
                    </div>
                    {l2Hint.contextPrompt && (
                      <div className={`text-[11px] leading-relaxed ${currentTheme.textBody}`}>
                        本空抓手：{l2Hint.contextPrompt}
                      </div>
                    )}

                    {!activeAttempt.reasoningAccepted && (
                      <form onSubmit={handleSubmitReasoning} className="space-y-2 pt-1">
                        <label className={`block text-[11px] font-semibold ${currentTheme.textMuted}`}>
                          不给白食：请先用一句话写出你的推理方向，再解锁四选项逐一点评
                        </label>
                        <input
                          type="text"
                          value={reasoningInput}
                          onChange={(e) => setReasoningInput(e.target.value)}
                          placeholder="例如：后句说害怕会因逃避变大，这里应填积极/反义词..."
                          className={`w-full px-3 py-1.5 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} bg-white dark:bg-slate-900 text-xs ${currentTheme.textHeading} outline-none focus:border-indigo-500`}
                        />
                        <button
                          type="submit"
                          className={`min-h-[34px] px-3 py-1 ${currentTheme.roundedSm} ${currentTheme.accentBtn} text-xs font-bold cursor-pointer`}
                        >
                          提交推理并解锁 L3 点评
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Unlocked L3 Neutral Evaluations */}
                {activeAttempt.unlockedLevels.includes('L3') && (
                  <div className="p-3 rounded-lg bg-black/[0.03] dark:bg-white/[0.04] text-xs space-y-2">
                    <div className={`font-mono font-bold ${currentTheme.textHeading}`}>
                      L3 · 四选项中性语义排查（不点答案，请再判断）
                    </div>
                    <div className="space-y-1.5">
                      {l3NeutralList.map((item) => (
                        <div key={item.letter} className={currentTheme.textBody}>
                          <span className={`font-mono font-bold ${currentTheme.textHeading}`}>
                            {item.letter}. {item.option}：
                          </span>
                          <span>{item.neutralPrompt}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Unlocked Full Explain */}
                {activeAttempt.unlockedLevels.includes('explain') && (
                  <div className="p-3 rounded-lg bg-emerald-50/75 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 text-xs space-y-1.5">
                    <div className="font-bold text-emerald-800 dark:text-emerald-200">
                      完整解析 · 正解：{OPTION_LETTERS[activeBlank.correctIndex]}.{' '}
                      {activeBlank.options[activeBlank.correctIndex]}
                    </div>
                    <p className={currentTheme.textBody}>{activeBlank.explain.clue}</p>
                    <p className={currentTheme.textBody}>{activeBlank.explain.whyCorrect}</p>
                    <p className={currentTheme.textMuted}>迁移：{activeBlank.explain.transfer}</p>
                  </div>
                )}

                {hintWarning && (
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    {hintWarning}
                  </div>
                )}

                {/* Progressive Hint Trigger Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {!activeAttempt.unlockedLevels.includes('L1') && (
                    <button
                      type="button"
                      onClick={() => handleUnlockHint('L1')}
                      className={`min-h-[36px] px-3 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:border-indigo-400`}
                    >
                      <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                      <span>提示 L1 · 看哪一句</span>
                    </button>
                  )}

                  {activeAttempt.unlockedLevels.includes('L1') &&
                    !activeAttempt.unlockedLevels.includes('L2') && (
                      <button
                        type="button"
                        onClick={() => handleUnlockHint('L2')}
                        className={`min-h-[36px] px-3 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:border-indigo-400`}
                      >
                        <Layers className="w-3.5 h-3.5 text-indigo-500" />
                        <span>提示 L2 · 线索与提问</span>
                      </button>
                    )}

                  {!activeAttempt.unlockedLevels.includes('explain') && (
                    <button
                      type="button"
                      onClick={() => handleUnlockHint('explain')}
                      className={`min-h-[36px] px-3 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold cursor-pointer hover:border-indigo-400 ${currentTheme.textMuted}`}
                    >
                      查看完整解析
                    </button>
                  )}
                </div>
              </div>
            )}
        </aside>
      </div>
    </div>
  );
};
