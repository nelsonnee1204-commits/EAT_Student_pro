/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { ActiveView, DeviceType, ThemeStyle, VocabSubView } from '../../types/article';
import {
  ActiveArticleBundle,
  AuthActorSession,
  ConsoleChannel,
  TrainingModuleTab,
} from '../../types/console';
import { themeMap } from '../../utils/themeConfig';
import { CoursesChannelView } from './CoursesChannelView';
import { VocabConsoleChannelView } from './VocabConsoleChannelView';
import { ComprehensiveTestChannelView } from './ComprehensiveTestChannelView';
import { ComprehensiveTrainingChannelView } from '../training/ComprehensiveTrainingChannelView';
import {
  BookOpen,
  Check,
  ChevronDown,
  ClipboardCheck,
  Compass,
  GraduationCap,
  LogOut,
  Maximize2,
  Monitor,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tablet,
  Target,
  X,
} from 'lucide-react';

interface LearningConsoleViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  textSize: 'sm' | 'md' | 'lg';
  reducedMotion: boolean;
  hasLessonEditPermission: boolean;
  session: AuthActorSession;
  activeChannel: ConsoleChannel;
  selectedCourseId: string | null;
  trainingTab?: TrainingModuleTab;
  selectedClozePassageId?: string | null;
  bundleVersion: number;
  onChannelChange: (channel: ConsoleChannel) => void;
  onSelectCourseId: (courseId: string | null) => void;
  onTrainingTabChange?: (tab: TrainingModuleTab) => void;
  onSelectClozePassageId?: (id: string | null) => void;
  onEnterArticle: (bundle: ActiveArticleBundle) => void;
  onStartQuickPractice: (view: ActiveView, subView?: string) => void;
  onEnterWorkbench: () => void;
  onLogout: () => void;
  onThemeChange: (theme: ThemeStyle) => void;
  onDeviceChange: (device: DeviceType) => void;
  onTextSizeChange: (size: 'sm' | 'md' | 'lg') => void;
  onToggleReducedMotion: () => void;
  onToggleLessonEditPermission: () => void;
  onOpenComparison: () => void;
}

