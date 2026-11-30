/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  ArrowRight,
  Download,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileAudio,
  MessageSquareText,
} from 'lucide-react';
import {
  DifficultSentence,
  ThemeStyle,
  ThreeLayerBackboneNode,
  ThreeLayerBackboneRole,
  ThreeLayerModifier,
  ThreeLayerModifierKind,
  ThreeLayerClauseTokenRole,
} from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import { allowsBrowserSpeechSynthesis, cancelBrowserSpeech, getBrowserSpeechSynthesis } from '../../services/platform';
import {
  estimateNarrationDurationMs,
  getSpeechSynthesisRate,
  NarrationPaceMode,
  parseNarrationSpeechChunks,
} from '../../utils/narrationSpeech';
import {
  calibrateDifficultSentenceWithAudio,
  formatCalloutAnnotationLines,
} from '../../utils/difficultNarrationScript';
import { probeAudioDurationMs, triggerBlobDownload } from '../../utils/workbenchExport';

interface ThreeLayerSentencePlayerProps {
  sentence: DifficultSentence;
  theme: ThemeStyle;
  reducedMotion?: boolean;
  onStopExternalAudio?: () => void;
}

interface SegmentArc {
  id: string;
  d: string;
  color: string;
  dashed: boolean;
  labelX: number;
  labelY: number;
  label: string;
  curveBottomY: number;
}

interface CalloutLayout {
  left: number;
  top: number;
  arrowLeft: number;
  placement: 'above' | 'below';
  reserveTop: number;
  reserveBottom: number;
}

const BACKBONE_REST_STYLE: Record<
  ThreeLayerBackboneRole,
  { badge: string; box: string; deepBox: string; text: string }
> = {
  S: {
    badge: 'S 主语',
    box: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400/80 text-emerald-950 dark:text-emerald-100',
    deepBox: 'bg-emerald-700 dark:bg-emerald-600 border-emerald-800 dark:border-emerald-400 text-white shadow-lg',
    text: 'text-emerald-700 dark:text-emerald-300',
  },
  V: {
    badge: 'V 谓语',
    box: 'bg-sky-50 dark:bg-sky-950/50 border-sky-400/80 text-sky-950 dark:text-sky-100',
    deepBox: 'bg-sky-700 dark:bg-sky-600 border-sky-800 dark:border-sky-400 text-white shadow-lg',
    text: 'text-sky-700 dark:text-sky-300',
  },
  O: {
    badge: 'O 宾语',
    box: 'bg-rose-50 dark:bg-rose-950/50 border-rose-400/80 text-rose-950 dark:text-rose-100',
    deepBox: 'bg-rose-700 dark:bg-rose-600 border-rose-800 dark:border-rose-400 text-white shadow-lg',
    text: 'text-rose-700 dark:text-rose-300',
  },
  C: {
    badge: 'C 表/补语',
    box: 'bg-teal-50 dark:bg-teal-950/50 border-teal-400/80 text-teal-950 dark:text-teal-100',
    deepBox: 'bg-teal-700 dark:bg-teal-600 border-teal-800 dark:border-teal-400 text-white shadow-lg',
    text: 'text-teal-700 dark:text-teal-300',
  },
  LINK: {
    badge: '比较/连系',
    box: 'bg-slate-100 dark:bg-slate-800 border-slate-400 text-slate-900 dark:text-slate-100',
    deepBox: 'bg-slate-800 dark:bg-slate-600 border-slate-900 dark:border-slate-400 text-white shadow-lg',
    text: 'text-slate-600 dark:text-slate-300',
  },
};

const MODIFIER_STYLE: Record<
  ThreeLayerModifierKind,
  { short: string; stroke: string; lightBox: string; deepBox: string; badge: string }
> = {
  attributive: {
    short: '定语',
    stroke: '#d97706',
    lightBox: 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-400/80 text-amber-950 dark:text-amber-100',
    deepBox: 'bg-amber-700 dark:bg-amber-600 border-amber-900 dark:border-amber-300 text-white shadow-xl',
    badge: 'text-amber-700 dark:text-amber-300',
  },
  adverbial: {
    short: '状语',
    stroke: '#4f46e5',
    lightBox: 'bg-indigo-50/90 dark:bg-indigo-950/40 border-indigo-400/80 text-indigo-950 dark:text-indigo-100',
    deepBox: 'bg-indigo-700 dark:bg-indigo-600 border-indigo-900 dark:border-indigo-300 text-white shadow-xl',
    badge: 'text-indigo-700 dark:text-indigo-300',
  },
  complement: {
    short: '补语',
    stroke: '#0d9488',
    lightBox: 'bg-teal-50/90 dark:bg-teal-950/40 border-teal-400/80 text-teal-950 dark:text-teal-100',
    deepBox: 'bg-teal-700 dark:bg-teal-600 border-teal-900 dark:border-teal-300 text-white shadow-xl',
    badge: 'text-teal-700 dark:text-teal-300',
  },
  appositive: {
    short: '同位语',
    stroke: '#0284c7',
    lightBox: 'bg-sky-50/90 dark:bg-sky-950/40 border-sky-400/80 text-sky-950 dark:text-sky-100',
    deepBox: 'bg-sky-700 dark:bg-sky-600 border-sky-900 dark:border-sky-300 text-white shadow-xl',
    badge: 'text-sky-700 dark:text-sky-300',
  },
  parenthetical: {
    short: '插入状语',
    stroke: '#9333ea',
    lightBox: 'bg-purple-50/90 dark:bg-purple-950/40 border-purple-400/80 text-purple-950 dark:text-purple-100',
    deepBox: 'bg-purple-700 dark:bg-purple-600 border-purple-900 dark:border-purple-300 text-white shadow-xl',
    badge: 'text-purple-700 dark:text-purple-300',
  },
  discourse: {
    short: '转折连接',
    stroke: '#64748b',
    lightBox: 'bg-slate-100 dark:bg-slate-800 border-slate-400 text-slate-900 dark:text-slate-100',
    deepBox: 'bg-slate-700 dark:bg-slate-600 border-slate-900 dark:border-slate-300 text-white shadow-xl',
    badge: 'text-slate-600 dark:text-slate-300',
  },
};

const CLAUSE_TOKEN_STYLE: Record<ThreeLayerClauseTokenRole, { tag: string; box: string }> = {
  CONN: {
    tag: '引导词',
    box: 'bg-purple-50 dark:bg-purple-950/60 border-purple-300 dark:border-purple-700 text-purple-900 dark:text-purple-100',
  },
  S: {
    tag: 'S 主语',
    box: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-100',
  },
  V: {
    tag: 'V 谓语',
    box: 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-100',
  },
  O: {
    tag: 'O 宾语',
    box: 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-100',
  },
  C: {
    tag: 'C 表/补',
    box: 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 text-teal-900 dark:text-teal-100',
  },
  ADV: {
    tag: '状语',
    box: 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100',
  },
  ATTR: {
    tag: '定语',
    box: 'bg-orange-50 dark:bg-orange-950/60 border-orange-300 dark:border-orange-700 text-orange-900 dark:text-orange-100',
  },
};

