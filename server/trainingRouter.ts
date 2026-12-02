/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import type {
  ClozeGenre,
  ClozePassage,
  KnowledgeCode,
  SingleChoiceItem,
  TrainingGrade,
} from '../src/contracts/backend/clozeSchema.ts';
import type { TrainingAttemptInput } from '../src/contracts/backend/trainingApiSchema.ts';
import { createTrainingStore, TrainingStoreError } from './trainingStore.ts';

function loadJsonSeed<T>(filePath: string): T[] {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as T[];
}

function resolveUserUid(req: Request): string {
  const headerUid = req.header('x-eat-auth-uid');
  if (typeof headerUid === 'string' && headerUid.trim()) {
    return headerUid.trim();
  }
  return 'student.local';
}

function sendError(res: Response, err: unknown) {
  if (err instanceof TrainingStoreError) {
    res.status(err.status).json({ statusCode: err.status, message: err.message });
    return;
  }
  const msg = err instanceof Error ? err.message : String(err);
  res.status(500).json({ statusCode: 500, message: msg });
}

export function createTrainingRouter(rootDir: string, customDbPath?: string) {
  const router = express.Router();

  const seedPassages = loadJsonSeed<ClozePassage>(
    path.resolve(rootDir, 'src', 'data', 'training', 'cloze_passages_mock.json')
  );
  const seedSingleChoice = loadJsonSeed<SingleChoiceItem>(
    path.resolve(rootDir, 'src', 'data', 'training', 'single_choice_mock.json')
  );

  const dbFilePath =
    customDbPath ?? path.resolve(rootDir, '.generated-data', 'training-db.json');

  const store = createTrainingStore({
    dbFilePath,
    seedPassages,
    seedSingleChoice,
  });

  // 1. GET /api/training/passages
  router.get('/passages', (req: Request, res: Response) => {
    try {
      const grade =
        req.query.grade === 'J9' || req.query.grade === 'H3'
          ? (req.query.grade as TrainingGrade)
          : undefined;
      const genre =
        req.query.genre === 'narrative' ||
        req.query.genre === 'expository' ||
        req.query.genre === 'argumentative' ||
        req.query.genre === 'practical'
          ? (req.query.genre as ClozeGenre)
          : undefined;
      const items = store.getPassages({ grade, genre });
      res.json({ items });
    } catch (err) {
      sendError(res, err);
    }
  });

  // 2. GET /api/training/passages/:id
  router.get('/passages/:id', (req: Request, res: Response) => {
    try {
      const passage = store.getPassageById(String(req.params.id || ''));
      if (!passage) {
        res.status(404).json({ statusCode: 404, message: '完形篇章不存在。' });
        return;
      }
      res.json(passage);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 3. POST /api/training/passages (Step 5 teacher publish / AI generation persist)
  router.post('/passages', (req: Request, res: Response) => {
    try {
      const result = store.upsertPassage(req.body);
      res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 4. GET /api/training/single-choice
  router.get('/single-choice', (req: Request, res: Response) => {
    try {
      const grade =
        req.query.grade === 'J9' || req.query.grade === 'H3'
          ? (req.query.grade as TrainingGrade)
          : undefined;
      const knowledge =
        typeof req.query.knowledge === 'string' && req.query.knowledge.trim()
          ? (req.query.knowledge.trim() as KnowledgeCode)
          : undefined;
      const items = store.getSingleChoiceItems({ grade, knowledge });
      res.json({ items });
    } catch (err) {
      sendError(res, err);
    }
  });

  // 5. POST /api/training/single-choice
  router.post('/single-choice', (req: Request, res: Response) => {
    try {
      const result = store.upsertSingleChoiceItem(req.body);
      res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 6. POST /api/training/attempts
  router.post('/attempts', (req: Request, res: Response) => {
    try {
      const userUid = resolveUserUid(req);
      const result = store.recordAttempt(userUid, req.body as TrainingAttemptInput);
      res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 7. GET /api/training/diagnosis
  router.get('/diagnosis', (req: Request, res: Response) => {
    try {
      const userUid = resolveUserUid(req);
      const grade =
        req.query.grade === 'J9' || req.query.grade === 'H3'
          ? (req.query.grade as TrainingGrade)
          : undefined;
      const diagnosis = store.getDiagnosis(userUid, { grade });
      res.json(diagnosis);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 8. GET /api/training/srs/due
  router.get('/srs/due', (req: Request, res: Response) => {
    try {
      const userUid = resolveUserUid(req);
      const includeUpcoming = req.query.includeUpcoming === 'true';
      const due = store.getDueSrsCards(userUid, includeUpcoming);
      res.json(due);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 9. POST /api/training/srs/:cardKey/review
  router.post('/srs/:cardKey/review', (req: Request, res: Response) => {
    try {
      const userUid = resolveUserUid(req);
      const cardKey = decodeURIComponent(String(req.params.cardKey || ''));
      const result = req.body?.result;
      if (result !== 'correct' && result !== 'wrong') {
        res.status(400).json({ statusCode: 400, message: "result 必须为 'correct' 或 'wrong'。" });
        return;
      }
      const updated = store.reviewSrsCard(userUid, cardKey, result);
      res.json(updated);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 10. POST /api/training/srs/:cardKey/defer
  router.post('/srs/:cardKey/defer', (req: Request, res: Response) => {
    try {
      const userUid = resolveUserUid(req);
      const cardKey = decodeURIComponent(String(req.params.cardKey || ''));
      const updated = store.deferSrsCard(userUid, cardKey);
      res.json(updated);
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
}
