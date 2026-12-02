/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSOLE_CHANNEL_ORDER,
  TRAINING_MODULE_TABS,
  filterClozePassages,
  filterSingleChoiceItems,
} from '../src/components/training/trainingNavigation';
import { trainingRepository } from '../src/data/training/trainingRepository';

test('CONSOLE_CHANNEL_ORDER places training (综合训练) directly after vocabulary (背单词)', () => {
  const ids = CONSOLE_CHANNEL_ORDER.map((c) => c.id);
  assert.deepEqual(ids, ['courses', 'vocabulary', 'training', 'testing']);

  const labels = CONSOLE_CHANNEL_ORDER.map((c) => c.label);
  assert.deepEqual(labels, ['课程', '背单词', '综合训练', '综合测试']);
});

test('TRAINING_MODULE_TABS exposes 单项填空 and 完形填空', () => {
  assert.deepEqual(
    TRAINING_MODULE_TABS.map((t) => ({ id: t.id, label: t.label })),
    [
      { id: 'single_choice', label: '单项填空' },
      { id: 'cloze', label: '完形填空' },
    ]
  );
});

test('filterSingleChoiceItems filters accurately by grade J9 and H3', () => {
  const all = trainingRepository.getSingleChoiceItems();
  assert.equal(filterSingleChoiceItems(all, 'all').length, 10);

  const j9 = filterSingleChoiceItems(all, 'J9');
  const h3 = filterSingleChoiceItems(all, 'H3');
  assert.ok(j9.length > 0);
  assert.ok(h3.length > 0);
  assert.equal(j9.length + h3.length, all.length);
  assert.ok(j9.every((i) => i.grade === 'J9'));
  assert.ok(h3.every((i) => i.grade === 'H3'));
});

test('filterClozePassages filters accurately by grade and genre', () => {
  const all = trainingRepository.getClozePassages();
  assert.equal(filterClozePassages(all, 'all', 'all').length, 2);

  const narrative = filterClozePassages(all, 'all', 'narrative');
  assert.equal(narrative.length, 1);
  assert.equal(narrative[0].id, 'ZK-NAR-0001');

  const expository = filterClozePassages(all, 'all', 'expository');
  assert.equal(expository.length, 1);
  assert.equal(expository[0].id, 'ZK-EXP-0001');

  assert.equal(filterClozePassages(all, 'H3', 'all').length, 0);
});
