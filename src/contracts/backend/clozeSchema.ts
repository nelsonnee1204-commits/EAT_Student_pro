/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ValidationIssue, ValidationResult } from './contentSchema';

export type TrainingGrade = 'J9' | 'H3';
export type ClozeExamType = 'zhongkao' | 'gaokao';
export type ClozeGenre = 'narrative' | 'expository' | 'argumentative' | 'practical';

export type KnowledgeCode =
  | 'K1.1'
  | 'K1.2'
  | 'K1.3'
  | 'K1.4'
  | 'K1.5'
  | 'K1.6'
  | 'K2.1'
  | 'K2.2'
  | 'K2.3'
  | 'K3.1'
  | 'K3.2'
  | 'K3.3'
  | 'K3.4'
  | 'K3.5'
  | 'K3.6'
  | 'K4.1'
  | 'K4.2'
  | 'K4.3'
  | 'K4.4'
  | 'K4.5'
  | 'K4.6';

export type ClueType = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'L';
export type DistractorCode = 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6';
export type EvidenceScope = 'same' | 'prev' | 'next' | 'far';

export interface ClozeSentence {
  no: number;
  text: string;
  paragraphNo?: number;
}

export interface ClozeStructureMapItem {
  label: string;
  value: string;
}

export interface ClozeTargetWord {
  word: string;
  kind: 'phrase' | 'vocab' | 'rare-sense';
  zh: string;
}

export interface ClozeBlankExplain {
  clue: string;
  whyCorrect: string;
  whyWrong: Record<string, string>;
  transfer: string;
}

export interface ClozeBlank {
  no: number;
  sentenceNo: number;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  knowledge: KnowledgeCode[];
  ability?: string[];
  clueType: ClueType;
  knowledgePoint: string | null;
  evidenceSentence: number | null;
  evidenceScope: EvidenceScope | null;
  distractors: [
    DistractorCode | null,
    DistractorCode | null,
    DistractorCode | null,
    DistractorCode | null
  ];
  difficulty: 1 | 2 | 3 | 4 | 5;
  explain: ClozeBlankExplain;
  qaFlag: string;
}

export interface ClozePassage {
  id: string;
  grade: TrainingGrade;
  exam: ClozeExamType;
  genre: ClozeGenre;
  topic: string;
  title?: string;
  wordCount: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
  audioUrl: string | null;
  source: {
    type: string;
    ref: string;
  };
  structureMap: ClozeStructureMapItem[];
  targetWords?: ClozeTargetWord[];
  sentences: ClozeSentence[];
  blanks: ClozeBlank[];
}

export interface SingleChoiceExplain {
  rule: string;
  whyCorrect: string;
  whyWrong: Record<string, string>;
  transfer: string;
}

export interface SingleChoiceItem {
  id: string;
  grade: TrainingGrade;
  exam: ClozeExamType;
  stem: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  knowledge: KnowledgeCode[];
  knowledgePoint: string;
  distractors: [
    DistractorCode | null,
    DistractorCode | null,
    DistractorCode | null,
    DistractorCode | null
  ];
  difficulty: 1 | 2 | 3 | 4 | 5;
  explain: SingleChoiceExplain;
}

export const GENRE_LABELS: Record<ClozeGenre, { label: string; scaffoldHint: string }> = {
  narrative: { label: '记叙文', scaffoldHint: '重点抓时间线与人物情感曲线（人物—事件—转折—升华）' },
  expository: { label: '说明文', scaffoldHint: '重点抓现象、因果链与举例实验（现象—原因—验证—结论）' },
  argumentative: { label: '议论文', scaffoldHint: '重点抓核心论点、正反论据与结论' },
  practical: { label: '应用文 / 对话', scaffoldHint: '重点抓交际场景、双方身份与语气态度' },
};

