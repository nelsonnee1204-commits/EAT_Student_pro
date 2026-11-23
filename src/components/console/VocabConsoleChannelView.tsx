/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { LearningSyncStatus, useLearningRecords } from '../LearningRecordsContext';
import { ThemeStyle, VocabItem, VocabSubView } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import {
  getAllVocabItems,
  getStoredReviewProgress,
  speechEngine,
} from '../../services/vocabService';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  Clock,
  Info,
  Search,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';

interface VocabConsoleChannelViewProps {
  theme: ThemeStyle;
  bundleVersion?: number;
  onStartArticleVocabMode?: (subView: VocabSubView) => void;
}

export const VocabConsoleChannelView: React.FC<VocabConsoleChannelViewProps> = ({
  theme,
  bundleVersion = 0,
  onStartArticleVocabMode,
}) => {
  const currentTheme = themeMap[theme];
  const [search, setSearch] = useState('');
  const [boxFilter, setBoxFilter] = useState<'all' | '1' | '2' | '3' | '4' | 'unlearned'>('all');
  const [speakingWordId, setSpeakingWordId] = useState<string | null>(null);

  const vocabItems: VocabItem[] = useMemo(() => {
    void bundleVersion;
    return getAllVocabItems();
  }, [bundleVersion]);
  const { records, progress } = useLearningRecords();
  const progressMap = records ? progress : getStoredReviewProgress();

  const stats = useMemo(() => {
    let box1 = 0;
    let box2 = 0;
    let box3 = 0;
    let box4 = 0;
    let unlearned = 0;

    vocabItems.forEach((v) => {
      const prog = progressMap[v.id];
      if (!prog || prog.recognitionStatus === 'unlearned') {
        unlearned += 1;
      } else if (prog.box === 1) {
        box1 += 1;
      } else if (prog.box === 2) {
        box2 += 1;
      } else if (prog.box === 3) {
        box3 += 1;
      } else {
        box4 += 1;
      }
    });
    return { box1, box2, box3, box4, unlearned, total: vocabItems.length };
  }, [vocabItems, progressMap]);

  const filteredWords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vocabItems.filter((item) => {
      const prog = progressMap[item.id];
      if (boxFilter === 'unlearned' && prog && prog.recognitionStatus !== 'unlearned') return false;
      if (boxFilter !== 'all' && boxFilter !== 'unlearned') {
        if (!prog || String(prog.box) !== boxFilter) return false;
      }
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.chinese.toLowerCase().includes(q) ||
        (item.collocation || '').toLowerCase().includes(q)
      );
    });
  }, [vocabItems, progressMap, search, boxFilter]);

  const handlePronounce = (item: VocabItem) => {
    speechEngine.stop();
    setSpeakingWordId(item.id);
    speechEngine.speak(item.word, 1.0);
    window.setTimeout(() => setSpeakingWordId(null), 900);
  };

  const quickModes: {
    id: VocabSubView;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'learn', title: '系统学习', desc: '音标、词性、中英释义与例句精读', icon: BookOpen },
    { id: 'autoFlash', title: '自动快闪', desc: '1 秒延迟出词意，沉浸式记忆', icon: Zap },
    { id: 'spaced', title: 'SRS 复习闪', desc: '按 Box 1~4 忘记/模糊/认识/熟知调度', icon: Brain },
    { id: 'quiz', title: '综合词汇测验', desc: '英选中与听音拼写双模式自测', icon: CheckCircle2 },
  ];

  return (
    <div className="max-w-7xl mx-auto w-full p-4 md:p-6 space-y-5">
      {/* Banner & API boundary notice */}
      <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={`text-base font-bold tracking-tight ${currentTheme.textHeading} flex items-center gap-2`}>
              <Sparkles className="w-5 h-5 text-indigo-500" />
              <span>背单词 · 全局生词本与 SRS 记忆调度</span>
            </h2>
            <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
              基于 4-Box Leitner 间隔重复模型，汇总已学习课程中的核心词汇与短语搭配。
            </p>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
            {records ? '已登录 · 云端 SRS' : '离线示例'}
          </span>
        </div>

        {/* 4-Box Leitner Overview */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[
            { key: '1' as const, label: 'Box 1 · 忘记 / 急需复习', count: stats.box1, tone: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300' },
            { key: '2' as const, label: 'Box 2 · 模糊印象', count: stats.box2, tone: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300' },
            { key: '3' as const, label: 'Box 3 · 基本认识', count: stats.box3, tone: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300' },
            { key: '4' as const, label: 'Box 4 · 熟知掌握', count: stats.box4, tone: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300' },
            { key: 'unlearned' as const, label: '未评级 / 新词', count: stats.unlearned, tone: 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300' },
          ].map((box) => {
            const active = boxFilter === box.key;
            return (
              <button
                key={box.key}
                type="button"
                onClick={() => setBoxFilter(active ? 'all' : box.key)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${box.tone} ${
                  active ? 'ring-2 ring-indigo-500' : ''
                }`}
              >
                <div className="text-xl font-bold font-mono tabular-nums">{box.count}</div>
                <div className="text-[11px] font-semibold mt-0.5">{box.label}</div>
              </button>
            );
          })}
        </div>

        <LearningSyncStatus />

        {/* 4 Training Modes Launch Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
          {quickModes.map((mode) => {
            const Icon = mode.icon;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onStartArticleVocabMode?.(mode.id)}
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-600 bg-black/[0.015] dark:bg-white/[0.02] text-left transition-all cursor-pointer flex items-start gap-2.5"
              >
                <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <div className={`text-xs font-bold ${currentTheme.textHeading}`}>{mode.title}</div>
                  <div className={`text-[11px] mt-0.5 ${currentTheme.textMuted}`}>{mode.desc}</div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-2">
          <Info className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
          <span>
            {records ? '复习进度来自当前账号。词表显示当前打开的教案。打开真实教案后可同步评分。' : '离线示例的复习进度保存在本机。'}
          </span>
        </div>
      </div>

      {/* Vocabulary Queue Table */}
      <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Clock className="w-4 h-4 text-indigo-500" />
            <span className={currentTheme.textHeading}>待背诵词汇队列 ({filteredWords.length})</span>
          </div>

          <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="检索英文单词或中文释义..."
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl max-h-[380px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 px-4 font-semibold">单词 / 音标</th>
                <th className="py-2.5 px-3 font-semibold">词性与中文释义</th>
                <th className="py-2.5 px-3 font-semibold">高频搭配</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">SRS 状态</th>
                <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">发音</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredWords.slice(0, 50).map((item) => {
                const prog = progressMap[item.id];
                const isSpeaking = speakingWordId === item.id;
                return (
                  <tr key={item.id} className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4">
                      <div className={`font-bold ${currentTheme.textHeading}`}>{item.word}</div>
                      <div className="font-mono text-[11px] text-slate-500">{item.phonetic}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 mr-1.5">
                        {item.pos}
                      </span>
                      <span>{item.chinese}</span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{item.collocation}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {prog?.recognitionLabel || '尚未评级'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handlePronounce(item)}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          isSpeaking
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                        title="朗读单词"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
