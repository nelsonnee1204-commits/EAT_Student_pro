/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ActiveView, DeviceType, ThemeStyle, WorkbenchSubView } from '../../types/article';
import { ArticleDetailTab, BackendHealthStatus, CourseItem } from '../../types/workbench';
import {
  defaultApiClient,
  getStoredApiConfig,
  normalizeApiBaseUrl,
} from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { BackendConnectionBar } from './BackendConnectionBar';
import { ArticlesListView } from './ArticlesListView';
import { ArticleDetailView } from './ArticleDetailView';
import { CoursesListView } from './CoursesListView';
import { CourseDetailView } from './CourseDetailView';
import { TeacherReviewView } from '../views/TeacherReviewView';
import { LexiconWorkbenchView } from './lexicon/LexiconWorkbenchView';

interface TeacherWorkbenchViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  subView: WorkbenchSubView;
  onSubViewChange: (sub: WorkbenchSubView) => void;
  onNavigateView: (view: ActiveView) => void;
}

function readInitialQueryParams(): {
  articleId: string | null;
  tab: ArticleDetailTab;
  courseId: string | null;
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const validTab: ArticleDetailTab =
      tabParam === 'resources' || tabParam === 'audio' || tabParam === 'courses' ? tabParam : 'overview';
    return {
      articleId: params.get('articleId'),
      tab: validTab,
      courseId: params.get('courseId'),
    };
  } catch {
    return { articleId: null, tab: 'overview', courseId: null };
  }
}

export const TeacherWorkbenchView: React.FC<TeacherWorkbenchViewProps> = ({
  theme,
  device,
  subView,
  onSubViewChange,
  onNavigateView,
}) => {
  const currentTheme = themeMap[theme];
  const initialQuery = readInitialQueryParams();

  const [config] = useState(() => getStoredApiConfig());
  const [health, setHealth] = useState<BackendHealthStatus>({
    state: 'unknown',
    baseUrl: config.baseUrl,
    authUid: config.authUid,
    message: '',
  });

  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(initialQuery.articleId);
  const [articleTab, setArticleTab] = useState<ArticleDetailTab>(initialQuery.tab);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(initialQuery.courseId);
  const [cachedCourseObj, setCachedCourseObj] = useState<CourseItem | null>(null);
  const [returnToCourseId, setReturnToCourseId] = useState<string | null>(null);

  // Sync URL query params so browser refresh restores the active article or course view (Doc 1 §10)
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'workbench');
      url.searchParams.set('sub', subView);
      if (selectedArticleId) url.searchParams.set('articleId', selectedArticleId);
      else url.searchParams.delete('articleId');
      if (selectedArticleId) url.searchParams.set('tab', articleTab);
      else url.searchParams.delete('tab');
      if (selectedCourseId) url.searchParams.set('courseId', selectedCourseId);
      else url.searchParams.delete('courseId');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history API restrictions in sandboxed iframes
    }
  }, [subView, selectedArticleId, articleTab, selectedCourseId]);

  const runHealthProbe = useCallback(async () => {
    const latest = config;
    setHealth({
      state: 'checking',
      baseUrl: latest.baseUrl,
      authUid: latest.authUid,
      message: '',
    });
    const result = await defaultApiClient.probeHealth();
    setHealth(result);
  }, [config]);

  useEffect(() => {
    if (subView !== 'audit') void runHealthProbe();
  }, [runHealthProbe, subView]);

  const handleSaveConfig = async (nextUrl: string, nextUid: string) => {
    if (normalizeApiBaseUrl(nextUrl) !== config.baseUrl || nextUid.trim() !== config.authUid) {
      throw new Error('请退出并重新登录，以切换 Backend 地址或登录身份。');
    }
    await runHealthProbe();
  };

  const handleOpenArticle = (articleId: string, fromCourseId?: string) => {
    setReturnToCourseId(fromCourseId || null);
    setSelectedArticleId(articleId);
    setArticleTab('overview');
    onSubViewChange('articles');
  };

  const handleOpenCourse = (courseId: string, courseObj?: CourseItem) => {
    setCachedCourseObj(courseObj || null);
    setSelectedArticleId(null);
    setReturnToCourseId(null);
    setSelectedCourseId(courseId);
    onSubViewChange('courses');
  };

  const handleBackFromArticle = () => {
    if (returnToCourseId) {
      const targetCourse = returnToCourseId;
      setReturnToCourseId(null);
      setSelectedArticleId(null);
      setSelectedCourseId(targetCourse);
      onSubViewChange('courses');
      return;
    }
    setSelectedArticleId(null);
  };

  return (
    <div className={`w-full h-full flex flex-col overflow-hidden ${currentTheme.containerBg}`}>
      {subView !== 'audit' && (
        <BackendConnectionBar
          theme={theme}
          baseUrl={config.baseUrl}
          authUid={config.authUid}
          health={health}
          onSaveConfig={handleSaveConfig}
          onProbeHealth={runHealthProbe}
        />
      )}

      <div className="workbench-scroll min-h-0 min-w-0 flex-1 overflow-y-auto">
        {subView === 'audit' ? (
          <TeacherReviewView theme={theme} device={device} onNavigateView={onNavigateView} />
        ) : subView === 'lexicon' ? (
          <LexiconWorkbenchView theme={theme} />
        ) : subView === 'articles' ? (
          selectedArticleId ? (
            <ArticleDetailView
              theme={theme}
              articleId={selectedArticleId}
              initialTab={articleTab}
              backLabel={returnToCourseId ? `返回课程 ${returnToCourseId}` : '返回教案库列表'}
              onTabChange={setArticleTab}
              onBack={handleBackFromArticle}
              onJumpToCourse={(cId) => handleOpenCourse(cId)}
              onSwitchArticle={(nextId) => setSelectedArticleId(nextId)}
            />
          ) : (
            <ArticlesListView
              theme={theme}
              onOpenArticle={(artId) => handleOpenArticle(artId)}
              onJumpToCourse={(cId) => handleOpenCourse(cId)}
            />
          )
        ) : selectedCourseId ? (
          <CourseDetailView
            theme={theme}
            courseId={selectedCourseId}
            initialCourse={cachedCourseObj}
            onBack={() => setSelectedCourseId(null)}
            onOpenArticle={(artId, cId) => handleOpenArticle(artId, cId)}
          />
        ) : (
          <CoursesListView
            theme={theme}
            onOpenCourse={(course) => handleOpenCourse(course.id, course)}
          />
        )}
      </div>
    </div>
  );
};
