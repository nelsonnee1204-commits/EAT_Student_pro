/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CLUE_LABELS,
  DISTRACTOR_LABELS,
  EVIDENCE_SCOPE_LABELS,
  KNOWLEDGE_LABELS,
  type ClozeBlank,
  type ClozePassage,
  type ClozeTargetWord,
  type ClueType,
  type DistractorCode,
} from '../../contracts/backend/clozeSchema';

export type CoachStage = 'preRead' | 'solve' | 'replay';

export type BranchDecision = 'steady_correct' | 'lucky_guess' | 'near_miss' | 'far_miss';

export type HintLevel = 'none' | 'L0' | 'L1' | 'L2' | 'L3' | 'explain';

export interface BlankAttemptState {
  blankNo: number;
  selectedIndices: number[];
  latestSelectedIndex: number | null;
  firstAttemptCorrect: boolean | null;
  finalCorrect: boolean;
  branch: BranchDecision | null;
  silentReviewFlag: boolean;
  unsure: boolean;
  hintLevel: HintLevel;
  unlockedLevels: HintLevel[];
  reasoningText: string;
  reasoningAccepted: boolean;
  remediationCompleted: boolean;
  circledEvidenceSentence: number | null;
  startedAt: number;
  durationMs: number;
}

export interface ClozeSessionSummary {
  totalBlanks: number;
  answeredCount: number;
  finalCorrectCount: number;
  firstTryCorrectCount: number;
  silentReviewCount: number;
  hintsUsed: number;
  hintBudget: number;
  clueBreakdown: {
    clueType: ClueType;
    name: string;
    total: number;
    firstTryCorrect: number;
  }[];
}

export interface FarMissRemediation {
  title: string;
  reasonTag: string;
  body: string;
  targetWordCard: ClozeTargetWord | null;
  anchorSentence: { no: number; text: string } | null;
}

export interface NeutralOptionEvaluation {
  letter: 'A' | 'B' | 'C' | 'D';
  option: string;
  neutralPrompt: string;
}

const HINT_ORDER: HintLevel[] = ['none', 'L0', 'L1', 'L2', 'L3', 'explain'];

const LUCKY_GUESS_THRESHOLD_MS = 2500;

export function getHintBudget(passage: ClozePassage): number {
  return Math.ceil(passage.blanks.length * 1.5);
}

export function createInitialBlankState(blankNo: number, now = Date.now()): BlankAttemptState {
  return {
    blankNo,
    selectedIndices: [],
    latestSelectedIndex: null,
    firstAttemptCorrect: null,
    finalCorrect: false,
    branch: null,
    silentReviewFlag: false,
    unsure: false,
    hintLevel: 'none',
    unlockedLevels: [],
    reasoningText: '',
    reasoningAccepted: false,
    remediationCompleted: false,
    circledEvidenceSentence: null,
    startedAt: now,
    durationMs: 0,
  };
}

/**
 * Classifies an answer submission into one of the 4 MVP diagnostic branches:
 * - steady_correct: correct, not marked unsure, normal think time
 * - lucky_guess: correct, but unsure OR suspiciously fast on difficulty >= 3
 * - far_miss: wrong with D5 (out-of-syllabus/unknown vocab), OR D6 on far/C8 clue, OR D2 on K1.5 rare-sense
 * - near_miss: wrong with D1/D3 or standard context/collocation confusion
 */
export function classifyAnswerBranch(
  blank: ClozeBlank,
  chosenIndex: number,
  durationMs: number,
  unsure: boolean
): BranchDecision {
  if (chosenIndex === blank.correctIndex) {
    const isTooFastHard = durationMs < LUCKY_GUESS_THRESHOLD_MS && blank.difficulty >= 3;
    if (unsure || isTooFastHard) {
      return 'lucky_guess';
    }
    return 'steady_correct';
  }

  const chosenDistractor: DistractorCode | null = blank.distractors[chosenIndex] ?? null;
  const isD5VocabGap = chosenDistractor === 'D5';
  const isFarScopeTrap =
    (chosenDistractor === 'D6' || chosenDistractor === 'D2') &&
    (blank.evidenceScope === 'far' || blank.clueType === 'C8');
  const isRareSenseLiteralTrap =
    chosenDistractor === 'D2' && blank.knowledge.includes('K1.5');

  if (isD5VocabGap || isFarScopeTrap || isRareSenseLiteralTrap) {
    return 'far_miss';
  }

  return 'near_miss';
}

export function getHintStepIndex(level: HintLevel): number {
  return HINT_ORDER.indexOf(level);
}

/**
 * Enforces MVP §3.2 Hard Rules:
 * 1. No skipping levels (cannot jump from L0 straight to explain; must step through or retry)
 * 2. No duplicate charges on already-unlocked levels
 * 3. Reasoning gate: L2 -> L3 requires accepted 1-sentence reasoning (unless budget exhausted -> allow explain)
 * 4. Total passage hint budget check for new unlocks
 */
