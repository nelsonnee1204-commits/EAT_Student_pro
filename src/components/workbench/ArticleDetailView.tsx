/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ThemeStyle } from '../../types/article';
import {
  ARTICLE_STATUS_LABELS,
  ArticleDetail,
  ArticleDetailTab,
  ResourceKey,
} from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { ArticleOverviewTab } from './ArticleOverviewTab';
import { ArticleResourcesTab } from './ArticleResourcesTab';
import { ArticleAudioTimelineTab } from './ArticleAudioTimelineTab';
import { CourseReferencesPanel } from './CourseReferencesPanel';
import { ArticleMetadataModal } from './ArticleMetadataModal';
import { CorrectAndPublishModal } from './CorrectAndPublishModal';
import {
  ArrowLeft,
  BookMarked,
  CheckCircle2,
  FileEdit,
  FileText,
  Headphones,
  LayoutDashboard,
  Link2,
  Loader2,
  RefreshCw,
  Rocket,
  RotateCcw,
  Send,
  ShieldAlert,
} from 'lucide-react';

interface ArticleDetailViewProps {
  theme: ThemeStyle;
  articleId: string;
  initialTab?: ArticleDetailTab;
  backLabel?: string;
  onTabChange?: (tab: ArticleDetailTab) => void;
  onBack: () => void;
  onJumpToCourse: (courseId: string) => void;
  onSwitchArticle: (nextArticleId: string) => void;
}

