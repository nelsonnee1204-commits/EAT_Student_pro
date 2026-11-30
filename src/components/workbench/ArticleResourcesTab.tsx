/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ArticleAST,
  ClozeItem,
  DifficultSentence,
  PatternItem,
  ReadingQuizItem,
  ThemeStyle,
  VocabItem,
} from '../../types/article';
import type { SentenceTranslation, SentenceTranslations } from '../../contracts/backend/contentSchema';
import { validateArticleAST, validateSentenceTranslations } from '../../contracts/backend/contentSchema';
import { ArticleDetail, CorrectAndPublishInput, ResourceKey } from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import {
  buildSentenceTranslationsFromAst,
  exportResourceJson,
  isMethodsOverEffortAst,
  probeAudioDurationMs,
  triggerBlobDownload,
} from '../../utils/workbenchExport';
import {
  buildDifficultSentencesNarrationScript,
  calibrateDifficultSentenceWithAudio,
} from '../../utils/difficultNarrationScript';
import { Check, Code2, Copy, Download, Eye, FileAudio, FileText, Info, Languages, Loader2, Save, Sparkles, Upload } from 'lucide-react';

interface ArticleResourcesTabProps {
  theme: ThemeStyle;
  detail: ArticleDetail;
  initialResourceKey?: ResourceKey;
  onRefresh: () => Promise<void>;
}

const SUB_RESOURCES: { key: ResourceKey; label: string; short: string }[] = [
  { key: 'articleAst', label: '1. 正文 AST', short: 'article_ast' },
  { key: 'structureMindmap', label: '2. 文章导图', short: 'structure_mindmap' },
  { key: 'vocabDictionary', label: '3. 生词词典', short: 'vocab_dictionary' },
  { key: 'difficultSentences', label: '4. 难句精解', short: 'difficult_sentences' },
  { key: 'patterns', label: '5. 重点句型', short: 'patterns' },
  { key: 'clozeExercises', label: '6. 听力完形', short: 'cloze_exercises' },
  { key: 'readingQuiz', label: '7. 阅读测验', short: 'reading_quiz' },
  { key: 'audioTimeline', label: '8. 时间轴 JSON', short: 'audio_timeline' },
  { key: 'sentenceTranslations', label: '9. 逐句译文', short: 'sentence_translations' },
];