export function canUnlockHintLevel(params: {
  state: BlankAttemptState;
  targetLevel: Exclude<HintLevel, 'none' | 'L0'>;
  hintsRemaining: number;
}): { allowed: boolean; chargesBudget: boolean; reason?: string } {
  const { state, targetLevel, hintsRemaining } = params;

  if (state.unlockedLevels.includes(targetLevel)) {
    return { allowed: true, chargesBudget: false };
  }

  if (hintsRemaining <= 0) {
    if (targetLevel === 'explain') {
      return { allowed: true, chargesBudget: false };
    }
    return {
      allowed: false,
      chargesBudget: false,
      reason: '本篇提示次数已达上限，请直接查看完整解析。',
    };
  }

  const currentIdx = getHintStepIndex(state.hintLevel);
  const targetIdx = getHintStepIndex(targetLevel);

  // Rule 1: Cannot skip straight from none/L0 to L2, L3, or explain without stepping through
  if (targetLevel === 'L1') {
    if (currentIdx < getHintStepIndex('L0')) {
      return { allowed: false, chargesBudget: false, reason: '请先尝试作答一次（L0）再解锁位置提示。' };
    }
    return { allowed: true, chargesBudget: true };
  }

  if (targetLevel === 'L2') {
    if (!state.unlockedLevels.includes('L1')) {
      return { allowed: false, chargesBudget: false, reason: '不能跳级：请先查看 L1 证据句定位提示。' };
    }
    return { allowed: true, chargesBudget: true };
  }

  if (targetLevel === 'L3') {
    if (!state.unlockedLevels.includes('L2')) {
      return { allowed: false, chargesBudget: false, reason: '不能跳级：请先查看 L2 线索提问。' };
    }
    if (!state.reasoningAccepted) {
      return {
        allowed: false,
        chargesBudget: false,
        reason: '不给白食规则：请先用一句话写出你的推理方向，再解锁四选项逐一点评。',
      };
    }
    return { allowed: true, chargesBudget: true };
  }

  // targetLevel === 'explain'
  // MVP §3.2 Rule 1: Cannot jump from L0 straight to explain; must either unlock L3 or make >= 1 retry selection
  const hasRetried = state.selectedIndices.length >= 2;
  if (!state.unlockedLevels.includes('L3') && !(hasRetried && targetIdx > currentIdx)) {
    return {
      allowed: false,
      chargesBudget: false,
      reason: '不能从初错直接跳看解析：请先按提示再选一次或逐级解锁提示。',
    };
  }

  return { allowed: true, chargesBudget: true };
}

const REASONING_POSITIVE_KEYWORDS = [
  '因为',
  '所以',
  '因果',
  '原因',
  '结果',
  '转折',
  '但是',
  '相反',
  '对照',
  '对比',
  '并列',
  '复现',
  '同义',
  '替换',
  '指代',
  '例子',
  '举例',
  '主旨',
  '情感',
  '搭配',
  '固定',
  '语法',
  '比较级',
  '时态',
  '紧张',
  '害怕',
  '勇敢',
  '记忆',
  '忘',
  '复述',
  '噪音',
  '安静',
  '积极',
  '消极',
  '正面',
  '负面',
  '方向',
  '前句',
  '后句',
  '上句',
  '下句',
  '首段',
  '末段',
  'because',
  'opposite',
  'same',
  'contrast',
  'reason',
  'result',
  'fear',
  'brave',
  'nervous',
  'store',
  'focus',
  'retell',
];

const NONSENSE_PATTERNS =
  /^(.)\1{2,}$|^[\d\s\p{P}\p{S}]+$|^(不知道|不会|随便|猜的|蒙的|跳过|idk|pass|none|test|\?+)$/iu;

/**
 * Validates the MVP §3.2 "不给白食" one-sentence reasoning check before unlocking L3.
 */
