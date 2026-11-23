/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArticleAST, ThemeStyle } from '../../types/article';
import {
  ActiveArticleBundle,
  AuthActorSession,
  StudentCourseArticleItem,
  StudentCourseItem,
} from '../../types/console';
import { themeMap } from '../../utils/themeConfig';
import { studentCatalogService } from '../../services/studentCatalogService';
import { activeArticleStore, buildDefaultMockBundle } from '../../services/activeArticleStore';
import { formatEatApiError } from '../../services/apiClient';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileAudio,
  GraduationCap,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';

interface CoursesChannelViewProps {
  theme: ThemeStyle;
  session: AuthActorSession;
  selectedCourseId: string | null;
  onSelectCourseId: (courseId: string | null) => void;
  onEnterArticle: (bundle: ActiveArticleBundle) => void;
  onRequestBackendConfig?: () => void;
}

const OFFLINE_DEMO_COURSE: StudentCourseItem = {
  id: 'demo-course-b1',
  title: '英语学习方法与议论文精读 (离线示例课程)',
  subtitle: 'Method Over Effort 完整多模态教案示例',
  description: '包含 7 段 22 句完整原声 M4A 对齐精读、38 词汇 SRS、难句精解、句型仿写与四段结构写作。',
  gradeLevel: '初中 / 高中',
  level: 'B1',
  articleCount: 1,
  updatedAt: null,
};

const OFFLINE_DEMO_ARTICLES: StudentCourseArticleItem[] = [
  {
    articleId: 'methods-over-effort',
    title: 'Why Method Matters More Than Blind Effort',
    subtitle: 'Method Over Effort · 标准精读教案',
    description: '探讨科学方法何以成为努力的“力量倍增器”，含 22 句双边界精细音轨与完整练习。',
    difficulty: 'B1',
    category: '学习策略',
    orderIndex: 1,
    stage: 'Unit 1',
    isRequired: true,
    publishVersion: 1,
    hasAudio: true,
    packageEndpoint: null,
  },
];

