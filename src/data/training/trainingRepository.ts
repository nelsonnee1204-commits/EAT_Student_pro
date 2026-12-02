/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  type ClozeGenre,
  type ClozePassage,
  type SingleChoiceItem,
  type TrainingGrade,
  validateClozePassageList,
  validateSingleChoiceList,
} from '../../contracts/backend/clozeSchema';
import clozePassagesRaw from './cloze_passages_mock.json';
import singleChoiceRaw from './single_choice_mock.json';

function loadValidatedClozePassages(): ClozePassage[] {
  const res = validateClozePassageList(clozePassagesRaw);
  if (!res.success) {
    console.warn('[trainingRepository] cloze_passages_mock.json validation issues:', res.issues);
    return clozePassagesRaw as unknown as ClozePassage[];
  }
  return res.data;
}

function loadValidatedSingleChoices(): SingleChoiceItem[] {
  const res = validateSingleChoiceList(singleChoiceRaw);
  if (!res.success) {
    console.warn('[trainingRepository] single_choice_mock.json validation issues:', res.issues);
    return singleChoiceRaw as unknown as SingleChoiceItem[];
  }
  return res.data;
}

const validatedPassages = loadValidatedClozePassages();
const validatedSingleChoices = loadValidatedSingleChoices();

export const trainingRepository = {
  getClozePassages(filter?: { grade?: TrainingGrade; genre?: ClozeGenre }): ClozePassage[] {
    return validatedPassages.filter((p) => {
      if (filter?.grade && p.grade !== filter.grade) return false;
      if (filter?.genre && p.genre !== filter.genre) return false;
      return true;
    });
  },

  getClozePassageById(id: string): ClozePassage | null {
    return validatedPassages.find((p) => p.id === id) ?? null;
  },

  getSingleChoiceItems(filter?: { grade?: TrainingGrade }): SingleChoiceItem[] {
    return validatedSingleChoices.filter((item) => {
      if (filter?.grade && item.grade !== filter.grade) return false;
      return true;
    });
  },

  getStats() {
    return {
      clozePassageCount: validatedPassages.length,
      clozeBlankCount: validatedPassages.reduce((sum, p) => sum + p.blanks.length, 0),
      singleChoiceCount: validatedSingleChoices.length,
    };
  },
};
