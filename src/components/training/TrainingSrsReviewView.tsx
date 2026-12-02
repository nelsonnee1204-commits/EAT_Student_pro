/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  CLUE_LABELS,
  DISTRACTOR_LABELS,
  KNOWLEDGE_LABELS,
  type ClozePassage,
  type SingleChoiceItem,
} from '../../contracts/backend/clozeSchema';
import {
  SRS_INTERVAL_DAYS,
  type TrainingSrsCard,
  type TrainingSrsDueResponse,
} from '../../contracts/backend/trainingApiSchema';
import { trainingService } from '../../services/trainingService';
import type { ThemeStyle } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from 'lucide-react';

interface TrainingSrsReviewViewProps {
  theme: ThemeStyle;
  authUid?: string;
  passages: ClozePassage[];
  singleChoiceItems: SingleChoiceItem[];
  refreshKey: number;
  onJumpToClozeBlank: (passageId: string, blankNo: number) => void;
  onJumpToSingleChoice: (itemId: string) => void;
  onSrsMutated?: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

interface ResolvedCardContent {
  title: string;
  contextBefore?: string;
  targetText: string;
  contextAfter?: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  clueSummary: string;
  transferRule: string;
}

function resolveSrsCardContent(
  card: TrainingSrsCard,
  passages: ClozePassage[],
  singleChoiceItems: SingleChoiceItem[]
): ResolvedCardContent | null {
  if (card.itemType === 'cloze_blank' && card.passageId && card.blankNo !== null) {
    const passage = passages.find((p) => p.id === card.passageId);
    const blank = passage?.blanks.find((b) => b.no === card.blankNo);
    if (!passage || !blank) return null;

    const sentIdx = passage.sentences.findIndex((s) => s.no === blank.sentenceNo);
    const targetSent = passage.sentences[sentIdx];
    const prevSent = sentIdx > 0 ? passage.sentences[sentIdx - 1] : null;
    const nextSent =
      sentIdx >= 0 && sentIdx + 1 < passage.sentences.length
        ? passage.sentences[sentIdx + 1]
        : null;

    return {
      title: `${passage.title || passage.topic} · Blank #${blank.no}`,
      contextBefore: prevSent ? `S${prevSent.no}: ${prevSent.text}` : undefined,
      targetText: targetSent ? `S${targetSent.no}: ${targetSent.text}` : card.itemId,
      contextAfter: nextSent ? `S${nextSent.no}: ${nextSent.text}` : undefined,
      options: blank.options,
      correctIndex: blank.correctIndex,
      clueSummary: `${CLUE_LABELS[blank.clueType].name}：${blank.explain.clue}`,
      transferRule: blank.explain.transfer,
    };
  }

  const sc = singleChoiceItems.find((item) => item.id === card.itemId);
  if (!sc) return null;
  return {
    title: `单项填空 · ${sc.id}`,
    targetText: sc.stem,
    options: sc.options,
    correctIndex: sc.correctIndex,
    clueSummary: `${sc.knowledgePoint}：${sc.explain.rule}`,
    transferRule: sc.explain.transfer,
  };
}

function formatDueDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export const TrainingSrsReviewView: React.FC<TrainingSrsReviewViewProps> = ({
  theme,
  authUid = 'student.local',
  passages,
  singleChoiceItems,
  refreshKey,
  onJumpToClozeBlank,
  onJumpToSingleChoice,
  onSrsMutated,
}) => {
  const currentTheme = themeMap[theme];
  const [srsData, setSrsData] = useState<TrainingSrsDueResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCardKey, setActiveCardKey] = useState<string | null>(null);
  const [chosenOptByKey, setChosenOptByKey] = useState<Record<string, number>>({});
  const [feedbackMessageByKey, setFeedbackMessageByKey] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const loadSrs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await trainingService.getDueSrsCards(true, authUid);
      setSrsData(res);
      const allActive = [...res.dueCards, ...res.upcomingCards];
      setActiveCardKey((prev) => {
        if (prev && allActive.some((c) => c.cardKey === prev)) return prev;
        return res.dueCards[0]?.cardKey ?? res.upcomingCards[0]?.cardKey ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '复习队列加载失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSrs();
  }, [authUid, refreshKey]);