export const CoursesChannelView: React.FC<CoursesChannelViewProps> = ({
  theme,
  session,
  selectedCourseId,
  onSelectCourseId,
  onEnterArticle,
  onRequestBackendConfig,
}) => {
  const currentTheme = themeMap[theme];

  // Upper panel: all courses
  const [courses, setCourses] = useState<StudentCourseItem[]>([]);
  const [courseSearch, setCourseSearch] = useState('');
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [coursesError, setCoursesError] = useState<string | null>(null);

  // Lower panel: articles inside selected course
  const [articles, setArticles] = useState<StudentCourseArticleItem[]>([]);
  const [loadingArticles, setLoadingArticles] = useState(false);
  const [articlesError, setArticlesError] = useState<string | null>(null);

  // Opening article two-phase loading indicator
  const [openingArticleId, setOpeningArticleId] = useState<string | null>(null);
  const [loadingPhaseText, setLoadingPhaseText] = useState<string>('');
  const [openArticleErr, setOpenArticleErr] = useState<string | null>(null);
  const [previewAst, setPreviewAst] = useState<ArticleAST | null>(null);
  const articleRequest = useRef<AbortController | null>(null);

  useEffect(() => () => articleRequest.current?.abort(), []);

  const loadCourses = useCallback(async () => {
    if (session.mode === 'offline_demo') {
      setCourses([OFFLINE_DEMO_COURSE]);
      setCoursesError(null);
      if (!selectedCourseId) {
        onSelectCourseId(OFFLINE_DEMO_COURSE.id);
      }
      return;
    }

    setLoadingCourses(true);
    setCoursesError(null);
    try {
      const list = await studentCatalogService.listCourses();
      setCourses(list);
      if (list.length > 0 && (!selectedCourseId || !list.some((c) => c.id === selectedCourseId))) {
        onSelectCourseId(list[0].id);
      } else if (list.length === 0) {
        onSelectCourseId(null);
        setArticles([]);
      }
    } catch (err) {
      setCoursesError(formatEatApiError(err));
    } finally {
      setLoadingCourses(false);
    }
  }, [session.mode, selectedCourseId, onSelectCourseId]);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  const loadCourseArticles = useCallback(
    async (courseId: string) => {
      if (session.mode === 'offline_demo') {
        setArticles(OFFLINE_DEMO_ARTICLES);
        setArticlesError(null);
        return;
      }
      setLoadingArticles(true);
      setArticlesError(null);
      try {
        const list = await studentCatalogService.listCourseArticles(courseId);
        setArticles(list);
      } catch (err) {
        setArticlesError(formatEatApiError(err));
      } finally {
        setLoadingArticles(false);
      }
    },
    [session.mode]
  );

  useEffect(() => {
    if (selectedCourseId) {
      void loadCourseArticles(selectedCourseId);
    } else {
      setArticles([]);
    }
  }, [selectedCourseId, loadCourseArticles]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
    );
  }, [courses, courseSearch]);

  const selectedCourse = courses.find((c) => c.id === selectedCourseId) || null;

  const handleOpenArticleForStudy = async (art: StudentCourseArticleItem) => {
    articleRequest.current?.abort();
    const controller = new AbortController();
    articleRequest.current = controller;
    setOpenArticleErr(null);
    setPreviewAst(null);
    setOpeningArticleId(art.articleId);

    try {
      if (session.mode === 'offline_demo') {
        const mockBundle = buildDefaultMockBundle();
        mockBundle.courseId = selectedCourse?.id || OFFLINE_DEMO_COURSE.id;
        mockBundle.courseTitle = selectedCourse?.title || OFFLINE_DEMO_COURSE.title;
        activeArticleStore.activateBundle(mockBundle);
        onEnterArticle(mockBundle);
        return;
      }

      setLoadingPhaseText('正在检查本地教案，缺少缓存时将读取正文…');
      const bundle = await studentCatalogService.loadArticleForLearning({
        articleId: art.articleId,
        courseId: selectedCourse?.id || null,
        courseTitle: selectedCourse?.title || null,
        publishVersion: art.publishVersion,
        signal: controller.signal,
        onAstReady: (ast) => {
          setPreviewAst(ast);
          setLoadingPhaseText('正文已加载，正在下载并校验完整教案和音轨…');
        },
      });
      if (controller.signal.aborted) {
        URL.revokeObjectURL(bundle.audioUrl);
        return;
      }
      activeArticleStore.activateBundle(bundle);
      onEnterArticle(bundle);
    } catch (err) {
      if (!controller.signal.aborted) setOpenArticleErr(`打开文章「${art.title}」失败：${formatEatApiError(err)}`);
    } finally {
      if (articleRequest.current === controller && !controller.signal.aborted) {
        articleRequest.current = null;
        setOpeningArticleId(null);
        setLoadingPhaseText('');
        setPreviewAst(null);
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto w-full p-4 md:p-6 space-y-5">
      {/* ==================== UPPER HALF: ALL COURSES ==================== */}
      <section className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3.5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-indigo-500 shrink-0" />
            <div>
              <h2 className={`text-base font-bold tracking-tight ${currentTheme.textHeading}`}>
                全部课程 ({courses.length})
              </h2>
              <p className={`text-xs ${currentTheme.textMuted}`}>
                选择一门课程，下方即展示该课程包含的已发布文章；点击任意文章开始全面学习。
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
                placeholder="筛选课程名称或 ID..."
                className="w-full bg-transparent outline-none"
              />
            </label>

            <button
              type="button"
              disabled={loadingCourses}
              onClick={() => void loadCourses()}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingCourses ? 'animate-spin' : ''}`} />
              <span>刷新课程</span>
            </button>
          </div>
        </div>

        {coursesError && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{coursesError}</span>
            </div>
            {onRequestBackendConfig && (
              <button
                type="button"
                onClick={onRequestBackendConfig}
                className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer shrink-0"
              >
                检查登录 / Backend 地址
              </button>
            )}
          </div>
        )}

        {loadingCourses && courses.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-indigo-500" />
            正在从 Backend 拉取全部课程 (`GET /api/courses`)...
          </div>
        ) : filteredCourses.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
            {courses.length === 0
              ? '暂无课程，请联系教师在「教案管理工作台 -> Courses」新建课程并关联发布文章。'
              : '没有匹配搜索条件的课程。'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredCourses.map((course) => {
              const isSelected = course.id === selectedCourseId;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => onSelectCourseId(course.id)}
                  className={`text-left p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-2 ring-indigo-500/20 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 bg-black/[0.015] dark:bg-white/[0.02]'
                  }`}
                >
                  <div className="space-y-1.5 w-full">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className={`text-sm font-bold leading-snug ${currentTheme.textHeading}`}>
                        {course.title}
                      </h3>
                      <span
                        className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {isSelected ? '当前选中' : `${course.articleCount} 篇`}
                      </span>
                    </div>

                    <div className="font-mono text-[11px] text-slate-500 truncate">
                      {course.id}
                      {course.gradeLevel ? ` · ${course.gradeLevel}` : ''}
                      {course.level ? ` · ${course.level}` : ''}
                    </div>

                    <p className={`text-xs line-clamp-2 leading-relaxed ${currentTheme.textMuted}`}>
                      {course.description || course.subtitle || '点击查看该课程包含的精读文章列表'}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between text-[11px] w-full">
                    <span className="font-mono tabular-nums text-slate-500">
                      共 {course.articleCount} 篇文章
                    </span>
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                      {isSelected ? '下方展示目录 ↓' : '查看文章目录 →'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ==================== LOWER HALF: ARTICLES IN SELECTED COURSE ==================== */}
      <section className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3.5`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-emerald-500 shrink-0" />
            <div>
              <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>
                {selectedCourse
                  ? `课程《${selectedCourse.title}》包含的文章 (${articles.length})`
                  : '课程包含的文章'}
              </h3>
              <p className="text-[11px] font-mono text-slate-500">
                {session.mode === 'offline_demo'
                  ? '离线示例模式 · 打开后进入「文章全面学习」'
                  : selectedCourse
                  ? `GET /api/courses/${selectedCourse.id}/articles · 仅显示已发布 (Published) 文章`
                  : '请先在上方选择一门课程'}
              </p>
            </div>
          </div>

          {selectedCourse && (
            <button
              type="button"
              disabled={loadingArticles}
              onClick={() => void loadCourseArticles(selectedCourse.id)}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingArticles ? 'animate-spin' : ''}`} />
              <span>刷新目录</span>
            </button>
          )}
        </div>

        {openArticleErr && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {openArticleErr}
          </div>
        )}

        {articlesError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {articlesError}
          </div>
        )}

        {!selectedCourse ? (
          <div className="py-10 text-center text-xs text-slate-500">
            请在上方课程列表中选中一门课程。
          </div>
        ) : loadingArticles ? (
          <div className="py-10 text-center text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-indigo-500" />
            正在加载课程内文章...
          </div>
        ) : articles.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl space-y-1">
            <p className={`font-semibold ${currentTheme.textHeading}`}>该课程下暂无已发布 (Published) 文章</p>
            <p>可能原因：课程尚未关联文章，或关联的文章尚处于 Draft / Reviewed 状态。</p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">序号 / 单元</th>
                  <th className="py-2.5 px-3 font-semibold">文章标题 &amp; 简介</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">难度 / 要求</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">发布版本 / 音频</th>
                  <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">全面学习</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {articles.map((art, idx) => {
                  const isOpening = openingArticleId === art.articleId;
                  return (
                    <tr
                      key={art.articleId}
                      className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap align-top">
                        <div className="font-bold text-indigo-600 dark:text-indigo-400">
                          #{art.orderIndex || idx + 1}
                        </div>
                        <div className="text-[11px] text-slate-500">{art.stage || '常规单元'}</div>
                      </td>

                      <td className="py-3 px-3 align-top max-w-md">
                        <button
                          type="button"
                          disabled={Boolean(openingArticleId)}
                          onClick={() => void handleOpenArticleForStudy(art)}
                          className={`text-left font-bold hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer ${currentTheme.textHeading}`}
                        >
                          {art.title}
                        </button>
                        <div className="font-mono text-[11px] text-slate-400 mt-0.5">{art.articleId}</div>
                        {(art.description || art.subtitle) && (
                          <div className={`text-[11px] mt-1 line-clamp-1 ${currentTheme.textMuted}`}>
                            {art.description || art.subtitle}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md font-mono font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            {art.difficulty || 'CEFR'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md font-semibold border ${
                              art.isRequired
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {art.isRequired ? '必修' : '选修'}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono text-[11px] whitespace-nowrap align-top">
                        <div>
                          {art.publishVersion !== null ? `pubVer: v${art.publishVersion}` : 'Published'}
                        </div>
                        <div className="mt-0.5">
                          {art.hasAudio ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>含原声音轨</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-400">
                              <FileAudio className="w-3 h-3" />
                              <span>纯文本/待配音</span>
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap align-top">
                        <button
                          type="button"
                          disabled={Boolean(openingArticleId)}
                          onClick={() => void handleOpenArticleForStudy(art)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs ${currentTheme.accentBtn}`}
                        >
                          {isOpening ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{loadingPhaseText ? '加载中...' : '打开中...'}</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>进入全面学习</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {previewAst && (
          <div className="max-h-[40dvh] space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <h4 className={`font-semibold ${currentTheme.textHeading}`}>{previewAst.title}</h4>
            {previewAst.content.map(paragraph => (
              <p key={paragraph.id} className={currentTheme.textBody}>
                {paragraph.content.map(sentence => sentence.content.map(chunk => chunk.text).join('')).join(' ')}
              </p>
            ))}
          </div>
        )}

        {openingArticleId && loadingPhaseText && (
          <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-700 dark:text-indigo-200 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{loadingPhaseText}</span>
          </div>
        )}
      </section>
    </div>
  );
};
