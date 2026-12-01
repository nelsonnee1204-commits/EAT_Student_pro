/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AudioTimeline, AudioCue } from '../types/article';
import { audioTimelineApproved, audioTimelineRawMock } from '../data/articleData';
import defaultTimelineJson from '../data/mock/audio_timeline_mock.json';

export type AudioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface AudioState {
  status: AudioStatus;
  currentTimeMs: number;
  durationMs: number;
  activeSentenceId: string | null;
  paragraphStartSentenceId: string | null;
  playbackRate: number;
  isLoopingSentence: boolean;
  isApprovedTimeline: boolean;
  statusMessage: string | null;
  timelineRevision: number;
}

type Listener = (state: AudioState) => void;

const DEFAULT_AUDIO_ASSET_URL = '/audio/MethodoverEffort.m4a';
const LEGACY_TIMELINE_STORAGE_KEY = 'english_alive_audio_timeline_approved_v1';
const TIMELINE_STORAGE_KEY = 'english_alive_audio_timeline_approved_v2';

class AudioEngine {
  // Fallback HTMLAudioElement (for instant load before AudioBuffer decode completes)
  private audio: HTMLAudioElement | null = null;
  private isSeeking: boolean = false;

  // Primary Web Audio API engine (1ms sample-accurate slice & loop playback)
  private audioCtx: AudioContext | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private decodingBuffer: Promise<void> | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private playbackAnchorCtxTime: number = 0;
  private playbackAnchorOffsetSec: number = 0;
  private tickerTimer: number | null = null;
  private playGeneration: number = 0;

  private currentAudioUrl: string = DEFAULT_AUDIO_ASSET_URL;
  private currentTimeline: AudioTimeline;
  private isApproved: boolean = true;
  private isLoopingSentence: boolean = false;
  private targetLoopSentenceId: string | null = null;
  private sliceTargetEndMs: number | null = null;
  private listeners: Set<Listener> = new Set();

  private state: AudioState = {
    status: 'idle',
    currentTimeMs: 0,
    durationMs: defaultTimelineJson.durationMs || 217985,
    activeSentenceId: 's001',
    paragraphStartSentenceId: null,
    playbackRate: 1.0,
    isLoopingSentence: false,
    isApprovedTimeline: true,
    statusMessage: null,
    timelineRevision: 0,
  };

  constructor() {
    this.currentTimeline = this.loadStoredTimeline();
    if (typeof window !== 'undefined') {
      this.initAudio();
    }
  }

  private isTimelineCompatibleWithDefault(candidate: Partial<AudioTimeline> | null): candidate is AudioTimeline {
    if (!candidate || !Array.isArray(candidate.cues) || candidate.cues.length === 0) {
      return false;
    }
    return (
      candidate.audioSha256 === defaultTimelineJson.audioSha256 &&
      candidate.articleVersionId === defaultTimelineJson.articleVersionId &&
      candidate.sourceFile === defaultTimelineJson.sourceFile
    );
  }

  private loadStoredTimeline(): AudioTimeline {
    if (typeof window !== 'undefined') {
      try {
        // Purge legacy MP3-era cache so stale VBR offsets never override calibrated M4A cues
        localStorage.removeItem(LEGACY_TIMELINE_STORAGE_KEY);

        const stored = localStorage.getItem(TIMELINE_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (this.isTimelineCompatibleWithDefault(parsed)) {
            Object.assign(audioTimelineApproved, parsed);
            return parsed;
          }
          // Version or audio asset changed — discard outdated cache
          localStorage.removeItem(TIMELINE_STORAGE_KEY);
        }
      } catch (e) {
        console.warn('Failed to parse cached audio timeline:', e);
      }
    }
    return audioTimelineApproved;
  }