export const KNOWLEDGE_LABELS: Record<KnowledgeCode, string> = {
  'K1.1': '词义辨析·动词',
  'K1.2': '词义辨析·名词',
  'K1.3': '词义辨析·形容词',
  'K1.4': '词义辨析·副词',
  'K1.5': '词义辨析·熟词僻义',
  'K1.6': '词义辨析·褒贬色彩',
  'K2.1': '固定搭配·短语动词',
  'K2.2': '固定搭配·名形+介词',
  'K2.3': '固定搭配·习语惯用',
  'K3.1': '语法形式·时态语态',
  'K3.2': '语法形式·非谓语',
  'K3.3': '语法形式·派生变形',
  'K3.4': '语法形式·代词指代',
  'K3.5': '语法形式·连介冠',
  'K3.6': '语法形式·比较级情态',
  'K4.1': '逻辑衔接·转折让步',
  'K4.2': '逻辑衔接·因果',
  'K4.3': '逻辑衔接·递进并列',
  'K4.4': '逻辑衔接·举例解释',
  'K4.5': '逻辑衔接·主旨情感',
  'K4.6': '逻辑衔接·结构预判',
};

export const CLUE_LABELS: Record<ClueType, { name: string; colorHex: string; questionTemplate: string }> = {
  C1: {
    name: '原词复现',
    colorHex: '#2563eb',
    questionTemplate: '往前或往后找找，有没有一个和它长得一样或同词根的词？',
  },
  C2: {
    name: '同义替换',
    colorHex: '#0891b2',
    questionTemplate: '前文或后文哪句话在说同一件事，只是换了说法？',
  },
  C3: {
    name: '反义对比',
    colorHex: '#e11d48',
    questionTemplate: '这里前后有没有转折或否定对照？两边意思是不是相反的？',
  },
  C4: {
    name: '因果链',
    colorHex: '#d97706',
    questionTemplate: '如果这句是结果（或原因），造成它/它造成的那一句在哪里？',
  },
  C5: {
    name: '举例支撑',
    colorHex: '#7c3aed',
    questionTemplate: '后面或冒号里举出的具体做法/例子，是在说明前面哪个词？',
  },
  C6: {
    name: '指代回指',
    colorHex: '#0d9488',
    questionTemplate: '这个代词（it / this / that / such）指的是前面哪一件事？',
  },
  C7: {
    name: '结构对称并列',
    colorHex: '#16a34a',
    questionTemplate: '前后两个并列或镜像成分结构对称吗？语义方向和词性要不要对齐？',
  },
  C8: {
    name: '全文主旨情感',
    colorHex: '#db2777',
    questionTemplate: '整篇文章是在鼓励、反思还是说明？选这个词情感方向对吗？',
  },
  L: {
    name: '纯形式约束（固定搭配 / 语法）',
    colorHex: '#64748b',
    questionTemplate: '这空不靠长上下文推理，靠固定搭配或语法形式。想想它常和哪个词/结构一起出现？',
  },
};

export const DISTRACTOR_LABELS: Record<DistractorCode, string> = {
  D1: '同范畴近义干扰',
  D2: '字面义陷阱',
  D3: '搭配成立但逻辑相反',
  D4: '形近 / 音近混淆',
  D5: '超纲或生僻词干扰',
  D6: '脱离本空所指的过度推断',
};

export const EVIDENCE_SCOPE_LABELS: Record<EvidenceScope, { label: string; l1Hint: string }> = {
  same: { label: '同句线索', l1Hint: '不用往外翻，证据就在当前这一句内部。' },
  prev: { label: '上一句线索', l1Hint: '重点看紧邻的上一句（因果或铺垫常在前面）。' },
  next: { label: '下一句线索', l1Hint: '继续往下看，证据就在紧邻的下一句。' },
  far: { label: '跨句 / 跨段线索', l1Hint: '不能只看眼前这半句，证据在更远的上下文（可留意首末段或前文关键事件）。' },
};

