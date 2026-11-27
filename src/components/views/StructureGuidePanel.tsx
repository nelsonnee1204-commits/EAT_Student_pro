import React, { useState, useEffect } from 'react';
import { ThemeStyle, StructureTreeNode } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import {
  NormalizedStructureIndex,
  StructureRoleColor,
  formatParagraphSpan,
  getRoleVisualMeta,
} from '../../utils/structureTree';
import { ChevronDown, ChevronRight, FileText, Network, ArrowRight } from 'lucide-react';

interface StructureGuidePanelProps {
  theme: ThemeStyle;
  structureIndex: NormalizedStructureIndex;
  activeNodeId: string;
  activeParagraphId: string;
  totalParagraphs: number;
  onSelectNode: (nodeId: string, preferredParagraphId?: string) => void;
  onSwitchToReading?: () => void;
  onSwitchToDifficult?: () => void;
}

interface RoleStyleTokens {
  activeCard: string;
  idleCard: string;
  roleText: string;
  nodeDot: string;
  childActive: string;
  childIdle: string;
  flowPillActive: string;
  flowPillIdle: string;
}

function getRoleStyles(color: StructureRoleColor, isDark: boolean): RoleStyleTokens {
  switch (color) {
    case 'indigo':
      return {
        activeCard: isDark
          ? 'border-indigo-400 bg-indigo-950/55 ring-1 ring-indigo-400/50 shadow-sm'
          : 'border-indigo-500 bg-indigo-50/75 ring-1 ring-indigo-500/35 shadow-sm',
        idleCard: isDark
          ? 'border-slate-700/80 bg-slate-900/70 hover:border-indigo-500/60'
          : 'border-slate-200 bg-white hover:border-indigo-300',
        roleText: isDark ? 'text-indigo-300' : 'text-indigo-700',
        nodeDot: isDark ? 'bg-indigo-400' : 'bg-indigo-600',
        childActive: isDark
          ? 'border-indigo-400 bg-indigo-900/60 text-indigo-100'
          : 'border-indigo-500 bg-indigo-600 text-white shadow-xs',
        childIdle: isDark
          ? 'border-slate-700/70 bg-slate-900/60 text-slate-200 hover:border-indigo-500/60'
          : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40',
        flowPillActive: isDark
          ? 'bg-indigo-500/25 text-indigo-200 border-indigo-400/60'
          : 'bg-indigo-600 text-white border-indigo-600',
        flowPillIdle: isDark
          ? 'bg-slate-900 text-indigo-300 border-slate-700/80 hover:border-indigo-500/50'
          : 'bg-indigo-50/70 text-indigo-700 border-indigo-200/80 hover:bg-indigo-100/70',
      };
    case 'amber':
      return {
        activeCard: isDark
          ? 'border-amber-400 bg-amber-950/45 ring-1 ring-amber-400/50 shadow-sm'
          : 'border-amber-500 bg-amber-50/75 ring-1 ring-amber-500/35 shadow-sm',
        idleCard: isDark
          ? 'border-slate-700/80 bg-slate-900/70 hover:border-amber-500/60'
          : 'border-slate-200 bg-white hover:border-amber-300',
        roleText: isDark ? 'text-amber-300' : 'text-amber-700',
        nodeDot: isDark ? 'bg-amber-400' : 'bg-amber-500',
        childActive: isDark
          ? 'border-amber-400 bg-amber-600 text-slate-950 font-semibold'
          : 'border-amber-500 bg-amber-500 text-white shadow-xs',
        childIdle: isDark
          ? 'border-slate-700/70 bg-slate-900/60 text-slate-200 hover:border-amber-500/60'
          : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-amber-300 hover:bg-amber-50/40',
        flowPillActive: isDark
          ? 'bg-amber-500/25 text-amber-200 border-amber-400/60'
          : 'bg-amber-500 text-white border-amber-500',
        flowPillIdle: isDark
          ? 'bg-slate-900 text-amber-300 border-slate-700/80 hover:border-amber-500/50'
          : 'bg-amber-50/70 text-amber-800 border-amber-200/80 hover:bg-amber-100/70',
      };
    case 'emerald':
      return {
        activeCard: isDark
          ? 'border-emerald-400 bg-emerald-950/45 ring-1 ring-emerald-400/50 shadow-sm'
          : 'border-emerald-500 bg-emerald-50/75 ring-1 ring-emerald-500/35 shadow-sm',
        idleCard: isDark
          ? 'border-slate-700/80 bg-slate-900/70 hover:border-emerald-500/60'
          : 'border-slate-200 bg-white hover:border-emerald-300',
        roleText: isDark ? 'text-emerald-300' : 'text-emerald-700',
        nodeDot: isDark ? 'bg-emerald-400' : 'bg-emerald-600',
        childActive: isDark
          ? 'border-emerald-400 bg-emerald-600 text-slate-950 font-semibold'
          : 'border-emerald-600 bg-emerald-600 text-white shadow-xs',
        childIdle: isDark
          ? 'border-slate-700/70 bg-slate-900/60 text-slate-200 hover:border-emerald-500/60'
          : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/40',
        flowPillActive: isDark
          ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/60'
          : 'bg-emerald-600 text-white border-emerald-600',
        flowPillIdle: isDark
          ? 'bg-slate-900 text-emerald-300 border-slate-700/80 hover:border-emerald-500/50'
          : 'bg-emerald-50/70 text-emerald-800 border-emerald-200/80 hover:bg-emerald-100/70',
      };
    case 'purple':
      return {
        activeCard: isDark
          ? 'border-purple-400 bg-purple-950/45 ring-1 ring-purple-400/50 shadow-sm'
          : 'border-purple-500 bg-purple-50/75 ring-1 ring-purple-500/35 shadow-sm',
        idleCard: isDark
          ? 'border-slate-700/80 bg-slate-900/70 hover:border-purple-500/60'
          : 'border-slate-200 bg-white hover:border-purple-300',
        roleText: isDark ? 'text-purple-300' : 'text-purple-700',
        nodeDot: isDark ? 'bg-purple-400' : 'bg-purple-600',
        childActive: isDark
          ? 'border-purple-400 bg-purple-600 text-white font-semibold'
          : 'border-purple-600 bg-purple-600 text-white shadow-xs',
        childIdle: isDark
          ? 'border-slate-700/70 bg-slate-900/60 text-slate-200 hover:border-purple-500/60'
          : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-purple-300 hover:bg-purple-50/40',
        flowPillActive: isDark
          ? 'bg-purple-500/25 text-purple-200 border-purple-400/60'
          : 'bg-purple-600 text-white border-purple-600',
        flowPillIdle: isDark
          ? 'bg-slate-900 text-purple-300 border-slate-700/80 hover:border-purple-500/50'
          : 'bg-purple-50/70 text-purple-800 border-purple-200/80 hover:bg-purple-100/70',
      };
  }
}