export const LearningConsoleView: React.FC<LearningConsoleViewProps> = ({
  theme,
  device,
  textSize,
  reducedMotion,
  hasLessonEditPermission,
  session,
  activeChannel,
  selectedCourseId,
  trainingTab = 'single_choice',
  selectedClozePassageId = null,
  bundleVersion,
  onChannelChange,
  onSelectCourseId,
  onTrainingTabChange,
  onSelectClozePassageId,
  onEnterArticle,
  onStartQuickPractice,
  onEnterWorkbench,
  onLogout,
  onThemeChange,
  onDeviceChange,
  onTextSizeChange,
  onToggleReducedMotion,
  onToggleLessonEditPermission,
  onOpenComparison,
}) => {
  const currentTheme = themeMap[theme];
  const [localTrainingTab, setLocalTrainingTab] = useState<TrainingModuleTab>(trainingTab);
  const [localPassageId, setLocalPassageId] = useState<string | null>(selectedClozePassageId);
  const effectiveTrainingTab = onTrainingTabChange ? trainingTab : localTrainingTab;
  const effectivePassageId = onSelectClozePassageId ? selectedClozePassageId : localPassageId;
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);

  const themeDropdownRef = useRef<HTMLDivElement>(null);
  const optionsDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (themeDropdownRef.current && !themeDropdownRef.current.contains(event.target as Node)) {
        setShowThemeMenu(false);
      }
      if (optionsDropdownRef.current && !optionsDropdownRef.current.contains(event.target as Node)) {
        setShowOptionsMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const themeOptions: { id: ThemeStyle; label: string; icon: React.ComponentType<{ className?: string }>; age: string }[] = [
    { id: 'minimal', label: 'Minimal (简洁)', icon: BookOpen, age: '12–16岁' },
    { id: 'playful', label: 'Playful (卡通)', icon: Sparkles, age: '8–12岁' },
    { id: 'adventure', label: 'Adventure (探索)', icon: Compass, age: '10–15岁' },
    { id: 'modern', label: 'Modern (现代)', icon: Monitor, age: '12–16岁' },
  ];

  const currentThemeLabel = themeOptions.find((t) => t.id === theme)?.label || 'Minimal (简洁)';

  const channelItems: {
    id: ConsoleChannel;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'courses', label: '课程', subtitle: '全部课程与文章目录', icon: GraduationCap },
    { id: 'vocabulary', label: '背单词', subtitle: 'SRS 词汇调度', icon: Sparkles },
    { id: 'training', label: '综合训练', subtitle: '单项填空 · 完形填空', icon: Target },
    { id: 'testing', label: '综合测试', subtitle: '跨文章强化训练', icon: ClipboardCheck },
  ];

  const canAccessWorkbench =
    session.role === 'teacher' || session.role === 'admin';

  return (
    <div className={`w-full h-full flex flex-col overflow-hidden ${currentTheme.containerBg}`}>
      {/* Console Unified Top Header */}
      <header className={`w-full border-b ${currentTheme.cardBorder} ${currentTheme.cardBg} px-3 md:px-6 py-2.5 transition-colors z-40 shrink-0 relative`}>
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Left: EA Brand & Theme Dropdown */}
          <div className="flex items-center gap-2.5 shrink-0 relative" ref={themeDropdownRef}>
            <button
              type="button"
              onClick={() => setShowThemeMenu(!showThemeMenu)}
              className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm transition-all cursor-pointer shadow-sm hover:scale-105 active:scale-95 group relative ${
                theme === 'playful'
                  ? 'bg-amber-500 text-white rounded-2xl shadow-md shadow-amber-300 ring-2 ring-amber-400'
                  : theme === 'adventure'
                  ? 'bg-gradient-to-br from-amber-500 to-emerald-500 text-slate-950 font-black ring-2 ring-emerald-400/50'
                  : theme === 'modern'
                  ? 'bg-gradient-to-tr from-violet-600 to-cyan-500 text-white shadow-lg shadow-violet-500/30 ring-2 ring-cyan-400/50'
                  : 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 ring-2 ring-slate-400/40'
              }`}
              title="点击切换 4 种视觉风格模式"
            >
              <span>EA</span>
              <span className="absolute -bottom-1 -right-1 w-3 h-3 bg-indigo-500 text-white rounded-full flex items-center justify-center text-[8px] font-mono">
                ▼
              </span>
            </button>

            <div className="flex flex-col select-none">
              <span className={`text-sm md:text-base font-bold tracking-tight ${currentTheme.textHeading} font-display whitespace-nowrap leading-tight`}>
                学习控制台
              </span>
              <span className="text-[11px] font-medium opacity-75 text-indigo-600 dark:text-indigo-400 tracking-tight leading-tight mt-0.5">
                {currentThemeLabel}
              </span>
            </div>

            {showThemeMenu && (
              <div className="absolute top-12 left-0 z-50 w-64 p-2 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 space-y-1">
                <div className="px-3 py-2 text-[11px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 mb-1 flex items-center justify-between">
                  <span>选择视觉风格模式</span>
                  <span className="text-[10px] font-normal">点击即切换</span>
                </div>
                {themeOptions.map((t) => {
                  const isSelected = theme === t.id;
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        onThemeChange(t.id);
                        setShowThemeMenu(false);
                      }}
                      className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-200 dark:border-indigo-800'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <div className={`p-1 rounded-lg ${isSelected ? 'bg-indigo-500 text-white' : 'bg-black/5 dark:bg-white/10 text-slate-500'}`}>
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <div>{t.label}</div>
                          <div className="text-[10px] opacity-60 font-normal">{t.age}</div>
                        </div>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Center: 4 Console Channels (课程 [default], 背单词, 综合训练, 综合测试) */}
          <nav className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl overflow-x-auto max-w-full scrollbar-none">
            {channelItems.map((ch) => {
              const Icon = ch.icon;
              const isActive = activeChannel === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onChannelChange(ch.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    isActive
                      ? `${currentTheme.accentBtn} shadow-xs`
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
                  }`}
                  title={ch.subtitle}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{ch.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Actor Identity + Workbench Shortcut + Logout + Options */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-[11px]">
              <span className={`font-semibold ${currentTheme.textHeading}`}>{session.displayName}</span>
              <span className="font-mono text-[10px] text-slate-500">
                ({session.mode === 'offline_demo' ? '离线示例' : 'Backend'})
              </span>
            </div>

            {canAccessWorkbench && (
              <button
                type="button"
                onClick={onEnterWorkbench}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>教案管理工作台</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLogout}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
              title="切换账号或退出登录"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">切换账号</span>
            </button>

            <div className="relative" ref={optionsDropdownRef}>
              <button
                type="button"
                onClick={() => setShowOptionsMenu(!showOptionsMenu)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all shadow-xs border cursor-pointer ${
                  showOptionsMenu
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-black/5 dark:bg-white/10 text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-slate-700 hover:bg-black/10'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">选项</span>
                <ChevronDown className={`w-3 h-3 transition-transform ${showOptionsMenu ? 'rotate-180' : ''}`} />
              </button>

              {showOptionsMenu && (
                <div className="absolute top-11 right-0 z-50 w-72 md:w-80 p-3.5 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 space-y-3.5">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                      <span>系统显示与测试选项</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowOptionsMenu(false)}
                      className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onOpenComparison();
                      setShowOptionsMenu(false);
                    }}
                    className={`w-full p-2.5 text-xs font-semibold rounded-xl flex items-center justify-between transition-all cursor-pointer ${currentTheme.accentBtn}`}
                  >
                    <div className="flex items-center gap-2">
                      <Palette className="w-4 h-4" />
                      <span>查看 4 套方案设计对比</span>
                    </div>
                    <span className="text-[10px] opacity-80">详解 &rarr;</span>
                  </button>

                  <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">屏幕尺寸切换</div>
                    <div className="grid grid-cols-3 gap-1.5 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs">
                      <button
                        type="button"
                        onClick={() => onDeviceChange('pad')}
                        className={`py-1.5 px-2 rounded-lg flex flex-col items-center gap-1 cursor-pointer ${
                          device === 'pad' ? 'bg-white dark:bg-slate-800 text-indigo-600 font-bold shadow-xs' : 'opacity-70'
                        }`}
                      >
                        <Tablet className="w-3.5 h-3.5" />
                        <span className="text-[11px]">iPad 横屏</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeviceChange('phone')}
                        className={`py-1.5 px-2 rounded-lg flex flex-col items-center gap-1 cursor-pointer ${
                          device === 'phone' ? 'bg-white dark:bg-slate-800 text-indigo-600 font-bold shadow-xs' : 'opacity-70'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span className="text-[11px]">手机竖屏</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeviceChange('responsive')}
                        className={`py-1.5 px-2 rounded-lg flex flex-col items-center gap-1 cursor-pointer ${
                          device === 'responsive' ? 'bg-white dark:bg-slate-800 text-indigo-600 font-bold shadow-xs' : 'opacity-70'
                        }`}
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span className="text-[11px]">全屏自适应</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">正文字号缩放</div>
                    <div className="flex items-center gap-1.5 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs font-mono">
                      {[
                        { size: 'sm' as const, label: 'A- (小)' },
                        { size: 'md' as const, label: 'A (标准)' },
                        { size: 'lg' as const, label: 'A+ (大)' },
                      ].map((item) => (
                        <button
                          key={item.size}
                          type="button"
                          onClick={() => onTextSizeChange(item.size)}
                          className={`flex-1 py-1.5 rounded-lg font-bold cursor-pointer ${
                            textSize === item.size ? 'bg-white dark:bg-slate-800 text-indigo-600 shadow-xs' : 'opacity-70'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">减少界面过渡动画</span>
                    <button
                      type="button"
                      onClick={onToggleReducedMotion}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                        reducedMotion ? 'bg-indigo-600 text-white' : 'bg-black/5 dark:bg-white/10 text-slate-500'
                      }`}
                    >
                      {reducedMotion ? '已开启' : '已关闭'}
                    </button>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
                      <span>教案编辑权限 (教师端)</span>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleLessonEditPermission}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                        hasLessonEditPermission ? 'bg-emerald-600 text-white' : 'bg-black/5 dark:bg-white/10 text-slate-500'
                      }`}
                    >
                      {hasLessonEditPermission ? '已开启' : '已关闭'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Console Channel Body */}
      <main className="flex-1 overflow-y-auto">
        {activeChannel === 'courses' && (
          <CoursesChannelView
            theme={theme}
            session={session}
            selectedCourseId={selectedCourseId}
            onSelectCourseId={onSelectCourseId}
            onEnterArticle={onEnterArticle}
            onRequestBackendConfig={onLogout}
          />
        )}

        {activeChannel === 'vocabulary' && (
          <VocabConsoleChannelView
            key={bundleVersion}
            theme={theme}
            bundleVersion={bundleVersion}
            onStartArticleVocabMode={(subView: VocabSubView) =>
              onStartQuickPractice('vocabulary', subView)
            }
          />
        )}

        {activeChannel === 'training' && (
          <ComprehensiveTrainingChannelView
            theme={theme}
            authUid={session.authUid}
            activeTab={effectiveTrainingTab}
            selectedClozePassageId={effectivePassageId}
            onTabChange={onTrainingTabChange ?? setLocalTrainingTab}
            onSelectClozePassageId={onSelectClozePassageId ?? setLocalPassageId}
          />
        )}

        {activeChannel === 'testing' && (
          <ComprehensiveTestChannelView
            key={bundleVersion}
            theme={theme}
            bundleVersion={bundleVersion}
            onStartDemoPractice={(view, subView) => onStartQuickPractice(view, subView)}
          />
        )}
      </main>
    </div>
  );
};