const VALID_GRADES = new Set<string>(['J9', 'H3']);
const VALID_EXAMS = new Set<string>(['zhongkao', 'gaokao']);
const VALID_GENRES = new Set<string>(['narrative', 'expository', 'argumentative', 'practical']);
const VALID_CLUES = new Set<string>(Object.keys(CLUE_LABELS));
const VALID_CONTEXT_CLUES = new Set<string>(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8']);
const VALID_SCOPES = new Set<string>(['same', 'prev', 'next', 'far']);
const VALID_KNOWLEDGE = new Set<string>(Object.keys(KNOWLEDGE_LABELS));
const VALID_DISTRACTORS = new Set<string>(Object.keys(DISTRACTOR_LABELS));

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNonEmptyStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function validateExplainWhyWrong(
  whyWrong: unknown,
  options: string[],
  correctIndex: number,
  pathPrefix: string,
  issues: ValidationIssue[]
) {
  if (!isRecord(whyWrong)) {
    issues.push({ path: `${pathPrefix}.whyWrong`, message: 'must be an object keyed by wrong option text' });
    return;
  }
  options.forEach((opt, idx) => {
    if (idx === correctIndex) return;
    if (!isNonEmptyStr(whyWrong[opt])) {
      issues.push({
        path: `${pathPrefix}.whyWrong["${opt}"]`,
        message: 'must provide non-empty explanation for every wrong option',
      });
    }
  });
}

function validateDistractorsTuple(
  distractors: unknown,
  correctIndex: number,
  pathPrefix: string,
  issues: ValidationIssue[]
) {
  if (!Array.isArray(distractors) || distractors.length !== 4) {
    issues.push({
      path: `${pathPrefix}.distractors`,
      message: 'must be a 4-element array aligned with options[0..3]',
    });
    return;
  }
  for (let i = 0; i < 4; i++) {
    const code = distractors[i];
    if (i === correctIndex) {
      if (code !== null) {
        issues.push({
          path: `${pathPrefix}.distractors[${i}]`,
          message: 'must be null at correctIndex',
        });
      }
    } else if (typeof code !== 'string' || !VALID_DISTRACTORS.has(code)) {
      issues.push({
        path: `${pathPrefix}.distractors[${i}]`,
        message: 'must be a valid distractor code D1–D6',
      });
    }
  }
}

export function validateClozePassage(value: unknown): ValidationResult<ClozePassage> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(value)) {
    return { success: false, issues: [{ path: '', message: 'ClozePassage must be an object' }] };
  }

  if (!isNonEmptyStr(value.id)) issues.push({ path: 'id', message: 'must be a non-empty string' });
  if (!isNonEmptyStr(value.grade) || !VALID_GRADES.has(value.grade)) {
    issues.push({ path: 'grade', message: 'must be J9 or H3' });
  }
  if (!isNonEmptyStr(value.exam) || !VALID_EXAMS.has(value.exam)) {
    issues.push({ path: 'exam', message: 'must be zhongkao or gaokao' });
  }
  if (!isNonEmptyStr(value.genre) || !VALID_GENRES.has(value.genre)) {
    issues.push({ path: 'genre', message: 'must be narrative | expository | argumentative | practical' });
  }
  if (!isNonEmptyStr(value.topic)) issues.push({ path: 'topic', message: 'must be a non-empty string' });
  if (!isInt(value.wordCount) || value.wordCount <= 0) {
    issues.push({ path: 'wordCount', message: 'must be a positive integer' });
  }
  if (!isInt(value.difficulty) || value.difficulty < 1 || value.difficulty > 5) {
    issues.push({ path: 'difficulty', message: 'must be an integer 1–5' });
  }
  if (!(value.audioUrl === null || isNonEmptyStr(value.audioUrl))) {
    issues.push({ path: 'audioUrl', message: 'must be a non-empty string or null' });
  }
  if (!isRecord(value.source) || !isNonEmptyStr(value.source.type) || !isNonEmptyStr(value.source.ref)) {
    issues.push({ path: 'source', message: 'must have non-empty type and ref' });
  }
  if (!Array.isArray(value.structureMap) || value.structureMap.length === 0) {
    issues.push({ path: 'structureMap', message: 'must be a non-empty array' });
  } else {
    value.structureMap.forEach((item, idx) => {
      if (!isRecord(item) || !isNonEmptyStr(item.label) || !isNonEmptyStr(item.value)) {
        issues.push({ path: `structureMap[${idx}]`, message: 'must have non-empty label and value' });
      }
    });
  }

  const sentenceByNo = new Map<number, string>();
  const placeholderSentenceMap = new Map<number, number[]>();

  if (!Array.isArray(value.sentences) || value.sentences.length === 0) {
    issues.push({ path: 'sentences', message: 'must be a non-empty array' });
  } else {
    value.sentences.forEach((sent, idx) => {
      const p = `sentences[${idx}]`;
      if (!isRecord(sent)) {
        issues.push({ path: p, message: 'must be an object' });
        return;
      }
      const expectedNo = idx + 1;
      if (sent.no !== expectedNo) {
        issues.push({ path: `${p}.no`, message: `must be sequential (${expectedNo})` });
      }
      if (!isNonEmptyStr(sent.text)) {
        issues.push({ path: `${p}.text`, message: 'must be non-empty text' });
        return;
      }
      sentenceByNo.set(sent.no as number, sent.text);
      const matches = Array.from(sent.text.matchAll(/\{\{(\d+)\}\}/g));
      for (const m of matches) {
        const blankNo = Number(m[1]);
        const arr = placeholderSentenceMap.get(blankNo) ?? [];
        arr.push(sent.no as number);
        placeholderSentenceMap.set(blankNo, arr);
      }
    });
  }

  const seenBlankNos = new Set<number>();
  if (!Array.isArray(value.blanks) || value.blanks.length === 0) {
    issues.push({ path: 'blanks', message: 'must be a non-empty array' });
  } else {
    value.blanks.forEach((blank, idx) => {
      const p = `blanks[${idx}]`;
      if (!isRecord(blank)) {
        issues.push({ path: p, message: 'must be an object' });
        return;
      }

      const expectedBlankNo = idx + 1;
      if (blank.no !== expectedBlankNo) {
        issues.push({ path: `${p}.no`, message: `must be sequential (${expectedBlankNo})` });
      } else {
        seenBlankNos.add(blank.no as number);
      }

      if (!isInt(blank.sentenceNo) || !sentenceByNo.has(blank.sentenceNo)) {
        issues.push({ path: `${p}.sentenceNo`, message: 'must reference an existing sentence.no' });
      } else {
        const sentText = sentenceByNo.get(blank.sentenceNo) || '';
        const token = `{{${blank.no}}}`;
        if (!sentText.includes(token)) {
          issues.push({
            path: `${p}.sentenceNo`,
            message: `sentence ${blank.sentenceNo} must contain placeholder ${token}`,
          });
        }
      }

      let validOptions: string[] = [];
      if (!Array.isArray(blank.options) || blank.options.length !== 4 || !blank.options.every(isNonEmptyStr)) {
        issues.push({ path: `${p}.options`, message: 'must be an array of 4 non-empty strings' });
      } else {
        validOptions = blank.options;
      }

      const correctIdx = isInt(blank.correctIndex) && blank.correctIndex >= 0 && blank.correctIndex <= 3
        ? blank.correctIndex
        : -1;
      if (correctIdx === -1) {
        issues.push({ path: `${p}.correctIndex`, message: 'must be integer 0–3' });
      }

      if (!Array.isArray(blank.knowledge) || blank.knowledge.length === 0 || !blank.knowledge.every((k) => typeof k === 'string' && VALID_KNOWLEDGE.has(k))) {
        issues.push({ path: `${p}.knowledge`, message: 'must be non-empty array of valid K1.x–K4.x codes' });
      }

      if (typeof blank.clueType !== 'string' || !VALID_CLUES.has(blank.clueType)) {
        issues.push({ path: `${p}.clueType`, message: 'must be C1–C8 or L' });
      } else if (blank.clueType === 'L') {
        if (blank.evidenceSentence !== null) {
          issues.push({ path: `${p}.evidenceSentence`, message: 'must be null for L-type blanks' });
        }
        if (blank.evidenceScope !== null) {
          issues.push({ path: `${p}.evidenceScope`, message: 'must be null for L-type blanks' });
        }
        if (!isNonEmptyStr(blank.knowledgePoint)) {
          issues.push({ path: `${p}.knowledgePoint`, message: 'must be non-empty string for L-type blanks' });
        }
      } else if (VALID_CONTEXT_CLUES.has(blank.clueType)) {
        if (!isInt(blank.evidenceSentence) || !sentenceByNo.has(blank.evidenceSentence)) {
          issues.push({
            path: `${p}.evidenceSentence`,
            message: 'context clues (C1–C8) must point to a valid existing sentence.no',
          });
        }
        if (typeof blank.evidenceScope !== 'string' || !VALID_SCOPES.has(blank.evidenceScope)) {
          issues.push({
            path: `${p}.evidenceScope`,
            message: 'context clues (C1–C8) must specify evidenceScope in same | prev | next | far',
          });
        } else if (isInt(blank.evidenceSentence) && isInt(blank.sentenceNo)) {
          const delta = blank.evidenceSentence - blank.sentenceNo;
          if (blank.evidenceScope === 'same' && delta !== 0) {
            issues.push({ path: `${p}.evidenceScope`, message: 'same requires evidenceSentence === sentenceNo' });
          } else if (blank.evidenceScope === 'prev' && delta !== -1) {
            issues.push({ path: `${p}.evidenceScope`, message: 'prev requires evidenceSentence === sentenceNo - 1' });
          } else if (blank.evidenceScope === 'next' && delta !== 1) {
            issues.push({ path: `${p}.evidenceScope`, message: 'next requires evidenceSentence === sentenceNo + 1' });
          } else if (blank.evidenceScope === 'far' && Math.abs(delta) < 2) {
            issues.push({ path: `${p}.evidenceScope`, message: 'far requires |evidenceSentence - sentenceNo| >= 2' });
          }
        }
      }

      if (correctIdx !== -1) {
        validateDistractorsTuple(blank.distractors, correctIdx, p, issues);
      }

      if (!isInt(blank.difficulty) || blank.difficulty < 1 || blank.difficulty > 5) {
        issues.push({ path: `${p}.difficulty`, message: 'must be an integer 1–5' });
      }

      if (!isRecord(blank.explain)) {
        issues.push({ path: `${p}.explain`, message: 'must be an object' });
      } else {
        for (const k of ['clue', 'whyCorrect', 'transfer'] as const) {
          if (!isNonEmptyStr(blank.explain[k])) {
            issues.push({ path: `${p}.explain.${k}`, message: 'must be a non-empty string' });
          }
        }
        if (validOptions.length === 4 && correctIdx !== -1) {
          validateExplainWhyWrong(blank.explain.whyWrong, validOptions, correctIdx, `${p}.explain`, issues);
        }
      }

      if (!isNonEmptyStr(blank.qaFlag)) {
        issues.push({ path: `${p}.qaFlag`, message: 'must be a non-empty string' });
      }
    });
  }

  for (const [blankNo, sentNos] of placeholderSentenceMap.entries()) {
    if (sentNos.length > 1) {
      issues.push({
        path: 'sentences',
        message: `placeholder {{${blankNo}}} appears multiple times (sentences ${sentNos.join(', ')})`,
      });
    }
    if (!seenBlankNos.has(blankNo)) {
      issues.push({
        path: 'blanks',
        message: `orphan placeholder {{${blankNo}}} in sentences without matching blank entry`,
      });
    }
  }

  return issues.length ? { success: false, issues } : { success: true, data: value as unknown as ClozePassage };
}

