/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { ThemeStyle, DeviceType, ActiveView, ReadingSubView, VocabSubView, ListeningSubView, WritingSubView, WorkbenchSubView } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import {
  ArrowLeft,
  BookOpen,
  Headphones,
  PenTool,
  ShieldCheck,
  Tablet,
  Smartphone,
  Maximize2,
  Palette,
  Sparkles,
  Compass,
  Monitor,
  SlidersHorizontal,
  X,
  Check,
  ChevronDown
} from 'lucide-react';

interface HeaderNavProps {
  theme: ThemeStyle;
  device: DeviceType;
  activeView: ActiveView;
  textSize: 'sm' | 'md' | 'lg';
  reducedMotion: boolean;
  hasLessonEditPermission?: boolean;
  onThemeChange: (theme: ThemeStyle) => void;
  onDeviceChange: (device: DeviceType) => void;
  onViewChange: (view: ActiveView) => void;
  onTextSizeChange: (size: 'sm' | 'md' | 'lg') => void;
  onToggleReducedMotion: () => void;
  onOpenComparison: () => void;
  onToggleLessonEditPermission?: () => void;
  readingSubView?: ReadingSubView;
  onReadingSubViewChange?: (subView: ReadingSubView) => void;
  vocabSubView?: VocabSubView;
  onVocabSubViewChange?: (subView: VocabSubView) => void;
  listeningSubView?: ListeningSubView;
  onListeningSubViewChange?: (subView: ListeningSubView) => void;
  writingSubView?: WritingSubView;
  onWritingSubViewChange?: (subView: WritingSubView) => void;
  workbenchSubView?: WorkbenchSubView;
  onWorkbenchSubViewChange?: (subView: WorkbenchSubView) => void;
  onBackToConsole?: () => void;
  activeCourseTitle?: string | null;
  activeArticleTitle?: string | null;
  hideWorkbenchNav?: boolean;
  isWorkbenchMode?: boolean;
}