  const allActiveCards = useMemo(() => {
    if (!srsData) return [];
    return [...srsData.dueCards, ...srsData.upcomingCards];
  }, [srsData]);

  const activeCard =
    allActiveCards.find((c) => c.cardKey === activeCardKey) ?? allActiveCards[0] ?? null;
  const resolved = activeCard
    ? resolveSrsCardContent(activeCard, passages, singleChoiceItems)
    : null;
  const isDueCard = Boolean(
    activeCard && srsData?.dueCards.some((c) => c.cardKey === activeCard.cardKey)
  );

  const handleReviewOption = async (card: TrainingSrsCard, optionIndex: number, rightIndex: number) => {
    if (submitting || chosenOptByKey[card.cardKey] !== undefined) return;
    setActionError(null);
    setSubmitting(true);
    const isRight = optionIndex === rightIndex;
    setChosenOptByKey((prev) => ({ ...prev, [card.cardKey]: optionIndex }));

    try {
      const updated = await trainingService.reviewSrsCard(
        card.cardKey,
        isRight ? 'correct' : 'wrong',
        authUid
      );
      let statusNote = '';
      if (updated.status === 'mastered') {
        statusNote = '到期连续答对 2 次，本单空卡片已毕业移出复习队列。';
      } else if (isRight) {
        statusNote = `答对了！下一次间隔已推进至第 ${updated.intervalDays} 天（再连续答对 1 次即可移出）。`;
      } else if (updated.consecutiveWrong >= 2) {
        statusNote = '连续 2 次答错，复习间隔已退回 1 天后重新巩固。';
      } else {
        statusNote = `本次仍待巩固，间隔保持 ${updated.intervalDays} 天（连续 2 次答错会退回 1 天）。`;
      }
      setFeedbackMessageByKey((prev) => ({ ...prev, [card.cardKey]: statusNote }));
      await loadSrs();
      onSrsMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '提交复习结果失败。');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDefer = async (card: TrainingSrsCard) => {
    if (submitting) return;
    setActionError(null);
    setSubmitting(true);
    try {
      const updated = await trainingService.deferSrsCard(card.cardKey, authUid);
      setFeedbackMessageByKey((prev) => ({
        ...prev,
        [card.cardKey]: `已顺延 1 天至 ${formatDueDate(updated.nextReviewAt)}（本轮已顺延 ${updated.deferCount}/3 次）。`,
      }));
      await loadSrs();
      onSrsMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '顺延操作未能完成。');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !srsData) {
    return (
      <div
        className={`p-8 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} text-center text-xs ${currentTheme.textMuted}`}
      >
        正在同步单空级 1 / 3 / 7 / 15 / 30 天间隔复习队列...
      </div>
    );
  }

  if (error && !srsData) {
    return (
      <div
        className={`p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-3`}
      >
        <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadSrs()}
          className={`min-h-[38px] px-4 py-1.5 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1.5 cursor-pointer`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>重新加载</span>
        </button>
      </div>
    );
  }

  const dueCount = srsData?.dueCount ?? 0;
  const activeCount = srsData?.activeCount ?? 0;
  const masteredCount = srsData?.masteredCount ?? 0;

  return (
    <div className="space-y-5">
      {/* Header Summary Strip */}
      <section
        className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-4 md:p-5 flex flex-wrap items-center justify-between gap-4`}
      >
        <div>
          <h3 className={`text-sm md:text-base font-bold ${currentTheme.textHeading} flex items-center gap-2`}>
            <CalendarClock className="w-4 h-4 text-indigo-500 shrink-0" />
            <span>单空级错题本与间隔复习（1 / 3 / 7 / 15 / 30 天）</span>
          </h3>
          <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
            只推设错或「蒙对」的那一空（不整篇重做）；连续答对 2 次移出队列，连续答错 2 次退回 1 天，最多允许「今天不复习」顺延 3 次。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
          <span className={currentTheme.textHeading}>
            今日到期 <strong>{dueCount}</strong> 空
          </span>
          <span className={currentTheme.textMuted}>进行中 {activeCount} 空</span>
          <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
            已移出 {masteredCount} 空
          </span>
        </div>
      </section>

      {allActiveCards.length === 0 ? (
        <div
          className={`p-8 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} text-center space-y-2`}
        >
          <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
          <p className={`text-sm font-bold ${currentTheme.textHeading}`}>
            当前复习队列已清空
          </p>
          <p className={`text-xs ${currentTheme.textMuted}`}>
            做题时若答错、标记「我不确定」或耗时过快蒙对，对应单空会自动进入 1 / 3 / 7 / 15 / 30 天间隔复习。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Queue List */}
          <aside
            className={`lg:col-span-4 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} overflow-hidden`}
          >
            <div className={`px-4 py-3 border-b ${currentTheme.cardBorder} flex items-center justify-between`}>
              <span className={`text-xs font-bold ${currentTheme.textHeading}`}>
                单空复习队列 ({allActiveCards.length})
              </span>
              <span className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
                {dueCount > 0 ? `今日到期 ${dueCount}` : '可提前巩固'}
              </span>
            </div>

            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
              {allActiveCards.map((card) => {
                const due = srsData?.dueCards.some((c) => c.cardKey === card.cardKey);
                const selected = activeCard?.cardKey === card.cardKey;
                const resolvedSummary = resolveSrsCardContent(
                  card,
                  passages,
                  singleChoiceItems
                );
                return (
                  <button
                    key={card.cardKey}
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setActiveCardKey(card.cardKey);
                    }}
                    className={`w-full px-4 py-3 text-left transition-colors cursor-pointer space-y-1 ${
                      selected
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/45'
                        : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className={`text-[11px] font-mono tabular-nums flex items-center justify-between gap-2 ${currentTheme.textMuted}`}>
                      <span>
                        {due ? '今日到期' : `计划 ${formatDueDate(card.nextReviewAt)}`} · 第 {card.intervalDays} 天档
                      </span>
                      <span>
                        {card.triggerReason === 'lucky_guess' ? '蒙对巩固' : '初错重练'}
                      </span>
                    </div>
                    <div className={`text-xs font-semibold truncate ${currentTheme.textHeading}`}>
                      {resolvedSummary?.title ?? card.itemId}
                    </div>
                    <div className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
                      连对 {card.consecutiveCorrect}/2 · 顺延 {card.deferCount}/3
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Single-Blank Card Stage */}
          {activeCard && resolved && (
            <section
              className={`lg:col-span-8 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 md:p-6 space-y-4`}
            >
              <div className={`pb-3 border-b ${currentTheme.cardBorder} flex flex-wrap items-center justify-between gap-3`}>
                <div>
                  <h4 className={`text-sm font-bold ${currentTheme.textHeading}`}>
                    {resolved.title}
                  </h4>
                  <div className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted} mt-0.5`}>
                    {activeCard.lastKnowledgeCodes
                      .map((k) => `${k} ${KNOWLEDGE_LABELS[k]}`)
                      .join(' · ')}
                    {activeCard.lastDistractorCode
                      ? ` · 原误区：${DISTRACTOR_LABELS[activeCard.lastDistractorCode]}`
                      : ''}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (
                      activeCard.itemType === 'cloze_blank' &&
                      activeCard.passageId &&
                      activeCard.blankNo !== null
                    ) {
                      onJumpToClozeBlank(activeCard.passageId, activeCard.blankNo);
                    } else {
                      onJumpToSingleChoice(activeCard.itemId);
                    }
                  }}
                  className={`min-h-[34px] px-3 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer hover:border-indigo-400`}
                >
                  <span>查看原篇完整语境</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Interval Ladder Visual */}
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
                <div className="flex items-center gap-2">
                  <span>节奏阶梯：</span>
                  {SRS_INTERVAL_DAYS.map((day, idx) => (
                    <span
                      key={day}
                      className={
                        idx === activeCard.stageIndex
                          ? 'font-bold text-indigo-600 dark:text-indigo-400 underline underline-offset-4'
                          : ''
                      }
                    >
                      {day}天
                    </span>
                  ))}
                </div>
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>
                    {isDueCard
                      ? '今天应复习'
                      : `计划复习 ${formatDueDate(activeCard.nextReviewAt)}（可提前巩固）`}
                  </span>
                </span>
              </div>

              {/* Micro-Context Card (Not full passage) */}
              <div className={`p-4 ${currentTheme.roundedSm} bg-black/[0.02] dark:bg-white/[0.03] space-y-2 text-sm leading-relaxed`}>
                {resolved.contextBefore && (
                  <p className={`text-xs ${currentTheme.textMuted}`}>{resolved.contextBefore}</p>
                )}
                <p className={`font-medium ${currentTheme.textHeading}`}>
                  {resolved.targetText.replace(/\{\{\d+\}\}/g, ' ______ ')}
                </p>
                {resolved.contextAfter && (
                  <p className={`text-xs ${currentTheme.textMuted}`}>{resolved.contextAfter}</p>
                )}
              </div>

              {/* 4 Options */}
              {(() => {
                const chosen = chosenOptByKey[activeCard.cardKey];
                const answered = chosen !== undefined;
                const feedbackMsg = feedbackMessageByKey[activeCard.cardKey];
                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {resolved.options.map((opt, idx) => {
                        const isRightOpt = idx === resolved.correctIndex;
                        const isChosen = chosen === idx;
                        let optStyle = `border ${currentTheme.cardBorder} hover:border-indigo-400 bg-black/[0.015] dark:bg-white/[0.02]`;
                        if (answered) {
                          if (isRightOpt) {
                            optStyle =
                              'border-2 border-emerald-500 bg-emerald-50/85 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100';
                          } else if (isChosen) {
                            optStyle =
                              'border-2 border-rose-500 bg-rose-50/85 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100';
                          } else {
                            optStyle = `border ${currentTheme.cardBorder} opacity-55`;
                          }
                        }

                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={answered || submitting}
                            onClick={() =>
                              void handleReviewOption(activeCard, idx, resolved.correctIndex)
                            }
                            className={`min-h-[46px] px-4 py-2 ${currentTheme.roundedSm} text-left transition-all cursor-pointer disabled:cursor-default flex items-center justify-between gap-2 ${optStyle}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono text-xs font-bold opacity-70 shrink-0">
                                {OPTION_LETTERS[idx]}
                              </span>
                              <span className="text-sm font-semibold truncate">{opt}</span>
                            </div>
                            {answered && isRightOpt && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            )}
                            {answered && isChosen && !isRightOpt && (
                              <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Defer Button & Action Feedback */}
                    <div className={`pt-3 border-t ${currentTheme.cardBorder} flex flex-wrap items-center justify-between gap-3`}>
                      <button
                        type="button"
                        disabled={submitting || activeCard.deferCount >= 3 || answered}
                        onClick={() => void handleDefer(activeCard)}
                        className={`min-h-[38px] px-3.5 py-1.5 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed hover:bg-black/5 dark:hover:bg-white/5`}
                      >
                        今天不复习（顺延 1 天 · {activeCard.deferCount}/3）
                      </button>

                      {answered && (
                        <button
                          type="button"
                          onClick={() => {
                            setChosenOptByKey((prev) => {
                              const next = { ...prev };
                              delete next[activeCard.cardKey];
                              return next;
                            });
                          }}
                          className={`min-h-[38px] px-3.5 py-1.5 ${currentTheme.roundedSm} ${currentTheme.accentBtn} text-xs font-bold cursor-pointer`}
                        >
                          再练一次本空
                        </button>
                      )}
                    </div>

                    {actionError && (
                      <div className="text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{actionError}</span>
                      </div>
                    )}

                    {feedbackMsg && (
                      <div className={`p-3 ${currentTheme.roundedSm} bg-black/[0.025] dark:bg-white/[0.03] text-xs space-y-1`}>
                        <div className={`font-bold ${currentTheme.textHeading}`}>{feedbackMsg}</div>
                        <div className={currentTheme.textBody}>{resolved.clueSummary}</div>
                        <div className={currentTheme.textMuted}>迁移：{resolved.transferRule}</div>
                      </div>
                    )}
                  </>
                );
              })()}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
