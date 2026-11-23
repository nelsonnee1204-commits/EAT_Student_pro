/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { LearningSyncStatus, useLearningRecords } from '../LearningRecordsContext';
import { ACTIVITY_LABELS } from '../../services/learningRecords';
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
  const [selectedScope, setSelectedScope] = useState<'all' | 'article'>('all');
  const { records, article, history, refresh, synced, error } = useLearningRecords();
  const visibleAttempts = history.filter(row => selectedScope === 'all' || row.contentId === article?.articleId);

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
              从当前教案进入练习，在历史中查看每次作答对应的发布版本。
            </p>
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
            阅读测验、听力填空与拼写支持保存草稿和提交。恢复联网后，待同步记录会自动上传。
          </span>
        </div>
      </div>

      <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={`flex items-center gap-2 text-sm font-bold ${currentTheme.textHeading}`}>
            <Award className="h-4 w-4 text-emerald-500" /> 作答历史
          </h3>
          {records && (
            <div className="flex gap-3 text-xs">
              <select aria-label="作答历史范围" value={selectedScope} onChange={e => setSelectedScope(e.target.value as 'all' | 'article')}>
                <option value="all">全部文章</option>
                <option value="article" disabled={!article}>当前文章</option>
              </select>
              <button type="button" className="text-indigo-600 underline" onClick={refresh}>刷新历史</button>
            </div>
          )}
        </div>
        <LearningSyncStatus />
        {!records ? <p className="text-xs text-slate-500">登录 Backend 后可查看真实作答记录。</p>
          : visibleAttempts.length === 0 ? (
            <p className="text-xs text-slate-500">{synced ? '这个范围内暂无作答记录。' : error ? '暂时无法读取作答历史。' : '正在读取作答历史…'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead><tr className="text-slate-500">
                  <th className="p-2">文章</th><th className="p-2">题型</th><th className="p-2">次数 / 版本</th>
                  <th className="p-2">状态</th><th className="p-2">答案</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {visibleAttempts.map(row => (
                    <tr key={row.submissionId}>
                      <td className="p-2">{row.contentId === article?.articleId ? articleASTData.title : row.contentId}</td>
                      <td className="p-2">{ACTIVITY_LABELS[row.activityType] ?? row.activityType}</td>
                      <td className="p-2 whitespace-nowrap">第 {row.attemptNo} 次 / v{row.publishVersion}</td>
                      <td className="p-2">{row.status === 'submitted' ? '已提交' : '草稿'}
                        {row.submittedAt && <div className="text-slate-500">{new Date(row.submittedAt).toLocaleString()}</div>}
                      </td>
                      <td className="p-2"><details>
                        <summary className="cursor-pointer text-indigo-600">查看答案</summary>
                        <dl>{Object.entries(row.answer ?? {}).filter(([key]) => !key.startsWith('_')).map(([key, answer]) => (
                          <div key={key} className="flex gap-2"><dt>{key}</dt><dd>{String(answer)}</dd></div>
                        ))}</dl>
                      </details></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
    </div>
  );
};
