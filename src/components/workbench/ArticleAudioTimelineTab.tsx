/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioCue, AudioTimeline, ThemeStyle } from '../../types/article';
import { ArticleDetail } from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { formatMs } from '../../utils/workbenchExport';
import {
  AlertTriangle,
  CheckCircle2,
  FileAudio,
  Loader2,
  Pause,
  Play,
  Save,
  Upload,
} from 'lucide-react';

interface ArticleAudioTimelineTabProps {
  theme: ThemeStyle;
  detail: ArticleDetail;
  onRefresh: () => Promise<void>;
}

export const ArticleAudioTimelineTab: React.FC<ArticleAudioTimelineTabProps> = ({
  theme,
  detail,
  onRefresh,
}) => {
  const currentTheme = themeMap[theme];
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopBoundaryMsRef = useRef<number | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const localAudioInputRef = useRef<HTMLInputElement>(null);

  const initialTimeline = useMemo<Partial<AudioTimeline>>(() => {
    const raw = (detail.audioTimeline || {}) as Partial<AudioTimeline>;
    return {
      schemaVersion: raw.schemaVersion || '2.0',
      articleId: raw.articleId || detail.articleId,
      articleVersionId: raw.articleVersionId || `rev_${detail.revision}`,
      audioAssetId: raw.audioAssetId || `aud_${detail.articleId}`,
      audioSha256: raw.audioSha256 || '',
      sourceFile: raw.sourceFile || '',
      durationMs: typeof raw.durationMs === 'number' ? raw.durationMs : 0,
      status: raw.status || 'NOT_ALIGNED',
      method: raw.method ?? 'manual',
      cues: Array.isArray(raw.cues) ? raw.cues.map((c) => ({ ...c })) : [],
    };
  }, [detail]);

  const [draftTimeline, setDraftTimeline] = useState<Partial<AudioTimeline>>(initialTimeline);
  const [audioSrc, setAudioSrc] = useState<string | null>(null);
  const [audioSourceLabel, setAudioSourceLabel] = useState<string>('尚未挂载试听音源');
  const [playingCueKey, setPlayingCueKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDraftTimeline(initialTimeline);
  }, [initialTimeline]);

  // Cleanup local ObjectURL and audio playback on unmount or article switch
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
      if (audioSrc && audioSrc.startsWith('blob:')) {
        URL.revokeObjectURL(audioSrc);
      }
    };
  }, [audioSrc]);

  const editable = detail.status === 'draft' || detail.status === 'published';
  const sameAudio = draftTimeline.audioSha256?.toLowerCase() === initialTimeline.audioSha256?.toLowerCase();
  const validAudioSha = /^[a-f0-9]{64}$/i.test(draftTimeline.audioSha256 ?? '');
  const cues = Array.isArray(draftTimeline.cues) ? draftTimeline.cues : [];
  const durationMs = typeof draftTimeline.durationMs === 'number' ? draftTimeline.durationMs : 0;

  // Dual-boundary integrity audit (0 <= startMs < endMs <= durationMs)
  const cueIssues = useMemo(() => {
    const issues = new Map<number, string>();
    cues.forEach((cue, idx) => {
      if (cue.startMs === null || cue.endMs === null || cue.startMs === undefined || cue.endMs === undefined) {
        issues.set(idx, '起止时间缺失');
        return;
      }
      if (!Number.isSafeInteger(cue.startMs) || !Number.isSafeInteger(cue.endMs)) {
        issues.set(idx, '起止时间须为整数毫秒');
        return;
      }
      if (cue.startMs < 0) {
        issues.set(idx, 'startMs 不能小于 0');
        return;
      }
      if (cue.endMs <= cue.startMs) {
        issues.set(idx, 'endMs 必须严格大于 startMs');
        return;
      }
      if (durationMs > 0 && cue.endMs > durationMs) {
        issues.set(idx, `超出总时长 (${durationMs}ms)`);
      }
    });
    return issues;
  }, [cues, durationMs]);

  const stopAudioCache = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    stopBoundaryMsRef.current = null;
    setPlayingCueKey(null);
  };

  const handleLoadSignedAudio = async () => {
    setFeedback(null);
    try {
      const pkg = await teacherArticlesService.getPublishedPackage(detail.articleId);
      if (!pkg.audio?.url) {
        setFeedback({ type: 'err', text: '该已发布包暂未关联 OSS 音频 URL。' });
        return;
      }
      stopAudioCache();
      setAudioSrc(pkg.audio.url);
      setAudioSourceLabel('OSS 限时签名音轨 (24h)');
    } catch (err) {
      setFeedback({ type: 'err', text: formatEatApiError(err) });
    }
  };

  const handleSelectLocalAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopAudioCache();
    if (audioSrc && audioSrc.startsWith('blob:')) {
      URL.revokeObjectURL(audioSrc);
    }
    const blobUrl = URL.createObjectURL(file);
    setAudioSrc(blobUrl);
    setAudioSourceLabel(`本地临时试听: ${file.name}`);
    e.target.value = '';
  };

  const handlePlayCue = (cue: AudioCue) => {
    if (!audioSrc) {
      setFeedback({ type: 'err', text: '请先点击上方「加载本地试听音频」或「拉取已发布 OSS 音轨」后再试听句子。' });
      return;
    }
    if (typeof cue.startMs !== 'number' || typeof cue.endMs !== 'number' || cue.endMs <= cue.startMs) {
      setFeedback({ type: 'err', text: `句子 ${cue.sentenceId} 的双边界时间戳非法，无法定位播放。` });
      return;
    }
    const key = cue.sentenceId || cue.segmentKey;
    if (playingCueKey === key) {
      stopAudioCache();
      return;
    }
    // Always clear previous playback state before switching cues
    stopAudioCache();
    if (audioRef.current) {
      stopBoundaryMsRef.current = cue.endMs;
      audioRef.current.currentTime = cue.startMs / 1000;
      setPlayingCueKey(key);
      void audioRef.current.play().catch((err) => {
        setFeedback({ type: 'err', text: `音频播放失败：${err instanceof Error ? err.message : String(err)}` });
        stopAudioCache();
      });
    }
  };

  const updateCueBoundary = (index: number, field: 'startMs' | 'endMs', nextValue: number) => {
    const sanitized = Math.max(0, Math.round(nextValue));
    setDraftTimeline((prev) => {
      const nextCues = [...(prev.cues || [])];
      nextCues[index] = { ...nextCues[index], [field]: sanitized };
      return { ...prev, cues: nextCues };
    });
  };

  const handleImportTimelineJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<AudioTimeline>;
      if (parsed.articleId !== detail.articleId || !Array.isArray(parsed.cues)) {
        throw new Error('时间轴必须对应当前教案并包含句子时间段。');
      }
      setDraftTimeline((prev) => ({
        ...prev,
        ...parsed,
        articleId: detail.articleId,
        cues: Array.isArray(parsed.cues) ? parsed.cues : prev.cues || [],
      }));
      setFeedback({ type: 'ok', text: `已载入时间轴文件 ${file.name}，请核对后点击保存入库。` });
    } catch (err) {
      setFeedback({ type: 'err', text: `时间轴 JSON 解析失败：${err instanceof Error ? err.message : String(err)}` });
    } finally {
      e.target.value = '';
    }
  };

  const canSave = editable && validAudioSha && Number.isSafeInteger(durationMs) && durationMs > 0 &&
    cues.length > 0 && cueIssues.size === 0 && (detail.status !== 'published' || (sameAudio && !!detail.audioObjectKey));

  const handleSaveTimeline = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      // A timeline import can revise boundaries. Only the server's verified upload establishes the object key.
      const { audioObjectKey: _importedObjectKey, ...timeline } = draftTimeline as Partial<AudioTimeline> & { audioObjectKey?: string };
      const payloadTimeline = {
        ...timeline,
        audioSha256: timeline.audioSha256?.toLowerCase(),
        ...(sameAudio && detail.audioObjectKey ? { audioObjectKey: detail.audioObjectKey } : {}),
        articleId: detail.articleId,
        status: draftTimeline.status === 'NOT_ALIGNED' && cues.length > 0 ? 'ALIGNED_NEEDS_REVIEW' : draftTimeline.status,
      };
      if (detail.status === 'published') {
        const res = await teacherArticlesService.correctAndPublish(detail.articleId, {
          expectedRevision: detail.revision,
          audioTimeline: payloadTimeline as Record<string, unknown>,
        });
        setFeedback({
          type: 'ok',
          text: `已通过受控勘误发布新版时间轴：rev.${res.revision}, publishVersion v${res.publishVersion ?? '—'}`,
        });
      } else {
        const res = await teacherArticlesService.saveTimeline(detail.articleId, {
          expectedRevision: detail.revision,
          timeline: payloadTimeline as Record<string, unknown>,
        });
        setFeedback({ type: 'ok', text: `双边界时间轴已保存至 Backend (rev.${res.revision})。` });
      }
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <audio
        ref={audioRef}
        src={audioSrc || undefined}
        onTimeUpdate={() => {
          const a = audioRef.current;
          const endMs = stopBoundaryMsRef.current;
          if (a && endMs !== null && a.currentTime * 1000 >= endMs) {
            stopAudioCache();
          }
        }}
        onEnded={() => stopAudioCache()}
        className="hidden"
      />

      {/* Top Audio & Timeline Meta Bar */}
      <div className={`p-4 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>
              双边界音频时间轴精调 (0 ≤ startMs &lt; endMs ≤ durationMs)
            </h3>
            <p className="text-[11px] font-mono text-slate-500">
              严禁使用下一句起点推算本句结尾；当前试听源：{audioSourceLabel}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={localAudioInputRef}
              type="file"
              accept=".m4a,.mp3,audio/*"
              onChange={handleSelectLocalAudio}
              className="hidden"
            />
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportTimelineJson}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => localAudioInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <FileAudio className="w-3.5 h-3.5" />
              <span>加载本地试听音频</span>
            </button>

            {detail.status === 'published' && (
              <button
                type="button"
                onClick={handleLoadSignedAudio}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/40 flex items-center gap-1.5 cursor-pointer"
              >
                <FileAudio className="w-3.5 h-3.5" />
                <span>拉取 OSS 音轨试听</span>
              </button>
            )}

            <button
              type="button"
              disabled={!editable || saving}
              onClick={() => importInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>导入对齐 JSON</span>
            </button>

            <button
              type="button"
              disabled={!canSave || saving}
              onClick={handleSaveTimeline}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 ${currentTheme.accentBtn}`}
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{detail.status === 'published' ? '勘误并发布时间轴' : `保存时间轴 rev.${detail.revision}`}</span>
            </button>
          </div>
        </div>

        {!editable && <p className="text-xs text-slate-500">Reviewed 教案可试听。编辑时间轴前请先退回草稿。</p>}
        {detail.status === 'published' && !sameAudio && (
          <p role="alert" className="text-xs text-rose-600">已发布时间轴勘误必须沿用已核验的原声音轨。</p>
        )}

        {/* Editable Audio Metadata Strip (audioSha256 & durationMs & status) */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
          <label className="sm:col-span-2 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500">audioSha256 (上传音轨前必须一致)</span>
            <input
              type="text"
              disabled={!editable || saving}
              value={draftTimeline.audioSha256 || ''}
              onChange={(e) => setDraftTimeline((p) => ({ ...p, audioSha256: e.target.value.trim() }))}
              placeholder="64 位小写 hex"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] font-mono text-[11px] outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-semibold text-slate-500">总时长 durationMs</span>
            <input
              type="number"
              min={0}
              disabled={!editable || saving}
              value={durationMs}
              onChange={(e) => setDraftTimeline((p) => ({ ...p, durationMs: Math.max(0, Number(e.target.value)) }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] font-mono text-xs tabular-nums outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-semibold text-slate-500">对齐状态 status</span>
            <select
              disabled={!editable || saving}
              value={draftTimeline.status || 'NOT_ALIGNED'}
              onChange={(e) =>
                setDraftTimeline((p) => ({ ...p, status: e.target.value as AudioTimeline['status'] }))
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs outline-none"
            >
              <option value="NOT_ALIGNED">NOT_ALIGNED</option>
              <option value="TRANSCRIPT_PENDING">TRANSCRIPT_PENDING</option>
              <option value="ALIGNED_NEEDS_REVIEW">ALIGNED_NEEDS_REVIEW</option>
              <option value="APPROVED">APPROVED</option>
              <option value="FAILED">FAILED</option>
            </select>
          </label>
        </div>

        {/* Visual Dual-Boundary Interval Bar */}
        {durationMs > 0 && cues.length > 0 && (
          <div className="pt-1 space-y-1">
            <div className="flex justify-between text-[10px] font-mono text-slate-500 tabular-nums">
              <span>00:00.000</span>
              <span>区间分布可视化 ({cues.length} cues)</span>
              <span>{formatMs(durationMs)}</span>
            </div>
            <div className="relative h-6 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
              {cues.map((cue, idx) => {
                if (typeof cue.startMs !== 'number' || typeof cue.endMs !== 'number' || cue.endMs <= cue.startMs) {
                  return null;
                }
                const leftPct = Math.min(100, Math.max(0, (cue.startMs / durationMs) * 100));
                const widthPct = Math.min(100 - leftPct, Math.max(0.6, ((cue.endMs - cue.startMs) / durationMs) * 100));
                const isActive = playingCueKey === (cue.sentenceId || cue.segmentKey);
                return (
                  <button
                    key={cue.sentenceId || idx}
                    type="button"
                    onClick={() => handlePlayCue(cue)}
                    title={`${cue.sentenceId}: ${formatMs(cue.startMs)} - ${formatMs(cue.endMs)}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={`absolute top-1 bottom-1 rounded-sm cursor-pointer transition-colors ${
                      cueIssues.has(idx)
                        ? 'bg-rose-500/80'
                        : isActive
                        ? 'bg-emerald-500'
                        : 'bg-indigo-500/75 hover:bg-indigo-400'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {cueIssues.size > 0 && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>发现 {cueIssues.size} 条双边界时间戳异常，请修正后再保存至 Backend。</span>
        </div>
      )}

      {/* Dual-Boundary Cue Table */}
      <div className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl overflow-hidden`}>
        {cues.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            当前尚无双边界 Cue 数据（新空白 Draft 默认为空）。可导入 Python 对齐生成的 audio_timeline.json 或通过 Tab 1 导入 8 份 JSON。
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[500px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 z-10">
                <tr>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">句子 / Key</th>
                  <th className="py-2.5 px-3 font-semibold">正文片段</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">startMs (起)</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">endMs (止)</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">净时长</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">试听</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {cues.map((cue, idx) => {
                  const key = cue.sentenceId || cue.segmentKey || String(idx);
                  const isPlaying = playingCueKey === key;
                  const err = cueIssues.get(idx);
                  const cueDur =
                    typeof cue.startMs === 'number' && typeof cue.endMs === 'number'
                      ? cue.endMs - cue.startMs
                      : null;

                  return (
                    <tr key={key} className={err ? 'bg-rose-50/40 dark:bg-rose-950/20' : undefined}>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap align-top">
                        <div className="font-semibold text-indigo-600 dark:text-indigo-400">{cue.sentenceId}</div>
                        <div className="text-[10px] text-slate-400">{cue.segmentKey}</div>
                      </td>
                      <td className="py-2.5 px-3 min-w-[200px] max-w-md align-top">
                        <div className="line-clamp-2 leading-relaxed">{cue.text}</div>
                        {err && <div className="text-[11px] font-semibold text-rose-600 mt-0.5">{err}</div>}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap align-top">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => updateCueBoundary(idx, 'startMs', (cue.startMs ?? 0) - 50)}
                            className="px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px] hover:bg-black/5 cursor-pointer"
                          >
                            -50
                          </button>
                          <input
                            type="number"
                            disabled={!editable || saving}
                            value={cue.startMs ?? ''}
                            onChange={(e) => updateCueBoundary(idx, 'startMs', Number(e.target.value))}
                            className="w-20 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent font-mono text-xs tabular-nums text-right outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => updateCueBoundary(idx, 'startMs', (cue.startMs ?? 0) + 50)}
                            className="px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px] hover:bg-black/5 cursor-pointer"
                          >
                            +50
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap align-top">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => updateCueBoundary(idx, 'endMs', (cue.endMs ?? 0) - 50)}
                            className="px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px] hover:bg-black/5 cursor-pointer"
                          >
                            -50
                          </button>
                          <input
                            type="number"
                            disabled={!editable || saving}
                            value={cue.endMs ?? ''}
                            onChange={(e) => updateCueBoundary(idx, 'endMs', Number(e.target.value))}
                            className="w-20 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent font-mono text-xs tabular-nums text-right outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => updateCueBoundary(idx, 'endMs', (cue.endMs ?? 0) + 50)}
                            className="px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px] hover:bg-black/5 cursor-pointer"
                          >
                            +50
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] tabular-nums whitespace-nowrap align-top">
                        {cueDur !== null && cueDur > 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{cueDur} ms</span>
                          </span>
                        ) : (
                          <span className="text-rose-500">--</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap align-top">
                        <button
                          type="button"
                          onClick={() => handlePlayCue(cue)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                            isPlaying
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5'
                          }`}
                        >
                          {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          <span>{isPlaying ? '停止' : '试听'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
