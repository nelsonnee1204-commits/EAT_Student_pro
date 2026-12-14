/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  DifficultSentence,
  Pattern,
  ReadingQuiz,
  StructureNode,
} from '../src/contracts/backend/contentSchema.ts';
import {
  generateStructuredJson,
  listLlmProviderStatuses,
  resolveDefaultModel,
  type LlmProviderId,
} from './llmAdapter.ts';

export interface CrossValidationTeachingBundle {
  structure: {
    label: string;
    root: StructureNode;
  };
  patterns: Pattern[];
  readingQuiz: ReadingQuiz[];
  difficultSentences: DifficultSentence[];
}

export interface CrossValidationReviewSummary {
  overallNote: string;
  structureDecision: string;
  patternsDecision: string;
  quizDecision: string;
  difficultDecision: string;
  keyImprovements: string[];
}

export interface CrossValidationResult {
  executed: boolean;
  providerB: LlmProviderId;
  modelB: string;
  judgeProvider: LlmProviderId;
  judgeModel: string;
  fused: CrossValidationTeachingBundle;
  candidateB?: CrossValidationTeachingBundle;
  reviewSummary?: CrossValidationReviewSummary;
  warnings: string[];
  elapsedMs: number;
}

interface JudgeC1RawOutput {
  structure: CrossValidationTeachingBundle['structure'];
  patterns: Pattern[];
  readingQuiz: ReadingQuiz[];
  structureDecision: string;
  patternsDecision: string;
  quizDecision: string;
  keyImprovements: string[];
}

interface JudgeC2SingleOutput {
  difficultSentence: DifficultSentence;
  decision: string;
  keyImprovements: string[];
}

export function isCrossValidationConfigured(providerB: 'openai' | 'qwen' = 'openai'): {
  ready: boolean;
  providerBReady: boolean;
  deepseekReady: boolean;
  missingHint?: string;
} {
  const statuses = listLlmProviderStatuses();
  const providerBReady = Boolean(statuses.find((s) => s.provider === providerB)?.configured);
  const deepseekReady = Boolean(statuses.find((s) => s.provider === 'deepseek')?.configured);
  if (providerBReady && deepseekReady) {
    return { ready: true, providerBReady, deepseekReady };
  }
  const missing: string[] = [];
  if (!providerBReady) {
    missing.push(
      providerB === 'openai'
        ? 'OPENAI_API_KEY (OpenAI 生成器 B)'
        : 'DASHSCOPE_API_KEY (阿里云百炼生成器 B)'
    );
  }
  if (!deepseekReady) missing.push('DEEPSEEK_API_KEY (DeepSeek 裁判)');
  return {
    ready: false,
    providerBReady,
    deepseekReady,
    missingHint: `2+1 交叉验证缺少凭据：${missing.join('、')}，已自动降级为单模型模式。`,
  };
}

function buildCandidateB1Prompt(params: {
  title: string;
  numberedTextContext: string;
}): string {
  return `You are a senior English curriculum editor for K-12 & CET-4/6 Chinese students.
Analyze the article "${params.title}" below and output STRICT valid JSON (no markdown commentary) with exactly 3 top-level keys:
"structure", "patterns", "readingQuiz".

Use ONLY the exact paragraphIds (pXXX) and sentenceIds (sXXX) provided below.

1. "structure":
   - { "label": "concise Chinese rhetorical flow", "root": { "id": "node_root", "role": "thesis", "label": "...", "paragraphRefs": [...], "children": [...] } }
   - Node role MUST be one of: "thesis" | "evidence_group" | "example" | "extension" | "conclusion".
   - paragraphRefs across nodes MUST cover 100% of p001..pNNN.

2. "patterns" (exactly 3 items: id "pattern_01", "pattern_02", "pattern_03"):
   - Each item: { "id", "sourceSentenceId", "sourceText" (exact copy of sentence), "chineseTranslation", "grammarHighlight", "template", "example", "reviewStatus": "AI_DRAFT", "practicePrompt" }.

3. "readingQuiz" (4 items: id "rq_01".."rq_04", questionNumber 1..4):
   - Cover main idea, detail, inference, and purpose/structure.
   - Each item: { "id", "questionNumber", "question", "options": [{"label":"A","text":"..."},...], "correctAnswer": "A"|"B"|"C"|"D", "relatedParagraphId", "relatedSentenceId", "explanation" (Chinese) }.

Article Sentences:
${params.numberedTextContext}`;
}

