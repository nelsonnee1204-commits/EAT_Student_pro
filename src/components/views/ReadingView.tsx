/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ThemeStyle, VocabItem, DeviceType, ActiveView, ReadingSubView } from '../../types/article';
import { articleASTData, structureData, vocabDictionary, patternList, getSentenceTranslation } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { buildStructureIndex, StructureRoleColor } from '../../utils/structureTree';
import { VocabCard } from '../vocab/VocabCard';
import { StructureGuidePanel } from './StructureGuidePanel';
import { audioEngine } from '../../services/audioEngine';
import { speechEngine } from '../../services/vocabService';
import { ContextPopupDictionary } from '../dictionary/ContextPopupDictionary';
import { PopupPosition } from '../../types/dictionary';
import { dictionaryService } from '../../services/dictionaryService';
import { resolveVocabEntry } from '../../utils/vocabLookup';
import {
  BookOpen,
  Sparkles,
  ListTree,
  Languages,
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

function getParagraphRoleClasses(
  color: StructureRoleColor,
  isParagraphActive: boolean,
  isBranchActive: boolean
): { cardClass: string; roleTextClass: string } {
  switch (color) {
    case 'indigo':
      return {
        roleTextClass: 'text-indigo-700 dark:text-indigo-300',
        cardClass: isParagraphActive
          ? 'border-2 border-indigo-500 ring-4 ring-indigo-500/20 shadow-lg bg-indigo-50/20 dark:bg-indigo-950/20'
          : isBranchActive
            ? 'border-2 border-indigo-400/80 dark:border-indigo-500/80 shadow-md bg-indigo-50/10 dark:bg-indigo-950/10'
            : 'border border-indigo-200/80 dark:border-indigo-900/50 hover:border-indigo-400/80',
      };
    case 'amber':
      return {
        roleTextClass: 'text-amber-700 dark:text-amber-300',
        cardClass: isParagraphActive
          ? 'border-2 border-amber-500 ring-4 ring-amber-500/25 shadow-lg bg-amber-50/25 dark:bg-amber-950/20'
          : isBranchActive
            ? 'border-2 border-amber-400/80 dark:border-amber-500/80 shadow-md bg-amber-50/10 dark:bg-amber-950/10'
            : 'border border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400/80',
      };
    case 'emerald':
      return {
        roleTextClass: 'text-emerald-700 dark:text-emerald-300',
        cardClass: isParagraphActive
          ? 'border-2 border-emerald-500 ring-4 ring-emerald-500/20 shadow-lg bg-emerald-50/20 dark:bg-emerald-950/20'
          : isBranchActive
            ? 'border-2 border-emerald-400/80 dark:border-emerald-500/80 shadow-md bg-emerald-50/10 dark:bg-emerald-950/10'
            : 'border border-emerald-200/80 dark:border-emerald-900/50 hover:border-emerald-400/80',
      };
    case 'purple':
      return {
        roleTextClass: 'text-purple-700 dark:text-purple-300',
        cardClass: isParagraphActive
          ? 'border-2 border-purple-500 ring-4 ring-purple-500/20 shadow-lg bg-purple-50/20 dark:bg-purple-950/20'
          : isBranchActive
            ? 'border-2 border-purple-400/80 dark:border-purple-500/80 shadow-md bg-purple-50/10 dark:bg-purple-950/10'
            : 'border border-purple-200/80 dark:border-purple-900/50 hover:border-purple-400/80',
      };
  }
}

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
  const sideBySide = device === 'pad' || device === 'responsive';
  const readingPaneRef = useRef<HTMLDivElement>(null);
  const previousParagraphRef = useRef<Element | null>(null);
  const [selectedVocabRef, setSelectedVocabRef] = useState<string | null>('voc_retention');
  const [vocabPronounceNonce, setVocabPronounceNonce] = useState(0);
  const [popupDictionary, setPopupDictionary] = useState<{
    word: string;
    contextSentence?: string;
    position: PopupPosition;
  } | null>(null);

  // Track audio status for paragraph play/pause button state
  const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(() => audioEngine.getState().status === 'playing');
  const [paragraphSentenceId, setParagraphSentenceId] = useState(() => audioEngine.getState().paragraphStartSentenceId);
  const [audioError, setAudioError] = useState<string | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const longPressFiredRef = useRef<boolean>(false);

  const structureIndex = useMemo(
    () => buildStructureIndex(structureData, articleASTData),
    [articleASTData, structureData]
  );

  // Structure navigation state synced dynamically with active article
  const [activeNodeId, setActiveNodeId] = useState<string>(() => structureIndex.defaultNodeId);
  const [activeParagraphId, setActiveParagraphId] = useState<string>(() => structureIndex.defaultParagraphId);

  useEffect(() => {
    setActiveNodeId(structureIndex.defaultNodeId);
    setActiveParagraphId(structureIndex.defaultParagraphId);
  }, [articleASTData.articleId, structureData?.resourceId]);

  // Text size classes
  const fontClass = textSize === 'sm' ? 'text-sm md:text-base leading-relaxed' : textSize === 'lg' ? 'text-lg md:text-xl leading-loose' : 'text-base md:text-lg leading-relaxed';

  const selectedVocab: VocabItem | null = selectedVocabRef
    ? resolveVocabEntry(vocabDictionary, { ref: selectedVocabRef })?.item || null
    : null;

  useEffect(() => {
    const unsub = audioEngine.subscribe((state) => {
      setIsAudioPlaying(state.status === 'playing');
      setParagraphSentenceId(state.paragraphStartSentenceId);
      setAudioError(state.status === 'error' ? state.statusMessage : null);
    });
    return () => {
      unsub();
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  // Auto-sync active paragraph and tree node when active sentence changes (e.g. during audio playback)
  useEffect(() => {
    if (!activeSentenceId) return;
    const parentPara = articleASTData.content.find((p) =>
      p.content.some((s) => s.id === activeSentenceId)
    );
    if (parentPara) {
      setActiveParagraphId(parentPara.id);
      const paraMeta = structureIndex.paragraphMetaMap[parentPara.id];
      if (paraMeta) {
        setActiveNodeId(paraMeta.nodeId);
      }
    }
  }, [activeSentenceId, structureIndex]);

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
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    onSentenceClick(sentenceId);
    audioEngine.playSentence(sentenceId);
  };

  const handleParagraphPlayToggle = (e: React.MouseEvent, firstId: string, lastId: string) => {
    e.stopPropagation();
    speechEngine.stop();
    if (paragraphSentenceId === firstId) {
      audioEngine.pause();
      return;
    }
    void audioEngine.playParagraphRange(firstId, lastId);
  };

  const triggerVocabAutoPronounce = (wordText: string, vocabId?: string) => {
    if (audioEngine.getState().status === 'playing') {
      audioEngine.pause();
    }
    setVocabPronounceNonce((n) => n + 1);
    void speechEngine.speak(wordText, 1.0, vocabId ? { vocabId } : undefined);
  };

  const handleMarkClick = (e: React.MouseEvent, markRef: string, markType: string, surfaceText?: string) => {
    e.stopPropagation();
    if (markType === 'vocab' || markType === 'phrase') {
      const resolved = resolveVocabEntry(vocabDictionary, { ref: markRef, surfaceText });
      setSelectedVocabRef(resolved ? resolved.key : markRef);
      const wordToSpeak = resolved?.item.word || surfaceText || '';
      if (wordToSpeak) {
        triggerVocabAutoPronounce(wordToSpeak, resolved?.item.id);
      }
    } else if (markType === 'pattern') {
      onNavigateView('patterns');
    }
  };

  // Scroll to paragraph and set active
  const scrollToParagraph = (paragraphId: string) => {
    const el = document.getElementById(`paragraph-${paragraphId}`);
    if (el) {
      el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }
  };

  const handleStructureNodeSelect = (nodeId: string, preferredParagraphId?: string) => {
    setActiveNodeId(nodeId);
    const entry = structureIndex.nodesById[nodeId];
    const targetPid =
      preferredParagraphId ||
      entry?.paragraphIds[0] ||
      structureIndex.defaultParagraphId;
    setActiveParagraphId(targetPid);
    scrollToParagraph(targetPid);
  };

  const openDictionaryForWordElement = (wordEl: HTMLElement) => {
    const rawWord = wordEl.getAttribute('data-dict-word') || wordEl.textContent || '';
    const clean = dictionaryService.cleanWord(rawWord);
    if (!clean || clean.length > 45 || !/[a-zA-Z]/.test(clean)) {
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
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  };

  const handleReadingPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    clearLongPressTimer();
    if (!e.isPrimary || e.button !== 0) return;
    longPressFiredRef.current = false;
    const wordEl = (e.target as HTMLElement).closest<HTMLElement>('[data-dict-word]');
    if (!wordEl) return;

    pressOriginRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      clearLongPressTimer();
      if (!wordEl.isConnected) return;
      longPressFiredRef.current = true;
      openDictionaryForWordElement(wordEl);
    }, 500);
  };

  const handleReadingPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const press = pressOriginRef.current;
    if (press?.pointerId === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) {
      clearLongPressTimer();
    }
  };

  const handleWordDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const wordEl = (e.target as HTMLElement).closest<HTMLElement>('[data-dict-word]');
    if (wordEl) openDictionaryForWordElement(wordEl);
  };

  const renderWordTokens = (text: string, prefixKey: string) => {
    const parts = text.split(/([a-zA-Z]+(?:['’–-][a-zA-Z]+)*)/g);
    return parts.map((part, idx) => (
      /^[a-zA-Z]/.test(part)
        ? <span key={`${prefixKey}-w${idx}`} data-dict-word={part}>{part}</span>
        : <React.Fragment key={`${prefixKey}-t${idx}`}>{part}</React.Fragment>
    ));
  };

  const handleOpenWordInDeck = (word: string) => {
    const resolved = resolveVocabEntry(vocabDictionary, { surfaceText: word });
    if (resolved) {
      setSelectedVocabRef(resolved.key);
      triggerVocabAutoPronounce(resolved.item.word, resolved.item.id);
    }
  };

  const aClassSentenceIds = new Set(
    patternList.map((p) => p.sourceSentenceId).filter(Boolean)
  );
  const activeTranslation = getSentenceTranslation(activeSentenceId);

  return (
    <div className={`min-h-0 min-w-0 w-full flex-1 flex flex-col ${sideBySide ? 'lg:flex-row' : ''} overflow-hidden`}>
      {/* Left/Main Column: Article AST Reading Panel (suppresses iOS/iPadOS selection callout bar) */}
      <div
        ref={readingPaneRef}
        onPointerDown={handleReadingPointerDown}
        onPointerMove={handleReadingPointerMove}
        onPointerUp={clearLongPressTimer}
        onPointerCancel={clearLongPressTimer}
        onPointerLeave={clearLongPressTimer}
        onClickCapture={(event) => {
          if (event.detail > 0 && longPressFiredRef.current) {
            longPressFiredRef.current = false;
            event.stopPropagation();
          }
        }}
        onDoubleClick={handleWordDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        className={`eat-reading-no-callout min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-6 space-y-4 md:space-y-5 max-w-4xl ${device === 'pad' ? 'border-r border-slate-200/60 dark:border-slate-800/80' : ''}`}
      >
        {/* Article Headline & Mode Header */}
        <div className="pb-3 border-b border-slate-200/60 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-300">
                {subView === 'structure' ? (
                  <>
                    <ListTree className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>结构导读 · 论证脉络图解</span>
                  </>
                ) : (
                  <>
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>文章听读 · 全文精读</span>
                  </>
                )}
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                {subView === 'structure' ? structureIndex.paradigmLabel : '原声双模试听 & 划词词典'}
              </span>
            </div>
            <h1 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading} tracking-tight font-display`}>
              {articleASTData.title}
            </h1>
          </div>

          {subView === 'structure' ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50/90 dark:bg-indigo-950/60 text-xs font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 shrink-0 self-start sm:self-auto">
              <span>点击右侧导览节点可同步定位并高亮段落</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/40 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/40 shrink-0 self-start sm:self-auto">
              <Sparkles className="w-3 h-3 text-indigo-500" aria-hidden="true" />
              <span>点段首 ▶ 播整段 · 长按单词查语境词典</span>
            </div>
          )}
        </div>

        {audioError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-300">{audioError}</p>}

        {/* Paragraphs Loop */}
        <div className="space-y-4 md:space-y-4.5">
          {articleASTData.content.map((paragraph) => {
            const firstId = paragraph.content[0]?.id;
            const lastId = paragraph.content.at(-1)?.id;
            const paragraphRange = firstId && lastId ? audioEngine.getParagraphRange(firstId, lastId) : null;
            const isParagraphPlaying = paragraphSentenceId === firstId;
            const paraMeta = structureIndex.paragraphMetaMap[paragraph.id];
            const activeNodeParagraphIds = structureIndex.nodesById[activeNodeId]?.paragraphIds ?? [];
            const isParagraphActive = subView === 'structure' && activeParagraphId === paragraph.id;
            const isBranchActive =
              subView === 'structure' &&
              (activeNodeParagraphIds.includes(paragraph.id) ||
                (paraMeta && structureIndex.nodesById[activeNodeId]?.branchId === paraMeta.branchId));

            const roleVisual =
              subView === 'structure' && paraMeta
                ? getParagraphRoleClasses(paraMeta.roleMeta.color, isParagraphActive, Boolean(isBranchActive))
                : null;

            return (
              <div
                key={paragraph.id}
                id={`paragraph-${paragraph.id}`}
                data-reading-paragraph
                onClick={() => {
                  if (subView === 'structure' && paraMeta) {
                    setActiveParagraphId(paragraph.id);
                    setActiveNodeId(paraMeta.nodeId);
                  }
                }}
                className={`p-3.5 md:p-4.5 ${currentTheme.cardBg} ${
                  roleVisual ? roleVisual.cardClass : currentTheme.cardBorder
                } ${currentTheme.rounded} ${currentTheme.cardShadow} transition-all relative group ${
                  subView === 'structure' ? 'cursor-pointer' : ''
                }`}
              >
                {/* Dynamic Structure Header in Structure Mode */}
                {subView === 'structure' && paraMeta && roleVisual && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-black/5 dark:border-white/10 text-xs tabular-nums">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`font-mono font-bold ${roleVisual.roleTextClass}`}>
                        {paraMeta.paragraphCode}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className={`font-semibold ${roleVisual.roleTextClass}`}>
                        {paraMeta.roleMeta.zhLabel}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {paraMeta.structureRole}
                      </span>
                      {paraMeta.parentLabel && (
                        <>
                          <span className="text-slate-400" aria-hidden="true">/</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {paraMeta.parentLabel}
                          </span>
                        </>
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      {paraMeta.roleMeta.enTag}
                    </span>
                  </div>
                )}

                {/* Sentences Flow inside Paragraph */}
                <div className={`${fontClass} ${currentTheme.textBody} transition-all`}>
                  {firstId && lastId && (
                    <button
                      type="button"
                      onClick={(e) => handleParagraphPlayToggle(e, firstId, lastId)}
                      disabled={!paragraphRange}
                      aria-label={isParagraphPlaying ? '暂停播放本段' : '播放本段原声'}
                      title={!paragraphRange ? '本段暂无完整音频边界' : isParagraphPlaying ? '暂停播放本段' : '播放本段原声'}
                      className={`inline-flex h-8 w-8 items-center justify-center align-middle mr-2 rounded-full border transition-colors enabled:cursor-pointer disabled:opacity-40 ${
                        isParagraphPlaying
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-100/90 dark:bg-slate-800/80 text-indigo-600 dark:text-indigo-400 border-slate-200 dark:border-slate-700 enabled:hover:bg-indigo-50 dark:enabled:hover:bg-indigo-950/60'
                      }`}
                    >
                      {isParagraphPlaying
                        ? <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        : <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />}
                    </button>
                  )}

                  {paragraph.content.map((sentence) => {
                    const isActive = activeSentenceId === sentence.id;
                    const isAClass = aClassSentenceIds.has(sentence.id);
                    const fullSentenceText = sentence.content.map((c) => c.text).join('');

                    // Active playing sentence uses prominent light green; marked sentences use clean light blue
                    const sentenceStyleClass = isActive
                      ? `rounded px-1.5 py-0.5 ${currentTheme.sentenceActive}`
                      : isAClass
                      ? `rounded px-1.5 py-0.5 ${currentTheme.patternHighlight}`
                      : 'rounded px-1 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800/80';

                    return (
                      <span
                        key={sentence.id}
                        data-sentence-id={sentence.id}
                        data-current-sentence={isActive ? 'true' : undefined}
                        data-sentence-text={fullSentenceText}
                        onClick={subView === 'structure' ? () => handleSentenceSelect(sentence.id) : undefined}
                        className={`inline transition-colors duration-150 my-0.5 ${subView === 'structure' ? 'cursor-pointer' : ''} ${sentenceStyleClass}`}
                        title={subView === 'structure' ? '点击播放本句 · 长按查词' : undefined}
                      >
                        {/* Sentence text chunks with marks */}
                        {sentence.content.map((chunk, cIndex) => {
                          const vocabMark = chunk.marks?.find((m) => m.type === 'vocab' || m.type === 'phrase');

                          if (vocabMark && vocabMark.ref) {
                            return (
                              <span
                                key={cIndex}
                                onClick={(e) => handleMarkClick(e, vocabMark.ref, vocabMark.type, chunk.text)}
                                className={currentTheme.vocabHighlight}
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

      {/* Right Column: Context Deck OR Unified Dynamic Mindmap Structure Guide */}
      <div className={`w-full ${subView === 'article' ? 'max-h-[36%]' : 'max-h-[44%]'} ${sideBySide ? 'lg:max-h-full lg:w-[400px] xl:w-[440px] lg:border-l border-t lg:border-t-0 border-slate-200/70 dark:border-slate-800/80' : 'border-t border-slate-200/70 dark:border-slate-800/80'} p-4 md:p-6 overflow-y-auto space-y-4 bg-slate-100/60 dark:bg-slate-950/60 shrink-0`}>
        {subView === 'structure' ? (
          <StructureGuidePanel
            theme={theme}
            structureIndex={structureIndex}
            activeNodeId={activeNodeId}
            activeParagraphId={activeParagraphId}
            totalParagraphs={articleASTData.content.length}
            onSelectNode={handleStructureNodeSelect}
            onSwitchToReading={() => onSubViewChange?.('article')}
            onSwitchToDifficult={() => onSubViewChange?.('difficult')}
          />
        ) : (
          /* ======================================================== */
          /* 文章听读默认视图：智学面板（精简词汇卡 + 实时单句中文翻译）        */
          /* ======================================================== */
          <>
            {/* Context Deck Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-800/80">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
                <span>智学面板</span>
              </div>
            </div>

            {/* Active Vocab Card */}
            {selectedVocab ? (
              <VocabCard
                vocab={selectedVocab}
                theme={theme}
                pronounceNonce={vocabPronounceNonce}
              />
            ) : (
              <div className={`p-6 ${currentTheme.rounded} ${currentTheme.cardBg} border ${currentTheme.cardBorder} text-center text-xs ${currentTheme.textMuted}`}>
                点击正文中加粗高亮的生词或词组，即可在右侧展示词卡并自动朗读一遍
              </div>
            )}

            {/* Live Sentence-Level Chinese Translation Card */}
            <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-2.5`}>
              <div className="flex items-center justify-between">
                <div className={`text-xs font-bold ${currentTheme.textHeading} flex items-center gap-1.5`}>
                  <Languages className="w-4 h-4 text-indigo-500" />
                  <span>中文翻译</span>
                </div>
                {activeSentenceId && (
                  <span className={`text-[11px] font-mono ${currentTheme.textMuted}`}>
                    {activeSentenceId.toUpperCase()}
                  </span>
                )}
              </div>

              {activeTranslation ? (
                <div>
                  <p className={`text-sm leading-relaxed ${currentTheme.textHeading}`}>
                    {activeTranslation.translation}
                  </p>
                  {activeTranslation.literalNote && (
                    <p className={`mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-800/80 text-xs leading-relaxed ${currentTheme.textMuted}`}>
                      {activeTranslation.literalNote}
                    </p>
                  )}
                </div>
              ) : (
                <p className={`text-xs leading-relaxed ${currentTheme.textMuted}`}>
                  {activeSentenceId
                    ? '当前教案暂未提供该句的中文译文。'
                    : '播放音频或选择句子后，此处将实时显示对应中文翻译。'}
                </p>
              )}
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
