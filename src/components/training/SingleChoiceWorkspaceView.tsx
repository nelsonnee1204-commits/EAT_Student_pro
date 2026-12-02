/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DISTRACTOR_LABELS,
  KNOWLEDGE_LABELS,
  type SingleChoiceItem,
} from '../../contracts/backend/clozeSchema';
import { trainingRepository } from '../../data/training/trainingRepository';
import { createTrainingClientEventId, trainingService } from '../../services/trainingService';
import type { ThemeStyle } from '../../types/article';
import type { TrainingGradeFilter } from '../../types/console';
import { themeMap } from '../../utils/themeConfig';
import { filterSingleChoiceItems } from './trainingNavigation';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';

interface SingleChoiceWorkspaceViewProps {
  theme: ThemeStyle;
  authUid?: string;
  gradeFilter: TrainingGradeFilter;
  sourceItems?: SingleChoiceItem[];
  requestedItemId?: string | null;
  onAttemptRecorded?: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export const SingleChoiceWorkspaceView: React.FC<SingleChoiceWorkspaceViewProps> = ({
  theme,
  authUid = 'student.local',
  gradeFilter,
  sourceItems,
  requestedItemId,
  onAttemptRecorded,
}) => {
  const currentTheme = themeMap[theme];
  const items: SingleChoiceItem[] = useMemo(() => {
    const raw = sourceItems ?? trainingRepository.getSingleChoiceItems();
    return filterSingleChoiceItems(raw, gradeFilter);
  }, [sourceItems, gradeFilter]);

  const [selectedId, setSelectedId] = useState<string>(() => items[0]?.id ?? '');
  const [answersById, setAnswersById] = useState<Record<string, number>>({});
  const [checkedById, setCheckedById] = useState<Record<string, boolean>>({});
  const [unsureById, setUnsureById] = useState<Record<string, boolean>>({});
  const itemEnteredAtRef = useRef<number>(Date.now());

  useEffect(() => {
    if (requestedItemId && items.some((item) => item.id === requestedItemId)) {
      setSelectedId(requestedItemId);
    }
  }, [requestedItemId, items]);

  useEffect(() => {
    if (items.length === 0) return;
    if (!items.some((item) => item.id === selectedId)) {
      setSelectedId(items[0].id);
    }
  }, [items, selectedId]);

  useEffect(() => {
    itemEnteredAtRef.current = Date.now();
  }, [selectedId]);

  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === selectedId)
  );
  const activeItem = items[activeIndex] ?? items[0] ?? null;

  if (!activeItem) {
    return (
      <div
        className={`p-8 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} text-center`}
      >
        <p className={`text-sm font-semibold ${currentTheme.textHeading}`}>
          当前筛选学段暂无单项填空题目
        </p>
        <p className={`text-xs mt-1 ${currentTheme.textMuted}`}>
          请切换上方学段筛选查看其它题目。
        </p>
      </div>
    );
  }

  const chosenIndex = answersById[activeItem.id];
  const isChecked = Boolean(checkedById[activeItem.id]);
  const isCorrect = isChecked && chosenIndex === activeItem.correctIndex;

  const answeredCount = items.filter((item) => checkedById[item.id]).length;
  const correctCount = items.filter(
    (item) => checkedById[item.id] && answersById[item.id] === item.correctIndex
  ).length;

  const isUnsure = Boolean(unsureById[activeItem.id]);

  const handleToggleUnsure = () => {
    if (isChecked) return;
    setUnsureById((prev) => ({ ...prev, [activeItem.id]: !prev[activeItem.id] }));
  };

  const handleSelectOption = (optionIndex: number) => {
    if (isChecked) return;
    const durationMs = Math.max(0, Date.now() - itemEnteredAtRef.current);
    const right = optionIndex === activeItem.correctIndex;
    const isLuckyGuess =
      right && (isUnsure || (durationMs < 2000 && activeItem.difficulty >= 3));
    const branch = right
      ? isLuckyGuess
        ? 'lucky_guess'
        : 'steady_correct'
      : 'near_miss';
    const distractorCode = right ? null : activeItem.distractors[optionIndex] ?? null;

    setAnswersById((prev) => ({ ...prev, [activeItem.id]: optionIndex }));
    setCheckedById((prev) => ({ ...prev, [activeItem.id]: true }));

    void trainingService
      .recordAttempt(
        {
          clientEventId: createTrainingClientEventId(),
          itemType: 'single_choice',
          grade: activeItem.grade,
          passageId: null,
          blankNo: null,
          itemId: activeItem.id,
          attemptSeq: 1,
          chosenIndex: optionIndex as 0 | 1 | 2 | 3,
          isCorrect: right,
          firstTryCorrect: right,
          unsureFlag: isUnsure,
          durationMs,
          branch,
          hintLevelMax: right ? 'none' : 'explain',
          clueType: null,
          knowledgeCodes: activeItem.knowledge,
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
  };

  const handleResetCurrent = () => {
    itemEnteredAtRef.current = Date.now();
    setAnswersById((prev) => {
      const next = { ...prev };
      delete next[activeItem.id];
      return next;
    });
    setCheckedById((prev) => {
      const next = { ...prev };
      delete next[activeItem.id];
      return next;
    });
    setUnsureById((prev) => {
      const next = { ...prev };
      delete next[activeItem.id];
      return next;
    });
  };

  const stemParts = activeItem.stem.split('____');
  const knowledgeSummary = activeItem.knowledge
    .map((code) => `${code} ${KNOWLEDGE_LABELS[code]}`)
    .join(' · ');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Queue Navigator (35%) */}
      <aside
        className={`lg:col-span-4 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} overflow-hidden`}
      >
        <div className={`px-4 py-3 border-b ${currentTheme.cardBorder} flex items-center justify-between gap-2`}>
          <div>
            <h3 className={`text-xs font-bold ${currentTheme.textHeading}`}>题库目录</h3>
            <p className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted} mt-0.5`}>
              已作答 {answeredCount}/{items.length} · 正确 {correctCount}
            </p>
          </div>
          <span className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
            {activeIndex + 1} / {items.length}
          </span>
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
          {items.map((item, idx) => {
            const isSelected = item.id === activeItem.id;
            const itemChecked = Boolean(checkedById[item.id]);
            const itemCorrect = itemChecked && answersById[item.id] === item.correctIndex;
            const gradeLabel = item.grade === 'J9' ? '中考 J9' : '高考 H3';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`w-full px-4 py-3 text-left transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                  isSelected
                    ? 'bg-indigo-50/80 dark:bg-indigo-950/45'
                    : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.03]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted} flex items-center gap-1.5`}>
                    <span className={isSelected ? 'font-bold text-indigo-600 dark:text-indigo-400' : ''}>
                      #{String(idx + 1).padStart(2, '0')}
                    </span>
                    <span>·</span>
                    <span>{gradeLabel}</span>
                    <span>·</span>
                    <span>{item.knowledge[0]}</span>
                  </div>
                  <div
                    className={`text-xs mt-1 line-clamp-2 leading-snug ${
                      isSelected ? `font-semibold ${currentTheme.textHeading}` : currentTheme.textBody
                    }`}
                  >
                    {item.stem}
                  </div>
                </div>
                <div className="shrink-0 pt-0.5">
                  {itemChecked ? (
                    itemCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    )
                  ) : (
                    <span className={`text-[11px] font-mono ${currentTheme.textMuted}`}>★{item.difficulty}</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Interactive Question Stage (65%) */}
      <section
        className={`lg:col-span-8 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 md:p-6 space-y-5`}
      >
        <div className={`pb-3 border-b ${currentTheme.cardBorder} flex flex-wrap items-center justify-between gap-2`}>
          <div className={`text-xs font-medium ${currentTheme.textMuted} flex flex-wrap items-center gap-x-2 gap-y-1`}>
            <span className={`font-mono font-bold tabular-nums ${currentTheme.textHeading}`}>
              {activeItem.id}
            </span>
            <span>·</span>
            <span>{activeItem.grade === 'J9' ? '中考 J9' : '高考 H3'}</span>
            <span>·</span>
            <span>{knowledgeSummary}</span>
            <span>·</span>
            <span className="font-mono tabular-nums">难度 {activeItem.difficulty}/5</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedId(items[Math.max(0, activeIndex - 1)].id)}
              disabled={activeIndex === 0}
              className={`min-h-[36px] px-2.5 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-black/5 dark:hover:bg-white/5`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>上一题</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedId(items[Math.min(items.length - 1, activeIndex + 1)].id)}
              disabled={activeIndex >= items.length - 1}
              className={`min-h-[36px] px-2.5 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-black/5 dark:hover:bg-white/5`}
            >
              <span>下一题</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Question Stem */}
        <div className="py-2">
          <p className={`text-base md:text-lg leading-relaxed font-medium ${currentTheme.textHeading}`}>
            {stemParts.map((part, idx) => (
              <React.Fragment key={idx}>
                <span>{part}</span>
                {idx < stemParts.length - 1 && (
                  <span
                    className={`inline-block min-w-[88px] mx-1.5 px-2.5 py-0.5 text-center border-b-2 font-mono font-bold ${
                      isChecked
                        ? isCorrect
                          ? 'border-emerald-500 text-emerald-700 dark:text-emerald-300'
                          : 'border-rose-500 text-rose-700 dark:text-rose-300'
                        : 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                    }`}
                  >
                    {isChecked
                      ? activeItem.options[activeItem.correctIndex]
                      : chosenIndex !== undefined
                      ? activeItem.options[chosenIndex]
                      : '______'}
                  </span>
                )}
              </React.Fragment>
            ))}
          </p>
        </div>

        {/* Unsure Metacognitive Switch before answering (MVP §3.6) */}
        {!isChecked && (
          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs ${currentTheme.textMuted}`}>点选即判对错（答错/不确定自动入复习队列）</span>
            <button
              type="button"
              onClick={handleToggleUnsure}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                isUnsure
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                  : `${currentTheme.cardBorder} ${currentTheme.textMuted} hover:bg-black/5 dark:hover:bg-white/5`
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{isUnsure ? '已标：我不确定' : '我不确定'}</span>
            </button>
          </div>
        )}

        {/* 4 Interactive Option Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {activeItem.options.map((optionText, idx) => {
            const isChosen = chosenIndex === idx;
            const isRightOption = idx === activeItem.correctIndex;
            let stateClasses = `border ${currentTheme.cardBorder} hover:border-indigo-400 dark:hover:border-indigo-500 bg-black/[0.015] dark:bg-white/[0.02]`;

            if (isChecked) {
              if (isRightOption) {
                stateClasses =
                  'border-2 border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100';
              } else if (isChosen) {
                stateClasses =
                  'border-2 border-rose-500 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100';
              } else {
                stateClasses = `border ${currentTheme.cardBorder} opacity-60`;
              }
            }

            const distractorCode = activeItem.distractors[idx];

            return (
              <button
                key={optionText}
                type="button"
                onClick={() => handleSelectOption(idx)}
                disabled={isChecked}
                className={`min-h-[48px] px-4 py-2.5 ${currentTheme.roundedSm} text-left transition-all cursor-pointer disabled:cursor-default flex items-center justify-between gap-3 ${stateClasses}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-xs font-bold shrink-0 opacity-75">
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="text-sm font-semibold truncate">{optionText}</span>
                </div>
                {isChecked && isRightOption && (
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>正解</span>
                  </span>
                )}
                {isChecked && !isRightOption && isChosen && (
                  <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0 flex items-center gap-1">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>{distractorCode ? DISTRACTOR_LABELS[distractorCode] : '误选'}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Immediate Feedback & Explanation Drawer */}
        {isChecked && (
          <div className={`pt-4 border-t ${currentTheme.cardBorder} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold">
                {isCorrect ? (
                  <span className="text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>回答正确 · 考点：{activeItem.knowledgePoint}</span>
                  </span>
                ) : (
                  <span className="text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                    <XCircle className="w-4 h-4" />
                    <span>
                      正确答案 {OPTION_LETTERS[activeItem.correctIndex]}.{' '}
                      {activeItem.options[activeItem.correctIndex]} · 考点：
                      {activeItem.knowledgePoint}
                    </span>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleResetCurrent}
                className={`min-h-[34px] px-2.5 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>重做本题</span>
              </button>
            </div>

            <div className={`text-xs leading-relaxed space-y-2 ${currentTheme.textBody}`}>
              <p>
                <span className={`font-bold ${currentTheme.textHeading}`}>核心规则：</span>
                {activeItem.explain.rule}
              </p>
              <p>
                <span className={`font-bold ${currentTheme.textHeading}`}>正解依据：</span>
                {activeItem.explain.whyCorrect}
              </p>
              {chosenIndex !== undefined && chosenIndex !== activeItem.correctIndex && (
                <p className="text-rose-700 dark:text-rose-300">
                  <span className="font-bold">误选项分析：</span>
                  {activeItem.explain.whyWrong[activeItem.options[chosenIndex]]}
                </p>
              )}
              <p className={currentTheme.textMuted}>
                <span className={`font-bold ${currentTheme.textHeading}`}>迁移规律：</span>
                {activeItem.explain.transfer}
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
