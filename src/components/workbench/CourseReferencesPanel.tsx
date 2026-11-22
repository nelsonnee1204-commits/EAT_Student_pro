/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ThemeStyle } from '../../types/article';
import { ArticleCourseRef } from '../../types/workbench';
import { themeMap } from '../../utils/themeConfig';
import { ArrowRight, BookMarked, Loader2, X } from 'lucide-react';

interface CourseReferencesPanelProps {
  theme: ThemeStyle;
  articleId: string;
  articleTitle: string;
  courses: ArticleCourseRef[];
  loading?: boolean;
  error?: string | null;
  onJumpToCourse: (courseId: string) => void;
  /** Render inside modal frame when onClose is provided, or inline panel for Article Detail Tab 4 */
  isModal?: boolean;
  onClose?: () => void;
}

export const CourseReferencesPanel: React.FC<CourseReferencesPanelProps> = ({
  theme,
  articleId,
  articleTitle,
  courses,
  loading = false,
  error = null,
  onJumpToCourse,
  isModal = false,
  onClose,
}) => {
  const currentTheme = themeMap[theme];

  const body = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className={`text-sm font-bold ${currentTheme.textHeading} flex items-center gap-2`}>
            <BookMarked className="w-4 h-4 text-indigo-500" />
            <span>关联课程引用 ({courses.length})</span>
          </div>
          <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
            教案 <span className="font-mono">{articleId}</span>（{articleTitle}）可被 0 个或多个课程独立引用。调整排序或移除仅改变课程关联，不删除本教案。
          </p>
        </div>
        {isModal && onClose && (
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
          <span>正在加载课程引用关系...</span>
        </div>
      ) : error ? (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      ) : courses.length === 0 ? (
        <div className="py-10 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl space-y-2">
          <p className={`text-sm font-semibold ${currentTheme.textHeading}`}>尚未加入任何课程（游离教案）</p>
          <p className={`text-xs ${currentTheme.textMuted}`}>
            独立教案无需加入课程即可审核并发布；如需编入课程，请前往「Courses 课程管理」关联本篇教案。
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 font-semibold">课程名称 & ID</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">排课顺序</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">教学阶段</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">修读要求</th>
                <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">跳转</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {courses.map((course) => (
                <tr key={course.courseId} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                  <td className="py-2.5 px-3">
                    <div className={`font-semibold ${currentTheme.textHeading}`}>{course.courseTitle}</div>
                    <div className="font-mono text-[11px] text-slate-500">{course.courseId}</div>
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    #{course.orderIndex}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                    {course.stage || <span className="opacity-45">未设定阶段</span>}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span
                      className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                        course.isRequired
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {course.isRequired ? '必修' : '选修'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <button
                      onClick={() => {
                        if (onClose) onClose();
                        onJumpToCourse(course.courseId);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      <span>进入课程</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isModal && onClose && (
        <div className="pt-2 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}
    </div>
  );

  if (!isModal) {
    return (
      <div className={`p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow}`}>
        {body}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-2xl p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {body}
      </div>
    </div>
  );
};
