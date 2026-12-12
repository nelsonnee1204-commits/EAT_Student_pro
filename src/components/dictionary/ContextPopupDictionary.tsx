/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { DictionaryResult, PopupPosition } from '../../types/dictionary';
import { dictionaryService } from '../../services/dictionaryService';
import { ThemeStyle } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import {
  Volume2,
  X,
  Bookmark,
  Check,
  BookOpen,
  Sparkles,
  ExternalLink,
  Layers,
  Quote,
  Languages,
} from 'lucide-react';

interface ContextPopupDictionaryProps {
  word: string;
  contextSentence?: string;
  position: PopupPosition;
  theme: ThemeStyle;
  reducedMotion?: boolean;
  onClose: () => void;
  onSelectInDeck?: (word: string) => void;
}

export const ContextPopupDictionary: React.FC<ContextPopupDictionaryProps> = ({
  word,
  contextSentence,
  position,
  theme,
  reducedMotion = false,
  onClose,
  onSelectInDeck,
}) => {
  const currentTheme = themeMap[theme];
  const popupRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<DictionaryResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'def' | 'context'>('def');

  // Fetch dictionary data when word changes
  useEffect(() => {
    let isCancelled = false;
    setLoading(true);

    dictionaryService
      .lookupWord(word, contextSentence, (updated) => {
        if (!isCancelled) {
          setData(updated);
        }
      })
      .then((res) => {
        if (!isCancelled) {
          setData(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!isCancelled) {
          setLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [word, contextSentence]);

  // Handle outside click & escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [onClose]);

  // Pronounce audio (supports polyphone pronIndex 0 | 1)
  const handlePronounce = async (pronIndex?: 0 | 1, overrideUrl?: string) => {
    if (!data) return;
    setIsPlayingAudio(true);
    await dictionaryService.pronounceWord(
      data.word,
      overrideUrl || data.audioUrl,
      data.vocabId,
      pronIndex
    );
    setTimeout(() => setIsPlayingAudio(false), 800);
  };

  // Helper to highlight a word inside text
  const highlightWordInText = (text: string, targetWord: string) => {
    if (!text || !targetWord) return text;
    try {
      const parts = text.split(new RegExp(`(${targetWord})`, 'gi'));
      return parts.map((part, i) =>
        part.toLowerCase() === targetWord.toLowerCase() ? (
          <mark
            key={i}
            className="bg-amber-200/90 dark:bg-amber-500/40 text-amber-950 dark:text-amber-100 rounded px-1 py-0.2 font-semibold not-italic"
          >
            {part}
          </mark>
        ) : (
          part
        )
      );
    } catch {
      return text;
    }
  };

  const primaryMeaning = data?.meanings?.[0];
  const primaryPos = primaryMeaning?.partOfSpeech || (data?.chinese ? '重点词' : 'word');

  return (
    <div
      ref={popupRef}
      style={{
        top: `${position.top}px`,
        left: `${position.left}px`,
      }}
      className={`fixed z-50 w-[330px] sm:w-[370px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-800 shadow-2xl shadow-indigo-950/25 dark:shadow-black/70 text-slate-800 dark:text-slate-100 transition-all ${
        !reducedMotion ? 'animate-fade-in-slide-up' : ''
      }`}
    >
      {/* Top Banner / Indicator */}
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-800 text-[11px]">
        <div className="flex items-center gap-1.5 font-medium text-indigo-600 dark:text-indigo-400">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="font-semibold tracking-wide">
            {data?.source === 'cloud-l2'
              ? '云字典 · 离线核心库'
              : data?.source === 'cloud-l3'
              ? '云字典 · 在线实时'
              : data?.source === 'local'
              ? '语境释义 · 课文词汇'
              : '语境释义 · Dictionary API'}
          </span>
          {data?.resolvedLemma && (
            <span className="px-1.5 py-0.5 rounded bg-indigo-100/80 dark:bg-indigo-900/50 text-[10px] font-mono">
              原形: {data.resolvedLemma}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setIsSaved(!isSaved)}
            className={`p-1 rounded-md transition-colors cursor-pointer ${
              isSaved
                ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40'
                : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
            }`}
            title={isSaved ? '已加入生词本' : '加入生词本'}
          >
            {isSaved ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
            title="关闭 (Esc)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Content Body */}
      <div className="p-3.5 sm:p-4 space-y-3">
        {loading ? (
          <div className="space-y-2.5 py-2">
            <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded-md w-2/5 animate-pulse" />
            <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded-md w-3/4 animate-pulse" />
            <div className="h-12 bg-slate-100 dark:bg-slate-800/50 rounded-lg w-full animate-pulse" />
          </div>
        ) : data ? (
          <>
            {/* Header: Word + POS + Phonetics + Audio */}
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-baseline gap-2">
                  <h3 className="text-xl font-bold font-display text-slate-900 dark:text-white tracking-tight">
                    {data.word}
                  </h3>
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/50 dark:border-indigo-800/40">
                    {primaryPos}
                  </span>
                  {data.chinese && (
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {data.chinese}
                    </span>
                  )}
                </div>

                {/* Phonetics & Audio Button (Polyphone dual-pronunciation aware) */}
                {data.isPolyphone && data.polyphoneGroups && data.polyphoneGroups.length >= 2 ? (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    {data.polyphoneGroups.map((grp, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => void handlePronounce(idx === 1 ? 1 : 0, grp.audioUrl)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/60 transition-colors cursor-pointer"
                        title={`播放第 ${idx + 1} 音 (${grp.pos})`}
                      >
                        <span className="font-semibold">{grp.pos}</span>
                        <span>{grp.phonetic}</span>
                        <Volume2 className="w-3 h-3 shrink-0" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {data.phonetic}
                    </span>
                    <button
                      onClick={() => void handlePronounce(0)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        isPlayingAudio
                          ? 'bg-indigo-600 text-white ring-2 ring-indigo-400/40'
                          : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200'
                      }`}
                      title="播放真人朗读发音"
                    >
                      <Volume2 className={`w-3 h-3 ${isPlayingAudio ? 'animate-pulse' : ''}`} />
                      <span>发音</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Sub-tabs: 词典释义 (Definition) vs 文章语境 (Context) */}
            <div className="flex border-b border-slate-100 dark:border-slate-800 text-xs">
              <button
                onClick={() => setActiveTab('def')}
                className={`pb-1.5 px-2 font-medium border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'def'
                    ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400 font-bold'
                    : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                权威释义 & 例句
              </button>
              {contextSentence && (
                <button
                  onClick={() => setActiveTab('context')}
                  className={`pb-1.5 px-2 font-medium border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'context'
                      ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400 font-bold'
                      : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                  }`}
                >
                  文章当前语境
                </button>
              )}
            </div>

            {/* Tab 1: Definition & API Example */}
            {activeTab === 'def' && (
              <div className="space-y-2.5 text-xs">
                {/* 汉语翻译 (Above English Definition) */}
                <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-0.5 flex items-center gap-1">
                    <Languages className="w-3 h-3" />
                    <span>汉语翻译</span>
                  </div>
                  {data.chineseDefinition || data.chinese ? (
                    <p className="text-slate-900 dark:text-slate-100 font-medium leading-relaxed">
                      {data.chineseDefinition || data.chinese}
                    </p>
                  ) : data.isTranslating ? (
                    <div className="flex items-center gap-1.5 text-slate-400 dark:text-slate-500 py-0.5">
                      <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                      <span>正在生成汉语翻译…</span>
                    </div>
                  ) : (
                    <p className="text-slate-400 dark:text-slate-500 leading-relaxed">
                      暂无汉语翻译
                    </p>
                  )}
                </div>

                {/* English Definition */}
                <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                    English Definition
                  </div>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed font-sans">
                    {data.primaryDefinition}
                  </p>
                </div>

                {/* Dictionary API Example Sentence */}
                {(data.primaryExample || primaryMeaning?.example) && (
                  <div className="p-2.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40 space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-500 dark:text-indigo-400 flex items-center gap-1">
                      <Quote className="w-3 h-3" />
                      <span>权威词典例句 (Dictionary Example)</span>
                    </div>
                    <blockquote className="text-slate-700 dark:text-slate-300 italic leading-relaxed">
                      "{highlightWordInText(data.primaryExample || primaryMeaning?.example || '', data.word)}"
                    </blockquote>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Article Context Sentence */}
            {activeTab === 'context' && contextSentence && (
              <div className="p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 space-y-1 text-xs">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-amber-500" />
                  <span>课文句子语境 (In this text)</span>
                </div>
                <blockquote className="text-slate-800 dark:text-slate-200 leading-relaxed">
                  "{highlightWordInText(contextSentence, data.word)}"
                </blockquote>
              </div>
            )}

            {/* Bottom Actions Footer */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400">
                长按正文任意词或双击可即时查词
              </span>

              {onSelectInDeck && (
                <button
                  onClick={() => {
                    onSelectInDeck(data.word);
                    onClose();
                  }}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <BookOpen className="w-3 h-3" />
                  <span>右侧深入学习</span>
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="py-4 text-center text-xs text-slate-500">
            暂未获取到该词条释义
          </div>
        )}
      </div>
    </div>
  );
};