export function validateClozePassageList(value: unknown): ValidationResult<ClozePassage[]> {
  if (!Array.isArray(value)) {
    return { success: false, issues: [{ path: '', message: 'ClozePassage list must be an array' }] };
  }
  const allIssues: ValidationIssue[] = [];
  const data: ClozePassage[] = [];
  value.forEach((item, idx) => {
    const res = validateClozePassage(item);
    if (res.success) {
      data.push(res.data);
    } else {
      res.issues.forEach((iss) => {
        allIssues.push({ path: `[${idx}]${iss.path ? `.${iss.path}` : ''}`, message: iss.message });
      });
    }
  });
  return allIssues.length ? { success: false, issues: allIssues } : { success: true, data };
}

export function validateSingleChoiceItem(value: unknown): ValidationResult<SingleChoiceItem> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(value)) {
    return { success: false, issues: [{ path: '', message: 'SingleChoiceItem must be an object' }] };
  }

  if (!isNonEmptyStr(value.id)) issues.push({ path: 'id', message: 'must be a non-empty string' });
  if (!isNonEmptyStr(value.grade) || !VALID_GRADES.has(value.grade)) {
    issues.push({ path: 'grade', message: 'must be J9 or H3' });
  }
  if (!isNonEmptyStr(value.exam) || !VALID_EXAMS.has(value.exam)) {
    issues.push({ path: 'exam', message: 'must be zhongkao or gaokao' });
  }
  if (!isNonEmptyStr(value.stem) || !value.stem.includes('____')) {
    issues.push({ path: 'stem', message: 'must be non-empty text containing ____ blank marker' });
  }

  let validOptions: string[] = [];
  if (!Array.isArray(value.options) || value.options.length !== 4 || !value.options.every(isNonEmptyStr)) {
    issues.push({ path: 'options', message: 'must be an array of 4 non-empty strings' });
  } else {
    validOptions = value.options;
  }

  const correctIdx = isInt(value.correctIndex) && value.correctIndex >= 0 && value.correctIndex <= 3
    ? value.correctIndex
    : -1;
  if (correctIdx === -1) {
    issues.push({ path: 'correctIndex', message: 'must be integer 0–3' });
  }

  if (!Array.isArray(value.knowledge) || value.knowledge.length === 0 || !value.knowledge.every((k) => typeof k === 'string' && VALID_KNOWLEDGE.has(k))) {
    issues.push({ path: 'knowledge', message: 'must be non-empty array of valid K1.x–K4.x codes' });
  }
  if (!isNonEmptyStr(value.knowledgePoint)) {
    issues.push({ path: 'knowledgePoint', message: 'must be a non-empty string' });
  }
  if (correctIdx !== -1) {
    validateDistractorsTuple(value.distractors, correctIdx, '', issues);
  }
  if (!isInt(value.difficulty) || value.difficulty < 1 || value.difficulty > 5) {
    issues.push({ path: 'difficulty', message: 'must be an integer 1–5' });
  }
  if (!isRecord(value.explain)) {
    issues.push({ path: 'explain', message: 'must be an object' });
  } else {
    for (const k of ['rule', 'whyCorrect', 'transfer'] as const) {
      if (!isNonEmptyStr(value.explain[k])) {
        issues.push({ path: `explain.${k}`, message: 'must be a non-empty string' });
      }
    }
    if (validOptions.length === 4 && correctIdx !== -1) {
      validateExplainWhyWrong(value.explain.whyWrong, validOptions, correctIdx, 'explain', issues);
    }
  }

  return issues.length ? { success: false, issues } : { success: true, data: value as unknown as SingleChoiceItem };
}

export function validateSingleChoiceList(value: unknown): ValidationResult<SingleChoiceItem[]> {
  if (!Array.isArray(value)) {
    return { success: false, issues: [{ path: '', message: 'SingleChoiceItem list must be an array' }] };
  }
  const allIssues: ValidationIssue[] = [];
  const data: SingleChoiceItem[] = [];
  value.forEach((item, idx) => {
    const res = validateSingleChoiceItem(item);
    if (res.success) {
      data.push(res.data);
    } else {
      res.issues.forEach((iss) => {
        allIssues.push({ path: `[${idx}]${iss.path ? `.${iss.path}` : ''}`, message: iss.message });
      });
    }
  });
  return allIssues.length ? { success: false, issues: allIssues } : { success: true, data };
}
