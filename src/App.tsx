/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  ThemeStyle,
  DeviceType,
  ActiveView,
  ReadingSubView,
  VocabSubView,
  ListeningSubView,
  WritingSubView,
  WorkbenchSubView,
} from './types/article';
import {
  AppShellMode,
  AuthActorSession,
  ConsoleChannel,
  ActiveArticleBundle,
  TrainingModuleTab,
} from './types/console';
import { themeMap } from './utils/themeConfig';
import { DeviceFrame } from './components/common/DeviceFrame';
import { isNativeStudentBuild } from './services/platform';
import { HeaderNav } from './components/common/HeaderNav';
import { AudioPlayerBar } from './components/audio/AudioPlayerBar';
import { ReadingView } from './components/views/ReadingView';
import { DifficultSentencesView } from './components/views/DifficultSentencesView';
import { ReadingQuizView } from './components/views/ReadingQuizView';
import { VocabularyMasterView } from './components/views/VocabularyMasterView';
import { ListeningClozeView } from './components/views/ListeningClozeView';
import { PatternWritingView } from './components/views/PatternWritingView';
import { WritingDraftView } from './components/views/WritingDraftView';
import { TeacherReviewView } from './components/views/TeacherReviewView';
import { TeacherWorkbenchView } from './components/workbench/TeacherWorkbenchView';
import { LoginGateView } from './components/console/LoginGateView';
import { LearningConsoleView } from './components/console/LearningConsoleView';
import { DesignComparisonModal } from './components/common/DesignComparisonModal';
import { LearningRecordsProvider, LearningSyncStatus } from './components/LearningRecordsContext';
import { audioEngine } from './services/audioEngine';
import { speechEngine } from './services/vocabService';
import { cloudDictService } from './services/cloudDictService';
import { activeArticleStore, buildDefaultMockBundle } from './services/activeArticleStore';

const SESSION_STORAGE_KEY = 'eat_console_session_v1';

function readInitialUrlFlags(): { isWorkbenchUrl: boolean; workbenchSub: WorkbenchSubView } {
  try {
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view');
    const sub = params.get('sub');
    return {
      isWorkbenchUrl: view === 'workbench',
      workbenchSub:
        sub === 'courses' || sub === 'lexicon' || sub === 'audit' ? sub : 'articles',
    };
  } catch {
    return { isWorkbenchUrl: false, workbenchSub: 'articles' };
  }
}

