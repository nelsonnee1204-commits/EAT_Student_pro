/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ThemeStyle, DeviceType } from '../../types/article';
import { structureData, articleASTData } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { audioEngine } from '../../services/audioEngine';
import { Network, ListTree, ArrowRight, BookOpen, Volume2, Sparkles, Compass, CheckCircle2, Layers } from 'lucide-react';

interface StructureMindmapViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  onSentenceClick: (sentenceId: string) => void;
  onNavigateView: (view: 'reading' | 'listening' | 'structure' | 'patterns' | 'writing') => void;
}

export const StructureMindmapView: React.FC<StructureMindmapViewProps> = ({
  theme,
  device,
  onSentenceClick,
  onNavigateView,
}) => {
  const currentTheme = themeMap[theme];
  const [activeNodeId, setActiveNodeId] = useState<string>('struct_p1');
  const [viewMode, setViewMode] = useState<'mindmap' | 'outline'>('mindmap');

  // Find node details and paragraph text
  const getSelectedNodeInfo = () => {
    // Search in structureData
    if (structureData.root.id === activeNodeId) {
      return { node: structureData.root, pRefs: ['p001', 'p007'] };
    }
    for (const child of structureData.root.children || []) {
      if (child.id === activeNodeId) return { node: child, pRefs: child.paragraphRefs || [] };
      if (child.children) {
        for (const sub of child.children) {
          if (sub.id === activeNodeId) return { node: sub, pRefs: sub.paragraphRefs || [] };
        }
      }
    }
    return { node: structureData.root.children?.[0] || structureData.root, pRefs: ['p001'] };
  };

  const selectedInfo = getSelectedNodeInfo();
  const selectedParagraphs = articleASTData.content.filter(p =>
    selectedInfo.pRefs.includes(p.id)
  );

  return (
    <div className={`w-full flex-1 flex flex-col ${device === 'pad' ? 'lg:flex-row' : ''} overflow-hidden`}>
      {/* Left/Main Column: Visual Mind Map Canvas or Hierarchical Outline */}
      <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-6">
        {/* Header Kicker */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200/60 dark:border-slate-800/80">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${currentTheme.accentBadge} flex items-center gap-1`}>
                <Network className="w-3.5 h-3.5" />
                <span>结构剖析 · 思维导图速记</span>
              </span>
              <span className="text-xs text-slate-400">论证范式：“总—分—深—总”</span>
            </div>
            <h2 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading}`}>
              《Methods over Effort》议论文论证结构图
            </h2>
          </div>

          {/* Toggle between Graphic Tree and Text Outline */}
          <div className="flex items-center bg-black/5 dark:bg-white/10 p-1 rounded-xl text-xs font-medium">
            <button
              onClick={() => setViewMode('mindmap')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors ${
                viewMode === 'mindmap'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-bold'
                  : 'opacity-60 hover:opacity-100'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>导图拓扑</span>
            </button>
            <button
              onClick={() => setViewMode('outline')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors ${
                viewMode === 'outline'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-bold'
                  : 'opacity-60 hover:opacity-100'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              <span>层级纲要</span>
            </button>
          </div>
        </div>

        {/* Mind Map Interactive Graphic Mode */}
        {viewMode === 'mindmap' ? (
          <div className={`p-4 md:p-8 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} flex flex-col items-center min-h-[460px] justify-center relative overflow-hidden`}>
            {/* Background Aesthetic Glow depending on theme */}
            {theme === 'adventure' && (
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(6,182,212,0.08),transparent_70%)] pointer-events-none" />
            )}
            {theme === 'modern' && (
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(139,92,246,0.1),transparent_70%)] pointer-events-none" />
            )}

            {/* Central Root Node: Thesis */}
            <div
              onClick={() => setActiveNodeId(structureData.root.id)}
              className={`max-w-md w-full p-4 text-center border cursor-pointer transition-all ${currentTheme.rounded} mb-8 z-10 ${
                activeNodeId === structureData.root.id
                  ? 'bg-indigo-600 text-white border-indigo-400 shadow-xl ring-4 ring-indigo-400/30 scale-105'
                  : 'bg-indigo-50/80 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-200 hover:scale-102'
              }`}
            >
              <div className="text-[11px] uppercase tracking-wider font-bold opacity-80 mb-0.5">
                Central Claim · 核心论点
              </div>
              <div className="text-base md:text-lg font-bold">
                {structureData.root.label}
              </div>
            </div>

            {/* Downward Connector Lines */}
            <div className="w-full max-w-2xl flex justify-around relative mb-4">
              <div className="absolute -top-8 left-1/2 -translate-x-1/2 w-0.5 h-8 bg-slate-300 dark:bg-slate-700" />
            </div>

            {/* Main Branches: 4 Stages (总 -> 分 -> 深 -> 总) */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 w-full max-w-4xl z-10">
              {/* Branch 1: Thesis Stage */}
              <div
                onClick={() => setActiveNodeId('struct_p1')}
                className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between ${
                  activeNodeId === 'struct_p1'
                    ? 'bg-indigo-500/10 border-indigo-500 ring-2 ring-indigo-500/40 shadow-md'
                    : 'bg-black/5 dark:bg-white/5 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                }`}
              >
                <div>
                  <div className="text-[10px] font-bold text-indigo-500 font-mono">01. 提出论点 (P1)</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white mt-1">
                    努力关键，策略更关键
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                    双向让步转折立论，开启议论文论战靶心。
                  </p>
                </div>
                <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold mt-2 flex items-center">
                  查看段落解析 &rarr;
                </div>
              </div>

              {/* Branch 2: Four Domain Evidence Group */}
              <div
                onClick={() => setActiveNodeId('struct_examples')}
                className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between ${
                  activeNodeId === 'struct_examples' || activeNodeId.startsWith('struct_p2') || activeNodeId.startsWith('struct_p3') || activeNodeId.startsWith('struct_p4') || activeNodeId.startsWith('struct_p5')
                    ? 'bg-amber-500/10 border-amber-500 ring-2 ring-amber-500/40 shadow-md'
                    : 'bg-black/5 dark:bg-white/5 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                }`}
              >
                <div>
                  <div className="text-[10px] font-bold text-amber-500 font-mono">02. 四大例证 (P2-P5)</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white mt-1">
                    学习 · 商业 · 体育 · 创意
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                    跨越四个典型领域排比递进，论据无可辩驳。
                  </p>
                </div>
                <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-2 flex items-center">
                  展开4例证 &rarr;
                </div>
              </div>

              {/* Branch 3: Deepening / Extension */}
              <div
                onClick={() => setActiveNodeId('struct_p6')}
                className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between ${
                  activeNodeId === 'struct_p6'
                    ? 'bg-emerald-500/10 border-emerald-500 ring-2 ring-emerald-500/40 shadow-md'
                    : 'bg-black/5 dark:bg-white/5 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                }`}
              >
                <div>
                  <div className="text-[10px] font-bold text-emerald-500 font-mono">03. 深入一层 (P6)</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white mt-1">
                    可持续性与防倦怠
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                    从产出效率上升至心理动能与正向激励机制。
                  </p>
                </div>
                <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold mt-2 flex items-center">
                  查看升华论证 &rarr;
                </div>
              </div>

              {/* Branch 4: Conclusion */}
              <div
                onClick={() => setActiveNodeId('struct_p7')}
                className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between ${
                  activeNodeId === 'struct_p7'
                    ? 'bg-purple-500/10 border-purple-500 ring-2 ring-purple-500/40 shadow-md'
                    : 'bg-black/5 dark:bg-white/5 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                }`}
              >
                <div>
                  <div className="text-[10px] font-bold text-purple-500 font-mono">04. 总结升华 (P7)</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white mt-1">
                    效率、动力与幸福感
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                    双要素归纳总结，首尾呼应收束全文。
                  </p>
                </div>
                <div className="text-[10px] text-purple-600 dark:text-purple-400 font-semibold mt-2 flex items-center">
                  查看总结收束 &rarr;
                </div>
              </div>
            </div>

            {/* Sub-branch pills for the 4 examples when selected */}
            {(activeNodeId === 'struct_examples' || ['struct_p2', 'struct_p3', 'struct_p4', 'struct_p5'].includes(activeNodeId)) && (
              <div className="mt-6 p-4 rounded-2xl bg-amber-500/10 border border-amber-300 dark:border-amber-700/60 w-full max-w-2xl animate-in fade-in duration-200">
                <div className="text-xs font-bold text-amber-900 dark:text-amber-200 mb-2 flex items-center gap-1.5">
                  <span>🎯</span>
                  <span>四大领域例证展开节点（点击定位对应段落）：</span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {[
                    { id: 'struct_p2', p: 'P2', title: '学生备考', desc: '记忆留存' },
                    { id: 'struct_p3', p: 'P3', title: '企业管理', desc: '精益敏捷' },
                    { id: 'struct_p4', p: 'P4', title: '运动训练', desc: '科学规程' },
                    { id: 'struct_p5', p: 'P5', title: '创意领域', desc: '迭代反馈' },
                  ].map(item => (
                    <button
                      key={item.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveNodeId(item.id);
                      }}
                      className={`p-2 rounded-xl text-xs text-left transition-all ${
                        activeNodeId === item.id
                          ? 'bg-amber-500 text-white font-bold shadow-md'
                          : 'bg-white/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-amber-100'
                      }`}
                    >
                      <div className="text-[10px] opacity-75 font-mono">{item.p}</div>
                      <div className="font-semibold">{item.title}</div>
                      <div className="text-[10px] opacity-80">{item.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Hierarchical Outline Note View */
          <div className="space-y-4">
            {structureData.root.children?.map((section, idx) => (
              <div
                key={section.id}
                onClick={() => setActiveNodeId(section.id)}
                className={`p-4 md:p-5 rounded-2xl border transition-all cursor-pointer ${
                  activeNodeId === section.id
                    ? `${currentTheme.cardBg} border-indigo-500 ring-2 ring-indigo-500/30 shadow-md`
                    : `${currentTheme.cardBg} ${currentTheme.cardBorder}`
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-mono font-bold text-indigo-500">
                    STAGE 0{idx + 1}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded bg-black/5 dark:bg-white/5 text-slate-500">
                    {section.role.toUpperCase()}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {section.label}
                </h3>
                {section.children && (
                  <div className="mt-3 pl-4 border-l-2 border-slate-200 dark:border-slate-700 space-y-2">
                    {section.children.map(child => (
                      <div
                        key={child.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveNodeId(child.id);
                        }}
                        className={`p-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                          activeNodeId === child.id
                            ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-bold'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                      >
                        <span>• {child.label}</span>
                        <span className="font-mono text-[11px] opacity-60">{child.paragraphRefs?.join(', ')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Column: Node Paragraph Link & Deep-dive Inspector */}
      <div className={`w-full ${device === 'pad' ? 'lg:w-[380px] xl:w-[420px]' : ''} p-4 md:p-6 overflow-y-auto space-y-4 bg-slate-100/60 dark:bg-slate-950/60 shrink-0 border-l border-slate-200/60 dark:border-slate-800/80`}>
        <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-800/80">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-indigo-500" />
            <span>结构节点对应原文</span>
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            {selectedInfo.pRefs.join(', ').toUpperCase()}
          </span>
        </div>

        {/* Selected Node Card */}
        <div className={`p-4 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} shadow-sm space-y-2`}>
          <div className="text-xs font-mono font-bold text-indigo-500">
            {selectedInfo.node.role.toUpperCase()}
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {selectedInfo.node.label}
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            该节点在整篇议论文中承担逻辑支柱作用，为文章推进提供严密的因果支撑。
          </p>
        </div>

        {/* Paragraphs Connected to this Node */}
        <div className="space-y-3">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>对应原文正文段落（点击播放）：</span>
          </div>

          {selectedParagraphs.map(para => (
            <div
              key={para.id}
              className={`p-3.5 rounded-xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} space-y-2.5`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  {para.id.toUpperCase()} · {para.structureRole}
                </span>
                <button
                  onClick={() => {
                    const firstSentence = para.content[0];
                    if (firstSentence) {
                      audioEngine.playSentence(firstSentence.id);
                      onSentenceClick(firstSentence.id);
                    }
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${currentTheme.accentBtn} flex items-center gap-1`}
                >
                  <Volume2 className="w-3 h-3" />
                  <span>播放本段</span>
                </button>
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed space-y-1">
                {para.content.map(sentence => (
                  <p
                    key={sentence.id}
                    onClick={() => {
                      audioEngine.playSentence(sentence.id);
                      onSentenceClick(sentence.id);
                    }}
                    className="hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer transition-colors"
                  >
                    <span className="text-[10px] font-mono text-slate-400 mr-1.5 font-bold">
                      {sentence.id}
                    </span>
                    {sentence.content.map(c => c.text).join('')}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Action to Jump to Writing or Reading */}
        <div className="pt-2 flex flex-col gap-2">
          <button
            onClick={() => onNavigateView('writing')}
            className={`w-full py-2.5 text-xs font-bold rounded-xl ${currentTheme.accentBtn} transition-all text-center flex items-center justify-center gap-2`}
          >
            <span>按照本结构进入写作仿练</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onNavigateView('reading')}
            className="w-full py-2 text-xs font-semibold rounded-xl bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-300 transition-colors text-center"
          >
            返回全文精读
          </button>
        </div>
      </div>
    </div>
  );
};
