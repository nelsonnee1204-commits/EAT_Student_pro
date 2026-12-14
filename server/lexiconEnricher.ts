/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThinkingLevel, Type, type Schema } from '@google/genai';
import {
  extractArrayFromParsed,
  generateStructuredJson,
  type LlmProviderId,
  type LlmTokenUsage,
} from './llmAdapter.ts';

export const LEXICON_PROMPT_VERSION = 'v2.1'

const CEFR_LEVELS = ['PRE_A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

export interface LexiconSeedItem {
  clientItemId: string;
  sourceRowNumbers?: number[];
  rawWords?: string[];
  rawWord: string;
  lemma: string;
  vocabId: string;
  displayWord: string;
  seedPos: string;
  seedPhonetic: string;
  seedChinese: string;
  level: string;
  examLevel?: string;
  dictTier: 'core' | 'extended';
  isCoreDict: boolean;
  isPolyphoneHint: boolean;
  aliases: string[];
  sourceTag?: string;
  needsLlmEnrich?: boolean;
  hasLegacyIpa?: boolean;
}

export interface LexiconEnrichedItem {
  clientItemId: string;
  vocabId: string;
  lemma: string;
  level: string;
  cefrLevel?: CefrLevel;
  isPolyphone: boolean;
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  audioFile: string;
  aliases?: string[];
}

export interface LexiconQaIssue {
  clientItemId: string;
  lemma: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export interface EnrichBatchResult {
  items: LexiconEnrichedItem[];
  warnings: LexiconQaIssue[];
  failures: Array<{
    seed: LexiconSeedItem;
    issues: LexiconQaIssue[];
    error?: string;
  }>;
  usage: LlmTokenUsage;
  provider: LlmProviderId;
  model: string;
  splitCount: number;
}

const CIRCULAR_DEF_EXEMPT = new Set([
  'a', 'an', 'the', 'as', 'at', 'be', 'by', 'do', 'for', 'go', 'he', 'i', 'if',
  'in', 'is', 'it', 'me', 'my', 'no', 'of', 'on', 'or', 'so', 'to', 'up', 'us', 'we',
  'can', 'one', 'not', 'who', 'you', 'are', 'and', 'but', 'has', 'had', 'may',
]);

const CASE_COLLISION_PROPER = new Set(['china', 'march', 'may', 'mercury']);

export const LEXICON_SYSTEM_INSTRUCTION = `你是一名服务中国 K-12 及大学四六级学生的权威英汉学习词典总编。
请严格根据我提供的输入 JSON 词表条目，为每一个词条生成并校准「云字典核心 7 字段」，并严格以合法 JSON 数组输出，数组长度与顺序必须与输入 100% 一致。

【必须严格遵守的 7 条编辑规范】

1. 锚点不可篡改：
   - 每个输出对象必须原样保留输入中的 "clientItemId"、"vocabId"、"lemma"、"level"，严禁修改或漏掉任何一条。

2. 真多音词（isPolyphone）与“同音跨词性”的严格边界：
   - 只有【拼写相同但读音不同（音标不同）】的词，才设 "isPolyphone": true（例如 lead /liːd/|/led/、wind /wɪnd/|/waɪnd/、present /ˈpreznt/|/prɪˈzent/、record /ˈrekɔːrd/|/rɪˈkɔːrd/、live /lɪv/|/laɪv/、close /kloʊz/|/kloʊs/、desert /ˈdezərt/|/dɪˈzɜːrt/、permit /pərˈmɪt/|/ˈpɜːrmɪt/、content /ˈkɑːntent/|/kənˈtent/、object /ˈɑːbdʒɪkt/|/əbˈdʒekt/、tear /tɪr/|/ter/、minute /ˈmɪnɪt/|/maɪˈnuːt/、used /juːzd/|/juːst/ 等）。
   - 【重要纠偏】：输入中的 seedPhonetic 来自旧教材原表，其中部分多音词存在音标串行或缺失。必须以真实标准美式英语读音为准予以纠正，不可盲从错误音标。
   - 若某词多个义项/词性【读音完全相同】（例如 bear 熊/容忍、fair 公平/集市、flat 平的/公寓、fine 美好的/罚款、well 井/好地），即使有多个词性，也必须保持 "isPolyphone": false，将词性用英文斜杠合并（如 "n./v."），中文用空格分隔各词性，只保留 1 组字段和 1 个音频文件名。

3. 多音词 '|' 对齐硬规则与词性（pos）规范：
   - 当 isPolyphone = true 时，"pos"、"phonetic"、"chinese"、"englishDef"、"collocation"、"audioFile" 六个字段必须使用英文竖线 "|" 分隔，且各字段拆分后的段数必须严格相等（均为 2 段，顺序一一对应）！
   - 多音词 "audioFile" 格式固定为："<vocabId>.mp3|<vocabId>-2.mp3"；单音词固定为 "<vocabId>.mp3"。
   - 仅当两音各自在当前阶段课标/四六级均有明确常用义项时拆多音；若如 row 原表中文只收录了同音义项，保持 "isPolyphone": false 合并输出，切勿生造冷僻异音。
   - 【短语词性统一】：凡 seedPos 为 "phrase" 的固定短语（如 according to、a lot of 等），"pos" 一律统一输出 "phrase"，严禁输出 "phr." 或 "prep."；复合名词（如 kung fu、ice cream）可保持 "n."；单词词性按标准缩写（n. / v. / adj. / adv. / prep. / conj. / pron. / num. / art. / int. / aux.v.），同音多词性用 "/" 连接（如 "n./v."）。

4. 现代标准美式音标（phonetic）：
   - 一律采用现代标准美式国际音标（契合美式主词标准），并用双斜杠包裹（例如 "/ˈkʌlər/"、"/ˈbrɪtɪʃ/"、"/ˈɑːbdʒɪkt/"）。
   - 严禁出现旧式符号 "∫"、"(ː)" 或无斜杠音标；缩写词与合成词（如 "a.m."、"AI"、"Wi-Fi"、"T-shirt"）须给出完整真实读音音标。

5. 中文释义（chinese）：
   - 若输入提供了非空 seedChinese，不得丢失原表核心义项；大小写专名碰撞词（如 china / march / may / mercury）必须在释义中保留首字母大写专有标注（如 "[China] 中国"、"[May] 五月"、"[March] 三月"、"[Mercury] 水星"）；若 seedChinese 为空，请按当前学段补全准确常用的核心义项。
   - 排版统一为简洁词典体：词性缩写 + 空格 + 核心义项（同词性多义项用中文分号 "；" 分隔，不同词性用空格分隔），如 "n. 颜色；颜料 v. 给…着色"。

6. 英文释义（englishDef）、核心搭配（collocation）与适龄例句（exampleSentence）：
   - englishDef：简明地道的学习者词典英文释义（动词用 "to do..." 风格），严禁出现目标词 lemma 本身造成循环定义（极简虚词如 a/an/the 除外）；多音词按读音组用英文竖线 "|" 分隔。
   - collocation：1~2 个地道高频核心搭配（每个 2~5 个英文词），同组多个搭配用英文分号分隔，多音词的不同组用英文竖线 "|" 分隔。
   - exampleSentence：用 8~14 个英文词写出 1 句自然地道、贴合输入 "level"（小高 / 初中 / 高中 / 四级 / 六级）学生认知水平的英文例句，必须包含目标词或其合理屈折形式。
     * 【单义自然原则】：例句只需自然呈现该词最常用的 1 个核心义项（若 seedChinese 非空，优先选用其中最符合当前学段的第 1 个常用核心义项；若为空或第 1 义项偏专名/冷僻，则选当前学段最地道高频的 1 个核心义项）。
     * 【严禁硬塞双义】：严禁为了覆盖多音或多义而在同一句话里强行拼凑两个不相关的词义。

7. 输出 JSON 对象严格包含以下 12 个必填键：
clientItemId, vocabId, lemma, level, isPolyphone, pos, phonetic, chinese, englishDef, collocation, exampleSentence, audioFile。
可选 cefrLevel 表示主教学义项的参考级别，仅允许 PRE_A1 / A1 / A2 / B1 / B2 / C1 / C2。有可靠依据时提供，否则省略；不可从 EAT 学段或考试等级换算。
禁止输出 definitionChinese、displayWord、examLevel、dictTier、isCoreDict、aliases；别名由清洗后的种子清单补回。`;

export const LEXICON_BATCH_RESPONSE_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      clientItemId: { type: Type.STRING },
      vocabId: { type: Type.STRING },
      lemma: { type: Type.STRING },
      level: { type: Type.STRING },
      cefrLevel: { type: Type.STRING, enum: [...CEFR_LEVELS] },
      isPolyphone: { type: Type.BOOLEAN },
      pos: { type: Type.STRING },
      phonetic: { type: Type.STRING },
      chinese: { type: Type.STRING },
      englishDef: { type: Type.STRING },
      collocation: { type: Type.STRING },
      exampleSentence: { type: Type.STRING },
      audioFile: { type: Type.STRING },
    },
    required: [
      'clientItemId',
      'vocabId',
      'lemma',
      'level',
      'isPolyphone',
      'pos',
      'phonetic',
      'chinese',
      'englishDef',
      'collocation',
      'exampleSentence',
      'audioFile',
    ],
  },
};