function buildCandidateB2Prompt(params: {
  title: string;
  numberedTextContext: string;
  targetDifficultSentenceIds?: string[];
}): string {
  const lockedDiffHint =
    params.targetDifficultSentenceIds && params.targetDifficultSentenceIds.length > 0
      ? `MUST analyze these exact 3 sentenceIds so the judge can compare side-by-side: ${params.targetDifficultSentenceIds.join(', ')}.`
      : 'Select 3 of the longest or most grammatically rich sentences from the article.';

  return `You are a master English syntax teacher generating V2.0 Three-Layer Reading Method (三层阅读法) difficult sentence breakdowns for "${params.title}".
Output STRICT valid JSON (no markdown commentary) with a single top-level key: "difficultSentences" (array of 3 items: id "diff_01", "diff_02", "diff_03").

RULES:
- ${lockedDiffHint}
- Each item: { "id", "sentenceId", "text" (exact sentence), "translation", "highlight", "notes", "threeLayerAnalysis": { "schemaVersion": "2.0", "segments": [{"id":"seg1","text":"..."}], "backbone": {"summary":"...","formula":"...","nodes":[{"segmentId":"seg1","role":"S"|"V"|"O"|"C"|"LINK","label":"..."}]}, "modifiers": [{"id":"mod_01","segmentIds":[...],"kind":"attributive"|"adverbial"|"complement"|"appositive"|"parenthetical"|"discourse","label":"...","targetSegmentId":"...","deletable":true,"detailId":"cl_01"}], "clauseDetails": [{"id":"cl_01","modifierId":"mod_01","title":"...","connectorNote":"...","innerTokens":[{"text":"...","role":"CONN"|"S"|"V"|"O"|"C"|"ADV"|"ATTR","label":"..."}],"grammarSummary":"..."}], "walkthroughSteps": [{"stepId":"step_01","stage":1,"badge":"1 · 主干","title":"...","focusSegmentIds":[...],"highlightModifierIds":[...],"focusClauseId":"...","dimDeletable":true,"showTranslation":false,"narrationText":"...","startMs":0,"endMs":7400}] } }.
- CRITICAL: Joining segments[].text with single spaces MUST reproduce "text" accurately!
- CRITICAL for narrationText: Separate Chinese & English with pause markers ("：——", "。——", "；——", "，"), and NEVER use decorative quotes or brackets (“”, "", 「」, （）, 【】).

Article Sentences:
${params.numberedTextContext}`;
}

function buildJudgeC1Prompt(params: {
  title: string;
  numberedTextContext: string;
  candidateA: Pick<CrossValidationTeachingBundle, 'structure' | 'patterns' | 'readingQuiz'>;
  candidateB: Pick<CrossValidationTeachingBundle, 'structure' | 'patterns' | 'readingQuiz'>;
  labelA: string;
  labelB: string;
}): string {
  return `You are the Chief Editor & Quality Arbiter for a Chinese K-12 / CET-4/6 English reading curriculum.
Compare Candidate A (${params.labelA}) vs Candidate B (${params.labelB}) on 3 resources for "${params.title}":
1. "structure": Must cover 100% of p001..pNNN with accurate rhetorical roles ("thesis" | "evidence_group" | "example" | "extension" | "conclusion").
2. "patterns": Pick/polish the 3 highest-value writing/grammar patterns; sourceSentenceId & sourceText MUST exactly match the article.
3. "readingQuiz": Pick/polish 4 rigorous questions (main idea, detail, inference, structure); verify correctAnswer AND every option text are strictly supported by the article (NEVER leave hallucinated terms not in the text!).

CRITICAL: Every correction you mention in structureDecision / patternsDecision / quizDecision / keyImprovements MUST be directly applied inside the returned "structure" / "patterns" / "readingQuiz" JSON objects! Never point out a bug without fixing it in the returned JSON.

Return STRICT valid JSON:
{
  "structure": { ... },
  "patterns": [ ... ],
  "readingQuiz": [ ... ],
  "structureDecision": "1句中文说明思维导图采纳A还是B及原因",
  "patternsDecision": "1句中文说明句型对比结论",
  "quizDecision": "1句中文说明阅读测验对比与纠错结论",
  "keyImprovements": ["具体修正点1", "具体修正点2"]
}

Article Sentences:
${params.numberedTextContext}

Candidate A (${params.labelA}):
${JSON.stringify(params.candidateA)}

Candidate B (${params.labelB}):
${JSON.stringify(params.candidateB)}`;
}