export function validateReasoningAttempt(
  blank: ClozeBlank,
  rawInput: string
): { accepted: boolean; feedback: string } {
  const trimmed = rawInput.trim();
  if (trimmed.length < 4 || NONSENSE_PATTERNS.test(trimmed)) {
    return {
      accepted: false,
      feedback: '请结合提示写出一句具体的推理判断（至少 4 个字，不可填“不知道”或无意义字符）。',
    };
  }

  const lower = trimmed.toLowerCase();
  const hasDomainSignal =
    REASONING_POSITIVE_KEYWORDS.some((kw) => lower.includes(kw)) ||
    trimmed.length >= 8;

  if (!hasDomainSignal) {
    return {
      accepted: false,
      feedback: `请试着回答「${CLUE_LABELS[blank.clueType].questionTemplate}」再解锁选项点评。`,
    };
  }

  return {
    accepted: true,
    feedback: '推理思路已记录，已为你解锁四个选项的中性排查点评。',
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactAnswerWord(text: string, correctWord: string): string {
  const cleaned = correctWord.trim();
  if (!cleaned) return text;
  const regex = new RegExp(`\\b${escapeRegExp(cleaned)}\\b`, 'gi');
  return text.replace(regex, '____');
}

function neutralizeWhyText(text: string, correctWord: string): string {
  const redacted = redactAnswerWord(text, correctWord);
  // Remove judgmental spoil words while retaining the semantic/grammatical focus
  return redacted
    .replace(/正解|正确答案|正确|唯一|最贴切|不成立|不对|错误|方向相反|逻辑相反|矛盾|完全相反|语法错误|无此搭配|属过度推断/g, '请结合语境核对')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildL1Hint(blank: ClozeBlank): string {
  if (blank.clueType === 'L' || !blank.evidenceScope || blank.evidenceSentence === null) {
    return '提示位置：本题属于纯形式约束（L 型），不靠跨句推理，直接检查设空处前后的固定搭配或语法形式。';
  }
  const scope = EVIDENCE_SCOPE_LABELS[blank.evidenceScope];
  return `${scope.label}（第 S${blank.evidenceSentence} 句）：${scope.l1Hint}`;
}

export function buildL2Hint(blank: ClozeBlank): {
  clueType: ClueType;
  clueName: string;
  question: string;
  contextPrompt: string;
  colorHex: string;
} {
  const meta = CLUE_LABELS[blank.clueType];
  const answerWord = blank.options[blank.correctIndex] ?? '';
  const redactedClue = redactAnswerWord(blank.explain.clue, answerWord);

  let contextPrompt = redactedClue;
  if (blank.clueType === 'L' && blank.knowledgePoint) {
    const redactedKp = redactAnswerWord(blank.knowledgePoint, answerWord);
    contextPrompt = `${redactedClue}（形式考点：${redactedKp}）`;
  }

  return {
    clueType: blank.clueType,
    clueName: meta.name,
    question: meta.questionTemplate,
    contextPrompt,
    colorHex: meta.colorHex,
  };
}

/**
 * Builds MVP §3.1 L3 commentary: strictly neutral evaluation of all 4 options
 * using blank.explain.whyWrong / context cues (semantic direction & collocation axis only,
 * NEVER naming which option is right or wrong).
 */
export function buildL3NeutralEvaluations(blank: ClozeBlank): NeutralOptionEvaluation[] {
  const letters: ('A' | 'B' | 'C' | 'D')[] = ['A', 'B', 'C', 'D'];
  const primaryK = blank.knowledge[0];
  const kLabel = KNOWLEDGE_LABELS[primaryK] ?? '词义与搭配';
  const answerWord = blank.options[blank.correctIndex] ?? '';
  const evidenceTag =
    blank.evidenceSentence !== null ? `S${blank.evidenceSentence}` : `本句 S${blank.sentenceNo}`;

  return blank.options.map((opt, idx) => {
    const distractor = blank.distractors[idx];
    const rawWhyWrong = blank.explain.whyWrong[opt];
    const focusClause = rawWhyWrong
      ? neutralizeWhyText(rawWhyWrong, answerWord)
      : neutralizeWhyText(blank.explain.clue, answerWord);

    let axisHint = '';
    if (blank.clueType === 'L') {
      axisHint = `搭配与形式核查（${kLabel}）：将“${opt}”代入 ${evidenceTag}，检验其介词/主语/比较级搭配是否严密（提示要点：${focusClause}）。`;
    } else if (distractor === 'D3') {
      axisHint = `态度与逻辑方向：检查“${opt}”的情感正负或因果方向，确认与 ${evidenceTag} 的「${CLUE_LABELS[blank.clueType].name}」是否同向（关注：${focusClause}）。`;
    } else if (distractor === 'D6') {
      axisHint = `语境边界核查：检验“${opt}”在 ${evidenceTag} 是否有明确文本支撑，避免凭句外联想（关注：${focusClause}）。`;
    } else if (distractor === 'D4') {
      axisHint = `词形与逻辑功能：核实“${opt}”的词性及连接功能与本空句法结构是否匹配（关注：${focusClause}）。`;
    } else if (distractor === 'D2') {
      axisHint = `多义与语境义：除字面意思外，检查“${opt}”在 ${evidenceTag} 语境下的实际含义是否成立（关注：${focusClause}）。`;
    } else {
      axisHint = `语义方向比对：将“${opt}”放回原句，对比 ${evidenceTag} 锁定的动作/情绪范畴是否贴合（参考视角：${focusClause}）。`;
    }

    return {
      letter: letters[idx],
      option: opt,
      neutralPrompt: axisHint,
    };
  });
}

export function buildFarMissRemediation(
  passage: ClozePassage,
  blank: ClozeBlank,
  chosenIndex: number
): FarMissRemediation {
  const chosenWord = blank.options[chosenIndex] ?? '';
  const distractor = blank.distractors[chosenIndex];
  const anchorSentenceObj =
    blank.evidenceSentence !== null
      ? passage.sentences.find((s) => s.no === blank.evidenceSentence) ?? null
      : null;

  const matchedTarget =
    passage.targetWords?.find(
      (tw) =>
        tw.word.toLowerCase().includes(chosenWord.toLowerCase()) ||
        (anchorSentenceObj && anchorSentenceObj.text.toLowerCase().includes(tw.word.toLowerCase()))
    ) ??
    passage.targetWords?.[0] ??
    null;

  if (distractor === 'D5') {
    return {
      title: '先补词汇识记，再回原空作答',
      reasonTag: DISTRACTOR_LABELS.D5,
      body: `你选择了「${chosenWord}」。这类失分通常源于核心词义或固定表达尚未熟悉；先看下方核心词卡理解语义，再回到本题重新判断。`,
      targetWordCard: matchedTarget,
      anchorSentence: anchorSentenceObj ? { no: anchorSentenceObj.no, text: anchorSentenceObj.text } : null,
    };
  }

  return {
    title: '跨段长句证据定位卡（先看远距锚点）',
    reasonTag: distractor ? DISTRACTOR_LABELS[distractor] : '远距线索偏差',
    body: `本题的决定性线索不在眼前这半句里，单看字面容易把「${chosenWord}」当成合理选项。请先读下方远距锚点句，再回来重选。`,
    targetWordCard: matchedTarget,
    anchorSentence: anchorSentenceObj ? { no: anchorSentenceObj.no, text: anchorSentenceObj.text } : null,
  };
}

export function checkCircledEvidence(
  blank: ClozeBlank,
  sentenceNo: number
): { correct: boolean; message: string } {
  if (blank.clueType === 'L' || blank.evidenceSentence === null) {
    return {
      correct: sentenceNo === blank.sentenceNo,
      message:
        sentenceNo === blank.sentenceNo
          ? `判断准确：第 ${blank.no} 空属于纯形式约束（L 型），就在本句 S${blank.sentenceNo} 内通过固定搭配/语法完成判定。`
          : `本题是纯形式约束（L 型），不靠远句推理，重点就在设空句 S${blank.sentenceNo} 内部搭配。`,
    };
  }

  if (sentenceNo === blank.evidenceSentence) {
    return {
      correct: true,
      message: `圈对了！S${sentenceNo} 正是锁定第 ${blank.no} 空（${CLUE_LABELS[blank.clueType].name}）的关键证据句。`,
    };
  }

  return {
    correct: false,
    message: `你圈了 S${sentenceNo}，但更直接的证据在 S${blank.evidenceSentence}（${
      blank.evidenceScope ? EVIDENCE_SCOPE_LABELS[blank.evidenceScope].label : ''
    }）。对比这两句的词义关系试试看！`,
  };
}

export function computeClozeSessionSummary(
  passage: ClozePassage,
  attempts: Record<number, BlankAttemptState>,
  hintsUsed: number
): ClozeSessionSummary {
  const clueMap = new Map<ClueType, { total: number; firstTryCorrect: number }>();

  let answeredCount = 0;
  let finalCorrectCount = 0;
  let firstTryCorrectCount = 0;
  let silentReviewCount = 0;

  for (const blank of passage.blanks) {
    const attempt = attempts[blank.no];
    const bucket = clueMap.get(blank.clueType) ?? { total: 0, firstTryCorrect: 0 };
    bucket.total += 1;

    if (attempt && attempt.selectedIndices.length > 0) {
      answeredCount += 1;
      if (attempt.finalCorrect) finalCorrectCount += 1;
      if (attempt.firstAttemptCorrect) {
        firstTryCorrectCount += 1;
        bucket.firstTryCorrect += 1;
      }
      if (attempt.silentReviewFlag) silentReviewCount += 1;
    }
    clueMap.set(blank.clueType, bucket);
  }

  const clueBreakdown = Array.from(clueMap.entries()).map(([clueType, stats]) => ({
    clueType,
    name: CLUE_LABELS[clueType].name,
    total: stats.total,
    firstTryCorrect: stats.firstTryCorrect,
  }));

  return {
    totalBlanks: passage.blanks.length,
    answeredCount,
    finalCorrectCount,
    firstTryCorrectCount,
    silentReviewCount,
    hintsUsed,
    hintBudget: getHintBudget(passage),
    clueBreakdown,
  };
}
