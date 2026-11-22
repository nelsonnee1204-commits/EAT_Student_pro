/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { ThemeStyle, VocabItem, DeviceType, ActiveView, ReadingSubView } from '../../types/article';
import { articleASTData, vocabDictionary, patternList } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { VocabCard } from '../vocab/VocabCard';
import { audioEngine } from '../../services/audioEngine';
import { speechEngine } from '../../services/vocabService';
import { ContextPopupDictionary } from '../dictionary/ContextPopupDictionary';
import { PopupPosition } from '../../types/dictionary';
import { dictionaryService } from '../../services/dictionaryService';
import {
  Volume2,
  BookOpen,
  Sparkles,
  CheckCircle2,
  ListTree,
  ArrowRight,
  Layers,
  ChevronRight,
  Target,
  FileText,
  Play,
  Pause
} from 'lucide-react';

interface ReadingViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  activeSentenceId: string | null;
  textSize: 'sm' | 'md' | 'lg';
  reducedMotion?: boolean;
  onSentenceClick: (sentenceId: string) => void;
  onNavigateView: (view: ActiveView) => void;
  subView?: ReadingSubView;
  onSubViewChange?: (subView: ReadingSubView) => void;
}

// Stage configuration for 结构导读
interface StageConfig {
  id: string;
  stageNumber: string;
  role: string;
  roleTag: string;
  title: string;
  heading: string;
  description: string;
  paragraphIds: string[];
  color: 'indigo' | 'amber' | 'emerald' | 'purple';
  subItems?: {
    id: string;
    paragraphId: string;
    pLabel: string;
    domain: string;
    coreIdea: string;
    strategy: string;
  }[];
}

const OUTLINE_STAGES: StageConfig[] = [
  {
    id: 'stage_1',
    stageNumber: 'STAGE 01',
    role: 'thesis',
    roleTag: '立论 · THESIS',
    title: '提出论点 (P1)',
    heading: '努力关键，策略更关键',
    description: '双向让步转折立论，开启议论文论战靶心。明确盲目付出时间收益递减，为全篇奠基。',
    paragraphIds: ['p001'],
    color: 'indigo',
  },
  {
    id: 'stage_2',
    stageNumber: 'STAGE 02',
    role: 'evidence_group',
    roleTag: '证论 · EVIDENCE',
    title: '四大领域例证 (P2–P5)',
    heading: '学习 · 商业 · 体育 · 创意',
    description: '跨越四个典型领域排比递进，通过生动对比严密阐释科学策略在各行各业中的决定性优势。',
    paragraphIds: ['p002', 'p003', 'p004', 'p005'],
    color: 'amber',
    subItems: [
      {
        id: 'sub_p2',
        paragraphId: 'p002',
        pLabel: 'P2',
        domain: '学生备考',
        coreIdea: '间隔重复 & 主动回忆',
        strategy: '科学记忆留存 vs 机械熬夜刷题',
      },
      {
        id: 'sub_p3',
        paragraphId: 'p003',
        pLabel: 'P3',
        domain: '企业管理',
        coreIdea: '精益敏捷 & 消除浪费',
        strategy: '消除无效损耗 vs 盲目加班苦撑',
      },
      {
        id: 'sub_p4',
        paragraphId: 'p004',
        pLabel: 'P4',
        domain: '运动训练',
        coreIdea: '生物力学 & 量化规程',
        strategy: '精准动作反馈 vs 蛮干过度伤病',
      },
      {
        id: 'sub_p5',
        paragraphId: 'p005',
        pLabel: 'P5',
        domain: '创意领域',
        coreIdea: '快速原型 & 迭代反馈',
        strategy: '小步高频试错 vs 闭门空耗灵感',
      },
    ],
  },
  {
    id: 'stage_3',
    stageNumber: 'STAGE 03',
    role: 'extension',
    roleTag: '深入 · EXTENSION',
    title: '深入一层 (P6)',
    heading: '可持续性与防倦怠心理动能',
    description: '从产出效率上升至心理动能与正向激励机制，说明科学方法保护长期心力与内在热爱。',
    paragraphIds: ['p006'],
    color: 'emerald',
  },
  {
    id: 'stage_4',
    stageNumber: 'STAGE 04',
    role: 'conclusion',
    roleTag: '结论 · CONCLUSION',
    title: '总结升华 (P7)',
    heading: '效率、动力与内在幸福感',
    description: '双要素归纳总结，首尾呼应收束全文。阐明方法赋能努力，创造长久成长与内在幸福。',
    paragraphIds: ['p007'],
    color: 'purple',
  },
];

