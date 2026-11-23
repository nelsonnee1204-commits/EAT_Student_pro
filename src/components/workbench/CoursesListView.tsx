/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ThemeStyle } from '../../types/article';
import { COURSE_ID_REGEX, CourseItem, DIFFICULTY_OPTIONS } from '../../types/workbench';
import { teacherCoursesService } from '../../services/teacherCoursesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { ArrowRight, FolderPlus, GraduationCap, Loader2, RefreshCw, X } from 'lucide-react';

interface CoursesListViewProps {
  theme: ThemeStyle;
  onOpenCourse: (course: CourseItem) => void;
}

export const CoursesListView: React.FC<CoursesListViewProps> = ({ theme, onOpenCourse }) => {
  const currentTheme = themeMap[theme];
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create Course Modal State
  const [showCreate, setShowCreate] = useState(false);
  const [id, setId] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [level, setLevel] = useState('B1');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  const loadCourses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await teacherCoursesService.list();
      setCourses(list);
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  const trimmedId = id.trim();
  const isCourseIdValid = COURSE_ID_REGEX.test(trimmedId);
  const canCreate = isCourseIdValid && title.trim().length > 0 && !creating;

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    setCreating(true);
    setCreateErr(null);
    try {
      const created = await teacherCoursesService.create({
        id: trimmedId,
        title: title.trim(),
        subtitle: subtitle.trim() || undefined,
        description: description.trim() || undefined,
        gradeLevel: gradeLevel.trim() || undefined,
        level: level.trim() || undefined,
      });
      setShowCreate(false);
      setId('');
      setTitle('');
      setSubtitle('');
      setGradeLevel('');
      setDescription('');
      const refreshed = await teacherCoursesService.list();
      setCourses(refreshed);
      const found = refreshed.find((c) => c.id === created.id);
      if (found) {
        onOpenCourse(found);
      }
    } catch (err) {
      setCreateErr(formatEatApiError(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="workbench-gutter w-full space-y-4 py-4 md:py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={`text-lg font-bold tracking-tight ${currentTheme.textHeading}`}>
            Courses 课程管理
          </h2>
          <p className={`text-xs ${currentTheme.textMuted}`}>
            新建课程包并编排课内教案（支持关联 Draft / Reviewed / Published 教案、阶段划分、顺序调整与必修标记）。
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadCourses()}
            className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs ${currentTheme.accentBtn}`}
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>新建课程</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && courses.length === 0 ? (
        <div className={`p-12 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl text-center text-xs text-slate-500`}>
          <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-indigo-500" />
          正在加载课程列表...
        </div>
      ) : courses.length === 0 ? (
        <div className={`p-12 ${currentTheme.cardBg} border border-dashed ${currentTheme.cardBorder} rounded-2xl text-center space-y-2`}>
          <p className={`text-sm font-bold ${currentTheme.textHeading}`}>暂无课程数据</p>
          <p className={`text-xs ${currentTheme.textMuted}`}>
            点击右上角「新建课程」创建课程，然后从教案库选入已有教案进行排课。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {courses.map((course) => (
            <div
              key={course.id}
              onClick={() => onOpenCourse(course)}
              className={`p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} hover:border-indigo-400 dark:hover:border-indigo-600 transition-all cursor-pointer flex flex-col justify-between gap-4`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
                      <GraduationCap className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className={`text-sm font-bold truncate ${currentTheme.textHeading}`}>
                        {course.title}
                      </h3>
                      <div className="font-mono text-[11px] text-slate-500 truncate">{course.id}</div>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                    {course.articleCount} 篇
                  </span>
                </div>

                <p className={`text-xs line-clamp-2 leading-relaxed ${currentTheme.textMuted}`}>
                  {course.description || course.subtitle || '暂无课程描述'}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
                <span className="font-mono text-slate-500">
                  {course.updatedAt ? `更新: ${new Date(course.updatedAt).toLocaleDateString()}` : '—'}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
                  <span>课程与排课</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Course Modal */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowCreate(false)}
        >
          <div
            className={`w-full max-w-xl ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-indigo-500" />
                <h3 className={`text-base font-bold ${currentTheme.textHeading}`}>新建课程</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCourse} className="p-5 space-y-4">
              {createErr && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {createErr}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>
                    Course ID <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={id}
                    onChange={(e) => setId(e.target.value)}
                    placeholder="例如 senior-reading-b1"
                    className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${
                      id && !isCourseIdValid
                        ? 'border-rose-400 bg-rose-50/40 dark:bg-rose-950/20'
                        : 'border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03]'
                    }`}
                  />
                  <p className="text-[11px] text-slate-500">
                    必须小写字母开头，仅限小写字母、数字、连字符 (-)，总长 3–64（不含下划线）。
                  </p>
                </div>

                <div className="space-y-1">
                  <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>目标难度 (可选)</label>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
                  >
                    <option value="">不限</option>
                    {DIFFICULTY_OPTIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>
                  课程名称 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如 高中英语议论文精读与方法论"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>副标题 (可选)</label>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder="如：B1 强化单元"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>年级/学段 (可选)</label>
                  <input
                    type="text"
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(e.target.value)}
                    placeholder="如：高一 / 初三"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>课程简介</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="课程内容框架、受众说明..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={!canCreate}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 ${currentTheme.accentBtn}`}
                >
                  {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>创建并进入课程</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