  private persistTimeline(): void {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(TIMELINE_STORAGE_KEY, JSON.stringify(this.currentTimeline));
      } catch (err) {
        console.warn('LocalStorage save failed:', err);
      }
    }
  }

  private getOrCreateAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        this.audioCtx = new Ctx();
      }
    }
    return this.audioCtx;
  }

  private unlockAudioContext(): void {
    const ctx = this.getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  private preloadAudioBuffer(): Promise<void> {
    if (this.audioBuffer || !this.currentAudioUrl) return Promise.resolve();
    if (this.decodingBuffer) return this.decodingBuffer;
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) return Promise.resolve();

    const targetUrl = this.currentAudioUrl;
    const decoding = this.decodeAudioBuffer(ctx, targetUrl).finally(() => {
      if (this.decodingBuffer === decoding) this.decodingBuffer = null;
    });
    this.decodingBuffer = decoding;
    return decoding;
  }

  private async decodeAudioBuffer(ctx: AudioContext, targetUrl: string): Promise<void> {
    try {
      const resp = await fetch(targetUrl, { redirect: 'error' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const arrBuf = await resp.arrayBuffer();
      if (this.currentAudioUrl !== targetUrl) return;
      const decoded = await ctx.decodeAudioData(arrBuf);
      if (this.currentAudioUrl !== targetUrl) return;
      this.audioBuffer = decoded;
      const decodedDurationMs = Math.round(decoded.duration * 1000);
      if (decodedDurationMs > 0) {
        this.state.durationMs = decodedDurationMs;
      }
    } catch (err) {
      console.warn('Web Audio buffer decode skipped, using HTMLAudioElement where available:', err);
    }
  }

  private initAudio(): void {
    this.audio = new Audio(this.currentAudioUrl);
    this.audio.preload = 'auto';

    this.audio.addEventListener('play', () => {
      if (!this.sourceNode) {
        this.state.status = 'playing';
        this.notify();
      }
    });

    this.audio.addEventListener('pause', () => {
      if (!this.sourceNode && !this.state.paragraphStartSentenceId) {
        this.state.status = 'paused';
        this.notify();
      }
    });

    this.audio.addEventListener('ended', () => {
      if (!this.sourceNode && this.state.paragraphStartSentenceId) {
        this.finishHtmlParagraph();
        return;
      }
      if (!this.sourceNode && !this.state.paragraphStartSentenceId) {
        this.state.status = 'paused';
        this.notify();
      }
    });

    this.audio.addEventListener('seeked', () => {
      this.isSeeking = false;
      if (this.audio && !this.sourceNode) {
        this.state.currentTimeMs = Math.floor(this.audio.currentTime * 1000);
        this.notify();
      }
    });

    this.audio.addEventListener('timeupdate', () => {
      if (!this.audio || this.sourceNode || this.isSeeking || this.audio.seeking) return;
      const currentMs = Math.floor(this.audio.currentTime * 1000);
      if (this.checkHtmlParagraphEnd()) return;
      this.state.currentTimeMs = currentMs;

      if (this.isApproved) {
        if (this.sliceTargetEndMs !== null && currentMs >= this.sliceTargetEndMs) {
          this.audio.pause();
          this.sliceTargetEndMs = null;
          this.state.status = 'paused';
          this.notify();
          return;
        }

        this.updateActiveSentenceByTime(currentMs);

        if (this.isLoopingSentence && this.targetLoopSentenceId) {
          const loopCue = this.currentTimeline.cues.find(
            (c) => c.sentenceId === this.targetLoopSentenceId,
          );
          if (loopCue && loopCue.startMs !== null && loopCue.endMs !== null && currentMs >= loopCue.endMs) {
            const safeStartMs = this.getSafeStartMs(loopCue.sentenceId, loopCue.startMs, 100);
            this.seekHtmlAudioAndPlay(safeStartMs);
            return;
          }
        }
      }

      this.notify();
    });

    this.audio.addEventListener('error', (e) => {
      console.warn('Audio playback note:', e);
      if (!this.sourceNode && this.state.paragraphStartSentenceId) {
        this.finishHtmlParagraph(true);
        return;
      }
      if (!this.sourceNode && !this.state.paragraphStartSentenceId) {
        this.state.status = 'paused';
        this.notify();
      }
    });

    // Decode full M4A into memory once for 1ms sample-accurate sentence slicing
    void this.preloadAudioBuffer();
  }

  private updateActiveSentenceByTime(currentMs: number): void {
    const found = this.currentTimeline.cues.find(
      (c) =>
        c.startMs !== null &&
        c.endMs !== null &&
        currentMs >= Math.max(0, c.startMs - 150) &&
        currentMs < c.endMs,
    );
    if (found) {
      this.state.activeSentenceId = found.sentenceId;
    }
  }

  private stopBufferPlayback(): void {
    if (this.tickerTimer !== null) {
      window.clearInterval(this.tickerTimer);
      this.tickerTimer = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.onended = null;
        this.sourceNode.stop();
        this.sourceNode.disconnect();
      } catch {
        // Ignore already-stopped source nodes
      }
      this.sourceNode = null;
    }
  }

  /**
   * Reset active AudioBufferSourceNode, fallback HTMLAudio, timers, and slice boundaries
   * without dropping the pre-decoded static AudioBuffer asset.
   */
  private resetActivePlaybackState(): void {
    this.playGeneration++;
    this.stopBufferPlayback();
    this.sliceTargetEndMs = null;
    this.state.paragraphStartSentenceId = null;
    this.targetLoopSentenceId = null;
    this.isSeeking = false;
    this.playbackAnchorCtxTime = 0;
    this.playbackAnchorOffsetSec = 0;

    if (this.audio) {
      try {
        if (!this.audio.paused) {
          this.audio.pause();
        }
      } catch {}
    }
  }

  /**
   * Public helper to clear any ongoing sentence/slice playback cache and notify listeners.
   */
  public clearPlaybackCache(): void {
    this.resetActivePlaybackState();
    this.state.status = 'paused';
    this.state.statusMessage = null;
    this.notify();
  }

  /**
   * Dynamically switch audio asset URL and timeline when entering an article from the Learning Console.
   */
  public loadExternalSource(audioUrl: string | null | undefined, timeline: AudioTimeline): void {
    this.resetActivePlaybackState();
    const nextUrl = audioUrl && audioUrl.trim() ? audioUrl.trim() : DEFAULT_AUDIO_ASSET_URL;
    const urlChanged = nextUrl !== this.currentAudioUrl;
    this.currentAudioUrl = nextUrl;

    const hasValidCues = Array.isArray(timeline?.cues) && timeline.cues.some((c) => c.startMs !== null && c.endMs !== null);
    this.currentTimeline = timeline;
    this.isApproved = timeline.status === 'APPROVED' || hasValidCues;

    this.state.isApprovedTimeline = this.isApproved;
    this.state.currentTimeMs = 0;
    this.state.durationMs = timeline.durationMs || 0;
    this.state.activeSentenceId = timeline.cues?.[0]?.sentenceId || 's001';
    this.state.status = 'idle';
    this.state.statusMessage = audioUrl
      ? null
      : '当前教案暂无独立签名音轨，已保持安全就绪状态。';
    this.state.timelineRevision++;

    if (urlChanged && typeof window !== 'undefined') {
      this.audioBuffer = null;
      this.decodingBuffer = null;
      if (this.audio) {
        try {
          this.audio.pause();
          this.audio.src = nextUrl;
          this.audio.load();
        } catch {}
      }
      if (nextUrl) {
        void this.preloadAudioBuffer();
      }
    }

    this.notify();
  }

  private getBufferCurrentMs(): number {
    if (!this.audioCtx || !this.sourceNode) {
      return this.state.currentTimeMs;
    }
    const elapsedWallSec = Math.max(0, this.audioCtx.currentTime - this.playbackAnchorCtxTime);
    const posMs = Math.round(
      (this.playbackAnchorOffsetSec + elapsedWallSec * this.state.playbackRate) * 1000,
    );
    return Math.min(this.state.durationMs, posMs);
  }

  private startBufferAt(startMs: number, sliceEndMs: number | null = null): void {
    const ctx = this.audioCtx;
    const buffer = this.audioBuffer;
    if (!ctx || !buffer) return;

    this.unlockAudioContext();
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }

    const gen = ++this.playGeneration;
    this.stopBufferPlayback();

    const maxMs = sliceEndMs === null
      ? Math.max(0, Math.round(buffer.duration * 1000) - 20)
      : buffer.duration * 1000;
    const clampedStartMs = Math.max(0, Math.min(startMs, maxMs));
    const offsetSec = clampedStartMs / 1000;

    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = this.state.playbackRate;
    node.connect(ctx.destination);

    this.sourceNode = node;
    this.playbackAnchorCtxTime = ctx.currentTime;
    this.playbackAnchorOffsetSec = offsetSec;
    this.state.currentTimeMs = clampedStartMs;
    this.state.status = 'playing';

    if (this.isApproved) {
      this.updateActiveSentenceByTime(clampedStartMs);
    }

    node.onended = () => {
      if (gen !== this.playGeneration) return;
      this.stopBufferPlayback();

      if (this.sliceTargetEndMs !== null) {
        this.state.currentTimeMs = Math.min(this.state.durationMs, this.sliceTargetEndMs);
        this.sliceTargetEndMs = null;
        this.state.paragraphStartSentenceId = null;
        this.state.status = 'paused';
        this.notify();
        return;
      }

      if (this.isLoopingSentence && this.targetLoopSentenceId) {
        const loopCue = this.currentTimeline.cues.find(
          (c) => c.sentenceId === this.targetLoopSentenceId,
        );
        if (loopCue && loopCue.startMs !== null) {
          const safeStartMs = this.getSafeStartMs(loopCue.sentenceId, loopCue.startMs, 100);
          this.startBufferAt(safeStartMs, null);
          return;
        }
      }

      this.state.status = 'paused';
      this.notify();
    };

    if (sliceEndMs !== null) {
      const durationSec = Math.max(0, (sliceEndMs - clampedStartMs) / 1000);
      node.start(0, offsetSec, durationSec);
    } else {
      node.start(0, offsetSec);
    }

    this.tickerTimer = window.setInterval(() => {
      if (gen !== this.playGeneration || !this.sourceNode) return;
      const nowMs = this.getBufferCurrentMs();
      this.state.currentTimeMs = nowMs;

      if (this.isApproved) {
        this.updateActiveSentenceByTime(nowMs);

        if (this.sliceTargetEndMs === null && this.isLoopingSentence && this.targetLoopSentenceId) {
          const loopCue = this.currentTimeline.cues.find(
            (c) => c.sentenceId === this.targetLoopSentenceId,
          );
          if (loopCue && loopCue.startMs !== null && loopCue.endMs !== null && nowMs >= loopCue.endMs) {
            const safeStartMs = this.getSafeStartMs(loopCue.sentenceId, loopCue.startMs, 100);
            this.startBufferAt(safeStartMs, null);
            return;
          }
        }
      }

      this.notify();
    }, 50);

    this.notify();
  }

  private seekHtmlAudioAndPlay(startMs: number, onError: (error: unknown) => void = () => {}): void {
    if (!this.audio) return;
    const targetSec = Math.max(0, Math.min(startMs, this.state.durationMs)) / 1000;
    this.isSeeking = Math.abs(this.audio.currentTime - targetSec) > 0.02;
    this.audio.currentTime = targetSec;
    this.state.currentTimeMs = startMs;
    this.audio.play().catch(onError);
  }

  private checkHtmlParagraphEnd(): boolean {
    if (!this.audio || this.sourceNode || this.isSeeking || this.audio.seeking ||
        !this.state.paragraphStartSentenceId || this.sliceTargetEndMs === null ||
        this.audio.currentTime < this.sliceTargetEndMs / 1000) return false;
    this.finishHtmlParagraph();
    return true;
  }

  private finishHtmlParagraph(failed = false): void {
    if (this.audio && !this.isSeeking) {
      this.state.currentTimeMs = Math.round(this.audio.currentTime * 1000);
    }
    this.resetActivePlaybackState();
    this.state.status = failed ? 'error' : 'paused';
    this.state.statusMessage = failed ? '段落音频无法播放，请重试。' : null;
    this.notify();
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((l) => l({ ...this.state }));
  }

  public togglePlay(): void {
    this.unlockAudioContext();
    if (this.state.status === 'playing' || this.state.status === 'loading') {
      this.pause();
    } else {
      this.play();
    }
  }

  public play(): void {
    this.unlockAudioContext();
    if (this.state.paragraphStartSentenceId) this.resetActivePlaybackState();
    this.sliceTargetEndMs = null;

    if (this.audioBuffer && this.audioCtx) {
      const resumeMs =
        this.state.currentTimeMs >= this.state.durationMs - 100 ? 0 : this.state.currentTimeMs;
      this.startBufferAt(resumeMs, null);
      return;
    }

    if (this.audio) {
      this.audio.play().catch((err) => {
        console.warn('Playback error:', err);
      });
    }
  }

  public pause(): void {
    if (!this.sourceNode && this.state.paragraphStartSentenceId) {
      this.finishHtmlParagraph();
      return;
    }
    if (this.sourceNode) {
      this.state.currentTimeMs = this.getBufferCurrentMs();
      this.playGeneration++;
      this.stopBufferPlayback();
      this.sliceTargetEndMs = null;
      this.state.paragraphStartSentenceId = null;
      this.state.status = 'paused';
      this.notify();
      return;
    }

    if (this.audio) {
      this.audio.pause();
    }
  }

  public seekToMs(ms: number): void {
    if (this.state.paragraphStartSentenceId) {
      if (this.state.status === 'loading') this.pause();
      if (!this.sourceNode) this.stopBufferPlayback();
      this.sliceTargetEndMs = null;
      this.state.paragraphStartSentenceId = null;
    }
    const clamped = Math.max(0, Math.min(ms, this.state.durationMs));
    this.state.currentTimeMs = clamped;
    if (this.isApproved) {
      this.updateActiveSentenceByTime(clamped);
    }

    if (this.audioBuffer && this.audioCtx) {
      if (this.state.status === 'playing') {
        this.sliceTargetEndMs = null;
        this.startBufferAt(clamped, null);
        return;
      }
      this.notify();
      return;
    }

    if (this.audio) {
      this.isSeeking = true;
      this.audio.currentTime = clamped / 1000;
      this.notify();
    }
  }

  /**
   * Gentle lead-in inside the preceding silent gap (capped so it never overlaps the previous cue).
   * Because audio_timeline_mock.json is already 5ms-refined down to -48dB with a 20ms pre-onset pad,
   * even 0ms (exact) or 100ms starts cleanly before the very first consonant/vowel.
   */
  private getSafeStartMs(sentenceId: string, cueStartMs: number, leadInMs: number = 100): number {
    const currentIndex = this.currentTimeline.cues.findIndex((c) => c.sentenceId === sentenceId);
    const prevCue = currentIndex > 0 ? this.currentTimeline.cues[currentIndex - 1] : null;
    const minAllowedStart = prevCue && prevCue.endMs !== null ? prevCue.endMs + 40 : 0;
    return Math.max(minAllowedStart, cueStartMs - leadInMs);
  }

  public playSentence(sentenceId: string): void {
    this.unlockAudioContext();
    this.resetActivePlaybackState();

    const cue = this.currentTimeline.cues.find((c) => c.sentenceId === sentenceId);
    this.state.activeSentenceId = sentenceId;

    if (!cue || cue.startMs === null) {
      this.state.statusMessage = `句段 ${sentenceId} 尚无毫秒时间戳（状态: ${this.currentTimeline.status}），已安全降级为全文播放。`;
      this.play();
      this.notify();
      return;
    }

    this.state.statusMessage = null;
    this.targetLoopSentenceId = sentenceId;
    this.sliceTargetEndMs = null;
    const safeStartMs = this.getSafeStartMs(sentenceId, cue.startMs, 100);

    if (this.audioBuffer && this.audioCtx) {
      this.startBufferAt(safeStartMs, null);
      return;
    }

    if (this.audio) {
      this.seekHtmlAudioAndPlay(safeStartMs);
    }
    this.notify();
  }

  public getParagraphRange(firstSentenceId: string, lastSentenceId: string) {
    const startMs = this.currentTimeline.cues.find(cue => cue.sentenceId === firstSentenceId)?.startMs;
    const endMs = this.currentTimeline.cues.find(cue => cue.sentenceId === lastSentenceId)?.endMs;
    if (!Number.isInteger(startMs) || !Number.isInteger(endMs) ||
      startMs == null || endMs == null || startMs < 0 || endMs <= startMs || endMs > this.currentTimeline.durationMs) {
      return null;
    }
    return { startMs, endMs };
  }

  public playParagraphRange(firstSentenceId: string, lastSentenceId: string): void {
    const range = this.getParagraphRange(firstSentenceId, lastSentenceId);
    if (!range) return;

    this.unlockAudioContext();
    this.resetActivePlaybackState();
    this.state.paragraphStartSentenceId = firstSentenceId;
    this.state.activeSentenceId = firstSentenceId;
    this.state.statusMessage = null;
    this.sliceTargetEndMs = range.endMs;

    if (this.audioBuffer && this.audioCtx?.state === 'running' &&
        range.endMs <= Math.round(this.audioBuffer.duration * 1000)) {
      this.startBufferAt(range.startMs, range.endMs);
      return;
    }

    const generation = this.playGeneration;
    const onError = (error: unknown) => {
      if (generation !== this.playGeneration || !this.state.paragraphStartSentenceId) return;
      console.warn('Paragraph media playback failed:', error);
      this.finishHtmlParagraph(true);
    };
    if (!this.audio) {
      this.finishHtmlParagraph(true);
      return;
    }

    // Keep play() in the tap handler so iOS can authorize it before any async decode.
    this.state.status = 'loading';
    try {
      this.seekHtmlAudioAndPlay(range.startMs, onError);
      this.tickerTimer = window.setInterval(() => { this.checkHtmlParagraphEnd(); }, 25);
      this.notify();
    } catch (error) {
      onError(error);
    }
  }

  public nextSentence(): void {
    const currentIndex = this.currentTimeline.cues.findIndex(
      (c) => c.sentenceId === this.state.activeSentenceId,
    );
    if (currentIndex >= 0 && currentIndex < this.currentTimeline.cues.length - 1) {
      const nextCue = this.currentTimeline.cues[currentIndex + 1];
      this.playSentence(nextCue.sentenceId);
    }
  }

  public prevSentence(): void {
    const currentIndex = this.currentTimeline.cues.findIndex(
      (c) => c.sentenceId === this.state.activeSentenceId,
    );
    if (currentIndex > 0) {
      const prevCue = this.currentTimeline.cues[currentIndex - 1];
      this.playSentence(prevCue.sentenceId);
    }
  }

  public setPlaybackRate(rate: number): void {
    if (this.sourceNode && this.audioCtx) {
      // Re-anchor offset before changing rate so position stays exact
      const nowMs = this.getBufferCurrentMs();
      this.playbackAnchorOffsetSec = nowMs / 1000;
      this.playbackAnchorCtxTime = this.audioCtx.currentTime;
      this.sourceNode.playbackRate.value = rate;
    }
    if (this.audio) {
      this.audio.playbackRate = rate;
    }
    this.state.playbackRate = rate;
    this.notify();
  }

  public toggleLoopSentence(): void {
    this.isLoopingSentence = !this.isLoopingSentence;
    this.state.isLoopingSentence = this.isLoopingSentence;
    if (this.isLoopingSentence && this.state.activeSentenceId) {
      this.targetLoopSentenceId = this.state.activeSentenceId;
    }
    this.notify();
  }

  public setTimelineMode(approved: boolean): void {
    this.isApproved = approved;
    this.currentTimeline = approved ? audioTimelineApproved : audioTimelineRawMock;
    this.state.isApprovedTimeline = approved;
    if (!approved) {
      this.state.statusMessage = '已切换为未对齐 Mock 时间轴（NOT_ALIGNED），测试未核验时的安全降级展示。';
    } else {
      this.state.statusMessage = '已切换为已核验批准时间轴（APPROVED），支持 22 句精确点播与毫秒级高亮。';
    }
    this.notify();
  }

  public getState(): AudioState {
    return { ...this.state };
  }

  public getCues(): AudioCue[] {
    return this.currentTimeline.cues;
  }

  /**
   * Play only the specified sentence slice with 1ms sample-accurate onset & offset.
   * @param sentenceId The sentence to audition
   * @param exact If true, starts at cue.startMs and stops at cue.endMs (for calibration testing).
   *              If false (default), applies comfortable silent-gap padding (100ms lead-in, 120ms tail).
   */
  public playSentenceSlice(sentenceId: string, exact: boolean = false): void {
    this.unlockAudioContext();
    this.resetActivePlaybackState();

    const cue = this.currentTimeline.cues.find((c) => c.sentenceId === sentenceId);
    if (!cue || cue.startMs === null || cue.endMs === null) return;

    const startMs = exact ? cue.startMs : this.getSafeStartMs(sentenceId, cue.startMs, 100);
    const endMs = exact ? cue.endMs : Math.min(this.state.durationMs, cue.endMs + 120);

    this.sliceTargetEndMs = endMs;
    this.targetLoopSentenceId = sentenceId;
    this.state.activeSentenceId = sentenceId;

    if (this.audioBuffer && this.audioCtx) {
      this.startBufferAt(startMs, endMs);
      return;
    }

    if (this.audio) {
      this.seekHtmlAudioAndPlay(startMs);
      this.notify();
    }
  }

  /**
   * Update startMs and endMs for a specific sentence cue.
   * Immediately synchronizes in-memory structures and persists to localStorage.
   */
  public updateSentenceCue(sentenceId: string, startMs: number, endMs: number): void {
    const cue = this.currentTimeline.cues.find((c) => c.sentenceId === sentenceId);
    if (!cue) return;

    const safeStart = Math.max(0, Math.round(startMs));
    const safeEnd = Math.max(safeStart + 150, Math.round(endMs));

    cue.startMs = safeStart;
    cue.endMs = safeEnd;

    const approvedCue = audioTimelineApproved.cues.find((c) => c.sentenceId === sentenceId);
    if (approvedCue && approvedCue !== cue) {
      approvedCue.startMs = safeStart;
      approvedCue.endMs = safeEnd;
    }

    this.state.timelineRevision++;
    this.persistTimeline();
    this.notify();
  }

  /**
   * Reset timeline to factory default (clears localStorage cache)
   */
  public resetTimelineToDefault(): void {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(LEGACY_TIMELINE_STORAGE_KEY);
        localStorage.removeItem(TIMELINE_STORAGE_KEY);
      } catch {}
    }
    const cloned = JSON.parse(JSON.stringify(defaultTimelineJson)) as AudioTimeline;
    this.currentTimeline = cloned;
    Object.assign(audioTimelineApproved, cloned);
    this.state.timelineRevision++;
    this.notify();
  }

  /**
   * Export the current in-memory timeline as JSON string
   */
  public exportTimelineJSON(): string {
    return JSON.stringify(this.currentTimeline, null, 2);
  }

  /**
   * Restore / calibrate a sentence to its verified M4A acoustic ground-truth boundaries
   */
  public autoCalibrateSentence(sentenceId: string): {
    sentenceId: string;
    oldStart: number;
    oldEnd: number;
    newStart: number;
    newEnd: number;
    message: string;
  } {
    const cue = this.currentTimeline.cues.find((c) => c.sentenceId === sentenceId);
    if (!cue || cue.startMs === null || cue.endMs === null) {
      return {
        sentenceId,
        oldStart: 0,
        oldEnd: 0,
        newStart: 0,
        newEnd: 0,
        message: '未找到有效时间轴数据',
      };
    }

    const oldStart = cue.startMs;
    const oldEnd = cue.endMs;
    const defaultCue = (defaultTimelineJson as AudioTimeline).cues.find(
      (c) => c.sentenceId === sentenceId,
    );

    const newStart = defaultCue?.startMs ?? oldStart;
    const newEnd = defaultCue?.endMs ?? oldEnd;

    cue.startMs = newStart;
    cue.endMs = newEnd;

    const approvedCue = audioTimelineApproved.cues.find((c) => c.sentenceId === sentenceId);
    if (approvedCue && approvedCue !== cue) {
      approvedCue.startMs = newStart;
      approvedCue.endMs = newEnd;
    }

    this.state.timelineRevision++;
    this.persistTimeline();
    this.notify();

    return {
      sentenceId,
      oldStart,
      oldEnd,
      newStart,
      newEnd,
      message: `已校准 ${sentenceId.toUpperCase()}：起点 ${(newStart / 1000).toFixed(2)}s，终点 ${(newEnd / 1000).toFixed(2)}s (已保存)`,
    };
  }
}

export const audioEngine = new AudioEngine();