// Mapping each paragraph to its detailed stage meta
const PARAGRAPH_STAGE_MAP: Record<string, {
  stageId: string;
  stageNumber: string;
  stageTitle: string;
  roleTag: string;
  domain?: string;
  coreTag: string;
  color: 'indigo' | 'amber' | 'emerald' | 'purple';
}> = {
  p001: {
    stageId: 'stage_1',
    stageNumber: 'STAGE 01',
    stageTitle: '提出论点',
    roleTag: '立论 · THESIS',
    coreTag: '努力关键，策略更关键',
    color: 'indigo',
  },
  p002: {
    stageId: 'stage_2',
    stageNumber: 'STAGE 02 · 例证一',
    stageTitle: '学生备考',
    roleTag: '证论 · EVIDENCE',
    domain: '学习领域',
    coreTag: '间隔重复与主动回忆',
    color: 'amber',
  },
  p003: {
    stageId: 'stage_2',
    stageNumber: 'STAGE 02 · 例证二',
    stageTitle: '企业管理',
    roleTag: '证论 · EVIDENCE',
    domain: '商业管理',
    coreTag: '精益敏捷与消除浪费',
    color: 'amber',
  },
  p004: {
    stageId: 'stage_2',
    stageNumber: 'STAGE 02 · 例证三',
    stageTitle: '运动训练',
    roleTag: '证论 · EVIDENCE',
    domain: '专业体育',
    coreTag: '生物力学与量化规程',
    color: 'amber',
  },
  p005: {
    stageId: 'stage_2',
    stageNumber: 'STAGE 02 · 例证四',
    stageTitle: '创意领域',
    roleTag: '证论 · EVIDENCE',
    domain: '设计与创意',
    coreTag: '快速原型与高频反馈',
    color: 'amber',
  },
  p006: {
    stageId: 'stage_3',
    stageNumber: 'STAGE 03',
    stageTitle: '深入一层',
    roleTag: '深入 · EXTENSION',
    coreTag: '可持续性与防倦怠心理动能',
    color: 'emerald',
  },
  p007: {
    stageId: 'stage_4',
    stageNumber: 'STAGE 04',
    stageTitle: '总结升华',
    roleTag: '结论 · CONCLUSION',
    coreTag: '双要素收束：效率、动力与幸福感',
    color: 'purple',
  },
};

