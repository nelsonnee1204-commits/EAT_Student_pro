import assert from 'node:assert/strict';
import test from 'node:test';
import { activityRef, LearningRecords, srsProgress, syncAttempt, BlockedRecordError } from '../src/services/learningRecords';
import type { ActivityType, AttemptEvent, Attempt } from '../src/services/learningRecords';
import type { EatApiClient } from '../src/services/apiClient';
import { EatApiError } from '../src/services/apiClient';

const article = { articleId: 'methods-over-effort', publishVersion: 2 };
const event = (activity: ActivityType, id: string, submit = true): AttemptEvent => ({
  kind: 'attempt', activity, id, article, answer: { q1: 'A' }, submit, createdAt: 100,
});

function fakeBackend() {
  const data: Attempt[] = [];
  const requests: string[] = [];
  let version = article.publishVersion;
  let loseSubmitResponse = false;
  const api = {
    request: async (path: string, options: { method?: string; body?: any } = {}) => {
      requests.push((options.method ?? 'GET') + ' ' + path);
      if (path.endsWith('/ast')) return { publishVersion: version };
      if (path === '/api/me/attempts') return data.map(row => structuredClone(row));
      const body = options.body;
      if (path === '/api/attempts') {
        const submissionId = String(data.length + 1);
        data.push({
          submissionId, contentId: body.contentId, activityRef: body.activityRef, activityType: body.activityType,
          publishVersion: body.publishVersion, answer: body.answer, status: 'draft', revision: 1,
          attemptNo: data.filter(row => row.activityType === body.activityType && row.activityRef === body.activityRef).length + 1,
          submittedAt: null,
        });
        return { submissionId };
      }
      const row = data.find(item => item.submissionId === path.split('/')[3]);
      assert.ok(row, path);
      if (options.method === 'PATCH') {
        assert.equal(body.expectedRevision, row.revision);
        row.revision++;
        row.answer = body.answer;
      } else if (path.endsWith('/submit')) {
        row.status = 'submitted';
        row.revision++;
        if (loseSubmitResponse) throw new Error('Connection lost after commit');
      }
    },
  } as unknown as EatApiClient;
  return { api, data, requests, version: (value: number) => { version = value; }, dropSubmitResponse: () => { loseSubmitResponse = true; } };
}

test('saves, revises and submits all three activity types with the same event ID', async () => {
  const backend = fakeBackend();
  for (const activity of ['reading_quiz', 'cloze_fill', 'cloze_spell'] as const) {
    const draft = event(activity, activity + '-one', false);
    await syncAttempt(backend.api, draft);
    await syncAttempt(backend.api, { ...draft, submit: true, answer: { q1: 'B' } });
  }
  assert.equal(backend.data.length, 3);
  assert.deepEqual(backend.data.map(row => [row.activityRef, row.status, row.answer.q1]), Array(3).fill(['main:v2', 'submitted', 'B']));
  await syncAttempt(backend.api, event('reading_quiz', 'reading-quiz-two'));
  assert.equal(backend.data.at(-1)?.attemptNo, 2);
});

test('a previous version draft is kept intact and does not block the new version', async () => {
  const backend = fakeBackend();
  const old = { ...event('reading_quiz', 'v1', false), article: { ...article, publishVersion: 1 } };
  backend.version(1);
  await syncAttempt(backend.api, old);
  backend.version(2);
  await assert.rejects(syncAttempt(backend.api, { ...old, submit: true }), BlockedRecordError);
  await syncAttempt(backend.api, event('reading_quiz', 'v2'));
  assert.deepEqual(backend.data.map(row => [row.activityRef, row.status]), [['main:v1', 'draft'], ['main:v2', 'submitted']]);
});

test('released-version mismatch and a different same-slot draft never receive PATCH or submit', async () => {
  const backend = fakeBackend();
  await syncAttempt(backend.api, event('reading_quiz', 'another-device', false));
  backend.requests.length = 0;
  await assert.rejects(syncAttempt(backend.api, event('reading_quiz', 'new-event')), BlockedRecordError);
  assert.ok(backend.requests.every(request => request.startsWith('GET ')));
  backend.data[0].publishVersion = 1;
  await assert.rejects(syncAttempt(backend.api, event('reading_quiz', 'another-device')), BlockedRecordError);
  assert.ok(backend.requests.every(request => request.startsWith('GET ')));
});

test('a lost submit response is reconciled from history, including after a new release', async () => {
  const backend = fakeBackend();
  const attempt = event('cloze_fill', 'lost-response');
  backend.dropSubmitResponse();
  await assert.rejects(syncAttempt(backend.api, attempt), /lost after commit/);
  backend.version(3);
  backend.requests.length = 0;
  await syncAttempt(backend.api, attempt);
  assert.deepEqual(backend.requests, ['GET /api/me/attempts']);
  assert.equal(backend.data.length, 1);
});

function memoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    key: index => [...entries.keys()][index] ?? null,
    removeItem: key => { entries.delete(key); },
    clear: () => entries.clear(),
  };
}

test('durable account-scoped queue retains retry event IDs and follows server SRS box rules', async () => {
  const storage = memoryStorage();
  const account = { baseUrl: 'https://example.test/eat', authUid: 'learner' };
  const first = new LearningRecords(account, storage);
  first.addReview({ kind: 'review', id: 'review-123', contentId: article.articleId, lexicalId: 'voc_retention', rating: 'good', createdAt: 100 });
  first.saveAttempt(event('cloze_spell', 'saved-draft', false));
  const reopened = new LearningRecords(account, storage);
  assert.equal(reopened.readWorking(article, 'cloze_spell')?.id, 'saved-draft');
  assert.equal(reopened.readWorking({ ...article, publishVersion: 3 }, 'cloze_spell'), null);
  assert.equal(srsProgress([], reopened.listPending()).voc_retention.box, 2);
  assert.equal(new LearningRecords({ ...account, authUid: 'other' }, storage).listPending().length, 0);
  assert.equal(new LearningRecords({ ...account, baseUrl: 'https://different.test/eat' }, storage).listPending().length, 0);

  const sent: string[] = [];
  let fail = true;
  Object.defineProperty(reopened, 'api', { value: {
    async request(path: string, options: { body?: { clientEventId?: string } }) {
      if (path === '/api/me/vocabulary/reviews') {
        sent.push(options.body?.clientEventId ?? '');
        if (fail) throw new EatApiError({ status: 0, kind: 'network', message: 'Offline', url: path });
      } else if (path.endsWith('/ast')) return { publishVersion: 2 };
      else if (path === '/api/me/attempts') return [];
      else if (path === '/api/attempts') return { submissionId: 'id-1' };
    },
  } });
  await assert.rejects(reopened.flush(), /Offline/);
  assert.equal(reopened.listPending().length, 2);
  fail = false;
  await reopened.flush();
  assert.deepEqual(sent, ['review-123', 'review-123']);
  assert.equal(reopened.listPending().length, 0);
  assert.equal(activityRef(article), 'main:v2');
});