function stripNarrationAudio(d: DifficultSentence | undefined): unknown {
  if (!d) return null;
  const tla = d.threeLayerAnalysis
    ? {
        schemaVersion: d.threeLayerAnalysis.schemaVersion,
        segments: d.threeLayerAnalysis.segments,
        backbone: d.threeLayerAnalysis.backbone,
        modifiers: d.threeLayerAnalysis.modifiers,
        clauseDetails: d.threeLayerAnalysis.clauseDetails,
        walkthroughSteps: d.threeLayerAnalysis.walkthroughSteps,
      }
    : undefined;
  return {
    id: d.id,
    sentenceId: d.sentenceId,
    text: d.text,
    translation: d.translation,
    highlight: d.highlight,
    notes: d.notes,
    ...(tla ? { threeLayerAnalysis: tla } : {}),
  };
}

function buildJudgeC2SinglePrompt(params: {
  title: string;
  diffId: string;
  sentenceId: string;
  sentenceText: string;
  difficultA?: DifficultSentence;
  difficultB?: DifficultSentence;
  labelA: string;
  labelB: string;
}): string {
  return `You are the Chief Syntax Editor & Quality Arbiter for a Chinese K-12 / CET-4/6 English reading curriculum.
Compare Candidate A (${params.labelA}) vs Candidate B (${params.labelB}) on ONE V2.0 Three-Layer Reading Method difficult sentence (${params.diffId} / ${params.sentenceId}) from "${params.title}".

EXACT ORIGINAL SENTENCE:
${params.sentenceText}

AUDIT RULES:
- Joining segments[].text with single spaces MUST match the EXACT original sentence above.
- Backbone S/V/O/C/LINK must be grammatically exact.
- Modifiers, clauseDetails, and walkthroughSteps (Stage 1 主干 -> Stage 2 连线 -> Stage 3 拆解 -> Stage 4 顺译) must have valid matching IDs.
- narrationText MUST use pause markers ("：——", "。——", "；——") and contain NO decorative quotes or brackets (“”, "", 「」, （）, 【】).
- Do NOT include "narrationAudio" (it is computed automatically). Keep strings concise and strictly valid JSON.
- CRITICAL: Every correction you mention in "decision" / "keyImprovements" MUST be directly applied inside the returned "difficultSentence" JSON object!

Return STRICT valid JSON:
{
  "difficultSentence": { ... },
  "decision": "1句中文说明本难句采纳A还是B以及具体修正点",
  "keyImprovements": ["修正点1"]
}

Candidate A (${params.labelA}):
${JSON.stringify(stripNarrationAudio(params.difficultA))}

Candidate B (${params.labelB}):
${JSON.stringify(stripNarrationAudio(params.difficultB))}`;
}

/**
 * Runs 2+1 Cross-Validation on the 4 high-value teaching items:
 * - Candidate A: Gemini (new article) or Existing Verified Lesson (legacy 6 articles)
 * - Candidate B: OpenAI (default) or Alibaba Cloud Bailian Qwen (generated on identical canonical sentences)
 * - Judge C: DeepSeek (audits A vs B and outputs fused superior bundle + Chinese reviewSummary)
 */
