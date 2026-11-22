/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { ThemeStyle, DeviceType, PatternItem, WritingSubView } from '../../types/article';
import { patternList, getSentencePlainText } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { audioEngine } from '../../services/audioEngine';
import { speechEngine } from '../../services/vocabService';
import confetti from 'canvas-confetti';
import { PenTool, Volume2, Sparkles, CheckCircle2, BookmarkCheck, Lightbulb, Copy, Check, ArrowRight } from 'lucide-react';

interface PatternWritingViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  onSentenceClick: (sentenceId: string) => void;
  onNavigateView: (view: 'reading' | 'listening' | 'structure' | 'patterns' | 'writing') => void;
  onWritingSubViewChange?: (subView: WritingSubView) => void;
}

export const PatternWritingView: React.FC<PatternWritingViewProps> = ({
  theme,
  device,
  onSentenceClick,
  onNavigateView,
  onWritingSubViewChange,
}) => {
  const currentTheme = themeMap[theme];
  const [activePatternIndex, setActivePatternIndex] = useState(0);
  const [studentDrafts, setStudentDrafts] = useState<Record<string, string>>({
    pattern_01: "While luck is undeniably important, persistent preparation can be even more significant.",
    pattern_02: "",
    pattern_03: "",
  });
  const [savedStatus, setSavedStatus] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isPlayingSource, setIsPlayingSource] = useState(false);

  const activePattern = patternList[activePatternIndex] || patternList[0];

  useEffect(() => {
    if (!activePattern) {
      setIsPlayingSource(false);
      return;
    }
    const unsub = audioEngine.subscribe((state) => {
      setIsPlayingSource(
        state.status === 'playing' && state.activeSentenceId === activePattern.sourceSentenceId,
      );
    });
    return unsub;
  }, [activePattern]);

  useEffect(() => {
    return () => {
      audioEngine.clearPlaybackCache();
    };
  }, []);

  if (!activePattern) {
    return (
      <div className="w-full flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
        当前教案暂未配置句型仿写模板。
      </div>
    );
  }

  const handleDraftChange = (patternId: string, text: string) => {
    setStudentDrafts(prev => ({ ...prev, [patternId]: text }));
    setSavedStatus(prev => ({ ...prev, [patternId]: false }));
  };

  const handleSaveDraft = (patternId: string) => {
    setSavedStatus(prev => ({ ...prev, [patternId]: true }));
    try {
      confetti({
        particleCount: 30,
        spread: 50,
        origin: { y: 0.7 }
      });
    } catch (_) {}
  };

  const handleCopyExample = (exampleText: string, id: string) => {
    navigator.clipboard?.writeText(exampleText);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSelectPatternTab = (idx: number) => {
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    setActivePatternIndex(idx);
  };

  const playSourceAudio = (sentenceId: string) => {
    speechEngine.stop();
    if (isPlayingSource) {
      audioEngine.clearPlaybackCache();
      return;
    }
    audioEngine.clearPlaybackCache();
    audioEngine.playSentenceSlice(sentenceId);
    onSentenceClick(sentenceId);
  };

  return (
    <div className={`w-full flex-1 flex flex-col ${device === 'pad' ? 'lg:flex-row' : ''} overflow-hidden`}>
      {/* Left Column: 3 A-Class Pattern Selector & Learning Cards */}
      <div className={`flex-1 overflow-y-auto p-4 md:p-8 space-y-6 ${device === 'pad' ? 'border-r border-slate-200/60 dark:border-slate-800/80' : ''}`}>
        {/* Header Kicker */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${currentTheme.accentBadge} flex items-center gap-1`}>
              <PenTool className="w-3.5 h-3.5" />
              <span>句型仿写 · A类重点句型 (仅3条)</span>
            </span>
            <span className="text-xs text-slate-400">中高考高分与学术写作核心句式</span>
          </div>
          <h2 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading}`}>
            学术议论文高阶句法骨架与仿写训练
          </h2>
          <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
            由浅入深解析让步转折、动名词递进与分词结果状语；拒绝死记硬背，重在举一反三。
          </p>
        </div>

        {/* 3 Pattern Tabs */}
        <div className="grid grid-cols-3 gap-2 p-1.5 bg-black/5 dark:bg-white/5 rounded-2xl">
          {patternList.map((p, idx) => (
            <button
              key={p.id}
              onClick={() => handleSelectPatternTab(idx)}
              className={`p-2.5 rounded-xl text-left transition-all ${
                activePatternIndex === idx
                  ? 'bg-white dark:bg-slate-800 shadow-sm border border-slate-200/80 dark:border-slate-700'
                  : 'hover:bg-black/5 dark:hover:bg-white/5 opacity-70'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold text-indigo-500">
                  PATTERN 0{idx + 1}
                </span>
                {studentDrafts[p.id]?.trim() && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                )}
              </div>
              <div className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate">
                {idx === 0 && 'While 让步转折'}
                {idx === 1 && 'not only 递进并列'}
                {idx === 2 && '分词结果状语'}
              </div>
            </button>
          ))}
        </div>

        {/* Active Pattern Card Breakdown */}
        <div className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-4`}>
          {/* Top Sentence Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                出处原句 · {activePattern.sourceSentenceId.toUpperCase()}
              </span>
              <p className="text-sm md:text-base font-bold text-slate-900 dark:text-white mt-2 leading-relaxed">
                "{activePattern.sourceText}"
              </p>
            </div>
            <button
              onClick={() => playSourceAudio(activePattern.sourceSentenceId)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                isPlayingSource
                  ? 'bg-emerald-600 text-white ring-2 ring-emerald-400/40'
                  : currentTheme.accentBtn
              }`}
              title="试听课文原声朗读"
            >
              <Volume2 className={`w-3.5 h-3.5 ${isPlayingSource ? 'animate-pulse' : ''}`} />
              <span>{isPlayingSource ? '正在播放...' : '听原声'}</span>
            </button>
          </div>

          {/* Chinese Translation */}
          <div className="text-xs text-slate-600 dark:text-slate-300 bg-black/5 dark:bg-white/5 p-3 rounded-xl border border-black/5 dark:border-white/5">
            <strong>中文释义：</strong> {activePattern.chineseTranslation}
          </div>

          {/* Grammar Highlight */}
          <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/50 text-xs space-y-1">
            <div className="font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
              <Lightbulb className="w-4 h-4 text-amber-500 shrink-0" />
              <span>语法精要剖析</span>
            </div>
            <p className="text-indigo-950 dark:text-indigo-200 leading-relaxed">
              {activePattern.grammarHighlight}
            </p>
          </div>

          {/* Golden Sentence Template Formula */}
          <div className="space-y-1.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              仿写万能公式 (Formula Template)
            </div>
            <div className="p-3 rounded-xl bg-slate-900 text-amber-300 font-mono text-xs md:text-sm font-semibold border border-slate-800 select-all">
              {activePattern.template}
            </div>
          </div>

          {/* Teacher Model Example */}
          <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/50 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                <span>名师范例展示 (Teacher Example)</span>
              </span>
              <button
                onClick={() => handleCopyExample(activePattern.example, activePattern.id)}
                className="text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
              >
                {copiedId === activePattern.id ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span>已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>复制范例</span>
                  </>
                )}
              </button>
            </div>
            <p className="italic text-slate-800 dark:text-slate-200">
              "{activePattern.example}"
            </p>
          </div>
        </div>
      </div>

      {/* Right Column: Interactive Student Practice Workbench */}
      <div className={`w-full ${device === 'pad' ? 'lg:w-[380px] xl:w-[420px]' : ''} p-4 md:p-6 overflow-y-auto space-y-4 bg-slate-100/60 dark:bg-slate-950/60 shrink-0`}>
        <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-800/80">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <PenTool className="w-3.5 h-3.5 text-indigo-500" />
            <span>学生仿写工作台</span>
          </div>
          <span className="text-[11px] font-mono text-indigo-500 font-bold">
            0{activePatternIndex + 1} / 03
          </span>
        </div>

        {/* Practice Mission Prompt */}
        <div className={`p-4 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} space-y-2`}>
          <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <span>🎯</span>
            <span>当前仿写任务提示</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
            {activePattern.practicePrompt}
          </p>
          <div className="text-[11px] text-slate-400 font-mono">
            遵循结构：{activePattern.template}
          </div>
        </div>

        {/* Student Text Area Input */}
        <div className={`p-4 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} space-y-3`}>
          <div className="flex items-center justify-between text-xs">
            <label className="font-bold text-slate-800 dark:text-slate-200">
              输入你的仿写英文句子：
            </label>
            <span className="text-[11px] font-mono text-slate-400">
              {(studentDrafts[activePattern.id] || '').trim().split(/\s+/).filter(Boolean).length} 词
            </span>
          </div>

          <textarea
            rows={4}
            value={studentDrafts[activePattern.id] || ''}
            onChange={(e) => handleDraftChange(activePattern.id, e.target.value)}
            placeholder="例如按照模板输入：While X is undeniably important, Y can be even more significant..."
            className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs md:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all font-mono"
          />

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-1">
            <button
              onClick={() => handleSaveDraft(activePattern.id)}
              disabled={!studentDrafts[activePattern.id]?.trim()}
              className={`px-4 py-2 rounded-xl text-xs font-bold ${currentTheme.accentBtn} disabled:opacity-50 transition-all flex items-center gap-1.5`}
            >
              <BookmarkCheck className="w-4 h-4" />
              <span>保存我的仿写</span>
            </button>

            {savedStatus[activePattern.id] && (
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4" />
                已收录练习册
              </span>
            )}
          </div>
        </div>

        {/* Scaffolding Keywords Assistant */}
        <div className={`p-4 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} space-y-2 text-xs`}>
          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <span>✨</span>
            <span>灵感词汇库（点击插入）</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['talent', 'consistent practice', 'daily reading', 'curiosity', 'regular breaks', 'fatigue', 'time management', 'self-discipline'].map(kw => (
              <button
                key={kw}
                onClick={() => {
                  const current = studentDrafts[activePattern.id] || '';
                  handleDraftChange(activePattern.id, current ? `${current} ${kw}` : kw);
                }}
                className="px-2 py-1 rounded-md bg-black/5 dark:bg-white/5 hover:bg-indigo-50 dark:hover:bg-indigo-950 text-slate-700 dark:text-slate-300 text-[11px] transition-colors"
              >
                + {kw}
              </button>
            ))}
          </div>
        </div>

        {/* Next Step Scaffolding */}
        <div className="pt-2">
          <button
            onClick={() => {
              if (onWritingSubViewChange) {
                onWritingSubViewChange('structure');
              } else {
                onNavigateView('writing');
              }
            }}
            className={`w-full py-2.5 text-xs font-bold rounded-xl ${currentTheme.accentBtn} flex items-center justify-center gap-2 cursor-pointer shadow-xs`}
          >
            <span>下一步：进入结构仿写演练</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
