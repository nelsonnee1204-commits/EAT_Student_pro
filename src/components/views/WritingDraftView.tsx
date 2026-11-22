/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ThemeStyle, DeviceType, WritingSubView } from '../../types/article';
import { structureData, articleASTData } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { FileEdit, CheckCircle, Copy, Check, Eye, HelpCircle, Sparkles, BookOpen, PenTool } from 'lucide-react';
import confetti from 'canvas-confetti';

interface WritingDraftViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  onNavigateView: (view: 'reading' | 'listening' | 'structure' | 'patterns' | 'writing') => void;
  onWritingSubViewChange?: (subView: WritingSubView) => void;
}

export const WritingDraftView: React.FC<WritingDraftViewProps> = ({
  theme,
  device,
  onNavigateView,
  onWritingSubViewChange,
}) => {
  const currentTheme = themeMap[theme];
  const [drafts, setDrafts] = useState<Record<string, string>>({
    thesis: "In the journey of academic and personal growth, working hard is undoubtedly vital. However, adopting scientific and structured methods can often yield far superior outcomes.",
    evidence: "",
    deepening: "",
    conclusion: "",
  });
  const [showOriginalRef, setShowOriginalRef] = useState(false);
  const [copied, setCopied] = useState(false);

  const sections = [
    {
      key: 'thesis',
      title: '第 1 段：开篇立论 (Thesis Introduction)',
      role: '提出论点',
      prompt: '从人们对努力的常见看法切入，通过让步转折结构明确提出：方法与策略比起单纯消耗时间更具决定性。',
      scaffold: 'In the pursuit of... While effort is undeniably crucial, the methods employed can be even more significant...',
      targetWords: '30–50 词',
    },
    {
      key: 'evidence',
      title: '第 2 段：领域例证 (Domain Evidences)',
      role: '多领域案例佐证',
      prompt: '选取 2–3 个具体领域（如学生备考、体育训练、创意写作或日常习惯），对比“盲目苦耗”与“科学方法”的实际成效差别。',
      scaffold: 'Consider a student... Studying long hours is one approach, but using the right methods... Similarly, in athletics...',
      targetWords: '80–120 词',
    },
    {
      key: 'deepening',
      title: '第 3 段：深层剖析 (Deeper Mechanism)',
      role: '深入一层：可持续性与防倦怠',
      prompt: '从心理动力和长期可持续性角度阐述：正确方法带来切实的可见成果，提供正向激励；反之盲目蛮干容易导致倦怠和灰心。',
      scaffold: 'Moreover, the right methods foster sustainability and prevent burnout... Conversely, those who rely solely on effort...',
      targetWords: '50–70 词',
    },
    {
      key: 'conclusion',
      title: '第 4 段：总结收官 (Conclusion)',
      role: '总结升华：双要素呼应',
      prompt: '重申努力与方法的互补关系，用递进句式升华：有效策略不仅提升效率与品质，更能守护学习者的长久热情与幸福感。',
      scaffold: 'In conclusion, while effort remains an essential component... Employing effective strategies not only enhances A, but also sustains B...',
      targetWords: '30–50 词',
    },
  ];

  const totalWords = Object.values(drafts)
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  const handleCopyFullEssay = () => {
    const fullText = `Title: Methods over Effort (My Essay Draft)\n\n${drafts.thesis}\n\n${drafts.evidence}\n\n${drafts.deepening}\n\n${drafts.conclusion}`;
    navigator.clipboard?.writeText(fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    try {
      confetti({ particleCount: 30, spread: 60 });
    } catch (_) {}
  };

  return (
    <div className="w-full flex-1 overflow-y-auto p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${currentTheme.accentBadge} flex items-center gap-1`}>
                <FileEdit className="w-3.5 h-3.5" />
                <span>结构仿写 · “总—分—深—总” 框架演练</span>
              </span>
              <span className="text-xs text-slate-400 font-mono">总字数统计: {totalWords} 词</span>
            </div>
            <h2 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading}`}>
              独立构思与段落式写作工坊
            </h2>
            <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
              隐藏原文，仅保留逻辑层级与提示。写作草稿独立保存，绝不回写或破坏权威文章 AST。
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowOriginalRef(!showOriginalRef)}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-300 transition-colors flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{showOriginalRef ? '隐藏原文对照' : '参考原文段落'}</span>
            </button>

            <button
              onClick={handleCopyFullEssay}
              className={`px-4 py-2 rounded-xl text-xs font-bold ${currentTheme.accentBtn} flex items-center gap-1.5 shadow-md`}
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? '已复制全篇' : '导出全篇作文'}</span>
            </button>
          </div>
        </div>

        {/* Original Text Reference Drawer */}
        {showOriginalRef && (
          <div className="mt-4 p-4 rounded-xl bg-slate-900 text-slate-200 text-xs border border-slate-800 space-y-2 animate-in fade-in">
            <div className="font-bold text-amber-300 flex items-center gap-1">
              <BookOpen className="w-3.5 h-3.5" />
              <span>《Methods over Effort》原文对照速览</span>
            </div>
            <div className="max-h-48 overflow-y-auto space-y-2 pr-2 leading-relaxed opacity-90 font-mono">
              {articleASTData.content.map(p => (
                <p key={p.id}>
                  <strong className="text-indigo-400">[{p.structureRole}]</strong>{' '}
                  {p.content.map(s => s.content.map(c => c.text).join('')).join('')}
                </p>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 4 Guided Writing Sections */}
      <div className="space-y-6">
        {sections.map((sec, idx) => {
          const currentText = drafts[sec.key] || '';
          const wordCount = currentText.trim().split(/\s+/).filter(Boolean).length;

          return (
            <div
              key={sec.key}
              className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-3`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-bold text-xs flex items-center justify-center font-mono">
                    {idx + 1}
                  </span>
                  <h3 className={`text-sm md:text-base font-bold ${currentTheme.textHeading}`}>
                    {sec.title}
                  </h3>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-black/5 dark:bg-white/5 text-slate-500">
                    {sec.role}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                  <span>目标: {sec.targetWords}</span>
                  <span>·</span>
                  <span className="font-bold text-indigo-500">已写: {wordCount} 词</span>
                </div>
              </div>

              {/* Mission Prompt */}
              <div className="text-xs text-slate-600 dark:text-slate-300 bg-black/5 dark:bg-white/5 p-3 rounded-xl leading-relaxed">
                <strong className="text-slate-800 dark:text-slate-200">写作要领：</strong>
                {sec.prompt}
              </div>

              {/* Scaffolding Starter Clause */}
              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 font-mono">
                <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
                <span>推荐起笔逻辑词：</span>
                <span className="italic text-indigo-600 dark:text-indigo-400 font-semibold">{sec.scaffold}</span>
              </div>

              {/* Text Input Area */}
              <textarea
                rows={4}
                value={currentText}
                onChange={(e) => setDrafts(prev => ({ ...prev, [sec.key]: e.target.value }))}
                placeholder={`在此处输入本段落的英文草稿...`}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs md:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono transition-all"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};
