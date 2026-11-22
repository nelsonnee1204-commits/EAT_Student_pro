/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  ArticleAST,
  ClozeItem,
  DifficultSentence,
  PatternItem,
  ReadingQuizItem,
  ThemeStyle,
  VocabItem,
} from '../../types/article';
import { ArticleDetail, CorrectAndPublishInput, ResourceKey } from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { Check, Code2, Copy, Eye, Info, Loader2, Save } from 'lucide-react';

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
];

export const ArticleResourcesTab: React.FC<ArticleResourcesTabProps> = ({
  theme,
  detail,
  initialResourceKey = 'articleAst',
  onRefresh,
}) => {
  const currentTheme = themeMap[theme];
  const [activeKey, setActiveKey] = useState<ResourceKey>(initialResourceKey);
  const [viewMode, setViewMode] = useState<'split' | 'raw'>('split');
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);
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

  const isPublished = detail.status === 'published';
  const isDraftAstOrTimeline = activeKey === 'articleAst' || activeKey === 'audioTimeline';
  const canPersistCurrentKey = isPublished || isDraftAstOrTimeline;

  const handleSave = async () => {
    if (jsonError || saving || !canPersistCurrentKey) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (isPublished) {
        const payload: CorrectAndPublishInput = {
          expectedRevision: detail.revision,
          [activeKey]: parsedPreview,
        };
        const res = await teacherArticlesService.correctAndPublish(detail.articleId, payload);
        setFeedback({
          type: 'ok',
          text: `勘误发布成功：revision=${res.revision}, publishVersion=${res.publishVersion ?? '—'}`,
        });
      } else if (activeKey === 'articleAst') {
        const res = await teacherArticlesService.saveDraft(detail.articleId, {
          expectedRevision: detail.revision,
          articleAst: parsedPreview as Record<string, unknown>,
        });
        setFeedback({ type: 'ok', text: `正文 AST 草稿已保存 (rev.${res.revision})。` });
      } else if (activeKey === 'audioTimeline') {
        const res = await teacherArticlesService.saveTimeline(detail.articleId, {
          expectedRevision: detail.revision,
          timeline: parsedPreview as Record<string, unknown>,
        });
        setFeedback({ type: 'ok', text: `音频时间轴草稿已保存 (rev.${res.revision})。` });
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
      const list = Array.isArray(parsedPreview) ? (parsedPreview as VocabItem[]) : [];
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
      const list = Array.isArray(parsedPreview) ? (parsedPreview as PatternItem[]) : [];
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

      {/* Capability & Persistence Honesty Notice */}
      {!canPersistCurrentKey && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            接口边界提示：Backend Draft <span className="font-mono">PATCH /draft</span> 当前仅持久化 <span className="font-mono">articleAst</span>（音频时间轴走 <span className="font-mono">/audio-timeline/import</span>），尚未开放 Draft 态对 <span className="font-mono">{activeKey}</span> 的单项在线保存接口。您可先核对/复制原始文本，或通过「1. 概览与 OSS 交付」批量导入 8 份 JSON；若教案已为 Published，可直接点击右侧「勘误并发布」。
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
                : activeKey === 'articleAst'
                ? '提交入口：PATCH /draft'
                : activeKey === 'audioTimeline'
                ? '提交入口：POST /audio-timeline/import'
                : '待补齐单项 Draft 保存接口'}
            </span>
            <button
              type="button"
              disabled={!canPersistCurrentKey || Boolean(jsonError) || saving}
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