export async function crossValidateLessonTeachingItems(params: {
  title: string;
  numberedTextContext: string;
  candidateA: CrossValidationTeachingBundle;
  labelA?: string;
  providerB?: 'openai' | 'qwen';
  onProgress?: (message: string) => void;
}): Promise<CrossValidationResult> {
  const t0 = Date.now();
  const providerB: 'openai' | 'qwen' = params.providerB || 'openai';
  const providerBDisplay = providerB === 'openai' ? 'OpenAI' : '阿里云百炼';
  const cfg = isCrossValidationConfigured(providerB);
  if (!cfg.ready) {
    return {
      executed: false,
      providerB,
      modelB: resolveDefaultModel(providerB),
      judgeProvider: 'deepseek',
      judgeModel: 'deepseek-flash',
      fused: params.candidateA,
      warnings: cfg.missingHint ? [cfg.missingHint] : [],
      elapsedMs: Date.now() - t0,
    };
  }

  const labelA = params.labelA || 'Gemini (生成器 A)';
  const targetDiffIds = (params.candidateA.difficultSentences || [])
    .map((d) => d.sentenceId)
    .filter(Boolean);

  let candidateB: CrossValidationTeachingBundle | undefined;
  try {
    params.onProgress?.(`2+1 交叉验证 (1/2)：${providerBDisplay} 正在并行生成高价值教学项 (B1 + B2)…`);
    const [respB1, respB2] = await Promise.all([
      generateStructuredJson<{
        structure: CrossValidationTeachingBundle['structure'];
        patterns: Pattern[];
        readingQuiz: ReadingQuiz[];
      }>({
        provider: providerB,
        systemInstruction:
          'You are a strict JSON generator for English curriculum resources. Output valid JSON only without markdown fences.',
        userPrompt: buildCandidateB1Prompt({
          title: params.title,
          numberedTextContext: params.numberedTextContext,
        }),
        jsonObjectMode: true,
        timeoutMs: 90_000,
        label: `lessonCrossVal.${providerB}B1`,
      }),
      generateStructuredJson<{ difficultSentences: DifficultSentence[] }>({
        provider: providerB,
        systemInstruction:
          'You are a strict JSON generator for V2.0 Three-Layer English syntax breakdowns. Output valid JSON only without markdown fences.',
        userPrompt: buildCandidateB2Prompt({
          title: params.title,
          numberedTextContext: params.numberedTextContext,
          targetDifficultSentenceIds: targetDiffIds,
        }),
        jsonObjectMode: true,
        timeoutMs: 120_000,
        label: `lessonCrossVal.${providerB}B2`,
      }),
    ]);

    candidateB = {
      structure: respB1.data?.structure,
      patterns: respB1.data?.patterns || [],
      readingQuiz: respB1.data?.readingQuiz || [],
      difficultSentences: respB2.data?.difficultSentences || [],
    };
    const respB = { provider: respB1.provider, model: respB1.model };
    if (!candidateB.structure && candidateB.difficultSentences.length === 0) {
      throw new Error(`${providerBDisplay} (${respB.model}) 返回的 B 方案结构无效。`);
    }

    params.onProgress?.('2+1 交叉验证 (2/2)：DeepSeek 裁判正在并行对比 A/B（C1 导图句型测验 + C2 逐句难句三层）…');
    const labelB = `${providerBDisplay} ${respB.model} (生成器 B)`;
    const diffPairs = params.candidateA.difficultSentences.map((dA, idx) => {
      const dB =
        candidateB!.difficultSentences.find((b) => b.sentenceId === dA.sentenceId) ||
        candidateB!.difficultSentences[idx];
      return { dA, dB };
    });

    const [respC1, ...respC2List] = await Promise.all([
      generateStructuredJson<JudgeC1RawOutput>({
        provider: 'deepseek',
        systemInstruction:
          'You are a rigorous English curriculum chief editor and JSON arbiter. Always output complete valid JSON.',
        userPrompt: buildJudgeC1Prompt({
          title: params.title,
          numberedTextContext: params.numberedTextContext,
          candidateA: {
            structure: params.candidateA.structure,
            patterns: params.candidateA.patterns,
            readingQuiz: params.candidateA.readingQuiz,
          },
          candidateB: {
            structure: candidateB.structure,
            patterns: candidateB.patterns,
            readingQuiz: candidateB.readingQuiz,
          },
          labelA,
          labelB,
        }),
        jsonObjectMode: true,
        timeoutMs: 120_000,
        label: 'lessonCrossVal.deepseekC1',
      }),
      ...diffPairs.map(({ dA, dB }, idx) =>
        generateStructuredJson<JudgeC2SingleOutput>({
          provider: 'deepseek',
          systemInstruction:
            'You are a rigorous English syntax editor and JSON arbiter. Output a single compact valid JSON object.',
          userPrompt: buildJudgeC2SinglePrompt({
            title: params.title,
            diffId: dA.id || `diff_0${idx + 1}`,
            sentenceId: dA.sentenceId,
            sentenceText: dA.text,
            difficultA: dA,
            difficultB: dB,
            labelA,
            labelB,
          }),
          jsonObjectMode: true,
          timeoutMs: 90_000,
          label: `lessonCrossVal.deepseekC2_${idx + 1}`,
        })
      ),
    ]);

    const c1 = respC1.data;
    const fusedDifficult = respC2List.map((r, idx) =>
      r.data?.difficultSentence?.text ? r.data.difficultSentence : diffPairs[idx].dA
    );
    const diffDecisions = respC2List
      .map((r, idx) => `${diffPairs[idx].dA.id}: ${r.data?.decision || '已核对'}`)
      .join('；');
    const diffImprovements = respC2List.flatMap((r) =>
      Array.isArray(r.data?.keyImprovements) ? r.data.keyImprovements : []
    );

    const reviewSummary: CrossValidationReviewSummary = {
      overallNote: `已完成 ${labelA} 与 ${respB.model} 的 4 项高价值教学资源并行交叉评审与择优融合。`,
      structureDecision: c1?.structureDecision || '已核对并融合思维导图',
      patternsDecision: c1?.patternsDecision || '已核对并融合核心句型',
      quizDecision: c1?.quizDecision || '已核对并融合阅读测验',
      difficultDecision: diffDecisions || '已核对并融合难句三层拆解',
      keyImprovements: [
        ...(Array.isArray(c1?.keyImprovements) ? c1.keyImprovements : []),
        ...diffImprovements,
      ],
    };

    const fused: CrossValidationTeachingBundle = {
      structure: c1?.structure?.root ? c1.structure : params.candidateA.structure,
      patterns: Array.isArray(c1?.patterns) && c1.patterns.length > 0 ? c1.patterns : params.candidateA.patterns,
      readingQuiz:
        Array.isArray(c1?.readingQuiz) && c1.readingQuiz.length > 0 ? c1.readingQuiz : params.candidateA.readingQuiz,
      difficultSentences: fusedDifficult,
    };

    const warnings: string[] = [
      `2+1 交叉验证已完成（${labelA} + ${respB.model} → ${respC1.model} 裁判）：${reviewSummary.overallNote}`,
    ];

    return {
      executed: true,
      providerB: respB.provider,
      modelB: respB.model,
      judgeProvider: respC1.provider,
      judgeModel: respC1.model,
      fused,
      candidateB,
      reviewSummary,
      warnings,
      elapsedMs: Date.now() - t0,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[lessonCrossValidator] 2+1 cross-validation failed, falling back to Candidate A:', msg);
    return {
      executed: false,
      providerB,
      modelB: resolveDefaultModel(providerB),
      judgeProvider: 'deepseek',
      judgeModel: 'deepseek-flash',
      fused: params.candidateA,
      ...(candidateB ? { candidateB } : {}),
      warnings: [`2+1 交叉验证阶段异常（${msg.slice(0, 140)}），已自动回退保留 ${labelA} 结果。`],
      elapsedMs: Date.now() - t0,
    };
  }
}