const MACRO_STAGES: { stage: 1 | 2 | 3 | 4; label: string }[] = [
  { stage: 1, label: '1. 抓主干' },
  { stage: 2, label: '2. 挂修饰' },
  { stage: 3, label: '3. 逐段拆解' },
  { stage: 4, label: '4. 合拢顺译' },
];

function formatSecShort(ms: number): string {
  const clamped = Math.max(0, ms);
  const secs = Math.floor(clamped / 1000);
  const tenths = Math.floor((clamped % 1000) / 100);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}

function formatSrtTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const h = Math.floor(clamped / 3600000);
  const m = Math.floor((clamped % 3600000) / 60000);
  const s = Math.floor((clamped % 60000) / 1000);
  const rem = clamped % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(rem).padStart(3, '0')}`;
}

export const ThreeLayerSentencePlayer: React.FC<ThreeLayerSentencePlayerProps> = ({
  sentence,
  theme,
  reducedMotion = false,
  onStopExternalAudio,
}) => {
  const baseAnalysis = sentence.threeLayerAnalysis;
  const currentTheme = themeMap[theme];

  // Local external .m4a calibration & preview override (preserves external .m4a sync workflow)
  const [calibratedSentence, setCalibratedSentence] = useState<DifficultSentence | null>(null);
  const localBlobUrlRef = useRef<string | null>(null);
  const localAudioInputRef = useRef<HTMLInputElement | null>(null);
  const [calibratingLocalAudio, setCalibratingLocalAudio] = useState(false);

  const effectiveSentence = calibratedSentence || sentence;
  const analysis = effectiveSentence.threeLayerAnalysis || baseAnalysis;

  const hasNarration = Boolean(analysis?.narrationAudio?.url) || allowsBrowserSpeechSynthesis();
  const steps = analysis?.walkthroughSteps || [];
  const [activeStepIndex, setActiveStepIndex] = useState<number>(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [voiceEnabled, setVoiceEnabled] = useState(hasNarration);
  const [speechPace, setSpeechPace] = useState<NarrationPaceMode>('slow');
  const [hoveredSegmentId, setHoveredSegmentId] = useState<string | null>(null);
  const [stepProgress, setStepProgress] = useState<number>(0);
  const [failedAudioUrl, setFailedAudioUrl] = useState<string | null>(null);
  const [showAnchoredCallout, setShowAnchoredCallout] = useState<boolean>(true);

  // Refs for measuring segment-to-segment SVG connector arcs & floating anchored callout
  const stripAreaRef = useRef<HTMLDivElement | null>(null);
  const segmentRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const calloutRef = useRef<HTMLDivElement | null>(null);
  const [segmentArcs, setSegmentArcs] = useState<SegmentArc[]>([]);
  const [calloutLayout, setCalloutLayout] = useState<CalloutLayout>({
    left: 0,
    top: 8,
    arrowLeft: 48,
    placement: 'above',
    reserveTop: 0,
    reserveBottom: 0,
  });

  // Audio / timeline refs
  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const playSessionRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const chunkTimerRef = useRef<number | null>(null);
  const progressRafRef = useRef<number | null>(null);

  const currentStep = steps[activeStepIndex] || steps[0];
  const currentStage = currentStep?.stage || 1;

  const backboneBySegment = useMemo(() => {
    const map = new Map<string, ThreeLayerBackboneNode>();
    analysis?.backbone.nodes.forEach((n) => map.set(n.segmentId, n));
    return map;
  }, [analysis]);

  const modifierBySegment = useMemo(() => {
    const map = new Map<string, ThreeLayerModifier>();
    analysis?.modifiers.forEach((m) => {
      m.segmentIds.forEach((segId) => map.set(segId, m));
    });
    return map;
  }, [analysis]);

  // Precompute calibrated [startMs, endMs] windows for every step
  const rawAudioUrl = analysis?.narrationAudio?.url;
  const hasBakedAudio = Boolean(rawAudioUrl && failedAudioUrl !== rawAudioUrl);
  const calibratedWindows = useMemo(() => {
    let cursor = 0;
    return steps.map((st) => {
      const hasExplicit =
        typeof st.startMs === 'number' && typeof st.endMs === 'number' && st.endMs > st.startMs;
      const explicitDuration = hasExplicit ? (st.endMs as number) - (st.startMs as number) : 0;

      let duration: number;
      if (hasBakedAudio && hasExplicit) {
        duration = explicitDuration;
      } else {
        const estimated = estimateNarrationDurationMs(st.narrationText, speechPace);
        if (speechPace === 'slow') {
          duration = hasExplicit ? Math.max(explicitDuration, estimated) : estimated;
        } else {
          duration = hasExplicit
            ? Math.max(3600, Math.min(explicitDuration, Math.max(estimated, Math.round(explicitDuration * 0.72))))
            : estimated;
        }
      }

      const startMs = hasBakedAudio && hasExplicit ? (st.startMs as number) : cursor;
      const endMs = hasBakedAudio && hasExplicit ? (st.endMs as number) : cursor + duration;
      cursor = endMs;
      return { startMs, endMs, duration };
    });
  }, [steps, hasBakedAudio, speechPace]);

  const totalDurationMs =
    calibratedWindows.length > 0 ? calibratedWindows[calibratedWindows.length - 1].endMs : 0;

  const activeClauseDetail = useMemo(() => {
    if (!analysis || currentStage !== 3) return null;
    if (currentStep?.focusClauseId) {
      return analysis.clauseDetails.find((c) => c.id === currentStep.focusClauseId) || null;
    }
    return null;
  }, [analysis, currentStage, currentStep]);

  // Identify active modifiers and their modified target (antecedent/head) segments in Stage 3
  const stage3ActiveModifiers = useMemo(() => {
    if (!analysis || currentStage !== 3 || !currentStep) return [] as ThreeLayerModifier[];
    const matched = new Map<string, ThreeLayerModifier>();
    if (activeClauseDetail?.modifierId) {
      const byDetail = analysis.modifiers.find((m) => m.id === activeClauseDetail.modifierId);
      if (byDetail) matched.set(byDetail.id, byDetail);
    }
    (currentStep.highlightModifierIds || []).forEach((mid) => {
      const found = analysis.modifiers.find((m) => m.id === mid);
      if (found) matched.set(found.id, found);
    });
    const focusIds = new Set(currentStep.focusSegmentIds || []);
    analysis.modifiers.forEach((m) => {
      if (m.segmentIds.some((sid) => focusIds.has(sid))) {
        matched.set(m.id, m);
      }
    });
    return Array.from(matched.values());
  }, [analysis, currentStage, currentStep, activeClauseDetail]);

  const stage3TargetSegIds = useMemo(() => {
    const focusIds = new Set(currentStep?.focusSegmentIds || []);
    const targets = new Set<string>();
    stage3ActiveModifiers.forEach((mod) => {
      if (mod.targetSegmentId && !focusIds.has(mod.targetSegmentId)) {
        targets.add(mod.targetSegmentId);
      }
    });
    return targets;
  }, [stage3ActiveModifiers, currentStep]);

  const isSilentAnnotationMode = showAnchoredCallout && (!hasBakedAudio || !voiceEnabled);

  const stopNarration = useCallback(() => {
    playSessionRef.current += 1;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (chunkTimerRef.current !== null) {
      window.clearTimeout(chunkTimerRef.current);
      chunkTimerRef.current = null;
    }
    if (progressRafRef.current !== null) {
      window.cancelAnimationFrame(progressRafRef.current);
      progressRafRef.current = null;
    }
    activeUtteranceRef.current = null;
    if (narrationAudioRef.current) {
      try {
        narrationAudioRef.current.pause();
      } catch {}
    }
    cancelBrowserSpeech();
    setStepProgress(0);
  }, []);

  // Reset when switching sentence tab
  useEffect(() => {
    stopNarration();
    setIsAutoPlaying(false);
    setActiveStepIndex(0);
    setHoveredSegmentId(null);
    setFailedAudioUrl(null);
    setCalibratedSentence(null);
    if (localBlobUrlRef.current) {
      URL.revokeObjectURL(localBlobUrlRef.current);
      localBlobUrlRef.current = null;
    }
    return () => {
      stopNarration();
      if (localBlobUrlRef.current) {
        URL.revokeObjectURL(localBlobUrlRef.current);
        localBlobUrlRef.current = null;
      }
    };
  }, [sentence.id, stopNarration]);

  // Draw clean curved arcs between modifier segments and their target anchor segment in Stage 2 & Stage 3
  const recomputeSegmentArcsAndCallout = useCallback(() => {
    if (!analysis || !stripAreaRef.current) {
      setSegmentArcs([]);
      return;
    }
    const containerRect = stripAreaRef.current.getBoundingClientRect();
    const arcs: SegmentArc[] = [];

    const modsToDraw =
      currentStage === 2
        ? analysis.modifiers
        : currentStage === 3
        ? stage3ActiveModifiers
        : [];

    let arcOrder = 0;
    modsToDraw.forEach((mod) => {
      if (!mod.targetSegmentId) return;
      const sourceSegId = mod.segmentIds[0];
      const sourceEl = sourceSegId ? segmentRefs.current[sourceSegId] : null;
      const targetEl = segmentRefs.current[mod.targetSegmentId];
      if (!sourceEl || !targetEl) return;

      const sRect = sourceEl.getBoundingClientRect();
      const tRect = targetEl.getBoundingClientRect();

      const startX = sRect.left - containerRect.left + sRect.width / 2;
      const startY = sRect.bottom - containerRect.top + 4;
      const endX = tRect.left - containerRect.left + tRect.width / 2;
      const endY = tRect.bottom - containerRect.top + 6;

      const laneOffset = currentStage === 3 ? 28 : 28 + (arcOrder % 3) * 20;
      const baseLineY = Math.max(startY, endY) + laneOffset;
      const spanX = Math.abs(endX - startX);
      const c1x = startX + (endX - startX) * 0.25;
      const c2x = startX + (endX - startX) * 0.75;
      const curveY = baseLineY + Math.min(18, spanX * 0.04);

      const st = MODIFIER_STYLE[mod.kind];
      const targetText =
        analysis.segments.find((s) => s.id === mod.targetSegmentId)?.text || '';
      const shortTarget =
        targetText.length > 18 ? `${targetText.slice(0, 16)}…` : targetText;

      arcs.push({
        id: mod.id,
        d: `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${c1x.toFixed(1)} ${curveY.toFixed(1)}, ${c2x.toFixed(1)} ${curveY.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`,
        color: st.stroke,
        dashed: mod.deletable && mod.kind === 'parenthetical',
        labelX: (startX + endX) / 2,
        labelY: Math.max(startY, endY) + laneOffset - 3,
        label: currentStage === 3 ? `修饰主词 → ${shortTarget}` : `${st.short} → ${shortTarget}`,
        curveBottomY: Math.max(startY, endY) + laneOffset + 18,
      });
      arcOrder += 1;
    });

    setSegmentArcs(arcs);

    // Position the anchored floating callout card cleanly with zero segment/arc overlap
    if (showAnchoredCallout && calloutRef.current && currentStep) {
      const segEls = analysis.segments
        .map((s) => segmentRefs.current[s.id])
        .filter((el): el is HTMLButtonElement => Boolean(el));

      if (segEls.length > 0) {
        const segRects = segEls.map((el) => el.getBoundingClientRect());
        const minSegTop = Math.min(...segRects.map((r) => r.top));
        const maxSegBottom = Math.max(...segRects.map((r) => r.bottom));

        const primaryAnchorId =
          currentStage === 4
            ? analysis.segments[Math.floor(analysis.segments.length / 2)]?.id
            : currentStep.focusSegmentIds[0] || analysis.segments[0]?.id;
        const anchorEl = primaryAnchorId ? segmentRefs.current[primaryAnchorId] : null;
        const anchorRect = anchorEl ? anchorEl.getBoundingClientRect() : segRects[0];

        const calloutRect = calloutRef.current.getBoundingClientRect();
        const calloutWidth = calloutRect.width || Math.min(360, containerRect.width);
        const calloutHeight = calloutRect.height || 120;

        const anchorCenterX =
          currentStage === 4
            ? containerRect.width / 2
            : anchorRect.left - containerRect.left + anchorRect.width / 2;

        const clampedLeft = Math.max(
          0,
          Math.min(containerRect.width - calloutWidth, anchorCenterX - calloutWidth / 2)
        );
        const arrowLeft = Math.max(
          20,
          Math.min(calloutWidth - 20, anchorCenterX - clampedLeft)
        );

        const isTopRow = anchorRect.top - minSegTop < 28 || currentStage === 4;
        const maxArcBottomInStrip =
          arcs.length > 0 ? Math.max(...arcs.map((a) => a.curveBottomY)) : 0;
        const stripSegBottomRel = maxSegBottom - containerRect.top;

        if (isTopRow) {
          const reserveTop = Math.ceil(calloutHeight + 20);
          const anchorTopRel = anchorRect.top - containerRect.top;
          const top = Math.max(4, anchorTopRel - calloutHeight - 14);
          const reserveBottom =
            arcs.length > 0 ? Math.max(68, Math.ceil(maxArcBottomInStrip - stripSegBottomRel + 12)) : 8;

          setCalloutLayout((prev) =>
            Math.abs(prev.left - clampedLeft) < 1 &&
            Math.abs(prev.top - top) < 1 &&
            Math.abs(prev.arrowLeft - arrowLeft) < 1 &&
            prev.placement === 'above' &&
            Math.abs(prev.reserveTop - reserveTop) < 2 &&
            Math.abs(prev.reserveBottom - reserveBottom) < 2
              ? prev
              : {
                  left: clampedLeft,
                  top,
                  arrowLeft,
                  placement: 'above',
                  reserveTop,
                  reserveBottom,
                }
          );
        } else {
          const anchorBottomRel = anchorRect.bottom - containerRect.top;
          const top = Math.max(anchorBottomRel + 14, maxArcBottomInStrip + 6);
          const reserveBottom = Math.max(
            76,
            Math.ceil(top - stripSegBottomRel + calloutHeight + 16)
          );

          setCalloutLayout((prev) =>
            Math.abs(prev.left - clampedLeft) < 1 &&
            Math.abs(prev.top - top) < 1 &&
            Math.abs(prev.arrowLeft - arrowLeft) < 1 &&
            prev.placement === 'below' &&
            prev.reserveTop === 8 &&
            Math.abs(prev.reserveBottom - reserveBottom) < 2
              ? prev
              : {
                  left: clampedLeft,
                  top,
                  arrowLeft,
                  placement: 'below',
                  reserveTop: 8,
                  reserveBottom,
                }
          );
        }
      }
    }
  }, [analysis, currentStage, stage3ActiveModifiers, showAnchoredCallout, currentStep]);

  useLayoutEffect(() => {
    const raf = window.requestAnimationFrame(() => recomputeSegmentArcsAndCallout());
    const delayed = window.setTimeout(recomputeSegmentArcsAndCallout, 260);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(delayed);
    };
  }, [recomputeSegmentArcsAndCallout, activeStepIndex, sentence.id, voiceEnabled, hasBakedAudio]);

  useEffect(() => {
    if (!stripAreaRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => recomputeSegmentArcsAndCallout());
    observer.observe(stripAreaRef.current);
    if (calloutRef.current) {
      observer.observe(calloutRef.current);
    }
    return () => observer.disconnect();
  }, [recomputeSegmentArcsAndCallout]);

  // Chronological auto-play + narration sync (real .m4a if present, else calibrated timeline + Web SpeechSynthesis)
  useEffect(() => {
    if (!isAutoPlaying || steps.length === 0) return;
    const step = steps[activeStepIndex];
    const windowInfo = calibratedWindows[activeStepIndex];
    if (!step || !windowInfo) {
      setIsAutoPlaying(false);
      return;
    }

    const sessionId = ++playSessionRef.current;
    const stepDurationMs = windowInfo.duration;
    const startTs = performance.now();
    let advanced = false;

    const advanceToNext = () => {
      if (advanced || playSessionRef.current !== sessionId) return;
      advanced = true;
      if (activeStepIndex < steps.length - 1) {
        setActiveStepIndex((prev) => prev + 1);
      } else {
        setIsAutoPlaying(false);
        setStepProgress(100);
      }
    };

    // Real pre-baked .m4a audio synchronization if configured and reachable
    const audioMeta = analysis?.narrationAudio;
    if (voiceEnabled && audioMeta?.url && failedAudioUrl !== audioMeta.url) {
      const resolvedAudioUrl = new URL(audioMeta.url, window.location.href).href;
      if (!narrationAudioRef.current || narrationAudioRef.current.src !== resolvedAudioUrl) {
        narrationAudioRef.current = new Audio(resolvedAudioUrl);
      }
      const audio = narrationAudioRef.current;
      // Pre-baked .m4a tracks are already produced at the 0.72x calm pace; keep native 1.0 playback.
      audio.playbackRate = 1.0;
      const cue = audioMeta.cues.find((c) => c.stepId === step.stepId);
      const cueStart = cue ? cue.startMs : windowInfo.startMs;
      const cueEnd = cue ? cue.endMs : windowInfo.endMs;

      const handleAudioLoadFailure = () => {
        if (playSessionRef.current !== sessionId) return;
        setFailedAudioUrl(audioMeta.url || null);
      };
      audio.onerror = handleAudioLoadFailure;
      audio.currentTime = cueStart / 1000;
      audio.play().catch((err) => {
        if (err && typeof err === 'object' && 'name' in err && (err as Error).name === 'NotSupportedError') {
          handleAudioLoadFailure();
        }
      });

      const syncAudioLoop = () => {
        if (playSessionRef.current !== sessionId) return;
        const nowMs = audio.currentTime * 1000;
        const pct = Math.min(100, Math.max(0, ((nowMs - cueStart) / Math.max(1, cueEnd - cueStart)) * 100));
        setStepProgress(pct);
        if (nowMs >= cueEnd || audio.ended) {
          advanceToNext();
          return;
        }
        progressRafRef.current = window.requestAnimationFrame(syncAudioLoop);
      };
      progressRafRef.current = window.requestAnimationFrame(syncAudioLoop);

      return () => {
        audio.onerror = null;
        if (progressRafRef.current !== null) window.cancelAnimationFrame(progressRafRef.current);
      };
    }

    // Visual progress ticker matched to calibrated window (waits at 97% until final TTS chunk finishes)
    let speechCompleted = false;
    let speechStarted = false;

    const tickProgress = (now: number) => {
      if (playSessionRef.current !== sessionId) return;
      const rawPct = Math.min(100, ((now - startTs) / stepDurationMs) * 100);
      const cappedPct = speechStarted && !speechCompleted ? Math.min(97, rawPct) : rawPct;
      setStepProgress(cappedPct);
      if (rawPct < 100 || (speechStarted && !speechCompleted)) {
        progressRafRef.current = window.requestAnimationFrame(tickProgress);
      }
    };
    progressRafRef.current = window.requestAnimationFrame(tickProgress);

    // Optional browser TTS voiceover with bilingual sense-group segmentation & explicit pauses
    if (voiceEnabled) {
      try {
        const synth = getBrowserSpeechSynthesis();
        const chunks = parseNarrationSpeechChunks(step.narrationText, speechPace);
        if (synth && chunks.length > 0) {
          synth.cancel();
          const voices = synth.getVoices();
          const zhVoice =
            voices.find((v) => v.lang.toLowerCase().startsWith('zh-cn')) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
          const enVoice =
            voices.find((v) => v.lang.toLowerCase() === 'en-us') ||
            voices.find((v) => v.lang.toLowerCase().startsWith('en'));
          const rate = getSpeechSynthesisRate(speechPace);

          const speakChunkAt = (chunkIdx: number) => {
            if (playSessionRef.current !== sessionId || advanced) return;
            const chunk = chunks[chunkIdx];
            if (!chunk) {
              speechCompleted = true;
              setStepProgress(100);
              if (timerRef.current !== null) window.clearTimeout(timerRef.current);
              timerRef.current = window.setTimeout(advanceToNext, speechPace === 'slow' ? 920 : 480);
              return;
            }

            const utterance = new SpeechSynthesisUtterance(chunk.text);
            utterance.lang = chunk.lang;
            utterance.rate = rate;
            if (chunk.lang === 'en-US' && enVoice) {
              utterance.voice = enVoice;
            } else if (chunk.lang === 'zh-CN' && zhVoice) {
              utterance.voice = zhVoice;
            }

            let settled = false;
            const handleChunkDone = () => {
              if (settled || playSessionRef.current !== sessionId || advanced) return;
              settled = true;
              activeUtteranceRef.current = null;
              if (chunkIdx >= chunks.length - 1) {
                speechCompleted = true;
                setStepProgress(100);
                if (timerRef.current !== null) window.clearTimeout(timerRef.current);
                timerRef.current = window.setTimeout(advanceToNext, chunk.pauseAfterMs);
              } else {
                chunkTimerRef.current = window.setTimeout(() => {
                  speakChunkAt(chunkIdx + 1);
                }, chunk.pauseAfterMs);
              }
            };

            utterance.onend = handleChunkDone;
            utterance.onerror = handleChunkDone;
            activeUtteranceRef.current = utterance;
            synth.speak(utterance);
          };

          speechStarted = true;
          speakChunkAt(0);
        }
      } catch {
        speechStarted = false;
      }
    }

    const fallbackDelay = speechStarted
      ? Math.max(Math.round(stepDurationMs * 1.8) + 4500, 20000)
      : stepDurationMs;
    timerRef.current = window.setTimeout(advanceToNext, fallbackDelay);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (chunkTimerRef.current !== null) {
        window.clearTimeout(chunkTimerRef.current);
        chunkTimerRef.current = null;
      }
      if (progressRafRef.current !== null) {
        window.cancelAnimationFrame(progressRafRef.current);
        progressRafRef.current = null;
      }
      activeUtteranceRef.current = null;
    };
  }, [isAutoPlaying, activeStepIndex, steps, calibratedWindows, voiceEnabled, speechPace, analysis, failedAudioUrl]);

  if (!analysis) return null;

  const handleTogglePlay = () => {
    onStopExternalAudio?.();
    if (isAutoPlaying) {
      stopNarration();
      setIsAutoPlaying(false);
    } else {
      if (activeStepIndex >= steps.length - 1 && stepProgress >= 98) {
        setActiveStepIndex(0);
      }
      setIsAutoPlaying(true);
    }
  };

  const handleSelectMacroStage = (stage: 1 | 2 | 3 | 4) => {
    onStopExternalAudio?.();
    stopNarration();
    setIsAutoPlaying(false);
    const targetIdx = steps.findIndex((s) => s.stage === stage);
    if (targetIdx >= 0) {
      setActiveStepIndex(targetIdx);
    }
  };

  const handleJumpToStep = (idx: number) => {
    onStopExternalAudio?.();
    stopNarration();
    setIsAutoPlaying(false);
    setActiveStepIndex(idx);
  };

  const handleSegmentClick = (segId: string) => {
    // Jump to the step that spotlights this segment in Stage 3 (or Stage 1 if backbone)
    const stage3Match = steps.findIndex(
      (s) => s.stage === 3 && s.focusSegmentIds.includes(segId),
    );
    if (stage3Match >= 0) {
      handleJumpToStep(stage3Match);
      return;
    }
    const stage1Match = steps.findIndex(
      (s) => s.stage === 1 && s.focusSegmentIds.includes(segId),
    );
    if (stage1Match >= 0) {
      handleJumpToStep(stage1Match);
    }
  };

  const handleReset = () => {
    stopNarration();
    setIsAutoPlaying(false);
    setActiveStepIndex(0);
    setHoveredSegmentId(null);
  };

  const handleLocalAudioCalibrate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCalibratingLocalAudio(true);
    try {
      stopNarration();
      setIsAutoPlaying(false);
      const durationMs = await probeAudioDurationMs(file);
      if (!durationMs || durationMs <= 0) return;

      if (localBlobUrlRef.current) {
        URL.revokeObjectURL(localBlobUrlRef.current);
      }
      const blobUrl = URL.createObjectURL(file);
      localBlobUrlRef.current = blobUrl;

      const updated = calibrateDifficultSentenceWithAudio({
        sentence: effectiveSentence,
        totalAudioMs: durationMs,
        audioUrl: blobUrl,
      });
      setCalibratedSentence(updated);
      setFailedAudioUrl(null);
      setVoiceEnabled(true);
      setActiveStepIndex(0);
    } finally {
      setCalibratingLocalAudio(false);
    }
  };

  const handleExportCalibratedJson = () => {
    const payload = {
      ...effectiveSentence,
      ...(effectiveSentence.threeLayerAnalysis?.narrationAudio
        ? {
            threeLayerAnalysis: {
              ...effectiveSentence.threeLayerAnalysis,
              narrationAudio: {
                ...effectiveSentence.threeLayerAnalysis.narrationAudio,
                url: `./audio/${effectiveSentence.id}_explain.m4a`,
              },
            },
          }
        : {}),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    triggerBlobDownload(blob, `${effectiveSentence.id}_calibrated.json`);
  };

  const handleExportTtsScript = () => {
    const paceLabel = speechPace === 'slow' ? '0.72x 慢速精讲（含中英意群停顿）' : '1.0x 标准语速';
    const lines: string[] = [
      `# 难句讲解 TTS 配音脚本（带时间标定）`,
      `- 句段 ID：${effectiveSentence.sentenceId.toUpperCase()} (${effectiveSentence.id})`,
      `- 英文原句：${effectiveSentence.text}`,
      `- 语速与停顿：${paceLabel}`,
      `- 总预设时长：${(totalDurationMs / 1000).toFixed(1)} 秒`,
      '',
      '## 分段配音时间表',
      '',
    ];

    steps.forEach((st, idx) => {
      const win = calibratedWindows[idx];
      lines.push(
        `### ${idx + 1}. [${formatSrtTime(win.startMs)} --> ${formatSrtTime(win.endMs)}] (${st.stepId})`,
        `- 视觉焦点：${st.title}（片段：${st.focusSegmentIds.join(', ')}）`,
        `- 配音台词：${st.narrationText}`,
        '',
      );
    });

    lines.push(
      '## 回填用 narrationAudio JSON 模板',
      '',
      '```json',
      JSON.stringify(
        {
          url: `./audio/${effectiveSentence.id}_explain.m4a`,
          durationMs: totalDurationMs,
          cues: steps.map((st, idx) => ({
            stepId: st.stepId,
            startMs: calibratedWindows[idx].startMs,
            endMs: calibratedWindows[idx].endMs,
          })),
        },
        null,
        2,
      ),
      '```',
      '',
    );

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    triggerBlobDownload(blob, `${effectiveSentence.id}_${effectiveSentence.sentenceId}_tts_script.md`);
  };

  const focusSet = new Set(currentStep?.focusSegmentIds || []);
  const calloutLines = currentStep ? formatCalloutAnnotationLines(currentStep.narrationText) : [];
  const stage3TargetNames = Array.from(stage3TargetSegIds)
    .map((tid) => analysis.segments.find((s) => s.id === tid)?.text)
    .filter((t): t is string => Boolean(t));

  return (
    <div
      className={`rounded-2xl border ${currentTheme.cardBorder} ${currentTheme.cardBg} ${currentTheme.cardShadow} overflow-hidden`}
    >
      {/* Top Toolbar */}
      <div className="px-4 py-3 md:px-5 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* 4 Macro Stage Tabs */}
        <div
          role="tablist"
          aria-label="三层阅读法阶段"
          className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/90 overflow-x-auto"
        >
          {MACRO_STAGES.map((item) => {
            const isActive = currentStage === item.stage;
            return (
              <button
                key={item.stage}
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectMacroStage(item.stage)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            onClick={handleTogglePlay}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              isAutoPlaying
                ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-xs'
                : `${currentTheme.accentBtn} shadow-xs`
            }`}
          >
            {isAutoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isAutoPlaying ? '暂停讲解' : '播放动画讲解'}</span>
          </button>

          <button
            onClick={handleReset}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            title="回到起点"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置</span>
          </button>

          <button
            onClick={() => {
              if (voiceEnabled) {
                stopNarration();
                setIsAutoPlaying(false);
              }
              setVoiceEnabled((v) => !v);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              voiceEnabled
                ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
            disabled={!hasNarration}
            title={hasNarration ? '切换中文语音解说' : '当前难句没有讲解录音'}
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{voiceEnabled ? '解说音开启' : '静音动画'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopNarration();
              setIsAutoPlaying(false);
              setSpeechPace((p) => (p === 'slow' ? 'normal' : 'slow'));
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              speechPace === 'slow'
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
            title="切换讲解语速与意群停顿节奏（默认比原速放慢 1.5 倍）"
          >
            {speechPace === 'slow' ? '语速 0.7x 慢速' : '语速 1.0x 标准'}
          </button>

          <button
            type="button"
            onClick={() => setShowAnchoredCallout((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              showAnchoredCallout
                ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
            title="在原文焦点片段附近显示锚定批注精讲卡"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span>{showAnchoredCallout ? '原文批注开' : '原文批注关'}</span>
          </button>

          <input
            ref={localAudioInputRef}
            type="file"
            accept=".m4a,.mp3,audio/mp4,audio/mpeg,audio/*"
            onChange={(e) => void handleLocalAudioCalibrate(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={calibratingLocalAudio}
            onClick={() => localAudioInputRef.current?.click()}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              calibratedSentence
                ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
            title="导入外部生成的 .m4a 配音文件并自动校准时间轴"
          >
            <FileAudio className="w-3.5 h-3.5" />
            <span>{calibratedSentence ? '已校准外部 .m4a' : '导入 .m4a 校准'}</span>
          </button>

          {calibratedSentence && (
            <button
              type="button"
              onClick={handleExportCalibratedJson}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              title="导出已按外部 .m4a 实测时长校准的 JSON"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出校准 JSON</span>
            </button>
          )}

          <button
            onClick={handleExportTtsScript}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            title="导出带毫秒时间标定的 AI TTS 配音脚本"
          >
            <Download className="w-3.5 h-3.5" />
            <span>配音脚本</span>
          </button>
        </div>
      </div>

      {/* Central Focal Stage: Anchored 100% on the Sentence Segments */}
      <div className="p-4 md:p-6 space-y-5 bg-slate-50/40 dark:bg-slate-950/30">
        {/* Header Metadata Line (Zero-Pill Unboxed Text) */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              {currentStep?.title}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {isSilentAnnotationMode
                ? '无音频精讲模式：批注卡片已直接锚定至原文焦点'
                : '点击任意意群片段可直接跳转对应讲解'}
            </span>
          </div>
          <span className="font-mono tabular-nums text-[11px] text-slate-400">
            {analysis.segments.length} 个意群片段
            {currentStage === 3 && stage3TargetNames.length > 0 ? ' · 从句高亮 / 主词中亮' : ''}
          </span>
        </div>

        {/* Segment Strip + Direct Segment-to-Segment SVG Arc Layer + Anchored Floating Callout */}
        <div
          ref={stripAreaRef}
          style={
            showAnchoredCallout
              ? {
                  paddingTop: `${Math.max(8, calloutLayout.reserveTop)}px`,
                  paddingBottom: `${Math.max(
                    currentStage === 2 ? 80 : currentStage === 3 && segmentArcs.length > 0 ? 64 : 12,
                    calloutLayout.reserveBottom
                  )}px`,
                }
              : undefined
          }
          className={`relative transition-[padding] duration-200 ${
            !showAnchoredCallout
              ? currentStage === 2
                ? 'pb-20 pt-2'
                : currentStage === 3 && segmentArcs.length > 0
                ? 'pb-16 pt-2'
                : 'py-2'
              : ''
          }`}
        >
          {(currentStage === 2 || currentStage === 3) && segmentArcs.length > 0 && (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible"
            >
              <defs>
                {segmentArcs.map((arc) => (
                  <marker
                    key={`marker-${arc.id}`}
                    id={`eat-seg-arc-${arc.id}`}
                    markerWidth="8"
                    markerHeight="8"
                    refX="6"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M 0 1 L 7 4 L 0 7 z" fill={arc.color} />
                  </marker>
                ))}
              </defs>
              {segmentArcs.map((arc, idx) => (
                <g key={arc.id}>
                  <motion.path
                    d={arc.d}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={2}
                    strokeDasharray={arc.dashed ? '5 4' : undefined}
                    markerEnd={`url(#eat-seg-arc-${arc.id})`}
                    initial={reducedMotion ? { opacity: 0.92 } : { pathLength: 0, opacity: 0.25 }}
                    animate={{ pathLength: 1, opacity: 0.92 }}
                    transition={{
                      duration: reducedMotion ? 0 : 0.65,
                      delay: reducedMotion ? 0 : idx * 0.22,
                    }}
                  />
                  <motion.text
                    x={arc.labelX}
                    y={arc.labelY + 12}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="600"
                    fill={arc.color}
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{
                      duration: reducedMotion ? 0 : 0.32,
                      delay: reducedMotion ? 0 : idx * 0.22 + 0.24,
                    }}
                  >
                    {arc.label}
                  </motion.text>
                </g>
              ))}
            </svg>
          )}

          <div className="relative z-20 flex flex-wrap items-center gap-2.5 md:gap-3">
            {analysis.segments.map((seg, segIdx) => {
              const backboneNode = backboneBySegment.get(seg.id);
              const modifierNode = modifierBySegment.get(seg.id);
              const isFocused = focusSet.has(seg.id);
              const isHovered = hoveredSegmentId === seg.id;

              let targetOpacity = 1;
              let targetScale = 1;
              let zClass = 'z-20';
              let boxClass =
                'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200';
              let topLabel = `片段 ${segIdx + 1}`;
              let topLabelClass = 'text-slate-400 dark:text-slate-400';

              if (currentStage === 1) {
                if (backboneNode && isFocused) {
                  const st = BACKBONE_REST_STYLE[backboneNode.role];
                  boxClass = `${st.deepBox} border-2`;
                  topLabel = st.badge;
                  topLabelClass = 'text-white/90';
                  targetScale = 1.07;
                  targetOpacity = 1;
                  zClass = 'z-30';
                } else {
                  boxClass = `bg-white/70 dark:bg-slate-900/50 border ${
                    modifierNode?.deletable
                      ? 'border-dashed border-slate-300 dark:border-slate-700'
                      : 'border-slate-200 dark:border-slate-700'
                  } text-slate-500 dark:text-slate-400`;
                  topLabel = modifierNode ? `${MODIFIER_STYLE[modifierNode.kind].short} · 可略读` : topLabel;
                  targetOpacity = 0.28;
                  targetScale = 0.94;
                }
              } else if (currentStage === 2) {
                if (backboneNode) {
                  const st = BACKBONE_REST_STYLE[backboneNode.role];
                  boxClass = `${st.box} border-2`;
                  topLabel = st.badge;
                  topLabelClass = st.text;
                  targetOpacity = 1;
                  targetScale = 1.0;
                } else if (modifierNode) {
                  const st = MODIFIER_STYLE[modifierNode.kind];
                  boxClass = `${st.lightBox} border-2`;
                  topLabel = st.short;
                  topLabelClass = st.badge;
                  targetOpacity = 1;
                  targetScale = 1.02;
                }
              } else if (currentStage === 3) {
                const isModifiedTarget = stage3TargetSegIds.has(seg.id);
                if (isFocused && modifierNode) {
                  // 高亮：当前拆解的从句 / 长修饰
                  const st = MODIFIER_STYLE[modifierNode.kind];
                  boxClass = `${st.deepBox} border-2`;
                  topLabel = `高亮拆解 · ${modifierNode.label}`;
                  topLabelClass = 'text-white/95';
                  targetScale = 1.07;
                  targetOpacity = 1;
                  zClass = 'z-30';
                } else if (isFocused) {
                  boxClass =
                    'bg-indigo-700 dark:bg-indigo-600 border-2 border-indigo-900 dark:border-indigo-300 text-white shadow-xl';
                  topLabel = '高亮聚焦';
                  topLabelClass = 'text-white/95';
                  targetScale = 1.06;
                  targetOpacity = 1;
                  zClass = 'z-30';
                } else if (isModifiedTarget) {
                  // 中亮：被当前从句修饰的主词 / 先行词（保留从句与主词关系）
                  if (backboneNode) {
                    const st = BACKBONE_REST_STYLE[backboneNode.role];
                    boxClass = `${st.box} border-2 ring-2 ring-amber-400/55 dark:ring-amber-400/45 shadow-sm`;
                    topLabel = `中亮主词 · ${st.badge}`;
                    topLabelClass = st.text;
                  } else if (modifierNode) {
                    const st = MODIFIER_STYLE[modifierNode.kind];
                    boxClass = `${st.lightBox} border-2 ring-2 ring-amber-400/55 dark:ring-amber-400/45 shadow-sm`;
                    topLabel = `中亮锚点 · ${st.short}`;
                    topLabelClass = st.badge;
                  } else {
                    boxClass =
                      'bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 text-slate-900 dark:text-slate-100 ring-2 ring-amber-400/45 shadow-sm';
                    topLabel = '中亮主词';
                    topLabelClass = 'text-amber-700 dark:text-amber-300';
                  }
                  targetOpacity = 0.94;
                  targetScale = 1.01;
                  zClass = 'z-20';
                } else if (backboneNode) {
                  // 暗化：其余非当前关系的主干部分
                  const st = BACKBONE_REST_STYLE[backboneNode.role];
                  boxClass = `${st.box} border`;
                  topLabel = st.badge;
                  topLabelClass = st.text;
                  targetOpacity = 0.28;
                  targetScale = 0.94;
                } else if (modifierNode) {
                  // 暗化：其余非当前关系的修饰部分
                  const st = MODIFIER_STYLE[modifierNode.kind];
                  boxClass = `${st.lightBox} border`;
                  topLabel = st.short;
                  topLabelClass = st.badge;
                  targetOpacity = 0.22;
                  targetScale = 0.94;
                }
              } else {
                // Stage 4: Balanced harmonious overview
                if (backboneNode) {
                  const st = BACKBONE_REST_STYLE[backboneNode.role];
                  boxClass = `${st.box} border`;
                  topLabel = st.badge;
                  topLabelClass = st.text;
                } else if (modifierNode) {
                  const st = MODIFIER_STYLE[modifierNode.kind];
                  boxClass = `${st.lightBox} border`;
                  topLabel = st.short;
                  topLabelClass = st.badge;
                }
              }

              if (isHovered && !isFocused) {
                targetOpacity = Math.max(targetOpacity, 0.9);
              }

              return (
                <motion.button
                  key={seg.id}
                  ref={(el) => {
                    segmentRefs.current[seg.id] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setHoveredSegmentId(seg.id)}
                  onMouseLeave={() => setHoveredSegmentId(null)}
                  onClick={() => handleSegmentClick(seg.id)}
                  animate={
                    reducedMotion
                      ? { opacity: targetOpacity }
                      : { opacity: targetOpacity, scale: targetScale }
                  }
                  transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
                  className={`relative ${zClass} text-left px-3.5 py-2.5 rounded-xl cursor-pointer transition-shadow flex flex-col justify-between gap-1 ${boxClass}`}
                >
                  <span className={`text-[11px] font-semibold tracking-tight ${topLabelClass}`}>
                    {topLabel}
                  </span>
                  <span className="text-sm md:text-base font-semibold leading-snug font-display">
                    {seg.text}
                  </span>
                </motion.button>
              );
            })}
          </div>

          {/* Anchored Floating Annotation Callout Card (points directly at the active original-text segment) */}
          {showAnchoredCallout && currentStep && (
            <div
              ref={calloutRef}
              style={{
                left: `${calloutLayout.left}px`,
                top: `${calloutLayout.top}px`,
              }}
              className="absolute z-40 w-[min(370px,calc(100%-8px))] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg px-3.5 py-2.5 text-xs transition-[left,top] duration-200 ease-out"
            >
              {/* Directional pointer triangle toward the anchored segment */}
              <div
                aria-hidden="true"
                style={{ left: `${calloutLayout.arrowLeft - 6}px` }}
                className={`absolute w-3 h-3 rotate-45 bg-white dark:bg-slate-900 ${
                  calloutLayout.placement === 'above'
                    ? '-bottom-1.5 border-r border-b border-slate-300 dark:border-slate-700'
                    : '-top-1.5 border-l border-t border-slate-300 dark:border-slate-700'
                }`}
              />

              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="font-semibold text-indigo-700 dark:text-indigo-300 truncate">
                  {currentStep.badge} · {currentStep.title}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={activeStepIndex <= 0}
                    onClick={() => handleJumpToStep(Math.max(0, activeStepIndex - 1))}
                    className="p-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                    aria-label="上一步讲解"
                    title="上一步"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={activeStepIndex >= steps.length - 1}
                    onClick={() => handleJumpToStep(Math.min(steps.length - 1, activeStepIndex + 1))}
                    className="p-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                    aria-label="下一步讲解"
                    title="下一步"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="pt-1.5 space-y-1 text-slate-800 dark:text-slate-100 leading-relaxed">
                {calloutLines.map((line, lineIdx) => (
                  <p key={lineIdx}>{line}</p>
                ))}
              </div>

              {currentStage === 3 && stage3TargetNames.length > 0 && (
                <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-amber-700 dark:text-amber-300 font-medium truncate">
                  被修饰主词（中亮）→ {stage3TargetNames.join(' / ')}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Compact Focal Detail Bar Anchored Directly Below the 6 Segments */}
        <AnimatePresence mode="wait">
          {currentStage === 1 && (
            <motion.div
              key="detail-stage-1"
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-white dark:bg-slate-900 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div>
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  主干提纯公式
                </div>
                <div className="text-base font-bold text-slate-900 dark:text-white font-display mt-0.5">
                  {analysis.backbone.formula}
                </div>
              </div>
              <div className="text-sm text-slate-600 dark:text-slate-300 sm:text-right">
                {analysis.backbone.summary}
              </div>
            </motion.div>
          )}

          {currentStage === 2 && (
            <motion.div
              key="detail-stage-2"
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-300"
            >
              {analysis.modifiers.map((mod) => {
                const st = MODIFIER_STYLE[mod.kind];
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      if (mod.segmentIds[0]) handleSegmentClick(mod.segmentIds[0]);
                    }}
                    className="flex items-center gap-1.5 hover:underline cursor-pointer"
                  >
                    <span className={`font-semibold ${st.badge}`}>{st.short}</span>
                    <span aria-hidden="true">·</span>
                    <span>{mod.label}</span>
                  </button>
                );
              })}
            </motion.div>
          )}

          {currentStage === 3 && activeClauseDetail && (
            <motion.div
              key={`detail-stage-3-${activeClauseDetail.id}`}
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.22 }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {activeClauseDetail.title}
                </div>
                {activeClauseDetail.connectorNote && (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {activeClauseDetail.connectorNote}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeClauseDetail.innerTokens.map((tok, i) => {
                  const st = CLAUSE_TOKEN_STYLE[tok.role];
                  return (
                    <React.Fragment key={`${tok.text}-${i}`}>
                      <motion.div
                        initial={reducedMotion ? false : { opacity: 0, x: -5 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.18, delay: reducedMotion ? 0 : i * 0.07 }}
                        className={`px-3 py-1.5 rounded-lg border ${st.box}`}
                      >
                        <div className="text-[11px] font-semibold opacity-80">
                          {st.tag} · {tok.label}
                        </div>
                        <div className="text-sm font-bold font-display">{tok.text}</div>
                      </motion.div>
                      {i < activeClauseDetail.innerTokens.length - 1 && (
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-300">
                <strong className="text-slate-900 dark:text-white">拆解要点：</strong>
                <span>{activeClauseDetail.grammarSummary}</span>
              </div>
            </motion.div>
          )}

          {currentStage === 4 && (
            <motion.div
              key="detail-stage-4"
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.22 }}
              className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-white dark:bg-slate-900 p-4 space-y-2.5"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                <span>整句顺译与句法记忆</span>
              </div>
              <div className="text-base md:text-lg font-semibold text-slate-900 dark:text-white leading-relaxed">
                {sentence.translation}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                <strong className="text-slate-900 dark:text-white">语法亮点：</strong>
                <span>{sentence.highlight}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Synchronized Timeline Markers & Progress Bar */}
      {currentStep && (
        <div className="px-4 py-3 md:px-5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
          {/* Chronological Timeline Stepper (with calibrated timestamps) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {steps.map((st, idx) => {
                const win = calibratedWindows[idx];
                const isCur = idx === activeStepIndex;
                const isPast = idx < activeStepIndex;
                return (
                  <button
                    key={st.stepId}
                    type="button"
                    onClick={() => handleJumpToStep(idx)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      isCur
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white font-semibold'
                        : isPast
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="font-mono tabular-nums opacity-75">
                      {formatSecShort(win.startMs)}
                    </span>
                    <span>{st.badge}</span>
                  </button>
                );
              })}
            </div>

            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
              {formatSecShort(calibratedWindows[activeStepIndex]?.startMs || 0)} –{' '}
              {formatSecShort(calibratedWindows[activeStepIndex]?.endMs || 0)}
            </span>
          </div>

          {!showAnchoredCallout && (
            <p className="text-sm text-slate-800 dark:text-slate-100 font-medium leading-relaxed">
              {currentStep.narrationText}
            </p>
          )}

          <div className="w-full h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-600 dark:bg-indigo-400 transition-[width] duration-100 ease-linear"
              style={{
                width: `${isAutoPlaying ? stepProgress : ((activeStepIndex + 1) / steps.length) * 100}%`,
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
