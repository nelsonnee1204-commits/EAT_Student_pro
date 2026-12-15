/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { VocabExpansionData, VocabItem, ThemeStyle } from '../../../types/article';
import { themeMap } from '../../../utils/themeConfig';
import { fetchVocabExpansion, speechEngine } from '../../../services/vocabService';
import {
  GitFork,
  Layers,
  Sparkles,
  Link2,
  Volume2,
  Search,
  BookOpen,
  ArrowRight,
  Compass,
  Loader2,
  Lock,
} from 'lucide-react';

interface VocabExpansionTabProps {
  vocabList: VocabItem[];
  theme: ThemeStyle;
  reducedMotion?: boolean;
}

export const VocabExpansionTab: React.FC<VocabExpansionTabProps> = ({
  vocabList,
  theme,
  reducedMotion = false,
}) => {
  const currentTheme = themeMap[theme];
  const [selectedWordId, setSelectedWordId] = useState<string>(vocabList[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<
    'all' | 'similar' | 'synonyms' | 'roots' | 'collocations'
  >('all');

  const filteredList = vocabList.filter(
    (item) =>
      item.word.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.chinese.includes(searchQuery)
  );

  const selectedItem =
    vocabList.find((item) => item.id === selectedWordId) || filteredList[0] || vocabList[0];

  const [remoteExpansion, setRemoteExpansion] = useState<VocabExpansionData | undefined>(undefined);
  const [expansionState, setExpansionState] = useState<'idle' | 'loading' | 'ok' | 'locked' | 'not_found' | 'error'>('idle');

  useEffect(() => {
    if (!selectedItem) {
      setRemoteExpansion(undefined);
      setExpansionState('idle');
      return;
    }
    if (selectedItem.expansion) {
      setRemoteExpansion(selectedItem.expansion);
      setExpansionState('ok');
      return;
    }

    let cancelled = false;
    setRemoteExpansion(undefined);
    setExpansionState('loading');
    void fetchVocabExpansion(selectedItem.id).then((res) => {
      if (cancelled) return;
      if (res.status === 'ok') {
        setRemoteExpansion(res.expansion);
        setExpansionState('ok');
      } else {
        setRemoteExpansion(undefined);
        setExpansionState(res.status);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedItem?.id, selectedItem?.expansion]);

  const expansion = selectedItem?.expansion || remoteExpansion;

  useEffect(() => {
    return () => {
      speechEngine.stop();
    };
  }, []);

  return (
    <div className="flex-1 flex flex-col md:flex-row overflow-hidden h-full">
      {/* Left Sidebar: Select Word to View Expansions */}
      <div className="w-full md:w-80 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 flex flex-col bg-slate-50/50 dark:bg-slate-900/40 shrink-0">
        <div className="p-3 border-b border-slate-200/80 dark:border-slate-800">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="选择要扩展的单词..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60 p-1">
          {filteredList.map((item) => {
            const isSelected = selectedItem?.id === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  speechEngine.stop();
                  setSelectedWordId(item.id);
                }}
                className={`w-full text-left p-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  isSelected
                    ? `${currentTheme.accentBtn} shadow-sm font-semibold`
                    : 'hover:bg-black/5 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-sm tracking-tight truncate">{item.word}</div>
                  <div className={`text-xs truncate ${isSelected ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'}`}>
                    {item.chinese}
                  </div>
                </div>
                <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-white' : 'text-slate-400'}`} />
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Column: 4-Way Expansion Deck */}
      {selectedItem ? (
        <div className="flex-1 overflow-y-auto p-4 md:p-8 flex flex-col gap-6">
          {/* Top Banner: Target Word Header */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white font-display">
                  {selectedItem.word}
                </h1>
                <span className="text-xs px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-bold">
                  {selectedItem.pos}
                </span>
                <span className="text-xs text-slate-400 font-mono">{selectedItem.phonetic}</span>
              </div>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mt-1">
                {selectedItem.chinese}
              </p>
            </div>

            <button
              onClick={() => speechEngine.speak(selectedItem.word)}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>朗读发音</span>
            </button>
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none text-xs font-semibold">
            {[
              { id: 'all', label: '全部多维拓展' },
              { id: 'similar', label: '1. 词形相似 (易混辨析)' },
              { id: 'synonyms', label: '2. 近义词族 (微差辨析)' },
              { id: 'roots', label: '3. 词族词根 (语素衍生)' },
              { id: 'collocations', label: '4. 组词记忆 (常用搭配)' },
            ].map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id as any)}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  activeCategory === cat.id
                    ? 'bg-indigo-600 text-white font-bold shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {expansionState === 'loading' && !expansion && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              <span>正在从云词典加载「{selectedItem.word}」的深度拓展卡片...</span>
            </div>
          )}

          {expansionState === 'locked' && !expansion && (
            <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-3xl p-6 flex items-center gap-3 text-xs text-amber-800 dark:text-amber-300">
              <Lock className="w-4 h-4 shrink-0" />
              <span>词条深度拓展当前受后端会员权限限制（HTTP 403）。如需在当前环境全员开放，可在 ECS 的 backend.env 中设置 LEXICON_EXPANSION_MEMBERS_ONLY=false 或配置 LEXICON_VIP_UIDS。</span>
            </div>
          )}

          {/* Section 1: 词形相似 (Similar Forms & Confusable Words) */}
          {(activeCategory === 'all' || activeCategory === 'similar') && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider mb-4">
                <Compass className="w-4 h-4" />
                <span>① 词形相似辨析（预防拼写与词义混淆）</span>
              </div>

              {expansion?.similarWords && expansion.similarWords.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {expansion.similarWords.map((sim, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-2xl bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 flex flex-col justify-between"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-bold text-slate-900 dark:text-white font-mono">
                            {sim.word}
                          </span>
                          <button
                            onClick={() => speechEngine.speak(sim.word)}
                            className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-amber-600 transition-colors"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          {sim.meaning}
                        </span>
                      </div>
                      <div className="mt-3 text-xs text-amber-900 dark:text-amber-300/80 bg-white/70 dark:bg-black/30 p-2 rounded-xl">
                        💡 <span className="font-semibold">辨析要点：</span> {sim.difference}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">该词暂无高频形近干扰词</p>
              )}
            </div>
          )}

          {/* Section 2: 近义词 (Synonyms & Nuances) */}
          {(activeCategory === 'all' || activeCategory === 'synonyms') && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-4">
                <Layers className="w-4 h-4" />
                <span>② 近义词族对比（语义轻重与语境微差）</span>
              </div>

              {expansion?.synonyms && expansion.synonyms.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {expansion.synonyms.map((syn, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-2xl bg-blue-50/40 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-900/40 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-base font-bold text-slate-900 dark:text-white">
                            {syn.word}
                          </span>
                          <button
                            onClick={() => speechEngine.speak(syn.word)}
                            className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-blue-600 transition-colors"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-1">
                          {syn.meaning}
                        </p>
                      </div>
                      <div className="mt-3 text-[11px] text-blue-900 dark:text-blue-200 bg-white/70 dark:bg-black/30 p-2 rounded-xl">
                        <span className="font-bold">语用微差：</span> {syn.nuance}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">该词暂无同义词拓展</p>
              )}
            </div>
          )}

          {/* Section 3: 词族与词根 (Roots & Word Families) */}
          {(activeCategory === 'all' || activeCategory === 'roots') && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-4">
                <GitFork className="w-4 h-4" />
                <span>③ 词族与词根网络（记一词通十词）</span>
              </div>

              {expansion?.wordFamily ? (
                <div className="flex flex-col gap-4">
                  {/* Root Info Banner */}
                  <div className="p-3.5 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 flex items-baseline gap-2">
                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 shrink-0">
                      核心词根：
                    </span>
                    <span className="font-mono text-sm font-black text-emerald-900 dark:text-emerald-200">
                      {expansion.wordFamily.root}
                    </span>
                    <span className="text-xs text-emerald-700 dark:text-emerald-400 italic">
                      — {expansion.wordFamily.rootMeaning}
                    </span>
                  </div>

                  {/* Derivatives Grid */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {expansion.wordFamily.derivatives.map((der, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex flex-col justify-between"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-slate-900 dark:text-white">
                            {der.word}
                          </span>
                          <span className="text-[10px] font-mono px-1 rounded bg-black/5 dark:bg-white/10 text-slate-500">
                            {der.pos}
                          </span>
                        </div>
                        <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 dark:border-slate-700 text-xs text-slate-500">
                          <span>{der.meaning}</span>
                          <button
                            onClick={() => speechEngine.speak(der.word)}
                            className="p-0.5 hover:text-emerald-600 transition-colors"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">该词暂无词根衍生数据</p>
              )}
            </div>
          )}

          {/* Section 4: 组词与搭配记忆 (Collocations & Idioms) */}
          {(activeCategory === 'all' || activeCategory === 'collocations') && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider mb-4">
                <Link2 className="w-4 h-4" />
                <span>④ 组词搭配记忆（句群活用与地道表达）</span>
              </div>

              {expansion?.collocationsList && expansion.collocationsList.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {expansion.collocationsList.map((col, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-2xl bg-purple-50/40 dark:bg-purple-950/20 border border-purple-200/80 dark:border-purple-900/40 flex flex-col justify-between"
                    >
                      <div className="flex items-start justify-between">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {col.phrase}
                        </span>
                        <button
                          onClick={() => speechEngine.speak(col.phrase)}
                          className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-purple-600 transition-colors"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="mt-2 text-xs text-purple-900 dark:text-purple-300 font-medium">
                        {col.translation}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">该词暂无更多组词搭配</p>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-slate-400">
          请从左侧选择单词查看扩展
        </div>
      )}
    </div>
  );
};
