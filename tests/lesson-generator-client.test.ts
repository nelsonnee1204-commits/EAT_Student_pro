import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertValidGeneratedLessonResult,
  parseLessonApiResponse,
  toImportEightResourcesInput,
} from '../src/services/lessonGeneratorClient';
import { compileArticleAST, normalizeVocabDictionary } from '../server/astCompiler';
import { validateArticleAST } from '../src/contracts/backend/contentSchema';

test('parseLessonApiResponse rejects HTTP 200 HTML/non-JSON proxy responses instead of returning empty object', async () => {
  await assert.rejects(
    () =>
      parseLessonApiResponse({
        ok: true,
        status: 200,
        headers: { get: () => 'text/html; charset=utf-8' },
        text: async () => '<!DOCTYPE html><html><body>Gateway Timeout</body></html>',
      }),
    /非 JSON 响应.*HTTP 200/
  );
});

test('parseLessonApiResponse surfaces structured server error message when HTTP status is not ok', async () => {
  await assert.rejects(
    () =>
      parseLessonApiResponse({
        ok: false,
        status: 503,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ error: 'Gemini 模型当前访问高峰期临时拥堵' }),
      }),
    /Gemini 模型当前访问高峰期临时拥堵/
  );
});

test('assertValidGeneratedLessonResult throws descriptive error when resources is missing instead of undefined article_ast crash', () => {
  assert.throws(
    () => assertValidGeneratedLessonResult({}),
    /缺少 resources 数据结构/
  );
  assert.throws(
    () => assertValidGeneratedLessonResult({ resources: {} }),
    /article_ast\.json 结构不完整/
  );
});

test('compileArticleAST produces valid ArticleAST schema and toImportEightResourcesInput accepts it', () => {
  const vocabRecord = normalizeVocabDictionary([
    {
      id: 'voc_sink',
      word: 'sink',
      phonetic: '/sɪŋk/',
      pos: 'v.',
      chinese: '下沉',
      englishDef: 'to go down below the surface of water',
      collocation: 'sink into the sea',
      exampleSentence: 'The island sank beneath the waves.',
      level: '初中',
      surfaceForms: ['sank'],
    },
  ]);

  const ast = compileArticleAST({
    articleId: 'test-atlantis',
    articleVersionId: 'draft-v2.0',
    title: 'Test Atlantis',
    paragraphs: [
      {
        id: 'p001',
        structureRole: '引入',
        sentences: [{ id: 's001', text: 'The ancient island sank into the sea.' }],
      },
    ],
    vocabRecord,
    patterns: [],
  });

  const validation = validateArticleAST(ast);
  assert.equal(validation.success, true);

  const importInput = toImportEightResourcesInput({
    articleId: 'test-atlantis',
    articleVersionId: 'draft-v2.0',
    title: 'Test Atlantis',
    folderName: 'Test_Atlantis',
    audioFilename: 'audio.m4a',
    durationMs: 5000,
    audioSha256: 'abc',
    alignMethod: 'test',
    resources: {
      article_ast: ast,
      structure_mindmap: {} as any,
      vocab_dictionary: vocabRecord,
      difficult_sentences: [],
      patterns: {
        schemaVersion: '1.0',
        articleId: 'test-atlantis',
        articleVersionId: 'draft-v2.0',
        patterns: [],
      },
      cloze_exercises: [],
      reading_quiz: [],
      audio_timeline: {} as any,
      sentence_translations: {
        schemaVersion: '1.0',
        articleId: 'test-atlantis',
        articleVersionId: 'draft-v2.0',
        language: 'zh-CN',
        items: [{ sentenceId: 's001', translation: '古老的岛屿沉入大海。' }],
      },
    },
    vocabAudioFiles: [],
    stats: {
      paragraphCount: 1,
      sentenceCount: 1,
      vocabCount: 1,
      vocabAudioOkCount: 0,
      difficultCount: 0,
      patternCount: 0,
      clozeCount: 0,
      quizCount: 0,
    },
    warnings: [],
  });

  assert.equal((importInput.articleAst as { articleId: string }).articleId, 'test-atlantis');
});