function loadStoredSession(): AuthActorSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthActorSession;
    if (parsed && typeof parsed.authUid === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function canManageLessons(session: AuthActorSession | null): boolean {
  return !isNativeStudentBuild && (session?.role === 'teacher' || session?.role === 'admin');
}

export default function App() {
  const initialFlags = readInitialUrlFlags();

  // Outer 3-layer shell state: 'login' -> 'console' -> 'article' | 'workbench'
  const [session, setSession] = useState<AuthActorSession | null>(loadStoredSession);

  const [shellMode, setShellMode] = useState<AppShellMode>(() => {
    const stored = loadStoredSession();
    if (!stored) return 'login';
    return initialFlags.isWorkbenchUrl && canManageLessons(stored) ? 'workbench' : 'console';
  });

  // Learning Console state: 默认页签为 'courses'
  const [consoleChannel, setConsoleChannel] = useState<ConsoleChannel>('courses');
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [trainingTab, setTrainingTab] = useState<TrainingModuleTab>('single_choice');
  const [selectedClozePassageId, setSelectedClozePassageId] = useState<string | null>(null);

  // Active loaded article bundle subscription
  const [bundleVersion, setBundleVersion] = useState<number>(() => activeArticleStore.getVersion());
  const [activeBundle, setActiveBundle] = useState<ActiveArticleBundle>(() =>
    activeArticleStore.getBundle()
  );

  // Theme / Device / Accessibility states
  const [theme, setTheme] = useState<ThemeStyle>('minimal');
  const [device, setDevice] = useState<DeviceType>(isNativeStudentBuild ? 'responsive' : 'pad');
  const changeDevice = (next: DeviceType) => {
    if (!isNativeStudentBuild) setDevice(next);
  };
  const [textSize, setTextSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hasLessonEditPermission, setHasLessonEditPermission] = useState<boolean>(() => {
    const s = loadStoredSession();
    if (s) return canManageLessons(s);
    return !isNativeStudentBuild;
  });
  const [isComparisonOpen, setIsComparisonOpen] = useState(false);

  // Inner workspace states («文章的全面学习» & «教案管理工作台»)
  const [activeView, setActiveView] = useState<ActiveView>(() =>
    initialFlags.isWorkbenchUrl && canManageLessons(loadStoredSession()) ? 'workbench' : 'reading'
  );
  const [readingSubView, setReadingSubView] = useState<ReadingSubView>('article');
  const [vocabSubView, setVocabSubView] = useState<VocabSubView>('learn');
  const [listeningSubView, setListeningSubView] = useState<ListeningSubView>('fill');
  const [writingSubView, setWritingSubView] = useState<WritingSubView>('patterns');
  const [workbenchSubView, setWorkbenchSubView] = useState<WorkbenchSubView>(
    initialFlags.workbenchSub
  );
  const [activeSentenceId, setActiveSentenceId] = useState<string | null>('s001');

  // Subscribe to activeArticleStore updates
  useEffect(() => {
    return activeArticleStore.subscribe(() => {
      setBundleVersion(activeArticleStore.getVersion());
      setActiveBundle(activeArticleStore.getBundle());
    });
  }, []);

  // Hydrate & sync Cloud Core Dictionary (dict_manifest.json -> IndexedDB) in background
  useEffect(() => {
    void cloudDictService.initAndSync();
  }, [session?.authUid]);

  // Sync dark theme class on document element
  useEffect(() => {
    const isDark = themeMap[theme].isDarkTheme;
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // Subscribe to audio engine active sentence
  useEffect(() => {
    const unsub = audioEngine.subscribe((state) => {
      if (state.activeSentenceId) {
        setActiveSentenceId(state.activeSentenceId);
      }
    });
    return () => unsub();
  }, []);

  // Clear ongoing speech/audio playback caches when switching views or outer shell
  useEffect(() => {
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
  }, [shellMode, activeView, vocabSubView, listeningSubView, writingSubView, workbenchSubView]);

  useEffect(() => {
    speechEngine.stop();
    if (readingSubView === 'difficult' || readingSubView === 'quiz') {
      audioEngine.clearPlaybackCache();
    }
  }, [readingSubView]);

  const clearWorkbenchUrlParams = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('view');
      url.searchParams.delete('sub');
      url.searchParams.delete('articleId');
      url.searchParams.delete('tab');
      url.searchParams.delete('courseId');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history restrictions
    }
  };

  const handleLoginSuccess = (nextSession: AuthActorSession) => {
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(nextSession));
    } catch {
      // Ignore storage errors
    }
    setSession(nextSession);
    setHasLessonEditPermission(canManageLessons(nextSession));
    setConsoleChannel('courses');
    setShellMode('console');
  };

  const handleLogout = () => {
    speechEngine.stop();
    activeArticleStore.activateBundle(buildDefaultMockBundle());
    clearWorkbenchUrlParams();
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setSession(null);
    setShellMode('login');
  };

  const handleBackToConsole = useCallback(() => {
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    clearWorkbenchUrlParams();
    setShellMode('console');
  }, []);

  const handleEnterArticle = (bundle: ActiveArticleBundle) => {
    const firstSentenceId = bundle.articleAST.content[0]?.content[0]?.id || 's001';
    setActiveSentenceId(firstSentenceId);
    setActiveView('reading');
    setReadingSubView('article');
    setShellMode('article');
  };

  const handleStartQuickPractice = (view: ActiveView, subView?: string) => {
    // Ensure audioEngine / live exports match the current store bundle
    activeArticleStore.activateBundle(activeArticleStore.getBundle());
    const firstSentenceId =
      activeArticleStore.getBundle().articleAST.content[0]?.content[0]?.id || 's001';
    setActiveSentenceId(firstSentenceId);

    if (view === 'vocabulary') {
      setActiveView('vocabulary');
      setVocabSubView((subView as VocabSubView) || 'learn');
    } else if (view === 'reading') {
      setActiveView('reading');
      setReadingSubView((subView as ReadingSubView) || 'quiz');
    } else if (view === 'listening') {
      setActiveView('listening');
      setListeningSubView((subView as ListeningSubView) || 'fill');
    } else if (view === 'writing') {
      setActiveView('writing');
      setWritingSubView((subView as WritingSubView) || 'patterns');
    } else {
      setActiveView(view);
    }
    setShellMode('article');
  };

  const handleEnterWorkbench = () => {
    if (!canManageLessons(session)) return;
    if (session?.mode === 'offline_demo' && workbenchSubView !== 'lexicon' && workbenchSubView !== 'audit') {
      setWorkbenchSubView('lexicon');
    }
    speechEngine.stop();
    audioEngine.clearPlaybackCache();
    setActiveView('workbench');
    setShellMode('workbench');
  };

  const handleSentenceClick = (sentenceId: string) => {
    setActiveSentenceId(sentenceId);
  };

  const handleNavigateView = (view: ActiveView) => {
    if ((view === 'review' || view === 'workbench') && !canManageLessons(session)) return;
    if (view === 'workbench' && session?.mode === 'offline_demo' && workbenchSubView !== 'lexicon' && workbenchSubView !== 'audit') {
      setWorkbenchSubView('lexicon');
    }
    if (view !== 'workbench') {
      clearWorkbenchUrlParams();
    }
    if (view === 'structure') {
      setActiveView('reading');
      setReadingSubView('structure');
    } else if (view === 'patterns') {
      setActiveView('writing');
      setWritingSubView('patterns');
    } else if (view === 'review') {
      setActiveView('workbench');
      setWorkbenchSubView('audit');
      setShellMode('workbench');
    } else if (view === 'workbench') {
      setActiveView('workbench');
      setShellMode('workbench');
    } else {
      setActiveView(view);
    }
  };

  return (
    <LearningRecordsProvider session={session} bundle={activeBundle}>
    <div className={`min-h-screen flex flex-col ${reducedMotion ? 'motion-reduce' : ''}`}>
      {/* Main Device Simulator or Responsive Shell */}
      <DeviceFrame
        device={device}
        theme={theme}
        fitViewport={
          shellMode === 'article' &&
          ((activeView === 'reading' && (readingSubView === 'article' || readingSubView === 'structure')) ||
            activeView === 'structure')
        }
      >
        {/* Layer 1: Auth Login Gate */}
        {shellMode === 'login' || !session ? (
          <LoginGateView theme={theme} onLoginSuccess={handleLoginSuccess} />
        ) : shellMode === 'console' ? (
          /* Layer 2: Outer Learning Console (课程 [默认] / 背单词 / 综合训练 / 综合测试) */
          <LearningConsoleView
            theme={theme}
            device={device}
            textSize={textSize}
            reducedMotion={reducedMotion}
            hasLessonEditPermission={hasLessonEditPermission}
            session={session}
            activeChannel={consoleChannel}
            selectedCourseId={selectedCourseId}
            trainingTab={trainingTab}
            selectedClozePassageId={selectedClozePassageId}
            bundleVersion={bundleVersion}
            onChannelChange={setConsoleChannel}
            onSelectCourseId={setSelectedCourseId}
            onTrainingTabChange={setTrainingTab}
            onSelectClozePassageId={setSelectedClozePassageId}
            onEnterArticle={handleEnterArticle}
            onStartQuickPractice={handleStartQuickPractice}
            onEnterWorkbench={handleEnterWorkbench}
            onLogout={handleLogout}
            onThemeChange={setTheme}
            onDeviceChange={changeDevice}
            onTextSizeChange={setTextSize}
            onToggleReducedMotion={() => setReducedMotion(!reducedMotion)}
            onToggleLessonEditPermission={() => !isNativeStudentBuild && setHasLessonEditPermission(!hasLessonEditPermission)}
            onOpenComparison={() => setIsComparisonOpen(true)}
          />
        ) : (
          /* Layer 3: Inner Workspace («文章的全面学习» or «教案管理工作台») */
          <div className="w-full h-full flex flex-col overflow-hidden">
            <HeaderNav
              theme={theme}
              device={device}
              activeView={activeView}
              textSize={textSize}
              reducedMotion={reducedMotion}
              hasLessonEditPermission={hasLessonEditPermission}
              onThemeChange={setTheme}
              onDeviceChange={changeDevice}
              onViewChange={handleNavigateView}
              onTextSizeChange={setTextSize}
              onToggleReducedMotion={() => setReducedMotion(!reducedMotion)}
              onToggleLessonEditPermission={() => !isNativeStudentBuild && setHasLessonEditPermission(!hasLessonEditPermission)}
              onOpenComparison={() => setIsComparisonOpen(true)}
              readingSubView={readingSubView}
              onReadingSubViewChange={setReadingSubView}
              vocabSubView={vocabSubView}
              onVocabSubViewChange={setVocabSubView}
              listeningSubView={listeningSubView}
              onListeningSubViewChange={setListeningSubView}
              writingSubView={writingSubView}
              onWritingSubViewChange={setWritingSubView}
              workbenchSubView={workbenchSubView}
              onWorkbenchSubViewChange={setWorkbenchSubView}
              onBackToConsole={handleBackToConsole}
              activeCourseTitle={activeBundle.courseTitle}
              activeArticleTitle={activeBundle.title}
              hideWorkbenchNav={shellMode === 'article'}
              isWorkbenchMode={shellMode === 'workbench'}
            />

            <main key={bundleVersion} className="min-h-0 flex-1 flex overflow-hidden relative">
              {shellMode === 'workbench' ? (
                activeView === 'review' ? (
                  <TeacherReviewView
                    theme={theme}
                    device={device}
                    onNavigateView={handleNavigateView}
                  />
                ) : (
                  <TeacherWorkbenchView
                    theme={theme}
                    device={device}
                    subView={workbenchSubView}
                    onSubViewChange={setWorkbenchSubView}
                    onNavigateView={handleNavigateView}
                  />
                )
              ) : (
                <>
                  {activeView === 'reading' &&
                    (readingSubView === 'difficult' ? (
                      <DifficultSentencesView
                        theme={theme}
                        device={device}
                        reducedMotion={reducedMotion}
                        onSentenceClick={handleSentenceClick}
                      />
                    ) : readingSubView === 'quiz' ? (
                      <ReadingQuizView
                        theme={theme}
                        device={device}
                        reducedMotion={reducedMotion}
                        onSentenceClick={handleSentenceClick}
                        onSubViewChange={setReadingSubView}
                      />
                    ) : (
                      <ReadingView
                        theme={theme}
                        device={device}
                        activeSentenceId={activeSentenceId}
                        textSize={textSize}
                        reducedMotion={reducedMotion}
                        onSentenceClick={handleSentenceClick}
                        onNavigateView={handleNavigateView}
                        subView={readingSubView}
                        onSubViewChange={setReadingSubView}
                      />
                    ))}

                  {activeView === 'vocabulary' && (
                    <VocabularyMasterView
                      theme={theme}
                      device={device}
                      subView={vocabSubView}
                      onSubViewChange={setVocabSubView}
                      reducedMotion={reducedMotion}
                      onSentenceClick={handleSentenceClick}
                      onNavigateView={handleNavigateView}
                    />
                  )}

                  {activeView === 'listening' && (
                    <ListeningClozeView
                      theme={theme}
                      device={device}
                      subView={listeningSubView}
                      onSubViewChange={setListeningSubView}
                      onSentenceClick={handleSentenceClick}
                      onNavigateView={handleNavigateView}
                    />
                  )}

                  {activeView === 'structure' && (
                    <ReadingView
                      theme={theme}
                      device={device}
                      activeSentenceId={activeSentenceId}
                      textSize={textSize}
                      reducedMotion={reducedMotion}
                      onSentenceClick={handleSentenceClick}
                      onNavigateView={handleNavigateView}
                      subView="structure"
                      onSubViewChange={(nextSub) => {
                        setActiveView('reading');
                        setReadingSubView(nextSub);
                      }}
                    />
                  )}

                  {activeView === 'patterns' && (
                    <PatternWritingView
                      theme={theme}
                      device={device}
                      onSentenceClick={handleSentenceClick}
                      onNavigateView={handleNavigateView}
                    />
                  )}

                  {activeView === 'writing' &&
                    (writingSubView === 'patterns' ? (
                      <PatternWritingView
                        theme={theme}
                        device={device}
                        onSentenceClick={handleSentenceClick}
                        onNavigateView={handleNavigateView}
                        onWritingSubViewChange={setWritingSubView}
                      />
                    ) : (
                      <WritingDraftView
                        theme={theme}
                        device={device}
                        onNavigateView={handleNavigateView}
                        onWritingSubViewChange={setWritingSubView}
                      />
                    ))}
                </>
              )}
            </main>

            {shellMode === 'article' && <LearningSyncStatus />}

            {/* Bottom Persistent Audio Player Bar */}
            {(shellMode === 'article' || workbenchSubView === 'audit') && (
              <AudioPlayerBar
                key={`player-${bundleVersion}`}
                theme={theme}
                hasLessonEditPermission={hasLessonEditPermission}
                onSentenceClick={handleSentenceClick}
              />
            )}
          </div>
        )}
      </DeviceFrame>

      {/* Design System Comparison Modal */}
      <DesignComparisonModal
        isOpen={isComparisonOpen}
        onClose={() => setIsComparisonOpen(false)}
        currentTheme={theme}
        onSelectTheme={setTheme}
      />
    </div>
    </LearningRecordsProvider>
  );
}