export function buildLexiconPromptForSeeds(
  seeds: LexiconSeedItem[],
  retryFeedback?: string
): string {
  const compactSeeds = seeds.map((s) => ({
    clientItemId: s.clientItemId,
    vocabId: s.vocabId,
    lemma: s.lemma,
    displayWord: s.displayWord,
    level: s.level,
    isPolyphoneHint: s.isPolyphoneHint,
    seedPos: s.seedPos,
    seedPhonetic: s.seedPhonetic,
    seedChinese: s.seedChinese,
  }));

  const parts = [
    `请为以下 ${compactSeeds.length} 个词条生成符合规范的 JSON 数组（12 个必填字段及可选 cefrLevel，顺序与输入严格一一对应）：`,
  ];
  if (retryFeedback) {
    parts.push(`【上次输出校验纠偏提示】：${retryFeedback}`);
  }
  parts.push(JSON.stringify(compactSeeds, null, 2));
  return parts.join('\n\n');
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeEnrichedItem(
  seed: LexiconSeedItem,
  raw: Partial<LexiconEnrichedItem>
): LexiconEnrichedItem {
  const isPolyphone = Boolean(raw.isPolyphone);
  const rawAudio = String(raw.audioFile || '').trim();
  const ipaParts = String(raw.phonetic || '').split('|').map((s) => s.trim()).filter(Boolean);
  const segCount = isPolyphone ? Math.max(2, ipaParts.length) : 1;
  const expectedAudio = isPolyphone
    ? [
        `${seed.vocabId}.mp3`,
        ...Array.from({ length: segCount - 1 }, (_, i) => `${seed.vocabId}-${i + 2}.mp3`),
      ].join('|')
    : `${seed.vocabId}.mp3`;

  const aliases = Array.isArray(seed.aliases)
    ? Array.from(new Set(seed.aliases.map((a) => String(a).trim()).filter(Boolean)))
    : [];

  return {
    clientItemId: seed.clientItemId,
    vocabId: seed.vocabId,
    lemma: seed.lemma,
    level: seed.level,
    ...(raw.cefrLevel && CEFR_LEVELS.includes(raw.cefrLevel) ? { cefrLevel: raw.cefrLevel } : {}),
    isPolyphone,
    pos: String(raw.pos || '').trim(),
    phonetic: String(raw.phonetic || '').trim(),
    chinese: String(raw.chinese || '').trim(),
    englishDef: String(raw.englishDef || '').trim(),
    collocation: String(raw.collocation || '').trim(),
    exampleSentence: String(raw.exampleSentence || '').trim(),
    // Normalize audioFile deterministically if model keeps matching structure
    audioFile: rawAudio || expectedAudio,
    ...(aliases.length > 0 ? { aliases } : {}),
  };
}

export function validateEnrichedLexiconBatch(
  seeds: LexiconSeedItem[],
  rawItems: Partial<LexiconEnrichedItem>[],
  legacyFixture = false
): {
  validItems: LexiconEnrichedItem[];
  errors: LexiconQaIssue[];
  warnings: LexiconQaIssue[];
  perSeedErrors: Map<string, LexiconQaIssue[]>;
} {
  const errors: LexiconQaIssue[] = [];
  const warnings: LexiconQaIssue[] = [];
  const perSeedErrors = new Map<string, LexiconQaIssue[]>();

  const pushIssue = (issue: LexiconQaIssue) => {
    if (issue.severity === 'error') {
      errors.push(issue);
      const list = perSeedErrors.get(issue.clientItemId) || [];
      list.push(issue);
      perSeedErrors.set(issue.clientItemId, list);
    } else {
      warnings.push(issue);
    }
  };

  const byClientId = new Map<string, Partial<LexiconEnrichedItem>>();
  const byLemma = new Map<string, Partial<LexiconEnrichedItem>>();
  for (const item of rawItems) {
    if (item && typeof item === 'object') {
      if (item.clientItemId) byClientId.set(String(item.clientItemId), item);
      if (item.lemma) byLemma.set(String(item.lemma).toLowerCase(), item);
    }
  }

  const validItems: LexiconEnrichedItem[] = [];

  for (let i = 0; i < seeds.length; i++) {
    const seed = seeds[i];
    const raw =
      byClientId.get(seed.clientItemId) ||
      byLemma.get(seed.lemma.toLowerCase()) ||
      (rawItems.length === seeds.length ? rawItems[i] : undefined);

    if (!raw || typeof raw !== 'object') {
      pushIssue({
        clientItemId: seed.clientItemId,
        lemma: seed.lemma,
        severity: 'error',
        code: 'MISSING_ITEM',
        message: `输出中缺少词条 ${seed.lemma} (${seed.clientItemId})`,
      });
      continue;
    }

    if (raw.clientItemId && raw.clientItemId !== seed.clientItemId) {
      pushIssue({
        clientItemId: seed.clientItemId,
        lemma: seed.lemma,
        severity: 'error',
        code: 'ANCHOR_MISMATCH',
        message: `clientItemId 不匹配: expected ${seed.clientItemId}, got ${raw.clientItemId}`,
      });
    }
    if (raw.vocabId && raw.vocabId !== seed.vocabId) {
      pushIssue({
        clientItemId: seed.clientItemId,
        lemma: seed.lemma,
        severity: 'error',
        code: 'VOCAB_ID_MISMATCH',
        message: `vocabId 不匹配: expected ${seed.vocabId}, got ${raw.vocabId}`,
      });
    }
    if (raw.lemma && raw.lemma !== seed.lemma) {
      pushIssue({
        clientItemId: seed.clientItemId,
        lemma: seed.lemma,
        severity: 'error',
        code: 'LEMMA_MISMATCH',
        message: `lemma 不匹配: expected ${seed.lemma}, got ${raw.lemma}`,
      });
    }

    const item = normalizeEnrichedItem(seed, raw);

    if (!item.pos || !item.phonetic || !item.chinese || !item.englishDef || !item.collocation || !item.exampleSentence) {
      pushIssue({
        clientItemId: seed.clientItemId,
        lemma: seed.lemma,
        severity: 'error',
        code: 'EMPTY_REQUIRED_FIELD',
        message: `存在必填字段为空`,
      });
    }

    // Phrase POS rule (compound nouns like "kung fu" have seedPos='n.' and stay 'n.')
    if (seed.seedPos === 'phrase' && item.pos !== 'phrase') {
      pushIssue({
        clientItemId: seed.clientItemId,
        lemma: seed.lemma,
        severity: 'error',
        code: 'PHRASE_POS_NOT_UNIFIED',
        message: `短语 "${seed.lemma}" 的 pos 必须为 "phrase"，实际为 "${item.pos}"`,
      });
    }

    // Polyphone alignment check
    if (item.isPolyphone) {
      const alignedFields = [item.pos, item.phonetic, item.chinese, item.audioFile];
      if (!legacyFixture) alignedFields.push(item.englishDef, item.collocation);
      if (alignedFields.some((field) => field.split('|').length !== 2 || field.split('|').some((part) => !part.trim()))) {
        pushIssue({
          clientItemId: seed.clientItemId,
          lemma: seed.lemma,
          severity: 'error',
          code: 'POLYPHONE_PIPE_MISMATCH',
          message: '多音词的词性、音标、释义、搭配和音频须用 | 对齐两个读音组',
        });
      }
      item.audioFile = `${seed.vocabId}.mp3|${seed.vocabId}-2.mp3`;
    } else {
      if (item.pos.includes('|') || item.phonetic.includes('|') || item.chinese.includes('|') || item.englishDef.includes('|') || item.collocation.includes('|')) {
        pushIssue({
          clientItemId: seed.clientItemId,
          lemma: seed.lemma,
          severity: 'error',
          code: 'UNEXPECTED_PIPE_IN_MONOPHONE',
          message: `isPolyphone=false 时禁止出现 '|' 分隔符`,
        });
      }
      if (item.audioFile !== `${seed.vocabId}.mp3`) {
        item.audioFile = `${seed.vocabId}.mp3`;
      }
    }

    // IPA format check
    const ipaSegments = item.phonetic.split('|').map((s) => s.trim());
    for (const seg of ipaSegments) {
      if (!seg.startsWith('/') || !seg.endsWith('/') || seg.length < 3 || seg.includes('∫') || seg.includes('(ː)')) {
        pushIssue({
          clientItemId: seed.clientItemId,
          lemma: seed.lemma,
          severity: 'error',
          code: 'INVALID_IPA_FORMAT',
          message: `音标格式不合规范（需 /.../ 包裹且禁含 ∫ 或 (ː)）："${item.phonetic}"`,
        });
        break;
      }
    }

    // Case-collision proper noun check
    if (CASE_COLLISION_PROPER.has(seed.lemma)) {
      const capTag = `[${seed.lemma[0].toUpperCase()}${seed.lemma.slice(1)}]`;
      if (!item.chinese.includes(capTag)) {
        pushIssue({
          clientItemId: seed.clientItemId,
          lemma: seed.lemma,
          severity: 'error',
          code: 'MISSING_PROPER_TAG',
          message: `大小写专名碰撞词必须在 chinese 中保留 "${capTag}"`,
        });
      }
    }

    // Circular English definition check
    const lowerLemma = seed.lemma.toLowerCase();
    if (!seed.lemma.includes(' ') && lowerLemma.length >= 3 && !CIRCULAR_DEF_EXEMPT.has(lowerLemma)) {
      const circularRegex = new RegExp(`\\b${escapeRegex(lowerLemma)}\\b`, 'i');
      if (circularRegex.test(item.englishDef)) {
        pushIssue({
          clientItemId: seed.clientItemId,
          lemma: seed.lemma,
          severity: 'error',
          code: 'CIRCULAR_ENGLISH_DEF',
          message: `englishDef 出现目标词本身 "${seed.lemma}" 构成循环释义`,
        });
      }
    }

    // Example sentence length check (warning outside 8-14, error only if empty or < 4 words)
    const wc = item.exampleSentence.split(/\s+/).filter(Boolean).length;
    if (wc < 5 || wc > 22) {
      pushIssue({
        clientItemId: seed.clientItemId,
        lemma: seed.lemma,
        severity: 'error',
        code: 'EXAMPLE_LENGTH_EXTREME',
        message: `例句词数极端异常 (${wc} words): "${item.exampleSentence}"`,
      });
    } else if (wc < 8 || wc > 14) {
      pushIssue({
        clientItemId: seed.clientItemId,
        lemma: seed.lemma,
        severity: 'warning',
        code: 'EXAMPLE_LENGTH_SOFT_RANGE',
        message: `例句词数 (${wc}) 超出建议 8–14 词区间`,
      });
    }

    validItems.push(item);
  }

  return { validItems, errors, warnings, perSeedErrors };
}

function addUsage(a: LlmTokenUsage, b: LlmTokenUsage): LlmTokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

export async function enrichSeedBatchResilient(
  seeds: LexiconSeedItem[],
  options: {
    provider?: LlmProviderId;
    model?: string;
    label: string;
    thinkingLevel?: ThinkingLevel;
  }
): Promise<EnrichBatchResult> {
  const provider = options.provider || 'gemini';
  const model = options.model || (provider === 'gemini' ? 'gemini-4-hydrogen' : 'deepseek-chat');
  let totalUsage: LlmTokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  let splitCount = 0;

  async function runSlice(
    slice: LexiconSeedItem[],
    sliceLabel: string,
    retryFeedback?: string
  ): Promise<{
    items: LexiconEnrichedItem[];
    warnings: LexiconQaIssue[];
    failures: EnrichBatchResult['failures'];
  }> {
    try {
      const resp = await generateStructuredJson<unknown>({
        provider,
        model,
        systemInstruction: LEXICON_SYSTEM_INSTRUCTION,
        userPrompt: buildLexiconPromptForSeeds(slice, retryFeedback),
        responseSchema: provider === 'gemini' ? LEXICON_BATCH_RESPONSE_SCHEMA : undefined,
        thinkingLevel: options.thinkingLevel ?? ThinkingLevel.LOW,
        timeoutMs: Math.max(60_000, slice.length * 4_500),
        label: sliceLabel,
      });
      totalUsage = addUsage(totalUsage, resp.usage);

      const rawArray = extractArrayFromParsed<Partial<LexiconEnrichedItem>>(resp.data, sliceLabel);
      const validation = validateEnrichedLexiconBatch(slice, rawArray);

      if (validation.errors.length === 0) {
        return {
          items: validation.validItems,
          warnings: validation.warnings,
          failures: [],
        };
      }

      // If batch > 1, bisect cleanly so good items survive and bad slice isolates fast
      if (slice.length > 1) {
        splitCount += 1;
        const mid = Math.ceil(slice.length / 2);
        const left = await runSlice(slice.slice(0, mid), `${sliceLabel}.L`);
        const right = await runSlice(slice.slice(mid), `${sliceLabel}.R`);
        return {
          items: [...left.items, ...right.items],
          warnings: [...left.warnings, ...right.warnings],
          failures: [...left.failures, ...right.failures],
        };
      }

      // Single item failed validation: retry once with explicit feedback
      const singleSeed = slice[0];
      const errSummary = validation.errors.map((e) => `${e.code}: ${e.message}`).join('; ');
      if (!retryFeedback) {
        return await runSlice(slice, `${sliceLabel}.retry`, errSummary);
      }

      return {
        items: [],
        warnings: validation.warnings,
        failures: [
          {
            seed: singleSeed,
            issues: validation.errors,
            error: errSummary,
          },
        ],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const causeMsg =
        err instanceof Error && (err as Error & { cause?: unknown }).cause
          ? String((err as Error & { cause?: unknown }).cause)
          : '';
      const fullErrText = `${msg} ${causeMsg}`;
      const isSystemicError =
        /fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|ConnectTimeoutError|API_KEY_INVALID|PERMISSION_DENIED|UNAVAILABLE|RESOURCE_EXHAUSTED|\b(401|403|429|503)\b/i.test(
          fullErrText
        );

      if (isSystemicError) {
        throw new Error(fullErrText.trim());
      }

      if (slice.length > 1) {
        splitCount += 1;
        const mid = Math.ceil(slice.length / 2);
        const left = await runSlice(slice.slice(0, mid), `${sliceLabel}.L`);
        const right = await runSlice(slice.slice(mid), `${sliceLabel}.R`);
        return {
          items: [...left.items, ...right.items],
          warnings: [...left.warnings, ...right.warnings],
          failures: [...left.failures, ...right.failures],
        };
      }

      return {
        items: [],
        warnings: [],
        failures: [
          {
            seed: slice[0],
            issues: [
              {
                clientItemId: slice[0].clientItemId,
                lemma: slice[0].lemma,
                severity: 'error',
                code: 'LLM_CALL_OR_PARSE_ERROR',
                message: msg,
              },
            ],
            error: msg,
          },
        ],
      };
    }
  }

  const out = await runSlice(seeds, options.label);
  return {
    items: out.items,
    warnings: out.warnings,
    failures: out.failures,
    usage: totalUsage,
    provider,
    model,
    splitCount,
  };
}
