/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import type {
  DiagnosisBucketItem,
  DiagnosisEvidenceRef,
  TrainingDiagnosisResponse,
} from '../../contracts/backend/trainingApiSchema';
import { trainingService } from '../../services/trainingService';
import type { ThemeStyle } from '../../types/article';
import type { TrainingGradeFilter } from '../../types/console';
import { themeMap } from '../../utils/themeConfig';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  RefreshCw,
} from 'lucide-react';

interface TrainingDiagnosisViewProps {
  theme: ThemeStyle;
  authUid?: string;
  gradeFilter: TrainingGradeFilter;
  refreshKey: number;
  onJumpToClozeBlank: (passageId: string, blankNo: number) => void;
  onJumpToSingleChoice: (itemId: string) => void;
}

const DIMENSION_TITLES: Record<DiagnosisBucketItem['dimension'], string> = {
  knowledge: '考点维度 K（知识分类）',
  clue: '线索维度 C（看哪里推理）',
  distractor: '干扰维度 D（常见失误套路）',
};

function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export const TrainingDiagnosisView: React.FC<TrainingDiagnosisViewProps> = ({
  theme,
  authUid = 'student.local',
  gradeFilter,
  refreshKey,
  onJumpToClozeBlank,
  onJumpToSingleChoice,
}) => {
  const currentTheme = themeMap[theme];
  const [data, setData] = useState<TrainingDiagnosisResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadDiagnosis = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await trainingService.getDiagnosis(
        { grade: gradeFilter === 'all' ? undefined : gradeFilter },
        authUid
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '诊断数据加载失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDiagnosis();
  }, [authUid, gradeFilter, refreshKey]);

  const handleOpenEvidence = (ref: DiagnosisEvidenceRef) => {
    if (ref.itemType === 'cloze_blank' && ref.passageId && ref.blankNo !== null) {
      onJumpToClozeBlank(ref.passageId, ref.blankNo);
      return;
    }
    onJumpToSingleChoice(ref.itemId);
  };

  const renderEvidenceLabel = (ref: DiagnosisEvidenceRef): string => {
    if (ref.itemType === 'cloze_blank' && ref.passageId && ref.blankNo !== null) {
      return `${ref.passageId} #${ref.blankNo}`;
    }
    return ref.itemId;
  };

  if (loading && !data) {
    return (
      <div
        className={`p-8 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} text-center text-xs ${currentTheme.textMuted}`}
      >
        正在汇总作答记录与三维度样本统计...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div
        className={`p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-3`}
      >
        <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadDiagnosis()}
          className={`min-h-[38px] px-4 py-1.5 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1.5 cursor-pointer`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>重新加载</span>
        </button>
      </div>
    );
  }

  const totalAttempts = data?.totalFirstAttempts ?? 0;
  const minSamples = data?.minSampleThreshold ?? 5;
  const weakestTop3 = data?.weakestTop3 ?? [];

  const dimensionList: {
    key: 'knowledge' | 'clue' | 'distractor';
    title: string;
    subtitle: string;
    items: DiagnosisBucketItem[];
  }[] = [
    {
      key: 'knowledge',
      title: '1. 按考点 K',
      subtitle: '哪一类知识（如 K1.5 熟词僻义）错得最多',
      items: data?.dimensions.knowledge ?? [],
    },
    {
      key: 'clue',
      title: '2. 按线索 C',
      subtitle: '哪一类上下文线索（如 C3 反义对比）看不出来',
      items: data?.dimensions.clue ?? [],
    },
    {
      key: 'distractor',
      title: '3. 按干扰 D',
      subtitle: '最常被哪种干扰项套路误导',
      items: data?.dimensions.distractor ?? [],
    },
  ];

  return (
    <div className="space-y-5">
      {/* Top Diagnostic Summary: Strictly Top-3 Weak Points + Evidence (No Score / Grade / Radar) */}
      <section
        className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-5 md:p-6 space-y-4`}
      >
        <div className={`pb-3 border-b ${currentTheme.cardBorder} flex flex-wrap items-start justify-between gap-3`}>
          <div>
            <h3 className={`text-sm md:text-base font-bold ${currentTheme.textHeading}`}>
              薄弱环节诊断 · 你最该补的三件事
            </h3>
            <p className={`text-xs ${currentTheme.textMuted} mt-1`}>
              不打分、不评级、不做虚构雷达图：仅在单维度有效首答样本 ≥ {minSamples} 次且正确率 {'<'} 60% 时定位薄弱项并附原题证据。
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <span className={currentTheme.textMuted}>
              累计首答样本 {totalAttempts} 题/空
            </span>
            <button
              type="button"
              onClick={() => void loadDiagnosis()}
              className={`min-h-[34px] px-3 py-1 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>刷新统计</span>
            </button>
          </div>
        </div>

        {weakestTop3.length === 0 ? (
          <div className="py-5 space-y-2">
            <div className={`text-sm font-semibold ${currentTheme.textHeading} flex items-center gap-2`}>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {totalAttempts === 0
                  ? '暂无作答记录，完成几题单项填空或完形填空后这里将自动生成薄弱证据'
                  : `暂无同时满足「样本 ≥ ${minSamples} 且正确率 < 60%」的薄弱项`}
              </span>
            </div>
            <p className={`text-xs ${currentTheme.textMuted}`}>
              建议：继续按「通读定脉络 → 逐空解题」完成一篇 10 空完形或若干单项填空，系统会记录每个 K / C / D 标签的真实首答表现。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {weakestTop3.map((item, idx) => {
              const wrongCount =
                item.dimension === 'distractor'
                  ? item.hitCount ?? item.sampleCount - item.correctCount
                  : item.sampleCount - item.correctCount;
              return (
                <article
                  key={`${item.dimension}-${item.code}`}
                  className={`p-4 ${currentTheme.roundedSm} border ${currentTheme.cardBorder} bg-black/[0.015] dark:bg-white/[0.02] space-y-3 flex flex-col justify-between`}
                >
                  <div className="space-y-1.5">
                    <div className={`text-[11px] font-mono ${currentTheme.textMuted}`}>
                      0{idx + 1}. {DIMENSION_TITLES[item.dimension]}
                    </div>
                    <h4 className={`text-sm font-bold ${currentTheme.textHeading}`}>
                      {item.code} {item.label}
                    </h4>
                    <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-rose-700 dark:text-rose-300 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {item.dimension === 'distractor'
                          ? `${item.sampleCount} 次出现中误选 ${wrongCount} 次 · 避坑率 ${formatPercent(item.accuracy)}`
                          : `${item.sampleCount} 错 ${wrongCount} · 正确率 ${formatPercent(item.accuracy)}`}
                      </span>
                    </div>
                  </div>

                  {item.evidenceRefs.length > 0 && (
                    <div className={`pt-2.5 border-t ${currentTheme.cardBorder} space-y-1.5`}>
                      <div className={`text-[11px] font-semibold ${currentTheme.textMuted}`}>
                        原题错因证据（点击直达复盘）：
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {item.evidenceRefs.slice(0, 6).map((ref, refIdx) => (
                          <button
                            key={`${ref.itemId}-${refIdx}`}
                            type="button"
                            onClick={() => handleOpenEvidence(ref)}
                            className={`px-2 py-1 rounded text-[11px] font-mono font-semibold border ${currentTheme.cardBorder} hover:border-indigo-500 text-indigo-700 dark:text-indigo-300 flex items-center gap-1 cursor-pointer transition-colors`}
                          >
                            <span>{renderEvidenceLabel(ref)}</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Three Dimension Detail Columns: K / C / D */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {dimensionList.map((dim) => (
          <section
            key={dim.key}
            className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} p-4 md:p-5 space-y-3`}
          >
            <div className={`pb-2.5 border-b ${currentTheme.cardBorder}`}>
              <h4 className={`text-sm font-bold ${currentTheme.textHeading}`}>{dim.title}</h4>
              <p className={`text-[11px] ${currentTheme.textMuted} mt-0.5`}>{dim.subtitle}</p>
            </div>

            {dim.items.length === 0 ? (
              <div className={`py-6 text-center text-xs ${currentTheme.textMuted}`}>
                暂无该维度作答样本
              </div>
            ) : (
              <div className="divide-y divide-slate-200/75 dark:divide-slate-800">
                {dim.items.map((bucket) => {
                  const isWeak = bucket.status === 'weak';
                  const isInsufficient = bucket.status === 'insufficient_data';
                  return (
                    <div key={bucket.code} className="py-2.5 space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={`text-xs font-semibold ${currentTheme.textHeading}`}>
                          {bucket.code} {bucket.label}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 flex items-center gap-1">
                          {isInsufficient ? (
                            <span className={`flex items-center gap-1 ${currentTheme.textMuted}`}>
                              <Clock className="w-3 h-3" />
                              <span>数据不足 ({bucket.sampleCount}/{minSamples})</span>
                            </span>
                          ) : isWeak ? (
                            <span className="text-rose-700 dark:text-rose-300 font-bold flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              <span>需补强 {formatPercent(bucket.accuracy)}</span>
                            </span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>稳健 {formatPercent(bucket.accuracy)}</span>
                            </span>
                          )}
                        </span>
                      </div>

                      <div className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
                        样本 {bucket.sampleCount} ·{' '}
                        {dim.key === 'distractor'
                          ? `误入套路 ${bucket.hitCount ?? 0} 次`
                          : `首答对 ${bucket.correctCount} / ${bucket.sampleCount}`}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
};
