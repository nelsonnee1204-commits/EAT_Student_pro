/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { ActiveView, ThemeStyle } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import { clozeExerciseList, readingQuizList, patternList, articleASTData } from '../../data/articleData';
import {
  ArrowRight,
  Award,
  BookCheck,
  ClipboardCheck,
  Headphones,
  Info,
  PenTool,
  RotateCcw,
} from 'lucide-react';

interface ComprehensiveTestChannelViewProps {
  theme: ThemeStyle;
  bundleVersion?: number;
  onStartDemoPractice: (view: ActiveView, subView?: string) => void;
}

export const ComprehensiveTestChannelView: React.FC<ComprehensiveTestChannelViewProps> = ({
  theme,
  bundleVersion = 0,
  onStartDemoPractice,
}) => {
  const currentTheme = themeMap[theme];
  const [selectedScope, setSelectedScope] = useState<'all' | 'current_course'>('all');

  const quizCount = useMemo(() => {
    void bundleVersion;
    return readingQuizList.length;
  }, [bundleVersion]);
  const clozeCount = useMemo(() => {
    void bundleVersion;
    return clozeExerciseList.length;
  }, [bundleVersion]);
  const patternCount = useMemo(() => {
    void bundleVersion;
    return patternList.length;
  }, [bundleVersion]);

  // Placeholder preview attempts aligned with V3.3 schema fields (practice_attempts / content_publish_version)
  const previewAttempts = [
    {
      id: 'att-preview-1',
      articleTitle: articleASTData.title || 'Why Method Matters More Than Blind Effort',
      activityType: '阅读理解测验 (reading_quiz)',
      attemptNo: 1,
      publishVersion: 1,
      status: '待接入 /api/me/attempts',
      scoreLabel: `${quizCount} 题待测`,
    },
    {
      id: 'att-preview-2',
      articleTitle: articleASTData.title || 'Why Method Matters More Than Blind Effort',
      activityType: '听力完形与拼写 (listening_cloze)',
      attemptNo: 1,
      publishVersion: 1,
      status: '待接入 /api/me/attempts',
      scoreLabel: `${clozeCount} 空待练`,
    },
  ];

  const suites = [
    {
      id: 'reading-quiz',
      title: '阅读理解综合抽测 & 错题重练',
      badge: `${quizCount} 道真题已就绪`,
      desc: '聚合已学文章阅读选择题（reading_quiz），支持作答后原句高亮溯源与解析回顾。',
      icon: BookCheck,
      targetView: 'reading' as ActiveView,
      targetSub: 'quiz',
    },
    {
      id: 'listening-cloze',
      title: '听力完形填空 + 盲听拼写专练',
      badge: `${clozeCount} 个挖空点`,
      desc: '结合双边界精细切片原声，检验听觉辨词与上下文语义还原能力。',
      icon: Headphones,
      targetView: 'listening' as ActiveView,
      targetSub: 'fill',
    },
    {
      id: 'writing-patterns',
      title: '核心句型仿写 & 四段结构写作',
      badge: `${patternCount} 组句型模板`,
      desc: '针对重点让步、对比与动名词结构进行迁移造句与长篇议论文结构起草。',
      icon: PenTool,
      targetView: 'writing' as ActiveView,
      targetSub: 'patterns',
    },
  ];

  return (
    <div className="max-w-7xl mx-auto w-full p-4 md:p-6 space-y-5">
      <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={`text-base font-bold tracking-tight ${currentTheme.textHeading} flex items-center gap-2`}>
              <ClipboardCheck className="w-5 h-5 text-indigo-500" />
              <span>综合测试 · 跨题型巩固与作答记录追踪</span>
            </h2>
            <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
              汇总所选课程或已学文章的阅读测验、听力填空与句型仿写题库，支持多轮独立作答追溯。
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <select
              value={selectedScope}
              onChange={(e) => setSelectedScope(e.target.value as 'all' | 'current_course')}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
            >
              <option value="all">出题范围：全部已加载教案</option>
              <option value="current_course">出题范围：当前选中课程</option>
            </select>
            <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
              界面已就绪 · 服务端作答落库待接入 (/api/attempts)
            </span>
          </div>
        </div>

        {/* 3 Comprehensive Test Suites */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {suites.map((suite) => {
            const Icon = suite.icon;
            return (
              <div
                key={suite.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-black/[0.015] dark:bg-white/[0.02] flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-[11px] font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                      {suite.badge}
                    </span>
                  </div>
                  <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>{suite.title}</h3>
                  <p className={`text-xs leading-relaxed ${currentTheme.textMuted}`}>{suite.desc}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onStartDemoPractice(suite.targetView, suite.targetSub)}
                  className={`w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${currentTheme.accentBtn}`}
                >
                  <span>进入测试练习</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-2">
          <Info className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
          <span>
            依据 V3.3 规范，综合测试不新建额外试卷表，直接复用 <span className="font-mono">practice_attempts</span> / <span className="font-mono">pattern_submissions</span> / <span className="font-mono">writing_submissions</span> 并记录每次作答对应的 <span className="font-mono">content_publish_version</span>，防止后续教案微调引发旧成绩重算错位。
          </span>
        </div>
      </div>

      {/* Historical Attempts Traceability Table */}
      <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Award className="w-4 h-4 text-emerald-500" />
            <span className={currentTheme.textHeading}>作答历史与版本追溯（V3.3 模型预览）</span>
          </div>
          <span className="text-[11px] font-mono text-slate-500">GET /api/me/attempts</span>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-semibold">关联教案</th>
                <th className="py-2.5 px-3 font-semibold">测评题型</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Attempt / 包版本</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">同步状态</th>
                <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {previewAttempts.map((att) => (
                <tr key={att.id} className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02]">
                  <td className={`py-2.5 px-4 font-semibold ${currentTheme.textHeading}`}>{att.articleTitle}</td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{att.activityType}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] tabular-nums">
                    attempt #{att.attemptNo} · pubVer v{att.publishVersion}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {att.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        onStartDemoPractice(
                          att.id === 'att-preview-1' ? 'reading' : 'listening',
                          att.id === 'att-preview-1' ? 'quiz' : 'fill'
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>立即练习 ({att.scoreLabel})</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
