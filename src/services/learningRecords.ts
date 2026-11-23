import type { ReviewRating, VocabReviewProgress } from '../types/article';
import { createEatApiClient, EatApiError } from './apiClient';
import type { EatApiClient } from './apiClient';

export type ActivityType = 'reading_quiz' | 'cloze_fill' | 'cloze_spell';
export type Answers = Record<string, string>;
export type ArticleVersion = { articleId: string; publishVersion: number };
export type RecordAccount = { baseUrl: string; authUid: string };

export interface Attempt {
  submissionId: string;
  contentId: string;
  activityType: ActivityType;
  activityRef: string;
  attemptNo: number;
  publishVersion: string | number;
  status: 'draft' | 'submitted';
  revision: number;
  submittedAt: string | null;
  answer: Answers;
}

export interface AttemptEvent {
  kind: 'attempt';
  id: string;
  article: ArticleVersion;
  activity: ActivityType;
  answer: Answers;
  submit: boolean;
  createdAt: number;
}
export interface ReviewEvent {
  kind: 'review';
  id: string;
  lexicalId: string;
  contentId: string;
  rating: ReviewRating;
  createdAt: number;
}
export type RecordEvent = (AttemptEvent | ReviewEvent) & { blocked?: string };

interface SrsState {
  lexicalId: string;
  box: 1 | 2 | 3 | 4;
  mastery: string;
  streak: number;
  mistakes: number;
  nextReviewAt: string | null;
}

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  reading_quiz: '阅读理解测验',
  cloze_fill: '听力完形填空',
  cloze_spell: '听力拼写',
};

// Existing Backend draft uniqueness includes activityRef but does not include publishVersion.
export const activityRef = (article: ArticleVersion) => `main:v${article.publishVersion}`;
const matchesSlot = (attempt: Attempt, event: AttemptEvent) =>
  attempt.contentId === event.article.articleId && attempt.activityType === event.activity &&
  attempt.activityRef === activityRef(event.article);
const matchedVersion = (attempt: Attempt, event: AttemptEvent) => Number(attempt.publishVersion) === event.article.publishVersion;

export class BlockedRecordError extends Error {}

export async function syncAttempt(api: EatApiClient, event: AttemptEvent, signal?: AbortSignal) {
  const { article, activity, id } = event;
  const history = await api.request<Attempt[]>('/api/me/attempts', { query: { articleId: article.articleId }, signal });
  const previous = history.find(row => row.answer?._clientEventId === id);
  if (previous && (!matchesSlot(previous, event) || !matchedVersion(previous, event))) {
    throw new BlockedRecordError('已有作答对应的活动或发布版本不同，已保留本地记录。');
  }
  if (previous?.status === 'submitted') return;

  const checkPublishedVersion = async () => {
    const latest = await api.request<{ publishVersion: number | string }>(
      `/api/articles/${encodeURIComponent(article.articleId)}/ast`, { signal },
    );
    if (Number(latest.publishVersion) !== article.publishVersion) {
      throw new BlockedRecordError('教案已有新版本，旧版作答已保留，请重新打开最新教案。');
    }
  };
  try {
    await checkPublishedVersion();
  } catch (error) {
    if (error instanceof EatApiError && error.status === 404) {
      throw new BlockedRecordError('教案已不可访问，作答已保留在本机。');
    }
    throw error;
  }

  // Only resume a draft carrying this event's token. A competing device's draft is preserved.
  const competingDraft = history.some(row => row.status === 'draft' && matchesSlot(row, event) && row !== previous);
  if (competingDraft) throw new BlockedRecordError('同一版本的该练习已有其他草稿，请先处理已有草稿再重试。');

  const answer = { ...event.answer, _clientEventId: id };
  let submissionId = previous?.submissionId;
  if (!submissionId) {
    const created = await api.request<{ submissionId: string }>('/api/attempts', {
      method: 'POST', signal,
      body: { contentId: article.articleId, activityType: activity, activityRef: activityRef(article), publishVersion: article.publishVersion, answer },
    });
    submissionId = created.submissionId;
  } else if (previous && (Object.keys(previous.answer).length !== Object.keys(answer).length ||
    Object.entries(answer).some(([key, value]) => previous.answer[key] !== value))) {
    await api.request(`/api/attempts/${encodeURIComponent(submissionId)}`, {
      method: 'PATCH', signal, body: { expectedRevision: previous.revision, answer },
    });
  }
  if (!event.submit) return;

  await checkPublishedVersion();
  await api.request(`/api/attempts/${encodeURIComponent(submissionId)}/submit`, { method: 'POST', signal });
}

const storagePrefix = (account: RecordAccount) =>
  `eat.pro.learning.v1:${encodeURIComponent(JSON.stringify([account.baseUrl, account.authUid]))}:`;

export class LearningRecords {
  readonly api: EatApiClient;
  readonly prefix: string;

  constructor(account: RecordAccount, private readonly storage: Storage = localStorage) {
    this.api = createEatApiClient(() => account);
    this.prefix = storagePrefix(account);
  }

  private read<T>(key: string, fallback: T): T {
    const raw = this.storage.getItem(this.prefix + key);
    if (!raw) return fallback;
    try { return JSON.parse(raw) as T; }
    catch { throw new Error('本地学习记录无法读取，原始记录已保留。'); }
  }
  private write(key: string, value: unknown) {
    this.storage.setItem(this.prefix + key, JSON.stringify(value));
  }

  readWorking(article: ArticleVersion, activity: ActivityType) {
    return this.read<AttemptEvent | null>(this.workingKey(article, activity), null);
  }
  private workingKey(article: ArticleVersion, activity: ActivityType) {
    return `working:${JSON.stringify([article.articleId, article.publishVersion, activity])}`;
  }