export const ReadingView: React.FC<ReadingViewProps> = ({
  theme,
  device,
  activeSentenceId,
  textSize,
  reducedMotion = false,
  onSentenceClick,
  onNavigateView,
  subView = 'article',
  onSubViewChange,
}) => {
  const currentTheme = themeMap[theme];
  const sideBySide = device === 'pad' || (device === 'responsive' && subView === 'article');
  const readingPaneRef = useRef<HTMLDivElement>(null);
  const previousParagraphRef = useRef<Element | null>(null);
  const [selectedVocabRef, setSelectedVocabRef] = useState<string | null>('voc_retention');
  const [popupDictionary, setPopupDictionary] = useState<{
    word: string;
    contextSentence?: string;
    position: PopupPosition;
  } | null>(null);

  // Track audio status for paragraph play/pause button state
  const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(() => audioEngine.getState().status === 'playing');
  const [longPressWordId, setLongPressWordId] = useState<string | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef<boolean>(false);

  // Structure navigation state
  const [activeStageId, setActiveStageId] = useState<string>('stage_1');
  const [activeParagraphId, setActiveParagraphId] = useState<string>('p001');

  // Text size classes
  const fontClass = textSize === 'sm' ? 'text-sm md:text-base leading-relaxed' : textSize === 'lg' ? 'text-lg md:text-xl leading-loose' : 'text-base md:text-lg leading-relaxed';

  const selectedVocab: VocabItem | null = selectedVocabRef ? vocabDictionary[selectedVocabRef] || null : null;

  useEffect(() => {
    const unsub = audioEngine.subscribe((state) => {
      setIsAudioPlaying(state.status === 'playing');
    });
    return () => {
      unsub();
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  // Auto-sync active paragraph and stage when active sentence changes (e.g. during audio playback)
  useEffect(() => {
    if (!activeSentenceId) return;
    const parentPara = articleASTData.content.find((p) =>
      p.content.some((s) => s.id === activeSentenceId)
    );
    if (parentPara && parentPara.id !== activeParagraphId) {
      setActiveParagraphId(parentPara.id);
      const stageMeta = PARAGRAPH_STAGE_MAP[parentPara.id];
      if (stageMeta && stageMeta.stageId !== activeStageId) {
        setActiveStageId(stageMeta.stageId);
      }
    }
  }, [activeSentenceId]);

  useEffect(() => {
    if (subView !== 'article' || !activeSentenceId) {
      previousParagraphRef.current = null;
      return;
    }
    if (!isAudioPlaying) return;

    const pane = readingPaneRef.current;
    const sentence = pane?.querySelector('[data-current-sentence="true"]');
    if (!pane || !sentence || pane.clientHeight === 0) return;

    const paragraph = sentence.closest('[data-reading-paragraph]');
    const previousParagraph = previousParagraphRef.current;
    const paragraphChanged = paragraph && previousParagraph && paragraph !== previousParagraph;
    previousParagraphRef.current = paragraph;

    const height = pane.clientHeight;
    const paneTop = pane.getBoundingClientRect().top + pane.clientTop;
    const sentenceRect = sentence.getBoundingClientRect();
    const sentenceTop = sentenceRect.top - paneTop;
    const sentenceBottom = sentenceRect.bottom - paneTop;
    const upperQuarter = height / 4;
    const lowerQuarter = height - upperQuarter;
    if (!paragraphChanged && sentenceTop >= 0 && sentenceBottom < lowerQuarter) return;

    let offset = sentenceTop - upperQuarter;
    if (paragraphChanged) {
      const paragraphOffset = paragraph.getBoundingClientRect().top - paneTop - upperQuarter;
      if (sentenceBottom - paragraphOffset <= height) offset = paragraphOffset;
    }
    // For long sentences, expose the last line when the whole sentence fits.
    offset = Math.max(offset, Math.min(sentenceTop, sentenceBottom - height));
    const target = Math.max(0, Math.min(pane.scrollTop + offset, pane.scrollHeight - height));
    if (Math.abs(target - pane.scrollTop) < 1) return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    pane.scrollTo({ top: target, behavior: reducedMotion || prefersReducedMotion ? 'instant' : 'smooth' });
  }, [activeSentenceId, device, isAudioPlaying, reducedMotion, subView, textSize, theme]);

  const handleSentenceSelect = (sentenceId: string) => {
    if (longPressFiredRef.current) return;
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    onSentenceClick(sentenceId);
    audioEngine.playSentence(sentenceId);
  };

  const handleParagraphPlayToggle = (e: React.MouseEvent, sentenceIds: string[]) => {
    e.stopPropagation();
    if (sentenceIds.length === 0) return;
    speechEngine.stop();
    const isThisParaPlaying = isAudioPlaying && Boolean(activeSentenceId && sentenceIds.includes(activeSentenceId));
    if (isThisParaPlaying) {
      audioEngine.pause();
      return;
    }
    const firstId = sentenceIds[0];
    const lastId = sentenceIds[sentenceIds.length - 1];
    onSentenceClick(firstId);
    audioEngine.playParagraphRange(firstId, lastId);
  };

  const handleMarkClick = (e: React.MouseEvent, markRef: string, markType: string) => {
    e.stopPropagation();
    if (longPressFiredRef.current) return;
    if (markType === 'vocab' || markType === 'phrase') {
      setSelectedVocabRef(markRef);
    } else if (markType === 'pattern') {
      onNavigateView('patterns');
    }
  };

  // Scroll to paragraph and set active
  const scrollToParagraph = (paragraphId: string) => {
    const el = document.getElementById(`paragraph-${paragraphId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleStageSelect = (stageId: string, paragraphId?: string) => {
    setActiveStageId(stageId);
    const targetPid = paragraphId || (
      stageId === 'stage_1' ? 'p001' :
      stageId === 'stage_2' ? 'p002' :
      stageId === 'stage_3' ? 'p006' :
      'p007'
    );
    setActiveParagraphId(targetPid);
    scrollToParagraph(targetPid);
  };

  const openDictionaryForWordElement = (wordEl: HTMLElement) => {
    const rawWord = wordEl.getAttribute('data-dict-word') || wordEl.textContent || '';
    const clean = dictionaryService.cleanWord(rawWord);
    if (!clean || clean.length < 2 || clean.length > 45 || !/[a-zA-Z]/.test(clean)) {
      return;
    }

    const sentenceElem = wordEl.closest('[data-sentence-text]');
    const contextSentence = sentenceElem?.getAttribute('data-sentence-text') || undefined;
    const rect = wordEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const popupWidth = 360;
    const popupHeight = 320;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let left = rect.left + rect.width / 2 - popupWidth / 2;
    left = Math.max(12, Math.min(left, viewportWidth - popupWidth - 12));

    let top = rect.top - popupHeight - 12;
    let placement: 'top' | 'bottom' = 'top';
    if (rect.top < popupHeight + 40) {
      top = rect.bottom + 10;
      placement = 'bottom';
    }
    top = Math.max(10, Math.min(top, viewportHeight - popupHeight - 10));

    setPopupDictionary({
      word: clean,
      contextSentence,
      position: { top, left, placement },
    });
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
    setLongPressWordId(null);
  };

  const handleReadingPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement)?.closest('button')) return;

    const wordEl = (e.target as HTMLElement)?.closest('[data-dict-word]') as HTMLElement | null;
    clearLongPressTimer();
    longPressFiredRef.current = false;

    if (!wordEl) return;

    const tokenId = wordEl.getAttribute('data-word-token-id');
    if (tokenId) setLongPressWordId(tokenId);
    pressOriginRef.current = { x: e.clientX, y: e.clientY };

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressFiredRef.current = true;
      setLongPressWordId(null);
      openDictionaryForWordElement(wordEl);
    }, 380);
  };

  const handleReadingPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!longPressTimerRef.current || !pressOriginRef.current) return;
    const dx = e.clientX - pressOriginRef.current.x;
    const dy = e.clientY - pressOriginRef.current.y;
    if (Math.hypot(dx, dy) > 10) {
      clearLongPressTimer();
    }
  };

  const handleReadingPointerUp = () => {
    clearLongPressTimer();
    if (longPressFiredRef.current) {
      window.setTimeout(() => {
        longPressFiredRef.current = false;
      }, 60);
    }
  };

  const handleWordDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const wordEl = (e.target as HTMLElement)?.closest('[data-dict-word]') as HTMLElement | null;
    if (wordEl) {
      e.stopPropagation();
      openDictionaryForWordElement(wordEl);
    }
  };

  const renderWordTokens = (text: string, prefixKey: string) => {
    const parts = text.split(/([a-zA-Z]+(?:['’-][a-zA-Z]+)*)/g);
    return parts.map((part, idx) => {
      if (!part) return null;
      if (/^[a-zA-Z]/.test(part) && part.length >= 2) {
        const tokenId = `${prefixKey}-w${idx}`;
        const isPressing = longPressWordId === tokenId;
        return (
          <span
            key={tokenId}
            data-dict-word={part}
            data-word-token-id={tokenId}
            className={isPressing ? 'bg-indigo-200/70 dark:bg-indigo-700/50 rounded px-0.5 transition-colors' : undefined}
          >
            {part}
          </span>
        );
      }
      return <React.Fragment key={`${prefixKey}-t${idx}`}>{part}</React.Fragment>;
    });
  };

  const handleOpenWordInDeck = (word: string) => {
    const lower = word.toLowerCase();
    for (const key of Object.keys(vocabDictionary)) {
      if (vocabDictionary[key].word.toLowerCase() === lower || key.toLowerCase() === `voc_${lower}`) {
        setSelectedVocabRef(key);
        break;
      }
    }
  };

  const aClassSentenceIds = new Set(['s002', 's013', 's022']);

  return (
    <div className={`min-h-0 min-w-0 w-full flex-1 flex flex-col ${sideBySide ? 'lg:flex-row' : ''} overflow-hidden`}>
      {/* Left/Main Column: Article AST Reading Panel (suppresses iOS/iPadOS selection callout bar) */}
      <div
        ref={readingPaneRef}
        onPointerDown={handleReadingPointerDown}
        onPointerMove={handleReadingPointerMove}
        onPointerUp={handleReadingPointerUp}
        onPointerCancel={handleReadingPointerUp}
        onDoubleClick={handleWordDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        className={`eat-reading-no-callout min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-6 space-y-4 md:space-y-5 max-w-4xl ${device === 'pad' ? 'border-r border-slate-200/60 dark:border-slate-800/80' : ''}`}
      >
        {/* Article Headline & Mode Header */}
        <div className="pb-3 border-b border-slate-200/60 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                subView === 'structure'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : currentTheme.accentBadge
              } flex items-center gap-1`}>
                {subView === 'structure' ? (
                  <>
                    <ListTree className="w-3.5 h-3.5" />
                    <span>结构导读 · 论证脉络图解</span>
                  </>
                ) : (
                  <>
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>文章听读 · 全文精读</span>
                  </>
                )}
              </span>
              <span className="text-xs text-slate-400 font-mono">
                {subView === 'structure' ? '范式：“总—分—深—总”' : '原声双模试听 & 划词词典'}
              </span>
            </div>
            <h1 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading} tracking-tight font-display`}>
              {articleASTData.title}
            </h1>
          </div>

          {subView === 'structure' ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-xs font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 shrink-0 self-start sm:self-auto shadow-xs">
              <Sparkles className="w-3.5 h-3.5 text-indigo-500 animate-pulse" />
              <span>点击右侧层级纲要可瞬间定位段落并高亮对应色块</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/40 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/40 shrink-0 self-start sm:self-auto">
              <Sparkles className="w-3 h-3 text-indigo-500 animate-pulse" />
              <span>点段首 ▶ 播整段 · 点句播单句 · 长按任意词查语境词典</span>
            </div>
          )}
        </div>

        {/* Paragraphs Loop */}
        <div className="space-y-4 md:space-y-4.5">
          {articleASTData.content.map((paragraph) => {
            const stageMeta = PARAGRAPH_STAGE_MAP[paragraph.id];
            const isParagraphActive = subView === 'structure' && activeParagraphId === paragraph.id;
            const isStageActive = subView === 'structure' && stageMeta && activeStageId === stageMeta.stageId;

            // In structure mode, the entire border changes to the Stage's distinctive color!
            let cardBorderAndHighlightClass = `${currentTheme.cardBorder}`;
            let stageBadgeStyle = '';

            if (subView === 'structure' && stageMeta) {
              if (stageMeta.color === 'indigo') {
                stageBadgeStyle = 'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
                cardBorderAndHighlightClass = isParagraphActive
                  ? 'border-2 border-indigo-500 ring-4 ring-indigo-500/20 shadow-lg bg-indigo-50/20 dark:bg-indigo-950/20'
                  : isStageActive
                  ? 'border-2 border-indigo-400 dark:border-indigo-600 shadow-md bg-indigo-50/10 dark:bg-indigo-950/10'
                  : 'border border-indigo-200/80 dark:border-indigo-900/50 hover:border-indigo-400/80';
              } else if (stageMeta.color === 'amber') {
                stageBadgeStyle = 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
                cardBorderAndHighlightClass = isParagraphActive
                  ? 'border-2 border-amber-500 ring-4 ring-amber-500/25 shadow-lg bg-amber-50/25 dark:bg-amber-950/20'
                  : isStageActive
                  ? 'border-2 border-amber-400 dark:border-amber-600 shadow-md bg-amber-50/10 dark:bg-amber-950/10'
                  : 'border border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400/80';
              } else if (stageMeta.color === 'emerald') {
                stageBadgeStyle = 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
                cardBorderAndHighlightClass = isParagraphActive
                  ? 'border-2 border-emerald-500 ring-4 ring-emerald-500/20 shadow-lg bg-emerald-50/20 dark:bg-emerald-950/20'
                  : isStageActive
                  ? 'border-2 border-emerald-400 dark:border-emerald-600 shadow-md bg-emerald-50/10 dark:bg-emerald-950/10'
                  : 'border border-emerald-200/80 dark:border-emerald-900/50 hover:border-emerald-400/80';
              } else if (stageMeta.color === 'purple') {
                stageBadgeStyle = 'bg-purple-100 dark:bg-purple-950/80 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-800';
                cardBorderAndHighlightClass = isParagraphActive
                  ? 'border-2 border-purple-500 ring-4 ring-purple-500/20 shadow-lg bg-purple-50/20 dark:bg-purple-950/20'
                  : isStageActive
                  ? 'border-2 border-purple-400 dark:border-purple-600 shadow-md bg-purple-50/10 dark:bg-purple-950/10'
                  : 'border border-purple-200/80 dark:border-purple-900/50 hover:border-purple-400/80';
              }
            }

            return (
              <div
                key={paragraph.id}
                id={`paragraph-${paragraph.id}`}
                data-reading-paragraph
                onClick={() => {
                  if (subView === 'structure' && stageMeta) {
                    setActiveStageId(stageMeta.stageId);
                    setActiveParagraphId(paragraph.id);
                  }
                }}
                className={`p-3.5 md:p-4.5 ${currentTheme.cardBg} ${cardBorderAndHighlightClass} ${currentTheme.rounded} ${currentTheme.cardShadow} transition-all relative group`}
              >
                {/* Stage Header in Structure Mode */}
                {subView === 'structure' && stageMeta && (
                  <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-black/5 dark:border-white/10 text-xs">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-md font-mono font-bold border text-[11px] ${stageBadgeStyle}`}>
                        {stageMeta.stageNumber}
                      </span>
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {stageMeta.stageTitle}
                      </span>
                      {stageMeta.domain && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/5 text-slate-500 font-medium">
                          {stageMeta.domain}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-400">
                        {paragraph.id.toUpperCase()}
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-black/5 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                        {stageMeta.roleTag}
                      </span>
                    </div>
                  </div>
                )}

                {/* Sentences Flow inside Paragraph */}
                <div className={`${fontClass} ${currentTheme.textBody} transition-all`}>
                  {(() => {
                    const paraSentenceIds = paragraph.content.map((s) => s.id);
                    const isParaPlaying =
                      isAudioPlaying && Boolean(activeSentenceId && paraSentenceIds.includes(activeSentenceId));
                    return (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => handleParagraphPlayToggle(e, paraSentenceIds)}
                        aria-label={isParaPlaying ? '暂停播放本段' : '播放本段原声'}
                        title={isParaPlaying ? '暂停播放本段' : '点击播放整段原声'}
                        className={`inline-flex items-center justify-center align-middle mr-2 w-6 h-6 rounded-full border transition-all cursor-pointer ${
                          isParaPlaying
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-slate-100/90 dark:bg-slate-800/80 text-indigo-600 dark:text-indigo-400 border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:border-indigo-300'
                        }`}
                      >
                        {isParaPlaying ? (
                          <Pause className="w-3 h-3 fill-current" />
                        ) : (
                          <Play className="w-3 h-3 fill-current ml-0.5" />
                        )}
                      </button>
                    );
                  })()}

                  {paragraph.content.map((sentence) => {
                    const isActive = activeSentenceId === sentence.id;
                    const isAClass = aClassSentenceIds.has(sentence.id);
                    const fullSentenceText = sentence.content.map((c) => c.text).join('');

                    // A-class typical sentence styling
                    const sentenceStyleClass = isAClass
                      ? isActive
                        ? 'bg-emerald-200/90 dark:bg-emerald-900/60 ring-2 ring-emerald-500/80 text-emerald-950 dark:text-emerald-100 rounded px-1.5 py-0.5 shadow-sm'
                        : 'bg-emerald-100/70 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100 rounded px-1.5 py-0.5 hover:bg-emerald-200/60 dark:hover:bg-emerald-900/40'
                      : isActive
                      ? currentTheme.sentenceActive
                      : 'rounded px-1 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800/80';

                    return (
                      <span
                        key={sentence.id}
                        data-sentence-id={sentence.id}
                        data-current-sentence={isActive ? 'true' : undefined}
                        data-sentence-text={fullSentenceText}
                        onClick={() => handleSentenceSelect(sentence.id)}
                        className={`inline transition-all duration-150 my-0.5 cursor-pointer ${sentenceStyleClass}`}
                        title={isAClass ? 'A类典型句型（点击播句 · 长按查词）' : '点击播放本句 · 长按任意词查语境词典'}
                      >
                        {/* Active audio playing speaker indicator */}
                        {isActive && (
                          <span className="inline-flex items-center align-middle mr-1 text-indigo-600 dark:text-indigo-400">
                            <Volume2 className="w-3.5 h-3.5 inline animate-pulse" />
                          </span>
                        )}

                        {/* Sentence text chunks with marks */}
                        {sentence.content.map((chunk, cIndex) => {
                          const vocabMark = chunk.marks?.find((m) => m.type === 'vocab' || m.type === 'phrase');

                          if (vocabMark && vocabMark.ref) {
                            return (
                              <span
                                key={cIndex}
                                onClick={(e) => handleMarkClick(e, vocabMark.ref, 'vocab')}
                                className="border-b-2 border-indigo-600 dark:border-indigo-400 font-semibold cursor-pointer text-indigo-900 dark:text-indigo-200 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                                title="点击在右侧查看单词卡 · 长按查语境词典"
                              >
                                {renderWordTokens(chunk.text, `${sentence.id}-m${cIndex}`)}
                              </span>
                            );
                          }

                          return (
                            <React.Fragment key={cIndex}>
                              {renderWordTokens(chunk.text, `${sentence.id}-c${cIndex}`)}
                            </React.Fragment>
                          );
                        })}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Column: Context Deck OR Hierarchical Outline depending on subView */}
      <div className={`w-full ${subView === 'article' ? 'max-h-[36%]' : ''} ${sideBySide ? 'lg:max-h-full lg:w-[380px] xl:w-[420px]' : ''} p-4 md:p-6 overflow-y-auto space-y-4 bg-slate-100/60 dark:bg-slate-950/60 shrink-0`}>
        {subView === 'structure' ? (
          /* ======================================================== */
          /* 结构导读视图：单列“层级纲要”，融合“导图拓扑”各Stage色块，无第二列   */
          /* ======================================================== */
          <div className="space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-800/80">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <ListTree className="w-4 h-4 text-indigo-500" />
                <span>层级纲要 · 结构导读</span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                总—分—深—总
              </span>
            </div>

            {/* Quick Instruction Banner */}
            <div className="p-3 rounded-xl bg-gradient-to-r from-indigo-500/10 via-amber-500/10 to-purple-500/10 border border-slate-200 dark:border-slate-800 text-xs">
              <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 mb-1">
                <Target className="w-3.5 h-3.5 text-indigo-500" />
                <span>纲要与原文双向联动</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                点击下方任意论证节点，左侧文章将平滑滚动至对应段落，整块边框自动变幻为该 Stage 的专属主题色。
              </p>
            </div>

            {/* 4 Stage Color Blocks */}
            <div className="space-y-3">
              {OUTLINE_STAGES.map((stage) => {
                const isSelected = activeStageId === stage.id;

                // Color mappings based on stage.color
                let colorClasses = {
                  border: 'border-slate-200 dark:border-slate-800',
                  activeBorder: 'border-2 border-indigo-500 ring-2 ring-indigo-500/30 shadow-md bg-indigo-50/70 dark:bg-indigo-950/50',
                  badgeText: 'text-indigo-600 dark:text-indigo-400',
                  badgeBg: 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300',
                  btnBg: 'bg-indigo-600 text-white',
                  accentBorder: 'border-indigo-500',
                };

                if (stage.color === 'indigo') {
                  colorClasses = {
                    border: 'border-indigo-200 dark:border-indigo-800/80 hover:border-indigo-400 bg-white dark:bg-slate-900',
                    activeBorder: 'border-2 border-indigo-500 ring-2 ring-indigo-500/30 shadow-md bg-indigo-50/80 dark:bg-indigo-950/60',
                    badgeText: 'text-indigo-600 dark:text-indigo-400',
                    badgeBg: 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300',
                    btnBg: 'bg-indigo-600 text-white shadow-xs',
                    accentBorder: 'border-indigo-500',
                  };
                } else if (stage.color === 'amber') {
                  colorClasses = {
                    border: 'border-amber-200 dark:border-amber-800/80 hover:border-amber-400 bg-white dark:bg-slate-900',
                    activeBorder: 'border-2 border-amber-500 ring-2 ring-amber-500/30 shadow-md bg-amber-50/80 dark:bg-amber-950/60',
                    badgeText: 'text-amber-600 dark:text-amber-400',
                    badgeBg: 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300',
                    btnBg: 'bg-amber-500 text-white shadow-xs',
                    accentBorder: 'border-amber-500',
                  };
                } else if (stage.color === 'emerald') {
                  colorClasses = {
                    border: 'border-emerald-200 dark:border-emerald-800/80 hover:border-emerald-400 bg-white dark:bg-slate-900',
                    activeBorder: 'border-2 border-emerald-500 ring-2 ring-emerald-500/30 shadow-md bg-emerald-50/80 dark:bg-emerald-950/60',
                    badgeText: 'text-emerald-600 dark:text-emerald-400',
                    badgeBg: 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300',
                    btnBg: 'bg-emerald-600 text-white shadow-xs',
                    accentBorder: 'border-emerald-500',
                  };
                } else if (stage.color === 'purple') {
                  colorClasses = {
                    border: 'border-purple-200 dark:border-purple-800/80 hover:border-purple-400 bg-white dark:bg-slate-900',
                    activeBorder: 'border-2 border-purple-500 ring-2 ring-purple-500/30 shadow-md bg-purple-50/80 dark:bg-purple-950/60',
                    badgeText: 'text-purple-600 dark:text-purple-400',
                    badgeBg: 'bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-300',
                    btnBg: 'bg-purple-600 text-white shadow-xs',
                    accentBorder: 'border-purple-500',
                  };
                }

                return (
                  <div
                    key={stage.id}
                    onClick={() => handleStageSelect(stage.id)}
                    className={`p-3.5 md:p-4 rounded-2xl transition-all cursor-pointer border ${
                      isSelected ? colorClasses.activeBorder : colorClasses.border
                    }`}
                  >
                    {/* Top Row: Stage Number & Role Tag */}
                    <div className="flex items-center justify-between mb-1.5">
                      <span className={`text-xs font-mono font-bold ${colorClasses.badgeText} flex items-center gap-1`}>
                        <span className="w-2 h-2 rounded-full bg-current" />
                        <span>{stage.stageNumber}</span>
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-black/5 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                        {stage.roleTag}
                      </span>
                    </div>

                    {/* Stage Title and Heading */}
                    <h3 className="text-sm md:text-base font-bold text-slate-900 dark:text-white leading-tight">
                      {stage.title}
                    </h3>
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                      {stage.heading}
                    </div>

                    {/* Summary Description */}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                      {stage.description}
                    </p>

                    {/* Sub-items for Stage 02: Four Domain Examples */}
                    {stage.subItems && (
                      <div className="mt-3 pt-2.5 border-t border-amber-200/60 dark:border-amber-800/40 space-y-1.5">
                        <div className="text-[11px] font-bold text-amber-800 dark:text-amber-200 flex items-center justify-between">
                          <span>四大领域例证展开（点击直达段落）：</span>
                          <span className="text-[10px] font-mono opacity-80">4 段落排比</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {stage.subItems.map((sub) => {
                            const isSubActive = activeParagraphId === sub.paragraphId;
                            return (
                              <button
                                key={sub.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleStageSelect(stage.id, sub.paragraphId);
                                }}
                                className={`p-2 rounded-xl text-left transition-all border ${
                                  isSubActive
                                    ? 'bg-amber-500 text-white font-bold border-amber-500 shadow-sm'
                                    : 'bg-white/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-amber-200/60 dark:border-amber-800/40 hover:bg-amber-100/70 dark:hover:bg-amber-950/40'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-mono font-bold opacity-80">{sub.pLabel}</span>
                                  <span className="text-[10px] opacity-75">{sub.domain}</span>
                                </div>
                                <div className="text-xs font-semibold truncate mt-0.5">{sub.coreIdea}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Bottom Action Footer */}
                    <div className="mt-2.5 pt-2 border-t border-black/5 dark:border-white/5 flex items-center justify-between text-[11px]">
                      <span className="font-mono text-slate-400">
                        对应段落：{stage.paragraphIds.join(', ').toUpperCase()}
                      </span>
                      <span className={`font-semibold flex items-center gap-1 ${
                        isSelected ? colorClasses.badgeText : 'text-slate-400 group-hover:text-slate-600'
                      }`}>
                        {isSelected ? '已定位段落' : '点击定位'} &rarr;
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quick Flow Map Footer */}
            <div className={`p-3.5 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} space-y-2`}>
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between">
                <span>论证结构闭环全览</span>
                <span className="text-[10px] text-indigo-500 font-mono">P1~P7 完整论证</span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400 pt-1">
                <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-bold">
                  立论 (P1)
                </span>
                <span>&rarr;</span>
                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 font-bold">
                  证论 (P2–5)
                </span>
                <span>&rarr;</span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 font-bold">
                  深入 (P6)
                </span>
                <span>&rarr;</span>
                <span className="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 font-bold">
                  结论 (P7)
                </span>
              </div>

              {/* Navigation Quick Actions */}
              <div className="flex items-center gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-800/80">
                <button
                  onClick={() => onSubViewChange?.('article')}
                  className="flex-1 py-1.5 text-xs font-semibold rounded-lg bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20 text-slate-700 dark:text-slate-200 transition-all text-center flex items-center justify-center gap-1"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>切换文章听读</span>
                </button>
                <button
                  onClick={() => onSubViewChange?.('difficult')}
                  className="flex-1 py-1.5 text-xs font-semibold rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-all text-center"
                >
                  <span>难句精解 &rarr;</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* ======================================================== */
          /* 文章听读默认视图：词汇卡、仿写句型、词库快选、下一步脚手架        */
          /* ======================================================== */
          <>
            {/* Context Deck Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-800/80">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
                <span>智能学习侧边面板</span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                {Object.keys(vocabDictionary).length} 个核心词汇 · 3条典型句
              </span>
            </div>

            {/* Active Vocab Card or Quick Select */}
            {selectedVocab ? (
              <div>
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2 flex items-center justify-between">
                  <span>当前选中的生词释义</span>
                  <span className="text-[11px] text-indigo-500">点击其他生词可即时切换</span>
                </div>
                <VocabCard
                  vocab={selectedVocab}
                  theme={theme}
                  onPlaySentence={() => {
                    if (activeSentenceId) {
                      audioEngine.playSentence(activeSentenceId);
                    }
                  }}
                />
              </div>
            ) : (
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                点击正文中带下划线的生词即可在此呼出详细词汇卡片与发音
              </div>
            )}

            {/* Quick Typical Pattern Card Banner */}
            <div className={`p-4 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} space-y-2`}>
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span>✍️</span>
                  <span>A类典型句型仿写 (3句)</span>
                </div>
                <button
                  onClick={() => onNavigateView('patterns')}
                  className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline flex items-center"
                >
                  仿写训练台 &rarr;
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                原汁原味掌握 <code className="text-indigo-600 dark:text-indigo-400">While X, Y</code>、<code className="text-indigo-600 dark:text-indigo-400">not only... but also</code> 及分词结果状语结构。
              </p>
              <div className="grid grid-cols-3 gap-1.5 pt-1">
                {patternList.map((p, idx) => (
                  <button
                    key={p.id}
                    onClick={() => onNavigateView('patterns')}
                    className="p-2 rounded-lg bg-black/5 dark:bg-white/5 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-[11px] font-medium text-center transition-colors truncate"
                  >
                    句型 0{idx + 1}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Core Vocabulary Carousel / List */}
            <div className={`p-4 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder}`}>
              <div className="text-xs font-bold text-slate-900 dark:text-white mb-2.5 flex items-center justify-between">
                <span>📚 本文核心高频词库快速导航</span>
                <span className="text-[11px] text-slate-400">共 {Object.keys(vocabDictionary).length} 词</span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
                {Object.values(vocabDictionary).map((item) => {
                  const isSelected = selectedVocabRef === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setSelectedVocabRef(item.id)}
                      className={`px-2 py-1 rounded-md text-xs transition-all ${
                        isSelected
                          ? 'bg-indigo-600 text-white font-medium shadow-xs'
                          : 'bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {item.word}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Next Step Scaffolding Card */}
            <div className="p-3.5 rounded-xl bg-gradient-to-r from-indigo-500/10 via-purple-500/10 to-pink-500/10 border border-indigo-200 dark:border-indigo-800/40 text-xs">
              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mb-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>学习路线：结构导读与拓展练习</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400 text-[11px] leading-relaxed mb-2">
                建议前往<strong>结构导读</strong>理清全文“总—分—深—总”论证逻辑，或进入<strong>听力练习</strong>强化词汇盲听填空。
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onSubViewChange?.('structure')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg ${currentTheme.accentBtn} transition-all text-center flex items-center justify-center gap-1`}
                >
                  <ListTree className="w-3.5 h-3.5" />
                  <span>文章结构导读 &rarr;</span>
                </button>
                <button
                  onClick={() => onNavigateView('listening')}
                  className="flex-1 py-1.5 text-xs font-semibold rounded-lg bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20 text-slate-700 dark:text-slate-200 transition-all text-center"
                >
                  听力练习
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Context-aware Popup Dictionary */}
      {popupDictionary && (
        <ContextPopupDictionary
          word={popupDictionary.word}
          contextSentence={popupDictionary.contextSentence}
          position={popupDictionary.position}
          theme={theme}
          reducedMotion={reducedMotion}
          onClose={() => setPopupDictionary(null)}
          onSelectInDeck={handleOpenWordInDeck}
        />
      )}
    </div>
  );
};