export const HeaderNav: React.FC<HeaderNavProps> = ({
  theme,
  device,
  activeView,
  textSize,
  reducedMotion,
  hasLessonEditPermission = true,
  onThemeChange,
  onDeviceChange,
  onViewChange,
  onTextSizeChange,
  onToggleReducedMotion,
  onOpenComparison,
  onToggleLessonEditPermission,
  readingSubView = 'article',
  onReadingSubViewChange,
  vocabSubView = 'learn',
  onVocabSubViewChange,
  listeningSubView = 'fill',
  onListeningSubViewChange,
  writingSubView = 'patterns',
  onWritingSubViewChange,
  workbenchSubView = 'articles',
  onWorkbenchSubViewChange,
  onBackToConsole,
  activeCourseTitle,
  activeArticleTitle,
  hideWorkbenchNav = false,
  isWorkbenchMode = false,
}) => {
  const currentTheme = themeMap[theme];

  // Dropdown states
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);

  const themeDropdownRef = useRef<HTMLDivElement>(null);
  const optionsDropdownRef = useRef<HTMLDivElement>(null);

  // Close menus on outside click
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

  const navItems = isWorkbenchMode
    ? [{ id: 'workbench' as ActiveView, label: '教案管理工作台', icon: ShieldCheck }]
    : [
        { id: 'reading' as ActiveView, label: '阅读精读', icon: BookOpen },
        { id: 'vocabulary' as ActiveView, label: '生词短语', icon: Sparkles },
        { id: 'listening' as ActiveView, label: '听力练习', icon: Headphones },
        { id: 'writing' as ActiveView, label: '写练习', icon: PenTool },
        ...(!hideWorkbenchNav && hasLessonEditPermission
          ? [{ id: 'workbench' as ActiveView, label: '教案管理工作台', icon: ShieldCheck }]
          : []),
      ];

  const themeOptions: { id: ThemeStyle; label: string; icon: any; age: string }[] = [
    { id: 'minimal', label: 'Minimal (简洁)', icon: BookOpen, age: '12–16岁' },
    { id: 'playful', label: 'Playful (卡通)', icon: Sparkles, age: '8–12岁' },
    { id: 'adventure', label: 'Adventure (探索)', icon: Compass, age: '10–15岁' },
    { id: 'modern', label: 'Modern (现代)', icon: Monitor, age: '12–16岁' },
  ];

  // Current theme label to display below "English Alive Tutor"
  const currentThemeLabel = themeOptions.find(t => t.id === theme)?.label || 'Minimal (简洁)';

  const subMenuItems: { id: ReadingSubView; label: string; title: string }[] = [
    { id: 'article', label: '文章听读', title: '文章听读（全文精读与原声同步）' },
    { id: 'difficult', label: '难句精解', title: '难句精解（分层结构图与三层阅读法）' },
    { id: 'structure', label: '结构导读', title: '结构导读（层级纲要与段落定位）' },
    { id: 'quiz', label: '阅读测验', title: '阅读测验（文章理解与选择题自测）' },
  ];

  const vocabSubMenuItems: { id: VocabSubView; label: string; title: string }[] = [
    { id: 'learn', label: '学习', title: '学习：详细介绍-音标，词性，解释，例句' },
    { id: 'autoFlash', label: '自动闪', title: '自动闪：自动快闪，1秒后出词意，不按自动闪，按动停强化记忆' },
    { id: 'spaced', label: '复习闪', title: '复习闪：认识/模糊/忘记/熟知根据不同选择安排学习频度' },
    { id: 'quiz', label: '测试', title: '测试：英选中、听音写字双模测试' },
    { id: 'expansion', label: '扩展', title: '扩展：词形相似、近义词、词族词根、组词记忆' },
  ];

  const listeningSubMenuItems: { id: ListeningSubView; label: string; title: string }[] = [
    { id: 'fill', label: '填空', title: '听力填空：右侧选项栏乱序备选，精准选择作答' },
    { id: 'spell', label: '拼写', title: '听力拼写：盲听拼写挑战，根据发音键盘默写' },
  ];

  const writingSubMenuItems: { id: WritingSubView; label: string; title: string }[] = [
    { id: 'patterns', label: '句型仿写', title: '句型仿写：A类典型核心句型拆解与实战仿写' },
    { id: 'structure', label: '结构仿写', title: '结构仿写：总—分—深—总议论文四段论证演练与起草' },
  ];

  const workbenchSubMenuItems: { id: WorkbenchSubView; label: string; title: string }[] = [
    { id: 'articles', label: 'Articles 教案库', title: 'Articles 教案库列表、详情主页、8 资源与 OSS 交付' },
    { id: 'courses', label: 'Courses 课程管理', title: 'Courses 新建课程、排课顺序、阶段与教案关联管理' },
    { id: 'lexicon', label: '云字典', title: '云字典批量建词预检、原表对照审校、词音试听与 OSS 快照发布' },
    { id: 'audit', label: '时间轴审计 (本地原型)', title: '本地教案时间轴审计与系统设计 V2.0 文档下载' },
  ];

  return (
    <header className={`w-full border-b ${currentTheme.cardBorder} ${currentTheme.cardBg} px-3 md:px-6 py-2.5 transition-colors z-40 shrink-0 relative`}>
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-start justify-between gap-4">
        {/* Left: Brand Wordmark & EA Theme Switcher */}
        <div className="flex items-center gap-2.5 shrink-0 relative pt-0.5" ref={themeDropdownRef}>
          {/* Clickable "EA" Logo Button with down indicator */}
          <button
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
            <span className="absolute -bottom-1 -right-1 w-3 h-3 bg-indigo-500 text-white rounded-full flex items-center justify-center text-[8px] font-mono group-hover:scale-125 transition-transform">
              ▼
            </span>
          </button>

          {/* Brand Title and Mode Label below */}
          <div className="flex flex-col select-none">
            <span className={`text-base font-bold tracking-tight ${currentTheme.textHeading} font-display whitespace-nowrap leading-tight`}>
              English Alive Tutor
            </span>
            <span className="text-[11px] font-medium opacity-75 text-indigo-600 dark:text-indigo-400 tracking-tight leading-tight flex items-center gap-1 mt-0.5">
              <span>{currentThemeLabel}</span>
            </span>
          </div>

          {/* Dropdown Popover on Clicking "EA" */}
          {showThemeMenu && (
            <div className="absolute top-12 left-0 z-50 w-64 p-2 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3 py-2 text-[11px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 mb-1 flex items-center justify-between">
                <span>选择视觉风格模式</span>
                <span className="text-[10px] text-slate-400 font-normal">点击即切换</span>
              </div>
              <div className="space-y-1">
                {themeOptions.map((t) => {
                  const isSelected = theme === t.id;
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      onClick={() => {
                        onThemeChange(t.id);
                        setShowThemeMenu(false);
                      }}
                      className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between transition-colors ${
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
            </div>
          )}
        </div>

        {/* Center Column: Both Row 1 (Nav Items starting with [阅读精读]) and Row 2 (subMenu starting with [subMenu1]) perfectly aligned on the left edge */}
        <div className="flex-1 flex flex-col gap-2 min-w-0">
          {/* Row 1: Functional Views Tabs + Back to Learning Console */}
          <nav className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            {onBackToConsole && (
              <button
                type="button"
                onClick={onBackToConsole}
                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 border border-slate-200 dark:border-slate-700 bg-black/[0.03] dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 hover:bg-black/10 dark:hover:bg-white/10 transition-all cursor-pointer mr-1"
                title="返回学习控制台（课程 / 背单词 / 综合训练 / 综合测试）"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>学习控制台</span>
              </button>
            )}
            {navItems.map(item => {
              const Icon = item.icon;
              const isActive =
                activeView === item.id || (item.id === 'workbench' && activeView === 'review');
              return (
                <button
                  key={item.id}
                  onClick={() => onViewChange(item.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                    isActive
                      ? `${currentTheme.accentBtn} shadow-xs`
                      : 'text-slate-600 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Row 2: Submenu strictly left-aligned with [阅读精读] */}
          <div className="flex items-center min-h-[30px]">
            {activeView === 'vocabulary' ? (
              <div className="-ml-1 flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs shrink-0 shadow-xs">
                {vocabSubMenuItems.map(item => {
                  const isSelected = (vocabSubView || 'learn') === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        if (onVocabSubViewChange) {
                          onVocabSubViewChange(item.id);
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-bold'
                          : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
                      }`}
                      title={item.title}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : activeView === 'reading' ? (
              <div className="-ml-1 flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs shrink-0 shadow-xs">
                {subMenuItems.map(item => {
                  const isSelected = (readingSubView || 'article') === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        if (onReadingSubViewChange) {
                          onReadingSubViewChange(item.id);
                        }
                        if (activeView !== 'reading') {
                          onViewChange('reading');
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-bold'
                          : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
                      }`}
                      title={item.title}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : activeView === 'listening' ? (
              <div className="-ml-1 flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs shrink-0 shadow-xs">
                {listeningSubMenuItems.map(item => {
                  const isSelected = (listeningSubView || 'fill') === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        if (onListeningSubViewChange) {
                          onListeningSubViewChange(item.id);
                        }
                        if (activeView !== 'listening') {
                          onViewChange('listening');
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-bold'
                          : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
                      }`}
                      title={item.title}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : activeView === 'writing' ? (
              <div className="-ml-1 flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs shrink-0 shadow-xs">
                {writingSubMenuItems.map(item => {
                  const isSelected = (writingSubView || 'patterns') === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        if (onWritingSubViewChange) {
                          onWritingSubViewChange(item.id);
                        }
                        if (activeView !== 'writing') {
                          onViewChange('writing');
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-bold'
                          : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
                      }`}
                      title={item.title}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : activeView === 'workbench' || activeView === 'review' ? (
              <div className="-ml-1 flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs shrink-0 shadow-xs">
                {workbenchSubMenuItems.map(item => {
                  const isSelected = (workbenchSubView || 'articles') === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        if (onWorkbenchSubViewChange) {
                          onWorkbenchSubViewChange(item.id);
                        }
                        if (activeView !== 'workbench') {
                          onViewChange('workbench');
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-bold'
                          : 'opacity-60 hover:opacity-100 text-slate-700 dark:text-slate-300'
                      }`}
                      title={item.title}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {/* Active Course / Article Breadcrumb on Row 2 Right */}
            <div className="flex-1 min-w-[20px] flex items-center justify-end pl-3 overflow-hidden">
              {!isWorkbenchMode && activeArticleTitle && (
                <div
                  className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[280px] font-medium"
                  title={`${activeCourseTitle ? `${activeCourseTitle} / ` : ''}${activeArticleTitle}`}
                >
                  {activeCourseTitle ? `${activeCourseTitle} · ` : ''}
                  <span className="font-semibold text-slate-700 dark:text-slate-200">{activeArticleTitle}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Options Button (右上角) */}
        <div className="relative shrink-0 pt-0.5 self-start md:self-auto" ref={optionsDropdownRef}>
          <button
            onClick={() => setShowOptionsMenu(!showOptionsMenu)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs border ${
              showOptionsMenu
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-md ring-2 ring-indigo-400/30'
                : 'bg-black/5 dark:bg-white/10 text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-slate-700 hover:bg-black/10'
            }`}
            title="打开系统选项：4套方案对比、屏幕尺寸切换与字体缩放"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>选项</span>
            <ChevronDown className={`w-3 h-3 transition-transform ${showOptionsMenu ? 'rotate-180' : ''}`} />
          </button>

          {/* Options Popup Dropdown (向左下对齐展开) */}
          {showOptionsMenu && (
            <div className="absolute top-11 right-0 z-50 w-72 md:w-80 p-3.5 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 animate-in fade-in zoom-in-95 duration-150 space-y-3.5">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                  <span>系统显示与测试选项</span>
                </span>
                <button
                  onClick={() => setShowOptionsMenu(false)}
                  className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 1. 4套方案设计对比 Trigger */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  方案白皮书与对比说明
                </div>
                <button
                  onClick={() => {
                    onOpenComparison();
                    setShowOptionsMenu(false);
                  }}
                  className={`w-full p-2.5 text-xs font-semibold rounded-xl flex items-center justify-between transition-all ${currentTheme.accentBtn} shadow-sm`}
                >
                  <div className="flex items-center gap-2">
                    <Palette className="w-4 h-4" />
                    <span>查看 4 套方案设计对比</span>
                  </div>
                  <span className="text-[10px] opacity-80">详解 &rarr;</span>
                </button>
              </div>

              {/* 2. 3种屏幕尺寸切换 */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                  <span>屏幕尺寸切换 (3 种)</span>
                  <span className="text-[10px] font-mono opacity-70">
                    {device === 'pad' ? 'iPad 横屏' : device === 'phone' ? '手机竖屏' : '全屏自适应'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs">
                  <button
                    onClick={() => onDeviceChange('pad')}
                    className={`py-1.5 px-2 rounded-lg transition-all flex flex-col items-center gap-1 ${
                      device === 'pad'
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 font-bold shadow-xs'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <Tablet className="w-3.5 h-3.5" />
                    <span className="text-[11px]">iPad 横屏</span>
                  </button>

                  <button
                    onClick={() => onDeviceChange('phone')}
                    className={`py-1.5 px-2 rounded-lg transition-all flex flex-col items-center gap-1 ${
                      device === 'phone'
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 font-bold shadow-xs'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span className="text-[11px]">手机竖屏</span>
                  </button>

                  <button
                    onClick={() => onDeviceChange('responsive')}
                    className={`py-1.5 px-2 rounded-lg transition-all flex flex-col items-center gap-1 ${
                      device === 'responsive'
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 font-bold shadow-xs'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span className="text-[11px]">全屏自适应</span>
                  </button>
                </div>
              </div>

              {/* 3. 字体增大或减小 */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                  <span>正文字号缩放</span>
                  <span className="text-[10px] font-mono opacity-70">
                    {textSize === 'sm' ? '小号 (15px)' : textSize === 'md' ? '标准 (17px)' : '大号 (19px)'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5 bg-black/5 dark:bg-white/5 p-1 rounded-xl text-xs font-mono">
                  {[
                    { size: 'sm' as const, label: 'A- (小号)' },
                    { size: 'md' as const, label: 'A (标准)' },
                    { size: 'lg' as const, label: 'A+ (大号)' }
                  ].map(item => (
                    <button
                      key={item.size}
                      onClick={() => onTextSizeChange(item.size)}
                      className={`flex-1 py-1.5 rounded-lg text-center font-bold transition-all ${
                        textSize === item.size
                          ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                          : 'opacity-70 hover:opacity-100'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. 减少动画开关 */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  减少界面过渡动画
                </span>
                <button
                  onClick={onToggleReducedMotion}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                    reducedMotion
                      ? 'bg-indigo-600 text-white'
                      : 'bg-black/5 dark:bg-white/10 text-slate-500'
                  }`}
                >
                  {reducedMotion ? '已开启' : '已关闭'}
                </button>
              </div>

              {/* 5. 教案编辑权限开关 */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
                  <span>教案编辑权限 (教师端)</span>
                </div>
                <button
                  onClick={onToggleLessonEditPermission}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                    hasLessonEditPermission
                      ? 'bg-emerald-600 text-white'
                      : 'bg-black/5 dark:bg-white/10 text-slate-500'
                  }`}
                >
                  {hasLessonEditPermission ? '已开启' : '已关闭'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
