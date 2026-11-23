import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { SetStateAction } from 'react';
import type { ActiveArticleBundle, AuthActorSession } from '../types/console';
import type { ReviewRating } from '../types/article';
import { getStoredApiConfig, formatEatApiError, EatApiError } from '../services/apiClient';
import { activityRef, LearningRecords, srsProgress } from '../services/learningRecords';
import type { ActivityType, Answers, ArticleVersion, Attempt, AttemptEvent, RecordEvent } from '../services/learningRecords';

const readOr = <T,>(read: () => T, fallback: T): T => {
  try { return read(); } catch { return fallback; }
};

const Context = createContext<{
  records: LearningRecords | null;
  article: ArticleVersion | null;
  history: Attempt[];
  progress: ReturnType<typeof srsProgress>;
  pending: RecordEvent[];
  synced: boolean;
  error: string | null;
  refresh: () => void;
  retry: () => void;
  changed: () => void;
}>({ records: null, article: null, history: [], progress: {}, pending: [], synced: false, error: null,
  refresh: () => {}, retry: () => {}, changed: () => {} });

export function LearningRecordsProvider({ session, bundle, children }: {
  session: AuthActorSession | null; bundle: ActiveArticleBundle; children: React.ReactNode;
}) {
  const baseUrl = getStoredApiConfig().baseUrl;
  const uid = session?.mode === 'backend' ? session.authUid : null;
  // Remount state scoped to account, while changing articles leaves the same queue running.
  const accountKey = JSON.stringify([baseUrl, uid]);
  const records = useMemo(() => uid ? new LearningRecords({ baseUrl, authUid: uid }) : null, [baseUrl, uid]);
  const article = useMemo(() => bundle.source === 'backend' && bundle.publishVersion
    ? { articleId: bundle.articleId, publishVersion: bundle.publishVersion } : null,
  [bundle.source, bundle.articleId, bundle.publishVersion]);
  return <AccountRecords key={accountKey} records={records} article={article}>{children}</AccountRecords>;
}

function AccountRecords({ records, article, children }: {
  records: LearningRecords | null; article: ArticleVersion | null; children: React.ReactNode;
}) {
  const [history, setHistory] = useState(() => readOr(() => records?.cachedHistory() ?? [], []));
  const [srs, setSrs] = useState(() => readOr(() => records?.cachedSrs() ?? [], []));
  const [pending, setPending] = useState(() => readOr(() => records?.listPending() ?? [], []));
  const [synced, setSynced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runner = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!records) return;
    const controller = new AbortController();
    const { signal } = controller;
    let running = false;
    let rerun = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const updatePending = () => {
      try { setPending(records.listPending()); }
      catch (err) { setError(formatEatApiError(err)); }
    };
    const run = async () => {
      if (signal.aborted) return;
      if (running) { rerun = true; return; }
      if (!navigator.onLine) {
        setError('当前离线，学习记录会在恢复联网后同步。');
        return;
      }
      running = true;
      try {
        if (navigator.locks) {
          await navigator.locks.request(records.prefix, { ifAvailable: true }, async lock => {
            if (lock && !signal.aborted) await records.flush(signal);
          });
        } else {
          await records.flush(signal);
        }
        const [attempts, vocabulary] = await Promise.all([records.loadHistory(signal), records.loadSrs(signal)]);
        if (signal.aborted) return;
        setHistory(attempts);
        setSrs(vocabulary);
        setSynced(true);
        setError(null);
      } catch (err) {
        if (!signal.aborted) {
          setError(err instanceof EatApiError && (err.status === 401 || err.status === 403)
            ? '学习记录同步需要重新登录，本地待同步记录已保留。'
            : formatEatApiError(err));
        }
      } finally {
        running = false;
        if (!signal.aborted) {
          updatePending();
          if (rerun) {
            rerun = false;
            schedule();
          }
        }
      }
    };
    const schedule = () => {
      updatePending();
      clearTimeout(timer);
      timer = setTimeout(() => { void run(); }, 500);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key?.startsWith(records.prefix + 'event:')) schedule();
    };
    runner.current = schedule;
    void run();
    window.addEventListener('online', schedule);
    window.addEventListener('offline', schedule);
    window.addEventListener('storage', onStorage);
    const interval = setInterval(() => {
      if (readOr(() => records.listPending(), []).some(item => !item.blocked)) void run();
    }, 15000);
    return () => {
      controller.abort();
      runner.current = null;
      window.removeEventListener('online', schedule);
      window.removeEventListener('offline', schedule);
      window.removeEventListener('storage', onStorage);
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [records]);

  const changed = useCallback(() => { runner.current?.(); }, []);
  const retry = () => {
    try { records?.retryBlocked(); changed(); }
    catch (err) { setError(formatEatApiError(err)); }
  };
  const progress = useMemo(() => srsProgress(srs, pending), [srs, pending]);
  return <Context.Provider value={{ records, article, history, progress, pending, synced, error, refresh: changed, retry, changed }}>
    {children}
  </Context.Provider>;
}

