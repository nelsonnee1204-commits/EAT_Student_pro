import React, { useEffect, useState } from 'react';
import { audioEngine, AudioState } from '../../services/audioEngine';
import { themeMap } from '../../utils/themeConfig';
import { ThemeStyle } from '../../types/article';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat1,
  Volume2,
  Wand2,
  ChevronLeft,
  ChevronRight,
  Download,
  RotateCcw,
  Check,
} from 'lucide-react';

interface AudioPlayerBarProps {
  theme: ThemeStyle;
  hasLessonEditPermission?: boolean;
  onSentenceClick?: (sentenceId: string) => void;
}

export const AudioPlayerBar: React.FC<AudioPlayerBarProps> = ({
  theme,
  hasLessonEditPermission = true,
  onSentenceClick,
}) => {
  const [audioState, setAudioState] = useState<AudioState>(audioEngine.getState());
  const [fineTuneFeedback, setFineTuneFeedback] = useState<string | null>(null);
  const currentTheme = themeMap[theme];

  useEffect(() => {
    const unsub = audioEngine.subscribe(setAudioState);
    return () => unsub();
  }, []);

  const formatTime = (ms: number) => {
    const totalSeconds = Math.floor(ms / 1000);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    audioEngine.seekToMs(val);
  };

  const cues = audioEngine.getCues();
  const activeCue = cues.find((c) => c.sentenceId === audioState.activeSentenceId) || cues[0];

  // Adjust Start Time (offset in ms: -100 or +100)
  const handleAdjustStart = (offsetMs: number) => {
    if (!activeCue || activeCue.startMs === null || activeCue.endMs === null) return;
    const newStart = Math.max(0, activeCue.startMs + offsetMs);
    if (newStart >= activeCue.endMs - 150) return; // Guard minimum duration

    audioEngine.updateSentenceCue(activeCue.sentenceId, newStart, activeCue.endMs);
    const direction = offsetMs < 0 ? '提前' : '延后';
    setFineTuneFeedback(`起点已${direction} ${Math.abs(offsetMs)}ms ➔ ${(newStart / 1000).toFixed(2)}s (已即时生效并保存)`);
    setTimeout(() => setFineTuneFeedback(null), 2500);
  };

  // Adjust End Time (offset in ms: -100 or +100)
  const handleAdjustEnd = (offsetMs: number) => {
    if (!activeCue || activeCue.startMs === null || activeCue.endMs === null) return;
    const newEnd = Math.max(activeCue.startMs + 150, activeCue.endMs + offsetMs);

    audioEngine.updateSentenceCue(activeCue.sentenceId, activeCue.startMs, newEnd);
    const direction = offsetMs < 0 ? '提前' : '延后';
    setFineTuneFeedback(`结束点已${direction} ${Math.abs(offsetMs)}ms ➔ ${(newEnd / 1000).toFixed(2)}s (已即时生效并保存)`);
    setTimeout(() => setFineTuneFeedback(null), 2500);
  };

  // Auto-calibrate current sentence
  const handleAutoCalibrate = () => {
    if (!activeCue) return;
    const result = audioEngine.autoCalibrateSentence(activeCue.sentenceId);
    setFineTuneFeedback(result.message);
    setTimeout(() => setFineTuneFeedback(null), 3000);
  };

  // Export updated timeline JSON
  const handleExportTimeline = () => {
    const jsonStr = audioEngine.exportTimelineJSON();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audio_timeline_mock.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setFineTuneFeedback('已导出修改后的 audio_timeline_mock.json');
    setTimeout(() => setFineTuneFeedback(null), 2500);
  };

  // Reset timeline to factory default
  const handleResetTimeline = () => {
    if (window.confirm('确定要清除所有微调并恢复初始默认时间轴吗？')) {
      audioEngine.resetTimelineToDefault();
      setFineTuneFeedback('已恢复初始默认时间轴');
      setTimeout(() => setFineTuneFeedback(null), 2500);
    }
  };

  return (
    <div className={`w-full ${currentTheme.playerBg} px-3 md:px-6 py-2.5 transition-all z-40 shrink-0 border-t border-slate-200/70 dark:border-slate-800`}>
      <div className="max-w-6xl mx-auto flex flex-col gap-2.5">
        {/* Timeline Progress Bar & Scrubbing (Refined ultra-thin axis) */}
        <div className="w-full flex items-center gap-3">
          <span className="text-[11px] font-mono tabular-nums opacity-75 shrink-0 w-9 text-right">
            {formatTime(audioState.currentTimeMs)}
          </span>

          {(() => {
            const safeDuration = Math.max(1, audioState.durationMs);
            const progressPercent = Math.min(
              100,
              Math.max(0, (audioState.currentTimeMs / safeDuration) * 100),
            );
            return (
              <div className="relative flex-1 flex items-center group h-5 select-none">
                {/* Visual thin track (2.5px resting -> 3.5px hover) */}
                <div className="w-full h-[2.5px] group-hover:h-[3.5px] rounded-full bg-slate-300/80 dark:bg-slate-700/80 overflow-hidden transition-all pointer-events-none">
                  <div
                    className="h-full bg-indigo-600 dark:bg-indigo-400 rounded-full transition-[width] duration-75"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {/* Accessible transparent range scrubber */}
                <input
                  type="range"
                  min={0}
                  max={audioState.durationMs}
                  value={audioState.currentTimeMs}
                  onChange={handleSeek}
                  aria-label="音频播放进度"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
                />

                {/* Playhead dot */}
                <div
                  style={{ left: `${progressPercent}%` }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-indigo-600 dark:bg-indigo-400 shadow-xs ring-2 ring-white dark:ring-slate-900 pointer-events-none z-25 transition-transform group-hover:scale-125"
                />

                {/* Fine Sentence Marker Ticks */}
                {audioState.isApprovedTimeline &&
                  cues.map((cue) => {
                    if (cue.startMs === null) return null;
                    const leftPercent = (cue.startMs / safeDuration) * 100;
                    const isActive = audioState.activeSentenceId === cue.sentenceId;
                    return (
                      <div
                        key={cue.sentenceId}
                        onClick={() => {
                          audioEngine.playSentence(cue.sentenceId);
                          onSentenceClick?.(cue.sentenceId);
                        }}
                        title={`${cue.sentenceId}: ${cue.text}`}
                        style={{ left: `${leftPercent}%` }}
                        className={`absolute top-1/2 -translate-y-1/2 rounded-full cursor-pointer transition-all z-30 ${
                          isActive
                            ? 'w-[2px] h-2 bg-amber-400 scale-125 ring-1 ring-amber-300/60'
                            : 'w-[1.5px] h-1.5 bg-slate-400/55 hover:bg-indigo-400 hover:h-2'
                        }`}
                      />
                    );
                  })}
              </div>
            );
          })()}

          <span className="text-[11px] font-mono tabular-nums opacity-75 shrink-0 w-9">
            {formatTime(audioState.durationMs)}
          </span>
        </div>

        {/* Player Primary Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Left: Active Sentence Tag */}
          <div className="flex items-center gap-2 max-w-[280px] md:max-w-md truncate">
            <div className="text-xs truncate font-medium opacity-90 flex items-center gap-1.5">
              <span className="font-mono text-indigo-600 dark:text-indigo-400 font-bold bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0.5 rounded border border-indigo-200/50 dark:border-indigo-800/40">
                {audioState.activeSentenceId?.toUpperCase() || 'S001'}
              </span>
              <span className="truncate text-slate-700 dark:text-slate-200">
                {activeCue?.text || '点击任意英文句子即可即时定位播放'}
              </span>
            </div>
          </div>

          {/* Center: Playback Controls */}
          <div className="flex items-center gap-2 mx-auto md:mx-0">
            {/* Prev Sentence */}
            <button
              onClick={() => audioEngine.prevSentence()}
              className="p-1.5 rounded-lg opacity-70 hover:opacity-100 transition-opacity hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              title="上一句"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            {/* Play / Pause Primary Button */}
            <button
              onClick={() => audioEngine.togglePlay()}
              className={`w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                theme === 'playful'
                  ? 'bg-amber-500 text-white shadow-md shadow-amber-300'
                  : theme === 'adventure'
                  ? 'bg-gradient-to-r from-amber-500 to-emerald-500 text-slate-950 font-bold'
                  : theme === 'modern'
                  ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg shadow-violet-500/25'
                  : 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
              }`}
              title={audioState.status === 'playing' ? '暂停' : '播放'}
            >
              {audioState.status === 'playing' ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            {/* Next Sentence */}
            <button
              onClick={() => audioEngine.nextSentence()}
              className="p-1.5 rounded-lg opacity-70 hover:opacity-100 transition-opacity hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              title="下一句"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            {/* Loop Current Sentence */}
            <button
              onClick={() => audioEngine.toggleLoopSentence()}
              className={`p-1.5 rounded-lg text-xs flex items-center gap-1 transition-all cursor-pointer ${
                audioState.isLoopingSentence
                  ? 'bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 font-bold ring-1 ring-indigo-400'
                  : 'opacity-60 hover:opacity-100'
              }`}
              title="单句循环练习"
            >
              <Repeat1 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline text-[11px]">单句循环</span>
            </button>
          </div>

          {/* Right: Speed Pills */}
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-black/5 dark:bg-white/10 p-0.5 rounded-lg text-[11px] font-mono">
              {[0.75, 1.0, 1.25].map((rate) => (
                <button
                  key={rate}
                  onClick={() => audioEngine.setPlaybackRate(rate)}
                  className={`px-1.5 py-0.5 rounded-md transition-colors cursor-pointer ${
                    audioState.playbackRate === rate
                      ? 'bg-white dark:bg-slate-800 font-bold text-slate-900 dark:text-white shadow-xs'
                      : 'opacity-60 hover:opacity-100'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 句子精调与时间标定面板 (教案编辑权限专属 - 单行紧凑设计) */}
        {hasLessonEditPermission && activeCue && activeCue.startMs !== null && activeCue.endMs !== null && (
          <div className="mt-1 pt-2 border-t border-slate-200/60 dark:border-slate-800/80 flex flex-col md:flex-row items-center justify-between gap-2 p-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
            {/* Left: 句子精调 + 起点提前 / 起点延后 */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={handleAutoCalibrate}
                className="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1 shadow-sm transition-all cursor-pointer"
                title="自动分析语速与静音区，校准当前句起止点"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>句子精调</span>
              </button>

              <button
                onClick={() => handleAdjustStart(-100)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-0.5 cursor-pointer"
                title="起点提前 100ms (-0.1s)"
              >
                <ChevronLeft className="w-3 h-3 text-indigo-500" />
                <span>起点提前</span>
              </button>
              <button
                onClick={() => handleAdjustStart(100)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-0.5 cursor-pointer"
                title="起点延后 100ms (+0.1s)"
              >
                <span>起点延后</span>
                <ChevronRight className="w-3 h-3 text-indigo-500" />
              </button>
            </div>

            {/* Center: 起点 ~ 终点 (时长) 代替 s020 句子文本 */}
            <div className="flex items-center justify-center gap-2 px-2 py-0.5">
              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded-lg shadow-xs font-medium">
                起点 {(activeCue.startMs / 1000).toFixed(2)}s ~ 终点 {(activeCue.endMs / 1000).toFixed(2)}s (时长: {((activeCue.endMs - activeCue.startMs) / 1000).toFixed(2)}s)
              </span>
              {fineTuneFeedback && (
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 animate-fade-in-slide-up whitespace-nowrap">
                  {fineTuneFeedback}
                </span>
              )}
            </div>

            {/* Right: 终点提前/延后 + 精准试听 + 顺滑试听 + 导出/重置 */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                onClick={() => handleAdjustEnd(-100)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-0.5 cursor-pointer"
                title="结束点提前 100ms (-0.1s)"
              >
                <ChevronLeft className="w-3 h-3 text-indigo-500" />
                <span>终点提前</span>
              </button>
              <button
                onClick={() => handleAdjustEnd(100)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-0.5 cursor-pointer"
                title="结束点延后 100ms (+0.1s)"
              >
                <span>终点延后</span>
                <ChevronRight className="w-3 h-3 text-indigo-500" />
              </button>

              <button
                onClick={() => audioEngine.playSentenceSlice(activeCue.sentenceId, true)}
                className="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center gap-1 transition-all cursor-pointer border border-indigo-200/60 dark:border-indigo-800/60"
                title="以当前微调后的绝对时间戳严格试听（验证起止点物理精确度）"
              >
                <Volume2 className="w-3.5 h-3.5 text-indigo-500" />
                <span>精准试听</span>
              </button>

              <button
                onClick={() => audioEngine.playSentenceSlice(activeCue.sentenceId, false)}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-all cursor-pointer"
                title="带 300ms 前导缓冲试听（检验学生端播放听感）"
              >
                <Volume2 className="w-3.5 h-3.5 text-slate-500" />
                <span>顺滑试听</span>
              </button>

              <button
                onClick={handleExportTimeline}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors flex items-center gap-1 cursor-pointer"
                title="将已微调的最新时间轴完整导出为 audio_timeline_mock.json"
              >
                <Download className="w-3 h-3" />
                <span>导出</span>
              </button>

              <button
                onClick={handleResetTimeline}
                className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                title="重置当前所有微调并恢复初始默认时间轴"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

