/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ThemeStyle } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import {
  checkLessonGeneratorHealth,
  downloadCompleteLessonZip,
  downloadDifficultNarrationScript,
  downloadVocabAudioOnlyZip,
  GeneratedLessonClientResult,
  type LessonGenerationModeOption,
  type LessonTargetLevelOption,
  requestGenerateLessonResources,
  toImportEightResourcesInput,
} from '../../services/lessonGeneratorClient';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import {
  arrayBufferToRawBase64,
  formatMs,
  probeAudioDurationMs,
} from '../../utils/workbenchExport';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FileAudio,
  FileText,
  Loader2,
  Sparkles,
  UploadCloud,
  Volume2,
  X,
} from 'lucide-react';

interface GenerateLessonModalProps {
  theme: ThemeStyle;
  isOpen: boolean;
  onClose: () => void;
  onImportedDraft: (articleId: string) => void;
}

function inferTitleFromText(text: string): string {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  const first = lines[0];
  if (first.length <= 80 && !/[.!?]$/.test(first)) {
    return first;
  }
  return '';
}

export const GenerateLessonModal: React.FC<GenerateLessonModalProps> = ({
  theme,
  isOpen,
  onClose,
  onImportedDraft,
}) => {
  const currentTheme = themeMap[theme];

  const [englishFilename, setEnglishFilename] = useState('');
  const [englishText, setEnglishText] = useState('');
  const [chineseFilename, setChineseFilename] = useState('');
  const [chineseText, setChineseText] = useState('');
  const [articleTitle, setArticleTitle] = useState('');
  const [targetLevel, setTargetLevel] = useState<LessonTargetLevelOption>('auto');
  const [generationMode, setGenerationMode] = useState<LessonGenerationModeOption>('cross_validate');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioDurationMs, setAudioDurationMs] = useState<number | null>(null);

  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [generating, setGenerating] = useState(false);
  const [importingDraft, setImportingDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [generated, setGenerated] = useState<GeneratedLessonClientResult | null>(null);
  const [playingVocabId, setPlayingVocabId] = useState<string | null>(null);
  const previewAudioRef = React.useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      setPlayingVocabId(null);
      return;
    }
    setError(null);
    void checkLessonGeneratorHealth()
      .then((res) => setGeminiConfigured(res.geminiConfigured))
      .catch(() => setGeminiConfigured(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleEnglishFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    const content = await file.text();
    setEnglishFilename(file.name);
    setEnglishText(content);
    setGenerated(null);
    setStatusNote(null);
    setError(null);
    if (!articleTitle.trim()) {
      const guessed = inferTitleFromText(content);
      if (guessed) setArticleTitle(guessed);
    }
  };

  const handleChineseFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    const content = await file.text();
    setChineseFilename(file.name);
    setChineseText(content);
  };

  const handleAudioFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    setAudioFile(file);
    setGenerated(null);
    setStatusNote(null);
    setError(null);
    const ms = await probeAudioDurationMs(file);
    setAudioDurationMs(ms);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!englishText.trim()) {
      setError('请先选择或粘贴英文正文文本（.txt / .md）。');
      return;
    }
    if (!audioFile) {
      setError('请先选择配套音频文件（.m4a）。');
      return;
    }

    setGenerating(true);
    setError(null);
    setStatusNote(
      '正在调用服务端 Gemini 生成 9 类结构化教案资源、对齐正文时间轴，并生成难句精解标准配音脚本…'
    );

    try {
      const result = await requestGenerateLessonResources({
        englishText,
        chineseText,
        articleTitle,
        audioFile,
        clientDurationMs: audioDurationMs,
        targetLevel,
        generationMode,
        onProgress: ({ progressMessage, elapsedMs }) => {
          const sec = Math.max(0, Math.round(elapsedMs / 1000));
          setStatusNote(sec > 0 ? `${progressMessage}（已耗时 ${sec}s）` : progressMessage);
        },
      });
      setGenerated(result);

      const zipFilename = await downloadCompleteLessonZip(result, audioFile);
      const diffCount = result.stats?.difficultCount ?? 0;
      const vocabCount = result.stats?.vocabCount ?? 0;
      setStatusNote(
        `已完成生成并自动下载资源包「${zipFilename}」（含 9 份标准 JSON、audio.m4a、${diffCount} 条难句配音脚本及 ${vocabCount} 条云字典对齐生词；生词发音由云字典 OSS 统一提供）。`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatusNote(null);
    } finally {
      setGenerating(false);
    }
  };

  const handleRedownloadAll = async () => {
    if (!generated || !audioFile) return;
    try {
      const zipName = await downloadCompleteLessonZip(generated, audioFile);
      setStatusNote(`已下载完整资源包：${zipName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadVocabAudioOnly = async () => {
    if (!generated) return;
    try {
      const zipName = await downloadVocabAudioOnlyZip(generated);
      setStatusNote(`已下载生词音频包：${zipName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadNarrationScriptOnly = () => {
    if (!generated) return;
    try {
      const scriptName = downloadDifficultNarrationScript(generated);
      setStatusNote(`已导出难句精解标准配音脚本：${scriptName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDirectImportDraft = async () => {
    if (!generated || !audioFile) return;
    setImportingDraft(true);
    setError(null);
    try {
      const importPayload = toImportEightResourcesInput(generated);
      const draft = await teacherArticlesService.importDraft(importPayload);

      try {
        const audioBuf = await audioFile.arrayBuffer();
        const audioBase64 = arrayBufferToRawBase64(audioBuf);
        await teacherArticlesService.uploadAudio(draft.articleId, {
          expectedRevision: draft.revision,
          filename: 'audio.m4a',
          base64: audioBase64,
        });
      } catch (audioErr) {
        setStatusNote(
          `教案草稿 ${draft.articleId} 已导入，但音频自动上传未完成（可进入详情页手动上传）：${formatEatApiError(
            audioErr
          )}`
        );
      }

      onImportedDraft(draft.articleId);
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setImportingDraft(false);
    }
  };

  const playVocabPreview = (id: string, mimeType: string, base64: string) => {
    if (!base64) return;
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    setPlayingVocabId(id);
    const audio = new Audio(`data:${mimeType};base64,${base64}`);
    previewAudioRef.current = audio;
    audio.onended = () => {
      if (previewAudioRef.current === audio) previewAudioRef.current = null;
      setPlayingVocabId(null);
    };
    audio.onerror = () => {
      if (previewAudioRef.current === audio) previewAudioRef.current = null;
      setPlayingVocabId(null);
    };
    void audio.play().catch(() => {
      if (previewAudioRef.current === audio) previewAudioRef.current = null;
      setPlayingVocabId(null);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="generate-lesson-title"
    >
      <div
        className={`w-full max-w-3xl max-h-[90vh] flex flex-col ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl overflow-hidden`}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3
              id="generate-lesson-title"
              className={`text-base font-bold flex items-center gap-2 ${currentTheme.textHeading}`}
            >
              <Sparkles className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              <span>&lt;正文+音频&gt; 形成教案资源</span>
            </h3>
            <p className={`text-xs mt-0.5 ${currentTheme.textMuted}`}>
              通过服务端调用 Gemini 生成符合 V2.0 规范的 9 份 JSON（自动对齐云字典原型）、对齐正文时间轴，并输出难句精解 TTS 标准配音脚本（生词发音统一由云字典 OSS 提供）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={generating || importingDraft}
            aria-label="关闭弹窗"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-slate-500 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleGenerate} className="flex-1 overflow-y-auto p-5 space-y-4">
          {geminiConfigured === false && (
            <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                检测到服务端尚未配置 <span className="font-mono font-semibold">GEMINI_API_KEY</span>。请在 AI Studio「Settings &gt; Secrets」或本地 <span className="font-mono">.env</span> 中配置后再执行生成。
              </div>
            </div>
          )}

          {/* File Pickers Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* English Text Picker */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className={`font-semibold flex items-center gap-1.5 ${currentTheme.textHeading}`}>
                  <FileText className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                  <span>1. 英文正文 (.txt / .md) *</span>
                </span>
                <label className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold cursor-pointer hover:bg-indigo-100 dark:hover:bg-indigo-900/60 whitespace-nowrap">
                  <span>{englishFilename ? '更换正文' : '选择正文文件'}</span>
                  <input
                    type="file"
                    accept=".txt,.md,.markdown,text/plain,text/markdown"
                    className="sr-only"
                    onChange={handleEnglishFileChange}
                  />
                </label>
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {englishFilename
                  ? `已读取：${englishFilename}（${englishText.length} 字符）`
                  : '未选文件时，也可直接在下方文本框粘贴正文'}
              </div>
            </div>

            {/* M4A Audio Picker */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className={`font-semibold flex items-center gap-1.5 ${currentTheme.textHeading}`}>
                  <FileAudio className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                  <span>2. 配套音频 (.m4a) *</span>
                </span>
                <label className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold cursor-pointer hover:bg-indigo-100 dark:hover:bg-indigo-900/60 whitespace-nowrap">
                  <span>{audioFile ? '更换音频' : '选择 M4A 文件'}</span>
                  <input
                    type="file"
                    accept=".m4a,audio/mp4,audio/x-m4a,audio/*"
                    className="sr-only"
                    onChange={handleAudioFileChange}
                  />
                </label>
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums truncate">
                {audioFile
                  ? `已选：${audioFile.name} · ${(audioFile.size / 1024 / 1024).toFixed(2)} MB · 时长 ${formatMs(
                      audioDurationMs
                    )}`
                  : '支持标准 AAC M4A 整篇朗读音频'}
              </div>
            </div>
          </div>

          {/* Target Level & 2+1 Cross-Validation Mode */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-xs">
            <label className="block space-y-1">
              <span className={`font-semibold ${currentTheme.textHeading}`}>
                3. 目标学生学段（程序化云字典生词过滤）
              </span>
              <select
                value={targetLevel}
                onChange={(e) => setTargetLevel(e.target.value as LessonTargetLevelOption)}
                className={`w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 ${currentTheme.cardBg} ${currentTheme.textHeading}`}
              >
                <option value="auto">智能匹配（自动选档，控制生词 ≤ 45 词 · 推荐）</option>
                <option value="小高">小高（排除小高，标初中及以上）</option>
                <option value="初中">初中（排除小高+初中，标高中及以上）</option>
                <option value="高中">高中（排除小高~高中，标四级/六级/扩展）</option>
                <option value="四级">四级（排除小高~四级，标六级/扩展）</option>
                <option value="六级">六级（排除全部核心，仅标超纲扩展词）</option>
                <option value="none">不限（由模型自由提取并自动对齐云字典）</option>
              </select>
            </label>

            <div className="space-y-1">
              <span className={`block font-semibold ${currentTheme.textHeading}`}>
                4. 教案质量模式（高价值教学项）
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setGenerationMode('cross_validate')}
                  className={`flex-1 px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer transition-colors ${
                    generationMode === 'cross_validate'
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  2+1 交叉验证 (推荐)
                </button>
                <button
                  type="button"
                  onClick={() => setGenerationMode('single')}
                  className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer transition-colors ${
                    generationMode === 'single'
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  单模型快速
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                {generationMode === 'cross_validate'
                  ? 'Gemini (A) + OpenAI (B) → DeepSeek 裁判融合'
                  : '仅使用 Gemini 单模型生成（速度快，适合快速预览）'}
              </div>
            </div>
          </div>

          {/* Optional Metadata & Chinese Reference */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs">
              <span className={`font-semibold ${currentTheme.textHeading}`}>
                文章标题（留空则从正文首行自动提取）
              </span>
              <input
                type="text"
                value={articleTitle}
                onChange={(e) => setArticleTitle(e.target.value)}
                placeholder="例如：Sunset Awe"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent outline-none focus:border-indigo-500"
              />
            </label>

            <div className="space-y-1 text-xs">
              <span className={`font-semibold block ${currentTheme.textHeading}`}>
                中文参考译文（可选 .txt / .md）
              </span>
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-[11px] text-slate-500 truncate">
                  {chineseFilename
                    ? `已载入：${chineseFilename}`
                    : '未提供时将由大模型自动逐句直译'}
                </span>
                <label className="text-indigo-600 dark:text-indigo-400 font-semibold cursor-pointer hover:underline whitespace-nowrap shrink-0">
                  <span>选择文件</span>
                  <input
                    type="file"
                    accept=".txt,.md,text/plain,text/markdown"
                    className="sr-only"
                    onChange={handleChineseFileChange}
                  />
                </label>
              </div>
            </div>
          </div>

          {/* English Text Preview / Edit */}
          <label className="block space-y-1 text-xs">
            <span className={`font-semibold ${currentTheme.textHeading}`}>
              正文内容预览 / 粘贴编辑
            </span>
            <textarea
              rows={5}
              value={englishText}
              onChange={(e) => {
                setEnglishText(e.target.value);
                setGenerated(null);
              }}
              placeholder="选择英文正文文件后将显示在此处，也可直接粘贴全文..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] font-mono text-[11px] leading-relaxed outline-none focus:border-indigo-500"
            />
          </label>

          {/* Status / Error Banners */}
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          {statusNote && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
              {generating ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{statusNote}</span>
            </div>
          )}

          {/* Generated Package Summary & Vocab Audio Preview */}
          {generated && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold text-slate-800 dark:text-slate-100">
                  {generated.title || articleTitle || 'Untitled Lesson'}
                  <span className="ml-2 font-mono font-normal text-slate-500">
                    ({generated.articleId})
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {generated.folderName}/ · {formatMs(generated.durationMs)} · SHA256{' '}
                  {(generated.audioSha256 || '').slice(0, 10)}…
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                <div className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-[10px] text-slate-500">段落 / 句数</div>
                  <div className="font-mono font-bold">
                    {generated.stats?.paragraphCount ?? 0} 段 / {generated.stats?.sentenceCount ?? 0} 句
                  </div>
                </div>
                <div className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-[10px] text-slate-500">生词表（云字典对齐）</div>
                  <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {generated.stats?.vocabCount ?? 0} 词（OSS 读音）
                  </div>
                </div>
                <div className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-[10px] text-slate-500">难句配音脚本 / 句型</div>
                  <div className="font-mono font-bold">
                    {generated.stats?.difficultCount ?? 0} 条脚本 · {generated.stats?.patternCount ?? 0} 句型
                  </div>
                </div>
                <div className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-[10px] text-slate-500">完形 / 阅读测验</div>
                  <div className="font-mono font-bold">
                    {generated.stats?.clozeCount ?? 0} 题 / {generated.stats?.quizCount ?? 0} 题
                  </div>
                </div>
              </div>

              {Array.isArray(generated.warnings) && generated.warnings.length > 0 && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                  {generated.warnings.map((w, idx) => (
                    <div key={idx}>提示：{w}</div>
                  ))}
                </div>
              )}

              {/* Difficult Sentence Narration Script Summary */}
              {Array.isArray(generated.resources?.difficult_sentences) &&
                generated.resources.difficult_sentences.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      难句精解 V2.0 结构化与标准配音脚本（已打包至 difficult_narration_script.md，未调用服务端 TTS，外部制作 .m4a 后可在工作台「4. 难句精解」一键导入校准）
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      {generated.resources.difficult_sentences.map((d) => {
                        const stepsCount = d.threeLayerAnalysis?.walkthroughSteps?.length ?? 0;
                        const estSec = Math.round((d.threeLayerAnalysis?.narrationAudio?.durationMs ?? 0) / 1000);
                        return (
                          <div
                            key={d.id}
                            className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px] space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-1 font-mono">
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400">{d.id}</span>
                              <span className="text-[10px] text-slate-500">
                                {stepsCount} 步 · 约 {estSec}s
                              </span>
                            </div>
                            <div className="truncate text-slate-600 dark:text-slate-300">{d.text}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* Vocab Audio List Preview (legacy only, shown when audio files exist) */}
              {(generated.vocabAudioFiles ?? []).length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    生词表音频清单（已同步打包至压缩包 vocab_audio/ 并缓存到本地试听目录）
                  </div>
                  <div className="max-h-36 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5 pr-1">
                    {(generated.vocabAudioFiles ?? []).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        disabled={!v.base64}
                        onClick={() => playVocabPreview(v.id, v.mimeType, v.base64)}
                        className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px] text-left hover:border-indigo-400 disabled:opacity-45 cursor-pointer"
                      >
                        <span className="truncate font-medium">{v.word}</span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-indigo-600 dark:text-indigo-400 shrink-0">
                          <Volume2
                            className={`w-3 h-3 ${playingVocabId === v.id ? 'text-emerald-500' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{v.source === 'failed' ? '失败' : `${Math.max(1, Math.round(v.sizeBytes / 1024))}K`}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {generated && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleRedownloadAll()}
                    className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>下载完整包 (.zip)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadNarrationScriptOnly}
                    className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>下载难句配音脚本 (.md)</span>
                  </button>
                  {(generated.vocabAudioFiles ?? []).length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadVocabAudioOnly()}
                      className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>下载生词音频 (.zip)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={importingDraft}
                    onClick={() => void handleDirectImportDraft()}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {importingDraft ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>直接导入为工作台新草稿</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={generating || importingDraft}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                关闭
              </button>
              <button
                type="submit"
                disabled={generating || importingDraft || !englishText.trim() || !audioFile}
                className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap ${currentTheme.accentBtn}`}
              >
                {generating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{generating ? '正在生成资源…' : generated ? '重新生成' : '生成教案资源（9 项）'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
