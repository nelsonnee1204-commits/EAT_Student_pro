/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
import { AudioTimeline, ThemeStyle } from '../../types/article';
import {
  ArticleDetail,
  ArticleDetailTab,
  PublishedPackageResponse,
  ResourceKey,
} from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import {
  arrayBufferToRawBase64,
  computeSha256Hex,
  exportArticleBundleJson,
  exportArticlePackageJsonGz,
  exportArticleSentenceTranslationsJson,
  exportArticleTimelineJson,
  exportArticleVtt,
  formatMs,
  ParsedDirectoryImport,
  parseEightResourceFiles,
  probeAudioDurationMs,
} from '../../utils/workbenchExport';
import { validateArticleAST, validateSentenceTranslations } from '../../contracts/backend/contentSchema';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  FileAudio,
  FolderUp,
  Loader2,
  PackageCheck,
  ShieldCheck,
  Upload,
} from 'lucide-react';

interface ArticleOverviewTabProps {
  theme: ThemeStyle;
  detail: ArticleDetail;
  onJumpTab: (tab: ArticleDetailTab, resourceKey?: ResourceKey) => void;
  onRefresh: () => Promise<void>;
  onSwitchArticle?: (articleId: string) => void;
}

export const ArticleOverviewTab: React.FC<ArticleOverviewTabProps> = ({
  theme,
  detail,
  onJumpTab,
  onRefresh,
  onSwitchArticle,
}) => {
  const currentTheme = themeMap[theme];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  // Import 8 JSONs state
  const [parsedImport, setParsedImport] = useState<ParsedDirectoryImport | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Audio upload state
  const [selectedAudio, setSelectedAudio] = useState<{
    file: File;
    sha256: string;
    durationMs: number | null;
    rawBase64: string;
    estimatedJsonBytes: number;
  } | null>(null);
  const [hashingAudio, setHashingAudio] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [audioMsg, setAudioMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Published signed package lookup state
  const [loadingPkg, setLoadingPkg] = useState(false);
  const [pkgInfo, setPkgInfo] = useState<PublishedPackageResponse | null>(null);
  const [pkgErr, setPkgErr] = useState<string | null>(null);

  const timeline = (detail.audioTimeline || null) as Partial<AudioTimeline> | null;
  const cues = Array.isArray(timeline?.cues) ? timeline.cues : [];
  const validCuesCount = cues.filter(
    (c) => typeof c.startMs === 'number' && typeof c.endMs === 'number' && c.endMs > c.startMs
  ).length;

  const astObj = detail.articleAst as { content?: Array<{ content?: Array<{ id?: string }> }> } | null;
  const paragraphCount = Array.isArray(astObj?.content) ? astObj.content.length : 0;
  const sentenceCount = Array.isArray(astObj?.content)
    ? astObj.content.reduce((acc, p) => acc + (Array.isArray(p?.content) ? p.content.length : 0), 0)
    : 0;

  const auditMatrix = useMemo(
    () => [
      {
        key: 'articleAst' as ResourceKey,
        name: '1. article_ast (正文 AST)',
        ready: paragraphCount > 0,
        summary: paragraphCount > 0 ? `${paragraphCount} 段 · ${sentenceCount} 句` : '尚未导入正文结构',
      },
      {
        key: 'structureMindmap' as ResourceKey,
        name: '2. structure_mindmap (思维导图)',
        ready: Boolean(detail.structureMindmap && Object.keys(detail.structureMindmap).length > 0),
        summary: detail.structureMindmap ? '已加载层级树' : '空对象',
      },
      {
        key: 'vocabDictionary' as ResourceKey,
        name: '3. vocab_dictionary (生词词典)',
        ready: detail.vocabDictionary.length > 0,
        summary: `${detail.vocabDictionary.length} 词条`,
      },
      {
        key: 'difficultSentences' as ResourceKey,
        name: '4. difficult_sentences (难句精解)',
        ready: detail.difficultSentences.length > 0,
        summary: `${detail.difficultSentences.length} 条难句`,
      },
      {
        key: 'patterns' as ResourceKey,
        name: '5. patterns (句型模板)',
        ready: detail.patterns.length > 0,
        summary: `${detail.patterns.length} 组句型`,
      },
      {
        key: 'clozeExercises' as ResourceKey,
        name: '6. cloze_exercises (听力完形)',
        ready: detail.clozeExercises.length > 0,
        summary: `${detail.clozeExercises.length} 个挖空`,
      },
      {
        key: 'readingQuiz' as ResourceKey,
        name: '7. reading_quiz (阅读测验)',
        ready: detail.readingQuiz.length > 0,
        summary: `${detail.readingQuiz.length} 道题`,
      },
      {
        key: 'audioTimeline' as ResourceKey,
        name: '8. audio_timeline (双边界时间轴)',
        ready: cues.length > 0 && validCuesCount === cues.length,
        summary: cues.length > 0 ? `${validCuesCount}/${cues.length} 句已对齐` : '尚未对齐时间轴',
      },
      {
        key: 'sentenceTranslations' as ResourceKey,
        name: '9. sentence_translations (逐句中文译文 · 可选)',
        ready: Boolean(detail.sentenceTranslations && detail.sentenceTranslations.items.length > 0),
        summary:
          detail.sentenceTranslations && detail.sentenceTranslations.items.length > 0
            ? `已配置 ${detail.sentenceTranslations.items.length} 句`
            : '未配置（可选第 9 类）',
      },
    ],
    [paragraphCount, sentenceCount, detail, cues.length, validCuesCount]
  );

  const readyCount = auditMatrix.slice(0, 8).filter((m) => m.ready).length;

  const handleSelectEightFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setImportMsg(null);
    const parsed = await parseEightResourceFiles(files);
    setParsedImport(parsed);
    e.target.value = '';
  };

  const handleConfirmImportDraft = async () => {
    if (!parsedImport || parsedImport.missingLabels.length > 0) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const p = parsedImport.payload;
      const res = await teacherArticlesService.importDraft({
        articleAst: p.articleAst!,
        audioTimeline: p.audioTimeline!,
        structure: p.structure!,
        vocabDictionary: p.vocabDictionary!,
        patterns: p.patterns!,
        difficultSentences: p.difficultSentences!,
        clozeExercises: p.clozeExercises!,
        readingQuiz: p.readingQuiz!,
        ...(p.sentenceTranslations !== undefined ? { sentenceTranslations: p.sentenceTranslations } : {}),
      });
      setParsedImport(null);
      if (res.articleId && res.articleId !== detail.articleId && onSwitchArticle) {
        setImportMsg({
          type: 'ok',
          text: `导入成功：target articleId=${res.articleId}, revision=${res.revision}。正在切换至该教案...`,
        });
        onSwitchArticle(res.articleId);
      } else {
        setImportMsg({
          type: 'ok',
          text: `${p.sentenceTranslations ? '8+1' : '8'} 类资源导入成功 (articleId=${res.articleId}, revision=${res.revision})。`,
        });
        await onRefresh();
      }
    } catch (err) {
      setImportMsg({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmImportTranslationsOnly = async () => {
    const rawTranslations = parsedImport?.payload.sentenceTranslations;
    if (rawTranslations === undefined) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const astCheck = validateArticleAST(detail.articleAst);
      if (!astCheck.success) {
        throw new Error('当前教案缺少合法的正文 AST，无法校验并写入逐句中文译文。');
      }
      const checked = validateSentenceTranslations(rawTranslations, astCheck.data);
      if (!checked.success) {
        throw new Error(
          `逐句译文校验未通过：${checked.issues.slice(0, 3).map((i) => `${i.path || 'root'}: ${i.message}`).join('；')}`
        );
      }
      if (detail.status === 'published') {
        const res = await teacherArticlesService.correctAndPublish(detail.articleId, {
          expectedRevision: detail.revision,
          sentenceTranslations: checked.data,
        });
        setImportMsg({
          type: 'ok',
          text: `逐句中文译文已勘误并发布 (rev.${res.revision}, v${res.publishVersion ?? '—'})。`,
        });
      } else {
        const res = await teacherArticlesService.saveDraft(detail.articleId, {
          expectedRevision: detail.revision,
          sentenceTranslations: checked.data,
        });
        setImportMsg({
          type: 'ok',
          text: `逐句中文译文已导入草稿 (rev.${res.revision})。`,
        });
      }
      setParsedImport(null);
      await onRefresh();
    } catch (err) {
      setImportMsg({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setImporting(false);
    }
  };

  const handleAudioSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioMsg(null);
    setHashingAudio(true);
    try {
      const buf = await file.arrayBuffer();
      const [sha256, durationMs] = await Promise.all([computeSha256Hex(buf), probeAudioDurationMs(file)]);
      const rawBase64 = arrayBufferToRawBase64(buf);
      const estimatedJsonBytes = rawBase64.length + 256;
      setSelectedAudio({ file, sha256, durationMs, rawBase64, estimatedJsonBytes });
    } catch (err) {
      setAudioMsg({ type: 'err', text: `读取音频失败：${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setHashingAudio(false);
      e.target.value = '';
    }
  };

  const timelineSha = typeof timeline?.audioSha256 === 'string' ? timeline.audioSha256.trim().toLowerCase() : '';
  const shaMatchStatus = !selectedAudio
    ? 'none'
    : !timelineSha
    ? 'no_timeline_hash'
    : selectedAudio.sha256 === timelineSha
    ? 'match'
    : 'mismatch';
  const over16MbLimit = Boolean(selectedAudio && selectedAudio.estimatedJsonBytes > 16 * 1024 * 1024);

  const handleUploadAudio = async () => {
    if (!selectedAudio || uploadingAudio || over16MbLimit) return;
    setUploadingAudio(true);
    setAudioMsg(null);
    try {
      const res = await teacherArticlesService.uploadAudio(detail.articleId, {
        expectedRevision: detail.revision,
        filename: selectedAudio.file.name,
        base64: selectedAudio.rawBase64,
      });
      setAudioMsg({
        type: 'ok',
        text: `音轨上传并绑定成功：audioObjectKey=${res.audioObjectKey} (rev.${res.revision})`,
      });
      setSelectedAudio(null);
      await onRefresh();
    } catch (err) {
      setAudioMsg({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleFetchSignedPackage = async () => {
    setLoadingPkg(true);
    setPkgErr(null);
    try {
      const res = await teacherArticlesService.getPublishedPackage(detail.articleId);
      setPkgInfo(res);
    } catch (err) {
      setPkgErr(formatEatApiError(err));
    } finally {
      setLoadingPkg(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Card A: 8-Resource Readiness Audit Matrix */}
      <section className={`p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3.5`}>
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-500" />
            <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>A. 8+1 教学资源自检矩阵</h3>
          </div>
          <span className="text-xs font-mono font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
            {readyCount} / 8 必选就绪
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {auditMatrix.map((row) => (
            <button
              key={row.key}
              type="button"
              onClick={() => onJumpTab(row.key === 'audioTimeline' ? 'audio' : 'resources', row.key)}
              className={`text-left p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-600 bg-black/[0.015] dark:bg-white/[0.02] transition-colors flex items-start justify-between gap-2 cursor-pointer group ${
                row.key === 'sentenceTranslations' ? 'sm:col-span-2' : ''
              }`}
            >
              <div className="min-w-0">
                <div className={`text-xs font-semibold truncate ${currentTheme.textHeading}`}>{row.name}</div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">{row.summary}</div>
              </div>
              {row.ready ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${row.key === 'sentenceTranslations' ? 'text-slate-400' : 'text-amber-500'}`} />
              )}
            </button>
          ))}
        </div>

        <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500">
          <span>点击任意资源卡片即可跳转审查与修订；引用稳定性（sentenceId / mark ref）由 Backend 入库校验。</span>
          <button
            type="button"
            onClick={() => onJumpTab('resources')}
            className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer"
          >
            <span>进入资源审查</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </section>

      {/* Card B: Single-Article 8 JSON Import & Multi-format Export */}
      <section className={`p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3.5`}>
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FolderUp className="w-4 h-4 text-indigo-500" />
            <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>B. 单篇 8+1 资源目录导入 & 导出</h3>
          </div>
          <span className="text-[11px] font-mono text-slate-500">POST /articles/import</span>
        </div>

        <div className="space-y-2.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".json,application/json"
            onChange={handleSelectEightFiles}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${currentTheme.accentBtn}`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>选择 8+1 份 JSON / 译文 / Bundle</span>
            </button>
            <span className="text-[11px] text-slate-500">
              支持 8 类必选 JSON + 可选 `sentence_translations.json`，也支持单独选择 `sentence_translations.json` 写入当前教案
            </span>
          </div>

          {parsedImport && (
            <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 space-y-2 text-xs">
              <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                已匹配 {parsedImport.matchedKeys.filter((k) => k !== 'sentenceTranslations').length} / 8 必选资源
                {parsedImport.matchedKeys.includes('sentenceTranslations') ? ' + 第9类逐句译文' : ''}
              </div>
              {parsedImport.warnings.map((w, i) => (
                <div key={i} className="text-rose-600 dark:text-rose-400">
                  • {w}
                </div>
              ))}
              {parsedImport.missingLabels.length > 0 ? (
                parsedImport.matchedKeys.length === 1 && parsedImport.matchedKeys[0] === 'sentenceTranslations' ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-indigo-700 dark:text-indigo-300 font-medium">
                      检测到单独的 `sentence_translations.json`，可直接写入当前教案（{detail.status === 'published' ? '勘误并发布' : '保存至草稿'}）。
                    </span>
                    <button
                      type="button"
                      disabled={importing}
                      onClick={handleConfirmImportTranslationsOnly}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>写入当前教案</span>
                    </button>
                  </div>
                ) : (
                  <div className="text-amber-700 dark:text-amber-300">
                    缺少文件：{parsedImport.missingLabels.join('、')}
                  </div>
                )
              ) : (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                    必选 8 项 JSON 齐备{parsedImport.matchedKeys.includes('sentenceTranslations') ? '（含第 9 类逐句中文译文）' : ''}，导入目标 ID 由 article_ast.articleId 决定。
                  </span>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={handleConfirmImportDraft}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>确认导入到 Backend</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {importMsg && (
            <div
              className={`p-2.5 rounded-xl text-xs border ${
                importMsg.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {importMsg.text}
            </div>
          )}
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className={`text-xs font-semibold ${currentTheme.textHeading}`}>单篇本地离线导出</div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => exportArticleBundleJson(detail)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>8资源 Bundle (.json)</span>
            </button>
            <button
              type="button"
              onClick={() => void exportArticlePackageJsonGz(detail)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>压缩包 (.json.gz)</span>
            </button>
            <button
              type="button"
              onClick={() => exportArticleTimelineJson(detail)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>audio_timeline.json</span>
            </button>
            <button
              type="button"
              onClick={() => exportArticleVtt(detail)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>字幕 (.vtt)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const ok = exportArticleSentenceTranslationsJson(detail);
                if (!ok) {
                  setImportMsg({ type: 'err', text: '当前教案尚无合法正文 AST，无法生成或导出逐句译文 JSON。' });
                }
              }}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>sentence_translations.json</span>
            </button>
          </div>
        </div>
      </section>

      {/* Card C: OSS Package (.json.gz) & Signed URL Inspection */}
      <section className={`p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3.5`}>
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <PackageCheck className="w-4 h-4 text-emerald-500" />
            <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>C. OSS 发布包 (.json.gz) 与签名直链</h3>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {detail.publishVersion !== null ? `publishVersion v${detail.publishVersion}` : '未发布'}
          </span>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.03] border border-slate-200/70 dark:border-slate-800">
            <span className="text-slate-500 shrink-0">OSS Package Key</span>
            <span className="font-mono text-[11px] truncate">
              {detail.packageObjectKey || '尚未发布（点击顶部「确认发布」由服务端打包上传 OSS）'}
            </span>
          </div>

          <div className="text-[11px] text-slate-500 leading-relaxed">
            注：Backend 私有 OSS <span className="font-mono">.json.gz</span> 发布包由服务端在 <span className="font-mono">publish / correct-and-publish</span> 时自动打包并写入不可变 Key，前端不直接上传教学包压缩文件，也不持有 OSS AccessKey。
          </div>

          {detail.status === 'published' ? (
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={loadingPkg}
                onClick={handleFetchSignedPackage}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {loadingPkg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
                <span>获取限时签名下载链接 (GET /api/articles/:id/package)</span>
              </button>

              {pkgErr && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {pkgErr}
                </div>
              )}

              {pkgInfo && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2 text-[11px] font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Package SHA-256 (uncompressed-json)</span>
                    <span className="truncate max-w-[240px]">{pkgInfo.package?.sha256 || '—'}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Audio SHA-256 / 时长</span>
                    <span>
                      {pkgInfo.audio?.sha256 ? `${pkgInfo.audio.sha256.slice(0, 14)}...` : '无音轨'} ·{' '}
                      {formatMs(pkgInfo.audio?.durationMs)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">有效期至 (24h 临时签名，不写入库)</span>
                    <span>
                      {pkgInfo.package?.expiresAt ? new Date(pkgInfo.package.expiresAt).toLocaleString() : '—'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1 font-sans">
                    {(pkgInfo.package?.url || pkgInfo.packageUrl) && (
                      <a
                        href={pkgInfo.package?.url || pkgInfo.packageUrl || '#'}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                      >
                        <Download className="w-3 h-3" />
                        <span>下载 .json.gz 包</span>
                      </a>
                    )}
                    {pkgInfo.audio?.url && (
                      <a
                        href={pkgInfo.audio.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-white text-xs font-semibold hover:bg-slate-700"
                      >
                        <Download className="w-3 h-3" />
                        <span>下载签名音轨</span>
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500">
              发布后可通过 <span className="font-mono">GET /api/articles/{detail.articleId}/package</span> 获取 24h 签名 URL。
            </div>
          )}
        </div>
      </section>

      {/* Card D: OSS Audio (.M4A/.MP3) Upload & Local SHA-256 Verification */}
      <section className={`p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3.5`}>
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileAudio className="w-4 h-4 text-indigo-500" />
            <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>D. OSS 音轨上传 (.M4A/.MP3) & SHA-256 校验</h3>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            {detail.hasAudio ? '已绑定音轨' : '待上传音轨'}
          </span>
        </div>

        <div className="space-y-2 text-xs">
          <div className="grid grid-cols-1 gap-1.5 p-2.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.03] border border-slate-200/70 dark:border-slate-800 font-mono text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 font-sans">当前 audioObjectKey</span>
              <span className="truncate max-w-[260px]">{detail.audioObjectKey || '未上传'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 font-sans">时间轴期望 audioSha256</span>
              <span className="truncate max-w-[260px]">{timelineSha || '空（请先在 Tab 3 保存匹配时间轴）'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 font-sans">时间轴音频时长</span>
              <span>{formatMs(timeline?.durationMs)}</span>
            </div>
          </div>

          <input
            ref={audioInputRef}
            type="file"
            accept=".m4a,.mp3,audio/mp4,audio/mpeg,audio/*"
            onChange={handleAudioSelected}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={detail.status !== 'draft' || hashingAudio}
              onClick={() => audioInputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              {hashingAudio ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileAudio className="w-3.5 h-3.5" />}
              <span>选择本地音频并计算 SHA-256</span>
            </button>
            <span className="text-[11px] text-slate-500">上限：Base64 JSON ≤ 16MB</span>
          </div>

          {selectedAudio && (
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="truncate">{selectedAudio.file.name}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {(selectedAudio.file.size / (1024 * 1024)).toFixed(2)} MB · Base64 JSON{' '}
                  {(selectedAudio.estimatedJsonBytes / (1024 * 1024)).toFixed(2)} MB · {formatMs(selectedAudio.durationMs)}
                </span>
              </div>
              <div className="font-mono text-[11px] break-all text-slate-600 dark:text-slate-300">
                本地 SHA-256: {selectedAudio.sha256}
              </div>

              {over16MbLimit && (
                <div className="text-rose-600 dark:text-rose-400 font-semibold">
                  警告：Base64 编码后约 {(selectedAudio.estimatedJsonBytes / (1024 * 1024)).toFixed(1)}MB，已超出 Backend 默认 16MB JSON 请求上限。
                </div>
              )}

              {shaMatchStatus === 'match' && (
                <div className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>本地 SHA-256 与当前 audio_timeline.audioSha256 完全一致，可安全上传。</span>
                </div>
              )}

              {shaMatchStatus === 'mismatch' && (
                <div className="text-rose-600 dark:text-rose-400 font-semibold flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    SHA-256 不一致！Backend 上传接口会拒绝写回。请先在「3. 音频与时间轴」导入或更新匹配该音频 Hash 的时间轴。
                  </span>
                </div>
              )}

              {shaMatchStatus === 'no_timeline_hash' && (
                <div className="text-amber-700 dark:text-amber-300 font-medium">
                  提示：当前时间轴尚未记录 audioSha256。请先保存对应时间轴（或在 Tab 3 更新 audioSha256）后再上传，否则服务端将拒绝校验。
                </div>
              )}

              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  disabled={uploadingAudio || over16MbLimit || detail.status !== 'draft'}
                  onClick={handleUploadAudio}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 ${currentTheme.accentBtn}`}
                >
                  {uploadingAudio ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>上传到 OSS 并绑定 rev.{detail.revision}</span>
                </button>
              </div>
            </div>
          )}

          {audioMsg && (
            <div
              className={`p-2.5 rounded-xl text-xs border ${
                audioMsg.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {audioMsg.text}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