export const ArticleDetailView: React.FC<ArticleDetailViewProps> = ({
  theme,
  articleId,
  initialTab = 'overview',
  backLabel = '返回教案库列表',
  onTabChange,
  onBack,
  onJumpToCourse,
  onSwitchArticle,
}) => {
  const currentTheme = themeMap[theme];
  const [detail, setDetail] = useState<ArticleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ArticleDetailTab>(initialTab);
  const [focusResourceKey, setFocusResourceKey] = useState<ResourceKey>('articleAst');

  const [showMetadataModal, setShowMetadataModal] = useState(false);
  const [showCorrectModal, setShowCorrectModal] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [transitionMsg, setTransitionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await teacherArticlesService.get(articleId);
      setDetail(data);
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [articleId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleSelectTab = (tab: ArticleDetailTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const handleJumpTab = (tab: ArticleDetailTab, resourceKey?: ResourceKey) => {
    if (resourceKey) setFocusResourceKey(resourceKey);
    handleSelectTab(tab);
  };

  const runLifecycleAction = async (action: 'submit-review' | 'return-draft' | 'publish') => {
    if (!detail || transitioning) return;
    setTransitioning(true);
    setTransitionMsg(null);
    try {
      if (action === 'submit-review') {
        const res = await teacherArticlesService.review(detail.articleId, detail.revision);
        setTransitionMsg({ type: 'ok', text: `已提交审核 (rev.${res.revision})，状态变更为 Reviewed。` });
      } else if (action === 'return-draft') {
        const res = await teacherArticlesService.returnDraft(detail.articleId, detail.revision);
        setTransitionMsg({ type: 'ok', text: `已退回草稿 (rev.${res.revision})，可继续编辑内容与音轨。` });
      } else if (action === 'publish') {
        const res = await teacherArticlesService.publish(detail.articleId, detail.revision);
        setTransitionMsg({
          type: 'ok',
          text: `正式发布成功！rev.${res.revision} · publishVersion v${res.publishVersion ?? '—'}`,
        });
      }
      await loadDetail();
    } catch (err) {
      setTransitionMsg({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setTransitioning(false);
    }
  };

  const renderStatusPill = (status: ArticleDetail['status']) => {
    if (status === 'published') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 whitespace-nowrap">
          <CheckCircle2 className="w-3 h-3" />
          <span>{ARTICLE_STATUS_LABELS.published}</span>
        </span>
      );
    }
    if (status === 'reviewed') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 whitespace-nowrap">
          <span>{ARTICLE_STATUS_LABELS.reviewed}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 whitespace-nowrap">
        <span>{ARTICLE_STATUS_LABELS.draft}</span>
      </span>
    );
  };

  const tabs: { id: ArticleDetailTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: '1. 概览与 OSS 交付', icon: LayoutDashboard },
    { id: 'resources', label: '2. 正文与教学资源', icon: FileEdit },
    { id: 'audio', label: '3. 音频与时间轴', icon: Headphones },
    { id: 'courses', label: `4. 关联课程${detail ? ` (${detail.courses.length})` : ''}`, icon: BookMarked },
  ];

  return (
    <div className="workbench-gutter w-full space-y-4 py-4 md:py-6">
      {/* Top Back & Lifecycle Context Card */}
      <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{backLabel}</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDetail()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新后端状态</span>
          </button>
        </div>

        {loading && !detail ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
            <span>正在拉取教案 {articleId} 全量数据...</span>
          </div>
        ) : error && !detail ? (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 space-y-2">
            <div>{error}</div>
            <button
              type="button"
              onClick={() => void loadDetail()}
              className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
            >
              重新加载
            </button>
          </div>
        ) : detail ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className={`text-lg md:text-xl font-bold tracking-tight ${currentTheme.textHeading}`}>
                    {detail.title}
                  </h2>
                  {renderStatusPill(detail.status)}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                  <span>ID: {detail.articleId}</span>
                  <span>revision: rev.{detail.revision}</span>
                  <span>
                    publishVersion: {detail.publishVersion !== null ? `v${detail.publishVersion}` : '未发布'}
                  </span>
                  {detail.difficulty && <span>难度: {detail.difficulty}</span>}
                  {detail.category && <span className="font-sans">分类: {detail.category}</span>}
                  <button
                    type="button"
                    onClick={() => handleSelectTab('courses')}
                    className="inline-flex items-center gap-1 font-sans font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <Link2 className="w-3 h-3" />
                    <span>{detail.courses.length} 门课程引用</span>
                  </button>
                </div>
              </div>

              {/* State Machine Actions */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {detail.status === 'draft' && (
                  <button
                    type="button"
                    disabled={transitioning}
                    onClick={() => void runLifecycleAction('submit-review')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${currentTheme.accentBtn}`}
                  >
                    {transitioning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    <span>提交审核 (submit-review)</span>
                  </button>
                )}

                {detail.status === 'reviewed' && (
                  <>
                    <button
                      type="button"
                      disabled={transitioning}
                      onClick={() => void runLifecycleAction('return-draft')}
                      className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>退回草稿</span>
                    </button>
                    <button
                      type="button"
                      disabled={transitioning}
                      onClick={() => void runLifecycleAction('publish')}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
                    >
                      {transitioning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Rocket className="w-3.5 h-3.5" />
                      )}
                      <span>确认发布 (OSS 打包)</span>
                    </button>
                  </>
                )}

                {detail.status === 'published' && (
                  <button
                    type="button"
                    onClick={() => setShowCorrectModal(true)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>受控勘误发布 (v{detail.publishVersion ?? '—'})</span>
                  </button>
                )}
              </div>
            </div>

            {transitionMsg && (
              <div
                className={`p-2.5 rounded-xl text-xs border ${
                  transitionMsg.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                {transitionMsg.text}
              </div>
            )}

            {/* 4 Left Tabs + Right-Aligned "基本信息" Modal Trigger Button on same row */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {tabs.map((t) => {
                  const Icon = t.icon;
                  const isActive = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTab(t.id)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                        isActive
                          ? `${currentTheme.accentBtn} shadow-xs`
                          : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowMetadataModal(true)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>基本信息</span>
              </button>
            </div>
          </>
        ) : null}
      </div>

      {/* Tab Body */}
      {detail && (
        <div>
          {activeTab === 'overview' && (
            <ArticleOverviewTab
              theme={theme}
              detail={detail}
              onJumpTab={handleJumpTab}
              onRefresh={loadDetail}
              onSwitchArticle={onSwitchArticle}
            />
          )}
          {activeTab === 'resources' && (
            <ArticleResourcesTab
              theme={theme}
              detail={detail}
              initialResourceKey={focusResourceKey}
              onRefresh={loadDetail}
            />
          )}
          {activeTab === 'audio' && (
            <ArticleAudioTimelineTab theme={theme} detail={detail} onRefresh={loadDetail} />
          )}
          {activeTab === 'courses' && (
            <CourseReferencesPanel
              theme={theme}
              articleId={detail.articleId}
              articleTitle={detail.title}
              courses={detail.courses}
              onJumpToCourse={onJumpToCourse}
            />
          )}
        </div>
      )}

      {/* Blocking Metadata Modal */}
      {detail && (
        <ArticleMetadataModal
          theme={theme}
          isOpen={showMetadataModal}
          detail={detail}
          onClose={() => setShowMetadataModal(false)}
          onSaved={loadDetail}
        />
      )}

      {/* Controlled Errata Modal */}
      {detail && (
        <CorrectAndPublishModal
          theme={theme}
          isOpen={showCorrectModal}
          detail={detail}
          onClose={() => setShowCorrectModal(false)}
          onPublished={loadDetail}
        />
      )}
    </div>
  );
};