export const ArticleResourcesTab: React.FC<ArticleResourcesTabProps> = ({
  theme,
  detail,
  initialResourceKey = 'articleAst',
  onRefresh,
}) => {
  const currentTheme = themeMap[theme];
  const importFileRef = useRef<HTMLInputElement>(null);
  const diffAudioCalibrateRef = useRef<HTMLInputElement>(null);
  const [activeKey, setActiveKey] = useState<ResourceKey>(initialResourceKey);
  const [viewMode, setViewMode] = useState<'split' | 'raw'>('split');
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);
  const [calibratingAudio, setCalibratingAudio] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const readResourceByKey = (key: ResourceKey): unknown => {
    switch (key) {
      case 'articleAst':
        return detail.articleAst || {};
      case 'structureMindmap':
        return detail.structureMindmap || {};
      case 'vocabDictionary':
        return detail.vocabDictionary || [];
      case 'difficultSentences':
        return detail.difficultSentences || [];
      case 'patterns':
        return detail.patterns || [];
      case 'clozeExercises':
        return detail.clozeExercises || [];
      case 'readingQuiz':
        return detail.readingQuiz || [];
      case 'audioTimeline':
        return detail.audioTimeline || {};
      case 'sentenceTranslations':
        return detail.sentenceTranslations ?? null;
    }
  };

  useEffect(() => {
    setActiveKey(initialResourceKey);
  }, [initialResourceKey]);

  useEffect(() => {
    setRawText(JSON.stringify(readResourceByKey(activeKey), null, 2));
    setFeedback(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, detail]);

  let jsonError: string | null = null;
  let parsedPreview: unknown = null;
  try {
    parsedPreview = JSON.parse(rawText);
  } catch (e) {
    jsonError = e instanceof Error ? e.message : String(e);
  }

  const astValidation = validateArticleAST(detail.articleAst);
  const translationValidation =
    activeKey === 'sentenceTranslations' && !jsonError && parsedPreview !== null && astValidation.success
      ? validateSentenceTranslations(parsedPreview, astValidation.data)
      : null;

  const isPublished = detail.status === 'published';
  const canPersistInDraft =
    activeKey === 'articleAst' ||
    activeKey === 'audioTimeline' ||
    activeKey === 'sentenceTranslations';
  const canPersistCurrentKey = isPublished || canPersistInDraft;

  const handleSave = async () => {
    if (jsonError || saving || !canPersistCurrentKey) return;
    setSaving(true);
    setFeedback(null);
    try {
      let payloadValue = parsedPreview;
      if (activeKey === 'sentenceTranslations' && parsedPreview !== null) {
        if (!astValidation.success) {
          throw new Error('当前教案缺乏合法正文 AST，无法校验并保存逐句译文。');
        }
        const checked = validateSentenceTranslations(parsedPreview, astValidation.data);
        if (!checked.success) {
          throw new Error(
            `逐句译文校验失败：${checked.issues.slice(0, 3).map((i) => `${i.path || 'root'}: ${i.message}`).join('；')}`
          );
        }
        payloadValue = checked.data;
      }

      if (isPublished) {
        const payload: CorrectAndPublishInput = {
          expectedRevision: detail.revision,
          [activeKey]: payloadValue,
        };
        const res = await teacherArticlesService.correctAndPublish(detail.articleId, payload);
        setFeedback({
          type: 'ok',
          text: `勘误发布成功：revision=${res.revision}, publishVersion=${res.publishVersion ?? '—'}`,
        });
      } else if (activeKey === 'articleAst') {
        const res = await teacherArticlesService.saveDraft(detail.articleId, {
          expectedRevision: detail.revision,
          articleAst: payloadValue as Record<string, unknown>,
        });
        setFeedback({ type: 'ok', text: `正文 AST 草稿已保存 (rev.${res.revision})。` });
      } else if (activeKey === 'audioTimeline') {
        const res = await teacherArticlesService.saveTimeline(detail.articleId, {
          expectedRevision: detail.revision,
          timeline: payloadValue as Record<string, unknown>,
        });
        setFeedback({ type: 'ok', text: `音频时间轴草稿已保存 (rev.${res.revision})。` });
      } else if (activeKey === 'sentenceTranslations') {
        const res = await teacherArticlesService.saveDraft(detail.articleId, {
          expectedRevision: detail.revision,
          sentenceTranslations: payloadValue as SentenceTranslations | null,
        });
        setFeedback({
          type: 'ok',
          text:
            payloadValue === null
              ? `逐句中文译文已清空并保存草稿 (rev.${res.revision})。`
              : `逐句中文译文草稿已保存 (rev.${res.revision})。`,
        });
      }
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleFormatJson = () => {
    if (!jsonError) {
      setRawText(JSON.stringify(parsedPreview, null, 2));
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setRawText(JSON.stringify(parsed, null, 2));
      setFeedback({
        type: 'ok',
        text: `已导入文件 ${file.name} 到编辑器，请核对后点击右侧「${isPublished ? '勘误并发布' : '保存更改'}」提交后端。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: `导入失败（${file.name} 不是合法 JSON）：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleExportCurrentJson = () => {
    const activeMeta = SUB_RESOURCES.find((s) => s.key === activeKey);
    if (jsonError) {
      setFeedback({ type: 'err', text: '当前编辑器内 JSON 存在语法错误，请先修复后再导出。' });
      return;
    }
    exportResourceJson(detail.articleId, activeMeta?.short || activeKey, parsedPreview);
    setFeedback({ type: 'ok', text: `已导出 ${detail.articleId}_${activeMeta?.short || activeKey}.json。` });
  };

  const handleExportDifficultNarrationScript = () => {
    if (jsonError || !Array.isArray(parsedPreview)) {
      setFeedback({ type: 'err', text: '当前难句精解 JSON 格式有误或不是数组，无法生成配音脚本。' });
      return;
    }
    const script = buildDifficultSentencesNarrationScript({
      articleId: detail.articleId,
      title: detail.title,
      sentences: parsedPreview as DifficultSentence[],
    });
    const filename = `${detail.articleId}_difficult_narration_script.md`;
    triggerBlobDownload(new Blob([script], { type: 'text/markdown;charset=utf-8' }), filename);
    setFeedback({ type: 'ok', text: `已导出标准配音脚本 ${filename}。` });
  };

  const handleCalibrateDifficultAudios = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    if (jsonError || !Array.isArray(parsedPreview)) {
      setFeedback({ type: 'err', text: '请先确保右侧难句精解 JSON 合法，再导入外部 .m4a 自动校准。' });
      return;
    }

    setCalibratingAudio(true);
    setFeedback(null);
    try {
      const list = [...(parsedPreview as DifficultSentence[])];
      const matchedLogs: string[] = [];

      for (const file of files) {
        const durationMs = await probeAudioDurationMs(file);
        if (!durationMs || durationMs <= 0) {
          matchedLogs.push(`${file.name}（无法读取音频时长）`);
          continue;
        }

        const lowerName = file.name.toLowerCase();
        let targetIdx = list.findIndex((item) => {
          const cleanId = (item.id || '').toLowerCase();
          return (
            lowerName.includes(`${cleanId}_`) ||
            lowerName.includes(`${cleanId}.`) ||
            lowerName.startsWith(cleanId) ||
            (item.sentenceId && lowerName.includes(item.sentenceId.toLowerCase()))
          );
        });

        if (targetIdx < 0 && files.length === 1 && list.length === 1) {
          targetIdx = 0;
        }
        if (targetIdx < 0) {
          matchedLogs.push(`${file.name}（文件名未匹配到 diff_01/02/03）`);
          continue;
        }

        const prevUrl = list[targetIdx].threeLayerAnalysis?.narrationAudio?.url || '';
        const hasPrefix = prevUrl.includes('/');
        const baseDir = hasPrefix ? prevUrl.slice(0, prevUrl.lastIndexOf('/') + 1) : `./audio/`;
        const nextUrl = `${baseDir}${file.name}`;

        list[targetIdx] = calibrateDifficultSentenceWithAudio({
          sentence: list[targetIdx],
          totalAudioMs: durationMs,
          audioUrl: nextUrl,
        });
        matchedLogs.push(`${list[targetIdx].id}: ${(durationMs / 1000).toFixed(2)}s`);
      }

      setRawText(JSON.stringify(list, null, 2));
      setFeedback({
        type: 'ok',
        text: `已按外部音频实测时长完成时间轴自动校准（${matchedLogs.join('；')}）。请核对后导出 JSON 或提交保存。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: `校准失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setCalibratingAudio(false);
    }
  };

  const handleFillMethodsOverEffortTranslations = () => {
    const template = buildSentenceTranslationsFromAst(detail.articleAst, null, true);
    if (!template) {
      setFeedback({ type: 'err', text: '当前教案尚未加载合法的正文 AST，无法匹配《Methods over Effort》译文。' });
      return;
    }
    setRawText(JSON.stringify(template, null, 2));
    setFeedback({
      type: 'ok',
      text: `已按当前 AST (${template.articleId} / ${template.articleVersionId}) 填充 ${template.items.length} 句中文译文，请点击保存提交后端。`,
    });
  };

  const handleAlignTranslationsVersion = () => {
    if (!astValidation.success) return;
    const existing = !jsonError && parsedPreview && typeof parsedPreview === 'object'
      ? (parsedPreview as Partial<SentenceTranslations>)
      : null;
    const aligned = buildSentenceTranslationsFromAst(
      astValidation.data,
      existing?.items
        ? {
            schemaVersion: '1.0',
            articleId: astValidation.data.articleId,
            articleVersionId: astValidation.data.articleVersionId,
            language: 'zh-CN',
            items: existing.items.filter((it) => typeof it?.translation === 'string' && it.translation.trim()),
          }
        : null,
      false
    );
    if (!aligned) return;
    aligned.items = aligned.items.filter((it) => it.translation.trim().length > 0);
    setRawText(JSON.stringify(aligned, null, 2));
    setFeedback({
      type: 'ok',
      text: `已将 articleId 与 articleVersionId 对齐至当前 AST (${astValidation.data.articleVersionId})。`,
    });
  };

  const handleUpdateTranslationRow = (sentenceId: string, nextTranslation: string, nextLiteralNote?: string) => {
    if (!astValidation.success) return;
    const ast = astValidation.data;
    const currentItems: SentenceTranslation[] =
      !jsonError && parsedPreview && typeof parsedPreview === 'object' && Array.isArray((parsedPreview as SentenceTranslations).items)
        ? (parsedPreview as SentenceTranslations).items
        : [];
    const byId = new Map<string, SentenceTranslation>();
    for (const item of currentItems) {
      if (item && typeof item.sentenceId === 'string') {
        byId.set(item.sentenceId, item);
      }
    }
    if (nextTranslation.trim().length === 0 && !(nextLiteralNote && nextLiteralNote.trim())) {
      byId.delete(sentenceId);
    } else {
      byId.set(sentenceId, {
        sentenceId,
        translation: nextTranslation,
        ...(nextLiteralNote && nextLiteralNote.trim() ? { literalNote: nextLiteralNote } : {}),
      });
    }

    const orderedItems: SentenceTranslation[] = [];
    for (const p of ast.content) {
      for (const s of p.content) {
        const entry = byId.get(s.id);
        if (entry) orderedItems.push(entry);
      }
    }

    const nextDoc: SentenceTranslations = {
      schemaVersion: '1.0',
      articleId: ast.articleId,
      articleVersionId: ast.articleVersionId,
      language: 'zh-CN',
      items: orderedItems,
    };
    setRawText(JSON.stringify(nextDoc, null, 2));
  };

  const renderStructuredAudit = () => {
    if (jsonError) {
      return (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          右侧原始 JSON 存在语法错误，修复后将自动更新结构化审核视图：{jsonError}
        </div>
      );
    }

    if (activeKey === 'articleAst') {
      const ast = parsedPreview as Partial<ArticleAST>;
      const paras = Array.isArray(ast?.content) ? ast.content : [];
      return (
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-black/[0.02] dark:bg-white/[0.03] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-mono text-slate-500">
              articleId: {ast?.articleId || '—'} · schemaVersion: {ast?.schemaVersion || '—'}
            </div>
            <div className={`text-sm font-bold mt-0.5 ${currentTheme.textHeading}`}>{ast?.title || '(未命名正文)'}</div>
          </div>
          {paras.length === 0 ? (
            <div className="text-slate-500 py-6 text-center">暂无段落节点。</div>
          ) : (
            paras.map((p) => (
              <div key={p.id} className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                  <span>{p.id}</span>
                  <span>{p.structureRole || '段落'}</span>
                </div>
                <div className="space-y-1.5">
                  {(p.content || []).map((s) => (
                    <div key={s.id} className="leading-relaxed">
                      <span className="font-mono text-[10px] text-slate-400 mr-1.5">[{s.id}]</span>
                      {(s.content || []).map((node, idx) =>
                        node.marks && node.marks.length > 0 ? (
                          <span
                            key={idx}
                            title={node.marks.map((m) => `${m.type}:${m.ref}`).join(', ')}
                            className="px-1 rounded bg-indigo-100/80 dark:bg-indigo-900/50 text-indigo-900 dark:text-indigo-200 font-medium underline decoration-dotted"
                          >
                            {node.text}
                          </span>
                        ) : (
                          <span key={idx}>{node.text}</span>
                        )
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      );
    }

    if (activeKey === 'vocabDictionary') {
      const list = Array.isArray(parsedPreview)
        ? (parsedPreview as VocabItem[])
        : parsedPreview && typeof parsedPreview === 'object'
        ? Array.isArray((parsedPreview as Record<string, unknown>).items)
          ? ((parsedPreview as Record<string, unknown>).items as VocabItem[])
          : Object.entries(parsedPreview as Record<string, unknown>)
              .filter(([, entry]) => Boolean(entry && typeof entry === 'object'))
              .map(([key, entry]) => ({ id: key, ...(entry as Record<string, unknown>) }) as VocabItem)
        : [];
      return (
        <div className="space-y-2 text-xs">
          {list.length === 0 ? (
            <div className="text-slate-500 py-6 text-center">词典为空。</div>
          ) : (
            list.map((v, i) => (
              <div key={v.id || i} className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold">
                    {v.word} <span className="font-mono text-[11px] font-normal text-slate-500">{v.phonetic}</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400">{v.id}</span>
                </div>
                <div className="mt-1 text-slate-600 dark:text-slate-300">
                  <span className="font-semibold mr-1">{v.pos}</span>
                  <span>{v.chinese}</span>
                </div>
              </div>
            ))
          )}
        </div>
      );
    }

    if (activeKey === 'difficultSentences') {
      const list = Array.isArray(parsedPreview) ? (parsedPreview as DifficultSentence[]) : [];
      return (
        <div className="space-y-2 text-xs">
          {list.map((d, i) => (
            <div key={d.id || i} className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1">
              <div className="font-mono text-[10px] text-indigo-500">
                {d.id} → {d.sentenceId}
              </div>
              <div className="font-medium">{d.text}</div>
              <div className="text-slate-500">{d.translation}</div>
            </div>
          ))}
        </div>
      );
    }

    if (activeKey === 'patterns') {
      const list = Array.isArray(parsedPreview)
        ? (parsedPreview as PatternItem[])
        : parsedPreview &&
          typeof parsedPreview === 'object' &&
          Array.isArray((parsedPreview as Record<string, unknown>).patterns)
        ? ((parsedPreview as Record<string, unknown>).patterns as PatternItem[])
        : [];
      return (
        <div className="space-y-2 text-xs">
          {list.map((p, i) => (
            <div key={p.id || i} className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1">
              <div className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                {p.id} · {p.grammarHighlight}
              </div>
              <div className="font-semibold">{p.template}</div>
              <div className="text-slate-500">{p.sourceText}</div>
            </div>
          ))}
        </div>
      );
    }

    if (activeKey === 'clozeExercises') {
      const list = Array.isArray(parsedPreview) ? (parsedPreview as ClozeItem[]) : [];
      return (
        <div className="space-y-2 text-xs">
          {list.map((c, i) => (
            <div key={`${c.sentenceId}-${i}`} className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span>{c.sentenceId} (blank #{c.blankIndex})</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">答案：{c.word}</span>
              </div>
              <div className="text-slate-500 mt-0.5">干扰项：{(c.options || []).join(' / ')}</div>
            </div>
          ))}
        </div>
      );
    }

    if (activeKey === 'readingQuiz') {
      const list = Array.isArray(parsedPreview) ? (parsedPreview as ReadingQuizItem[]) : [];
      return (
        <div className="space-y-2 text-xs">
          {list.map((q, i) => (
            <div key={q.id || i} className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1">
              <div className="font-semibold">
                Q{q.questionNumber}. {q.question}
              </div>
              <div className="text-emerald-600 dark:text-emerald-400 font-mono text-[11px]">
                正确答案：{q.correctAnswer}
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (activeKey === 'sentenceTranslations') {
      if (!astValidation.success) {
        return (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
            请先在「1. 正文 AST」中导入合法的正文段落与句子节点，随后即可在此对照英文原文逐句编辑中文译文。
          </div>
        );
      }

      const ast = astValidation.data;
      const isClearing = parsedPreview === null;
      const itemMap = new Map<string, SentenceTranslation>();
      if (!isClearing && parsedPreview && typeof parsedPreview === 'object' && Array.isArray((parsedPreview as SentenceTranslations).items)) {
        for (const item of (parsedPreview as SentenceTranslations).items) {
          if (item && typeof item.sentenceId === 'string') {
            itemMap.set(item.sentenceId, item);
          }
        }
      }

      return (
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-black/[0.02] dark:bg-white/[0.03] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-[11px] text-slate-500">
              articleVersionId: {ast.articleVersionId} · 已填 {itemMap.size} 句
            </div>
            {isClearing ? (
              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                当前为 null（保存后将清空后端译文）
              </span>
            ) : translationValidation?.success ? (
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                schema 校验通过
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                校验异常 ({translationValidation?.issues[0]?.message || '请检查版本或字段'})
              </span>
            )}
          </div>

          {translationValidation && !translationValidation.success && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-300 space-y-1">
              {translationValidation.issues.slice(0, 4).map((iss, idx) => (
                <div key={idx}>• {iss.path || 'root'}: {iss.message}</div>
              ))}
            </div>
          )}

          <div className="space-y-2.5">
            {ast.content.map((para) =>
              para.content.map((sentence) => {
                const engText = sentence.content.map((c) => c.text).join('').trim();
                const current = itemMap.get(sentence.id);
                return (
                  <div
                    key={sentence.id}
                    className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2 bg-white/60 dark:bg-slate-900/40"
                  >
                    <div className="flex items-start gap-2">
                      <span className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0 pt-0.5">
                        [{sentence.id}]
                      </span>
                      <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{engText}</p>
                    </div>
                    <textarea
                      rows={2}
                      value={current?.translation ?? ''}
                      onChange={(e) =>
                        handleUpdateTranslationRow(sentence.id, e.target.value, current?.literalNote)
                      }
                      placeholder={`输入 ${sentence.id} 的中文译文（留空则不写入 items）...`}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs leading-relaxed outline-none focus:border-indigo-500"
                    />
                    <input
                      type="text"
                      value={current?.literalNote ?? ''}
                      onChange={(e) =>
                        handleUpdateTranslationRow(sentence.id, current?.translation ?? '', e.target.value)
                      }
                      placeholder="可选：直译/语法注释 literalNote..."
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-black/[0.02] dark:bg-white/[0.02] text-[11px] outline-none focus:border-indigo-500"
                    />
                  </div>
                );
              })
            )}
          </div>
        </div>
      );
    }

    return (
      <pre className="p-3 rounded-xl bg-black/[0.02] dark:bg-white/[0.03] border border-slate-200 dark:border-slate-800 font-mono text-[11px] overflow-auto max-h-[460px] whitespace-pre-wrap">
        {JSON.stringify(parsedPreview, null, 2)}
      </pre>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* 8 Sub-Resource Tabs + Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {SUB_RESOURCES.map((item) => {
            const active = activeKey === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveKey(item.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? currentTheme.accentBtn
                    : 'bg-black/[0.04] dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <input
            ref={importFileRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJsonFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>导入 JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportCurrentJson}
            disabled={Boolean(jsonError)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45 flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出 JSON</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'split' ? 'raw' : 'split')}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            {viewMode === 'split' ? <Code2 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{viewMode === 'split' ? '仅看原始 JSON' : '双栏审核对比'}</span>
          </button>
          <button
            type="button"
            onClick={handleFormatJson}
            disabled={Boolean(jsonError)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45 cursor-pointer"
          >
            格式化
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      </div>

      {/* Quick Actions for 4th Resource: difficultSentences */}
      {activeKey === 'difficultSentences' && (
        <div className="p-3 rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-indigo-900 dark:text-indigo-200 font-semibold">
            <FileAudio className="w-4 h-4 text-indigo-500" />
            <span>难句配音解耦联调（导出脚本交外部 TTS → 导入成品 .m4a 自动重算 cues[] 时间轴）</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={diffAudioCalibrateRef}
              type="file"
              multiple
              accept=".m4a,.mp3,audio/mp4,audio/mpeg,audio/*"
              onChange={(e) => void handleCalibrateDifficultAudios(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={handleExportDifficultNarrationScript}
              disabled={Boolean(jsonError)}
              className="px-2.5 py-1 rounded-lg border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 text-indigo-800 dark:text-indigo-200 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>导出配音脚本 (.md)</span>
            </button>
            <button
              type="button"
              disabled={Boolean(jsonError) || calibratingAudio}
              onClick={() => diffAudioCalibrateRef.current?.click()}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              {calibratingAudio ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileAudio className="w-3.5 h-3.5" />}
              <span>导入外部 .m4a 校准时间轴</span>
            </button>
          </div>
        </div>
      )}

      {/* Quick Actions for 9th Resource: sentenceTranslations */}
      {activeKey === 'sentenceTranslations' && (
        <div className="p-3 rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-indigo-900 dark:text-indigo-200 font-semibold">
            <Languages className="w-4 h-4 text-indigo-500" />
            <span>第 9 类逐句中文译文工具栏（支持左侧逐句编辑、导入/导出 JSON 及保存发布）</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {isMethodsOverEffortAst(detail.articleAst) && (
              <button
                type="button"
                onClick={handleFillMethodsOverEffortTranslations}
                className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>填充《Methods over Effort》Mock 译文</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleAlignTranslationsVersion}
              disabled={!astValidation.success}
              className="px-2.5 py-1 rounded-lg border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 text-indigo-800 dark:text-indigo-200 font-semibold disabled:opacity-45 cursor-pointer"
            >
              对齐当前 AST 版本号
            </button>
            <button
              type="button"
              onClick={() => setRawText('null')}
              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
            >
              置空 (null)
            </button>
          </div>
        </div>
      )}

      {/* Capability & Persistence Honesty Notice */}
      {!canPersistCurrentKey && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            接口边界提示：Backend Draft <span className="font-mono">PATCH /draft</span> 当前仅持久化 <span className="font-mono">articleAst</span> 与 <span className="font-mono">sentenceTranslations</span>（音频时间轴走 <span className="font-mono">/audio-timeline/import</span>），尚未开放 Draft 态对 <span className="font-mono">{activeKey}</span> 的单项在线保存接口。您可先核对/导出 JSON，或通过「1. 概览与 OSS 交付」批量导入；若教案已为 Published，可直接点击右侧「勘误并发布」。
          </span>
        </div>
      )}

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

      {/* Dual-Pane Audit + Raw JSON Text Area */}
      <div className={`grid gap-4 ${viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        {viewMode === 'split' && (
          <div className={`p-4 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl max-h-[560px] overflow-y-auto`}>
            <div className="text-xs font-bold text-slate-500 mb-3 flex items-center justify-between">
              <span>结构化审核视图</span>
              <span className="font-mono text-[11px]">{activeKey}</span>
            </div>
            {renderStructuredAudit()}
          </div>
        )}

        <div className={`flex flex-col ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl overflow-hidden`}>
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold">原始文本 / JSON 编辑器</span>
            <span className={`font-mono text-[11px] ${jsonError ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {jsonError ? 'JSON 语法异常' : 'JSON 校验通过'}
            </span>
          </div>
          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            spellCheck={false}
            className="w-full h-[460px] p-4 bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed outline-none resize-none"
          />
          <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <span className="text-[11px] font-mono text-slate-500 truncate">
              {isPublished
                ? '提交入口：POST /correct-and-publish'
                : activeKey === 'articleAst' || activeKey === 'sentenceTranslations'
                ? '提交入口：PATCH /draft'
                : activeKey === 'audioTimeline'
                ? '提交入口：POST /audio-timeline/import'
                : '待补齐单项 Draft 保存接口'}
            </span>
            <button
              type="button"
              disabled={
                !canPersistCurrentKey ||
                Boolean(jsonError) ||
                saving ||
                Boolean(translationValidation && !translationValidation.success)
              }
              onClick={handleSave}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${currentTheme.accentBtn}`}
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isPublished ? `勘误并发布 rev.${detail.revision}` : `保存更改 rev.${detail.revision}`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
