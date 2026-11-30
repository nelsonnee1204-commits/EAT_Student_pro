import assert from 'node:assert/strict';
import test from 'node:test';
import {
  estimateNarrationDurationMs,
  getSpeechSynthesisRate,
  parseNarrationSpeechChunks,
} from '../src/utils/narrationSpeech';
import { normalizeDifficultSentences } from '../server/astCompiler';

test('slow mode reduces TTS speech rate by 1.5x from legacy 1.08x', () => {
  assert.equal(getSpeechSynthesisRate('slow'), 0.72);
  assert.equal(getSpeechSynthesisRate('normal'), 1.0);
});

test('splits bilingual Sunset Awe diff_01 narration into zh-CN and en-US sense-group chunks with pauses', () => {
  const chunks = parseNarrationSpeechChunks(
    '看连线：—— we get，修饰 feeling；—— when 从句，说明何时产生；—— 句尾 that 从句，回指 something。',
    'slow'
  );

  assert.deepEqual(
    chunks.map((c) => [c.lang, c.text]),
    [
      ['zh-CN', '看连线'],
      ['en-US', 'we get'],
      ['zh-CN', '修饰'],
      ['en-US', 'feeling'],
      ['en-US', 'when'],
      ['zh-CN', '从句'],
      ['zh-CN', '说明何时产生'],
      ['zh-CN', '句尾'],
      ['en-US', 'that'],
      ['zh-CN', '从句'],
      ['zh-CN', '回指'],
      ['en-US', 'something'],
    ]
  );

  // Explicit major/medium pauses and bilingual transitions should all be >= 340ms in slow mode
  for (const c of chunks) {
    assert.ok(c.pauseAfterMs >= 360, `Expected pause >= 360ms for chunk "${c.text}", got ${c.pauseAfterMs}`);
  }
  assert.equal(chunks[0].pauseAfterMs, 760);
  assert.equal(chunks[chunks.length - 1].pauseAfterMs, 920);
});

test('estimateNarrationDurationMs scales slow mode ~1.5x longer than normal mode', () => {
  const line = '抓主干：—— Awe is the feeling。—— 意思是，敬畏感就是那种感受。';
  const slowMs = estimateNarrationDurationMs(line, 'slow');
  const normalMs = estimateNarrationDurationMs(line, 'normal');

  assert.ok(slowMs >= 6800, `Expected slow duration >= 6800ms, got ${slowMs}`);
  assert.ok(slowMs > normalMs * 1.4, `Expected slow (${slowMs}ms) > 1.4x normal (${normalMs}ms)`);
});

test('normalizeDifficultSentences upgrades fast legacy step durations to calm 0.72x windows', () => {
  const sentenceMap = new Map([['s001', 'Awe is the feeling we get.']]);
  const normalized = normalizeDifficultSentences(
    [
      {
        id: 'diff_01',
        sentenceId: 's001',
        text: 'Awe is the feeling we get.',
        translation: '敬畏感是我们感受到的情绪。',
        highlight: '省略 that 的定语从句',
        notes: '先抓主干',
        threeLayerAnalysis: {
          schemaVersion: '2.0',
          segments: [
            { id: 'seg1', text: 'Awe is the feeling' },
            { id: 'seg2', text: 'we get.' },
          ],
          backbone: {
            formula: 'Awe + is + the feeling',
            summary: '敬畏感是一种感受',
            nodes: [{ segmentId: 'seg1', role: 'S', label: '主语系表' }],
          },
          modifiers: [],
          clauseDetails: [],
          walkthroughSteps: [
            {
              stepId: 's1_step1',
              stage: 1,
              badge: '1 · 主干',
              title: '抓主干',
              focusSegmentIds: ['seg1'],
              startMs: 0,
              endMs: 3200,
              narrationText: '抓主干：—— Awe is the feeling。—— 意思是，敬畏感就是那种感受。',
            },
          ],
        },
      },
    ],
    sentenceMap
  );

  const step = normalized[0].threeLayerAnalysis?.walkthroughSteps[0];
  assert.ok(
    step &&
      typeof step.startMs === 'number' &&
      typeof step.endMs === 'number' &&
      step.endMs - step.startMs >= 6800,
    `Expected calibrated step >= 6800ms, got ${step?.endMs}`
  );
  assert.equal(normalized[0].threeLayerAnalysis?.narrationAudio?.cues[0].endMs, step?.endMs);
});

import {
  buildDifficultSentencesNarrationScript,
  calibrateDifficultSentenceWithAudio,
  formatCalloutAnnotationLines,
} from '../src/utils/difficultNarrationScript';

test('formatCalloutAnnotationLines cleans TTS dash pauses into crisp visual callout lines', () => {
  const lines = formatCalloutAnnotationLines(
    '看片段六：—— “that” 用来指代 something。—— 表示我们一时无法完全参透。'
  );
  assert.deepEqual(lines, [
    '看片段六：that 用来指代 something。',
    '表示我们一时无法完全参透。',
  ]);
});

test('buildDifficultSentencesNarrationScript and calibrateDifficultSentenceWithAudio produce valid external script and exact cue scaling', () => {
  const sample = {
    id: 'diff_01',
    sentenceId: 's007',
    text: 'Awe is the feeling we get.',
    translation: '敬畏感是我们感受到的情绪。',
    highlight: '省略 that 的定语从句',
    notes: '先抓主干',
    threeLayerAnalysis: {
      schemaVersion: '2.0' as const,
      segments: [
        { id: 'seg1', text: 'Awe is the feeling' },
        { id: 'seg2', text: 'we get.' },
      ],
      backbone: {
        formula: 'Awe + is + the feeling',
        summary: '敬畏感是一种感受',
        nodes: [{ segmentId: 'seg1', role: 'S' as const, label: '主语系表' }],
      },
      modifiers: [],
      clauseDetails: [],
      walkthroughSteps: [
        {
          stepId: 's1_step1',
          stage: 1 as const,
          badge: '1 · 主干',
          title: '抓主干',
          focusSegmentIds: ['seg1'],
          startMs: 0,
          endMs: 8000,
          narrationText: '抓主干：—— Awe is the feeling。—— 意思是，敬畏感就是那种感受。',
        },
        {
          stepId: 's1_step2',
          stage: 4 as const,
          badge: '4 · 顺译',
          title: '合拢顺译',
          focusSegmentIds: ['seg1', 'seg2'],
          startMs: 8000,
          endMs: 16000,
          narrationText: '整句顺译：—— 敬畏感是我们感受到的情绪。',
        },
      ],
    },
  };

  const md = buildDifficultSentencesNarrationScript({
    articleId: 'sunset-awe',
    title: 'Sunset Awe',
    sentences: [sample],
  });
  assert.ok(md.includes('diff_01'));
  assert.ok(md.includes('s1_step1'));
  assert.ok(md.includes('0.72x'));

  const calibrated = calibrateDifficultSentenceWithAudio({
    sentence: sample,
    totalAudioMs: 24000,
    audioUrl: './audio/diff_01_explain.m4a',
  });
  assert.equal(calibrated.threeLayerAnalysis?.narrationAudio?.url, './audio/diff_01_explain.m4a');
  assert.equal(calibrated.threeLayerAnalysis?.narrationAudio?.durationMs, 24000);
  const cues = calibrated.threeLayerAnalysis?.narrationAudio?.cues || [];
  assert.equal(cues.length, 2);
  assert.equal(cues[0].startMs, 0);
  assert.equal(cues[cues.length - 1].endMs, 24000);
});