export const StructureGuidePanel: React.FC<StructureGuidePanelProps> = ({
  theme,
  structureIndex,
  activeNodeId,
  activeParagraphId,
  totalParagraphs,
  onSelectNode,
  onSwitchToReading,
  onSwitchToDifficult,
}) => {
  const currentTheme = themeMap[theme];
  const isDark = currentTheme.isDarkTheme;
  const [collapsedBranchIds, setCollapsedBranchIds] = useState<Record<string, boolean>>({});

  // Auto-expand the parent branch if activeNodeId moves inside a collapsed group
  useEffect(() => {
    const entry = structureIndex.nodesById[activeNodeId];
    if (entry && entry.branchId && collapsedBranchIds[entry.branchId]) {
      setCollapsedBranchIds((prev) => ({ ...prev, [entry.branchId]: false }));
    }
  }, [activeNodeId, structureIndex]);

  const toggleCollapse = (e: React.MouseEvent, branchId: string) => {
    e.stopPropagation();
    setCollapsedBranchIds((prev) => ({ ...prev, [branchId]: !prev[branchId] }));
  };

  const renderChildNodes = (
    children: StructureTreeNode[],
    parentRoleColor: StructureRoleColor
  ) => {
    return (
      <div className="relative pl-5 pt-2.5 space-y-2">
        {/* Thin structural vertical stem connecting child leaves */}
        <div
          aria-hidden="true"
          className="absolute left-2 top-0 bottom-3 w-px bg-slate-300/80 dark:bg-slate-700/80"
        />
        {children.map((child) => {
          const entry = structureIndex.nodesById[child.id];
          const childPids = entry?.paragraphIds ?? [];
          const pSpan = formatParagraphSpan(childPids);
          const roleMeta = entry?.roleMeta ?? getRoleVisualMeta(child.role);
          const styles = getRoleStyles(roleMeta.color || parentRoleColor, isDark);
          const isChildSelected =
            activeNodeId === child.id ||
            (childPids.length > 0 && childPids.includes(activeParagraphId));
          const hasGrandChildren = Boolean(child.children && child.children.length > 0);

          return (
            <div key={child.id} className="relative">
              {/* Thin horizontal branch arm */}
              <div
                aria-hidden="true"
                className="absolute -left-3 top-4 w-3 h-px bg-slate-300/80 dark:bg-slate-700/80"
              />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectNode(child.id, childPids[0]);
                }}
                className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isChildSelected ? styles.childActive : styles.childIdle
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                  <span className={`font-medium ${isChildSelected ? 'opacity-95' : 'opacity-75'}`}>
                    {pSpan || '节点'} · {roleMeta.zhLabel}
                  </span>
                  <span className={`text-[10px] font-mono ${isChildSelected ? 'opacity-90' : 'opacity-55'}`}>
                    {isChildSelected ? '当前定位' : '定位'}
                  </span>
                </div>
                <div className="text-xs font-semibold leading-snug mt-0.5">
                  {child.label}
                </div>
              </button>

              {hasGrandChildren && renderChildNodes(child.children!, roleMeta.color)}
            </div>
          );
        })}
      </div>
    );
  };

  const isRootActive = activeNodeId === structureIndex.root.id;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
          <Network className="w-4 h-4 text-indigo-500" aria-hidden="true" />
          <span>右侧导览 · 思维脉络图</span>
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 text-right leading-snug">
          {structureIndex.paradigmLabel}
        </span>
      </div>

      {/* Root Anchor Card */}
      <button
        type="button"
        onClick={() => onSelectNode(structureIndex.root.id, structureIndex.defaultParagraphId)}
        className={`w-full text-left p-3.5 rounded-xl border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          isRootActive
            ? isDark
              ? 'border-indigo-400 bg-indigo-950/60 ring-1 ring-indigo-400/50 shadow-sm'
              : 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500/35 shadow-sm'
            : isDark
              ? 'border-slate-700/80 bg-slate-900/80 hover:border-indigo-500/60'
              : 'border-slate-200 bg-white hover:border-indigo-300'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mb-1 tabular-nums">
          <span className="font-semibold text-indigo-600 dark:text-indigo-300">
            全篇核心主旨
          </span>
          <span>
            {structureIndex.branches.length} 逻辑支点 · 共 {totalParagraphs} 段
          </span>
        </div>
        <div className={`text-sm font-bold leading-snug ${currentTheme.textHeading}`}>
          {structureIndex.root.label}
        </div>
      </button>

      {/* Mindmap Trunk & Recursive Branches */}
      <div className="relative pl-4 space-y-3">
        {/* Main vertical tree trunk */}
        <div
          aria-hidden="true"
          className="absolute left-1.5 top-0 bottom-5 w-px bg-slate-300 dark:bg-slate-700"
        />

        {structureIndex.branches.map((branch, idx) => {
          const entry = structureIndex.nodesById[branch.id];
          const branchPids = entry?.paragraphIds ?? [];
          const pSpan = formatParagraphSpan(branchPids);
          const roleMeta = entry?.roleMeta ?? getRoleVisualMeta(branch.role);
          const styles = getRoleStyles(roleMeta.color, isDark);
          const hasChildren = Boolean(branch.children && branch.children.length > 0);
          const isCollapsed = Boolean(collapsedBranchIds[branch.id]);

          const isBranchSelected =
            activeNodeId === branch.id ||
            (entry && structureIndex.nodesById[activeNodeId]?.branchId === branch.id) ||
            branchPids.includes(activeParagraphId);

          const stepNum = String(idx + 1).padStart(2, '0');

          return (
            <div key={branch.id} className="relative">
              {/* Horizontal tree connector */}
              <div
                aria-hidden="true"
                className="absolute -left-2.5 top-5 w-2.5 h-px bg-slate-300 dark:bg-slate-700"
              />

              <div
                onClick={() => onSelectNode(branch.id, branchPids[0])}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNode(branch.id, branchPids[0]);
                  }
                }}
                className={`p-3.5 rounded-xl border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isBranchSelected ? styles.activeCard : styles.idleCard
                }`}
              >
                {/* Clean unboxed single-line metadata header */}
                <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums mb-1">
                  <div className={`flex items-center gap-1.5 font-semibold ${styles.roleText}`}>
                    <span className="font-mono">{stepNum}</span>
                    <span aria-hidden="true">·</span>
                    <span>{roleMeta.zhLabel}</span>
                    {pSpan && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{pSpan}</span>
                      </>
                    )}
                  </div>

                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={(e) => toggleCollapse(e, branch.id)}
                      className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap shrink-0 px-1.5 py-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
                      aria-expanded={!isCollapsed}
                    >
                      <span>{branch.children!.length} 节</span>
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                      {isBranchSelected ? '已定位' : '定位 →'}
                    </span>
                  )}
                </div>

                {/* Branch label */}
                <h3 className={`text-xs md:text-sm font-bold leading-snug ${currentTheme.textHeading}`}>
                  {branch.label}
                </h3>

                {/* Nested child nodes */}
                {hasChildren && !isCollapsed && renderChildNodes(branch.children!, roleMeta.color)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Navigation Actions */}
      <div className="flex items-center gap-2 pt-3 border-t border-slate-200/70 dark:border-slate-800/80">
        <button
          type="button"
          onClick={onSwitchToReading}
          className="flex-1 py-2 px-3 text-xs font-semibold rounded-lg bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20 text-slate-700 dark:text-slate-200 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
          <span>切换文章听读</span>
        </button>
        <button
          type="button"
          onClick={onSwitchToDifficult}
          className="flex-1 py-2 px-3 text-xs font-semibold rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
        >
          <span>难句精解</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
