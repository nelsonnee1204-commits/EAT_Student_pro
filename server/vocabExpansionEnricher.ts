/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { RawVocabItem } from './astCompiler.ts';
import { generateStructuredJson, listLlmProviderStatuses } from './llmAdapter.ts';

type VocabExpansion = NonNullable<RawVocabItem['expansion']>;

function hasUsableExpansion(exp: RawVocabItem['expansion'] | undefined): boolean {
  if (!exp || typeof exp !== 'object') return false;
  const sim = Array.isArray(exp.similarWords) ? exp.similarWords.length : 0;
  const syn = Array.isArray(exp.synonyms) ? exp.synonyms.length : 0;
  const col = Array.isArray(exp.collocationsList) ? exp.collocationsList.length : 0;
  const fam = Array.isArray(exp.wordFamily?.derivatives) ? exp.wordFamily.derivatives.length : 0;
  return sim + syn + col + fam >= 2;
}

function buildExpansionPrompt(items: RawVocabItem[]): string {
  const compact = items.map((it) => ({
    id: it.id,
    word: it.word,
    pos: it.pos,
    chinese: it.chinese,
    level: it.level,
    exampleSentence: it.exampleSentence,
  }));

  return `You are an expert Chinese K-12 & CET-4/6 English lexicographer.
Generate rich, accurate "expansion" study cards for each vocabulary item below.
Output STRICT valid JSON with a single top-level key "expansions" mapping each item's exact "id" to its expansion object:

{
  "expansions": {
    "voc_example": {
      "similarWords": [
        { "word": "confusable word", "meaning": "简明中文词义", "difference": "1句中文辨析差异" }
      ],
      "synonyms": [
        { "word": "synonym", "meaning": "简明中文词义", "nuance": "1句中文语境/语体差异" }
      ],
      "wordFamily": {
        "root": "root or base form (e.g. strat- / struct)",
        "rootMeaning": "词根中文含义",
        "derivatives": [
          { "word": "derived word", "pos": "adj.", "meaning": "简明中文词义" }
        ]
      },
      "collocationsList": [
        { "phrase": "natural collocation", "translation": "地道中文搭配译文" }
      ]
    }
  }
}

RULES:
- Include EVERY input id as a key under "expansions".
- Provide 2 similarWords (or 1-2 if phrase), 2 synonyms, 2-4 wordFamily derivatives (for phrases, use the core headword's word family), and 2-3 high-frequency collocationsList items.
- Keep explanations concise, student-friendly, and 100% accurate.

Input vocabulary items:
${JSON.stringify(compact, null, 2)}`;
}

/**
 * Ensures every item in `items` has a rich `expansion` object:
 * 1. Inherits existing `expansion` from `existingByVocabId` (lossless preservation).
 * 2. Batch-generates missing `expansion` entries using DeepSeek (`deepseek-chat`) in chunks of 15.
 */
export async function fillMissingVocabExpansions(
  items: RawVocabItem[],
  options: {
    existingByVocabId?: Map<string, RawVocabItem>;
    onProgress?: (message: string) => void;
  } = {}
): Promise<{
  items: RawVocabItem[];
  inheritedCount: number;
  generatedCount: number;
  warnings: string[];
}> {
  const existingMap = options.existingByVocabId || new Map<string, RawVocabItem>();
  let inheritedCount = 0;

  const working = items.map((it) => {
    if (hasUsableExpansion(it.expansion)) {
      return it;
    }
    const prev = existingMap.get(it.id);
    if (prev && hasUsableExpansion(prev.expansion)) {
      inheritedCount += 1;
      return { ...it, expansion: prev.expansion };
    }
    return it;
  });

  const missing = working.filter((it) => !hasUsableExpansion(it.expansion));
  if (missing.length === 0) {
    return { items: working, inheritedCount, generatedCount: 0, warnings: [] };
  }

  const deepseekReady = Boolean(
    listLlmProviderStatuses().find((s) => s.provider === 'deepseek')?.configured
  );
  if (!deepseekReady) {
    return {
      items: working,
      inheritedCount,
      generatedCount: 0,
      warnings: [`未配置 DEEPSEEK_API_KEY，跳过 ${missing.length} 个词条的 expansion 自动补齐。`],
    };
  }

  const CHUNK_SIZE = 15;
  const generatedMap = new Map<string, VocabExpansion>();
  const warnings: string[] = [];

  const chunks: RawVocabItem[][] = [];
  for (let i = 0; i < missing.length; i += CHUNK_SIZE) {
    chunks.push(missing.slice(i, i + CHUNK_SIZE));
  }

  options.onProgress?.(
    `正在用 DeepSeek 补齐 ${missing.length} 个缺失词条的 expansion 词汇拓展（分 ${chunks.length} 批并行）…`
  );

  const results = await Promise.all(
    chunks.map(async (chunk, idx) => {
      try {
        const resp = await generateStructuredJson<{ expansions?: Record<string, VocabExpansion> }>({
          provider: 'deepseek',
          systemInstruction:
            'You are a strict JSON generator for English vocabulary expansion cards. Output valid JSON only.',
          userPrompt: buildExpansionPrompt(chunk),
          jsonObjectMode: true,
          timeoutMs: 90_000,
          label: `vocabExpansion.batch${idx + 1}`,
        });
        return resp.data?.expansions || {};
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`expansion 第 ${idx + 1} 批补齐失败（${msg.slice(0, 100)}）`);
        return {};
      }
    })
  );

  for (const mapObj of results) {
    for (const [k, v] of Object.entries(mapObj)) {
      if (hasUsableExpansion(v)) {
        generatedMap.set(k, v);
      }
    }
  }

  let generatedCount = 0;
  const finalItems = working.map((it) => {
    if (hasUsableExpansion(it.expansion)) return it;
    const gen = generatedMap.get(it.id);
    if (gen) {
      generatedCount += 1;
      return { ...it, expansion: gen };
    }
    return it;
  });

  return {
    items: finalItems,
    inheritedCount,
    generatedCount,
    warnings,
  };
}
