import assert from 'node:assert/strict';
import test from 'node:test';
import { createTeacherArticlesService } from '../src/services/teacherArticlesService';
import type { EatApiClient } from '../src/services/apiClient';

test('correctAndPublish converts array vocabDictionary and wrapped patterns into backend schemas', async () => {
  let capturedBody: Record<string, unknown> | undefined;
  const fakeApi: EatApiClient = {
    getBaseUrl: () => 'https://example.invalid',
    getAuthUid: () => 'teacher.local',
    probeHealth: async () => ({
      state: 'connected',
      baseUrl: 'https://example.invalid',
      authUid: 'teacher.local',
      message: 'ok',
    }),
    authLogin: async () => ({}),
    request: async <T,>(_path: string, options?: { body?: unknown }): Promise<T> => {
      capturedBody = options?.body as Record<string, unknown>;
      return { revision: 7, publishVersion: 4 } as unknown as T;
    },
  };

  const service = createTeacherArticlesService(fakeApi);
  await service.correctAndPublish('the-lost-city-of-atlantis', {
    expectedRevision: 6,
    vocabDictionary: [
      { id: 'voc_sink', word: 'sink', pos: 'v.', chinese: '下沉' },
      { word: 'earthquake', pos: 'n.', chinese: '地震' },
    ],
    patterns: {
      schemaVersion: '1.0',
      patterns: [{ id: 'pattern_01', sourceSentenceId: 's011' }],
    } as unknown as unknown[],
  });

  assert.equal(Array.isArray(capturedBody?.vocabDictionary), false);
  const dict = capturedBody?.vocabDictionary as Record<string, { id: string; word: string }>;
  assert.equal(dict.voc_sink.word, 'sink');
  assert.equal(dict.voc_earthquake.id, 'voc_earthquake');
  assert.equal(Array.isArray(capturedBody?.patterns), true);
  assert.equal((capturedBody?.patterns as unknown[]).length, 1);
});