  saveAttempt(event: AttemptEvent) {
    const workingKey = this.workingKey(event.article, event.activity);
    const previous = this.read<AttemptEvent | null>(workingKey, null);
    if (previous?.id === event.id && previous.submit) {
      throw new Error('此作答已提交，重新作答后可开始下一次。');
    }
    const eventKey = 'event:' + event.id;
    const pending = this.storage.getItem(this.prefix + eventKey);
    this.write(eventKey, event);
    try {
      this.write(workingKey, event);
    } catch (error) {
      if (pending === null) this.storage.removeItem(this.prefix + eventKey);
      else this.storage.setItem(this.prefix + eventKey, pending);
      throw error;
    }
  }
  clearWorking(article: ArticleVersion, activity: ActivityType) {
    this.storage.removeItem(this.prefix + this.workingKey(article, activity));
  }
  addReview(event: ReviewEvent) {
    this.write('event:' + event.id, event);
  }

  listPending(): RecordEvent[] {
    const eventPrefix = this.prefix + 'event:';
    const events: RecordEvent[] = [];
    for (let index = 0; index < this.storage.length; index++) {
      const key = this.storage.key(index);
      if (!key?.startsWith(eventPrefix)) continue;
      const event = this.read<RecordEvent | null>(key.slice(this.prefix.length), null);
      if (event) events.push(event);
    }
    return events.sort((a, b) => a.createdAt - b.createdAt);
  }

  private replaceIfUnchanged(before: RecordEvent, next?: RecordEvent) {
    const key = 'event:' + before.id;
    if (this.storage.getItem(this.prefix + key) !== JSON.stringify(before)) return;
    if (next) this.write(key, next);
    else this.storage.removeItem(this.prefix + key);
  }

  retryBlocked() {
    for (const event of this.listPending()) {
      if (!event.blocked) continue;
      const { blocked: _, ...retry } = event;
      this.replaceIfUnchanged(event, retry);
    }
  }

  async flush(signal?: AbortSignal) {
    for (const event of this.listPending()) {
      signal?.throwIfAborted();
      if (event.blocked) continue;
      try {
        if (event.kind === 'attempt') {
          try {
            await syncAttempt(this.api, event, signal);
          } catch (error) {
            if (!(error instanceof EatApiError) || error.status !== 409) throw error;
            // Resolve a lost race against the latest server snapshot before retrying once.
            await syncAttempt(this.api, event, signal);
          }
        } else {
          await this.api.request('/api/me/vocabulary/reviews', {
            method: 'POST', signal,
            body: { lexicalId: event.lexicalId, contentId: event.contentId, rating: event.rating, clientEventId: event.id },
          });
        }
        signal?.throwIfAborted();
        this.replaceIfUnchanged(event);
      } catch (error) {
        signal?.throwIfAborted();
        if (!(error instanceof BlockedRecordError) &&
          !(error instanceof EatApiError && [400, 404, 409, 413, 422].includes(error.status))) throw error;
        this.replaceIfUnchanged(event, { ...event, blocked: error.message });
      }
    }
  }

  cachedHistory() { return this.read<Attempt[]>('history', []); }
  async loadHistory(signal?: AbortSignal) {
    const rows = await this.api.request<Attempt[]>('/api/me/attempts', { signal });
    signal?.throwIfAborted();
    try { this.write('history', rows); } catch { /* online history can still be shown */ }
    return rows;
  }

  cachedSrs() { return this.read<SrsState[]>('srs', []); }
  async loadSrs(signal?: AbortSignal) {
    const rows = await this.api.request<SrsState[]>('/api/me/vocabulary/state', { signal });
    signal?.throwIfAborted();
    try { this.write('srs', rows); } catch { /* online state can still be shown */ }
    return rows;
  }
}

const ratings = ['forgot', 'hard', 'good', 'easy'] as const;
const labels = ['忘记', '模糊', '认识', '熟知'];

export function srsProgress(rows: SrsState[], pending: RecordEvent[]): Record<string, VocabReviewProgress> {
  const result: Record<string, VocabReviewProgress> = Object.create(null);
  const apply = (row: SrsState, at = 0, rating = ratings[row.box - 1]) => {
    result[row.lexicalId] = {
      wordId: row.lexicalId, box: row.box, status: row.box === 4 ? 'mastered' : 'learning',
      recognitionStatus: rating, recognitionLabel: `${labels[ratings.indexOf(rating)]} (第${row.box}盒)`,
      lastRating: rating, lastReviewedAt: at, nextReviewAt: row.nextReviewAt ? Date.parse(row.nextReviewAt) : 0,
      streak: row.streak, mistakes: row.mistakes,
    };
  };
  rows.forEach(row => apply(row));
  for (const event of pending.filter((item): item is ReviewEvent => item.kind === 'review').sort((a, b) => a.createdAt - b.createdAt)) {
    const old = result[event.lexicalId];
    const before = old?.box ?? 1;
    const box = (event.rating === 'forgot' ? 1 : event.rating === 'hard' ? before : Math.min(4, before + 1)) as SrsState['box'];
    apply({
      lexicalId: event.lexicalId, box, mastery: '',
      nextReviewAt: new Date(event.createdAt + [0, 1, 24, 72, 168][box] * 3600000).toISOString(),
      streak: event.rating === 'forgot' ? 0 : (old?.streak ?? 0) + 1,
      mistakes: (old?.mistakes ?? 0) + (event.rating === 'forgot' ? 1 : 0),
    }, event.createdAt, event.rating);
  }
  return result;
}