export const useLearningRecords = () => useContext(Context);

export function usePracticeAttempt(activity: ActivityType) {
  const { records, article, history, changed } = useLearningRecords();
  const restore = (): AttemptEvent | null => records && article
    ? readOr(() => records.readWorking(article, activity), null) : null;
  const [initial] = useState(restore);
  const working = useRef(initial);
  const [answers, setPreview] = useState<Answers>(() => working.current?.answer ?? {});
  const answersRef = useRef(answers);
  const [submitted, setSubmitted] = useState(() => working.current?.submit ?? false);
  const [error, setError] = useState<string | null>(null);
  const preview = (value: Answers) => { answersRef.current = value; setPreview(value); };

  // Reopening a cloud draft uses its stored token and exact article/type/version slot.
  useEffect(() => {
    if (!records || !article || working.current || Object.keys(answersRef.current).length) return;
    const draft = history.find(row => row.status === 'draft' && row.contentId === article.articleId &&
      row.activityType === activity && row.activityRef === activityRef(article) &&
      Number(row.publishVersion) === article.publishVersion && row.answer?._clientEventId);
    if (!draft) return;
    const { _clientEventId: id, ...answer } = draft.answer;
    working.current = { kind: 'attempt', id, article, activity, answer, submit: false, createdAt: Date.now() };
    preview(answer);
  }, [records, article, activity, history]);

  const persist = (answer: Answers, submit: boolean) => {
    if (!records || !article) return true;
    if (working.current?.submit) return false;
    const event: AttemptEvent = {
      kind: 'attempt', id: working.current?.id ?? crypto.randomUUID(), article, activity, answer, submit,
      createdAt: working.current?.createdAt ?? Date.now(),
    };
    try {
      records.saveAttempt(event);
      working.current = event;
      changed();
      setError(null);
      return true;
    } catch (err) {
      setError(`无法保存本地作答：${formatEatApiError(err)}`);
      return false;
    }
  };

  const edit = (action: SetStateAction<Answers>) => {
    const value = typeof action === 'function' ? action(answersRef.current) : action;
    preview(value);
    persist(value, false);
  };
  const submit = () => {
    if (!persist(answersRef.current, true)) return false;
    setSubmitted(true);
    return true;
  };
  const reset = () => {
    if (working.current?.submit) {
      try { if (records && article) records.clearWorking(article, activity); }
      catch (err) { setError(formatEatApiError(err)); return; }
      working.current = null;
    } else if (working.current && !persist({}, false)) {
      return;
    }
    preview({});
    setSubmitted(false);
  };

  return { answers, edit, preview, submit, submitted, reset, error };
}

export function LearningSyncStatus() {
  const { records, pending, error, retry } = useLearningRecords();
  const blocked = pending.filter(event => event.blocked);
  if (!records || (!pending.length && !error)) return null;
  return (
    <div role="status" className="shrink-0 border-t border-slate-200 px-4 py-2 text-xs dark:border-slate-800">
      {pending.length > 0 && <span>本机待同步 {pending.length} 条。 </span>}
      {blocked.length > 0 && <span>{blocked.length} 条需处理。{blocked[0].blocked} </span>}
      {error && <span>{error} </span>}
      <button type="button" className="font-semibold text-indigo-600 underline dark:text-indigo-300" onClick={retry}>重试同步</button>
    </div>
  );
}
