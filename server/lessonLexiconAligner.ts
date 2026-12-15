/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { RawParagraphInput, RawVocabItem } from './astCompiler.ts';

interface SeedEntry {
  vocabId: string;
  lemma: string;
  level: string;
  seedPos?: string;
  seedPhonetic?: string;
  seedChinese?: string;
  aliases?: string[];
  baseLemma?: string;
  baseVocabId?: string;
  mergedInto?: string;
}

interface EnrichedEntry {
  vocabId: string;
  lemma: string;
  level?: string;
  pos?: string;
  phonetic?: string;
  chinese?: string;
  englishDef?: string;
  collocation?: string;
  isPolyphone?: boolean;
  audioFile?: string;
}

interface CoreLexiconRecord {
  vocabId: string;
  lemma: string;
  level: string;
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  isPolyphone?: boolean;
  audioFile?: string;
  baseLemma?: string;
  baseVocabId?: string;
}

interface CoreLexiconIndex {
  byVocabId: Map<string, CoreLexiconRecord>;
  byLemma: Map<string, CoreLexiconRecord>;
  aliasToLemma: Map<string, string>;
  irregularToBase: Map<string, string>;
}

export interface VocabAlignmentReport {
  alignedItems: RawVocabItem[];
  coreMatchedCount: number;
  normalizedEntries: Array<{ from: string; to: string; vocabId: string; method: string }>;
  extendedCandidates: Array<{ word: string; vocabId: string }>;
  warnings: string[];
}

export type LessonTargetLevel = 'auto' | 'none' | '小高' | '初中' | '高中' | '四级' | '六级';
export const DEFAULT_MAX_LESSON_VOCAB_COUNT = 45;
const AUTO_LEVEL_LADDER: Array<Exclude<LessonTargetLevel, 'auto' | 'none'>> = [
  '小高',
  '初中',
  '高中',
  '四级',
  '六级',
];

export interface ProgrammaticVocabExtractionResult {
  targetLevel: LessonTargetLevel;
  requestedTargetLevel?: LessonTargetLevel;
  coreItems: RawVocabItem[];
  extendedCandidates: RawVocabItem[];
  stats: {
    totalScannedTokens: number;
    coreMatchedAboveLevel: number;
    coreFilteredBelowLevel: number;
    phraseMatchedCount: number;
    extendedCandidateCount: number;
  };
  warnings: string[];
}

const VALID_EAT_LEVELS = new Set(['小高', '初中', '高中', '四级', '六级', '扩展']);
const LEVEL_RANK: Record<string, number> = {
  小高: 1,
  初中: 2,
  高中: 3,
  四级: 4,
  六级: 5,
  扩展: 6,
};
const BE_FORMS = new Set(['is', 'am', 'are', 'was', 'were', 'been', 'being']);
const BASIC_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'they', 'will', 'would', 'there',
  'their', 'what', 'about', 'which', 'when', 'make', 'like', 'time', 'just', 'know', 'take',
  'into', 'year', 'your', 'good', 'some', 'could', 'them', 'other', 'than', 'then', 'look',
  'only', 'come', 'over', 'also', 'back', 'after', 'work', 'first', 'well', 'even', 'want',
  'because', 'these', 'give', 'most', 'very', 'much', 'more', 'many', 'such', 'here', 'where',
  'been', 'were', 'does', 'did', 'has', 'had', 'not', 'but', 'are', 'was', 'his', 'her', 'she',
  'him', 'you', 'our', 'out', 'all', 'can', 'who', 'how', 'its', 'one', 'two', 'three', 'don',
  'doesn', 'didn', 'won', 'can', 'isn', 'aren', 'wasn', 'weren',
]);

let cachedIndex: CoreLexiconIndex | null = null;
let cachedRoot = '';

async function readJsonSafe<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

async function loadCoreLexiconIndex(projectRoot: string): Promise<CoreLexiconIndex> {
  if (cachedIndex && cachedRoot === projectRoot) {
    return cachedIndex;
  }

  const seedDir = path.resolve(projectRoot, 'dataset', 'lexicon-seed');
  const byLetterDir = path.resolve(projectRoot, 'dataset', 'lexicon-output', 'by-letter');

  const [coreSeed, phrasesSeed, irregularSeed] = await Promise.all([
    readJsonSafe<{ items?: SeedEntry[] }>(path.join(seedDir, 'eat_core_seed_7071.json')),
    readJsonSafe<{ items?: SeedEntry[] }>(path.join(seedDir, 'eat_phrases_seed.json')),
    readJsonSafe<{ items?: SeedEntry[] }>(path.join(seedDir, 'eat_irregular_seed.json')),
  ]);

  // Optionally overlay enriched pos/phonetic/chinese/englishDef from by-letter output
  const enrichedByVocabId = new Map<string, EnrichedEntry>();
  try {
    const files = await fs.readdir(byLetterDir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));
    const contents = await Promise.all(
      jsonFiles.map((f) => readJsonSafe<EnrichedEntry[]>(path.join(byLetterDir, f)))
    );
    for (const arr of contents) {
      if (!Array.isArray(arr)) continue;
      for (const it of arr) {
        if (it && it.vocabId) {
          enrichedByVocabId.set(String(it.vocabId), it);
        }
      }
    }
  } catch {
    // OK if by-letter doesn't exist in some environments
  }

  const byVocabId = new Map<string, CoreLexiconRecord>();
  const byLemma = new Map<string, CoreLexiconRecord>();
  const aliasToLemma = new Map<string, string>();
  const irregularToBase = new Map<string, string>();

  const registerSeedList = (items: SeedEntry[] | undefined, isIrregularList = false) => {
    if (!Array.isArray(items)) return;
    for (const s of items) {
      if (!s || s.mergedInto || !s.vocabId || !s.lemma) continue;
      const enriched = enrichedByVocabId.get(s.vocabId);
      const rec: CoreLexiconRecord = {
        vocabId: s.vocabId,
        lemma: s.lemma.trim(),
        level: VALID_EAT_LEVELS.has(String(s.level || '')) ? String(s.level) : '高中',
        pos: String(enriched?.pos || s.seedPos || '').trim(),
        phonetic: String(enriched?.phonetic || s.seedPhonetic || '').trim(),
        chinese: String(enriched?.chinese || s.seedChinese || '').trim(),
        englishDef: String(enriched?.englishDef || '').trim(),
        collocation: String(enriched?.collocation || '').trim(),
        ...(enriched?.isPolyphone ? { isPolyphone: true } : {}),
        ...(enriched?.audioFile ? { audioFile: String(enriched.audioFile).trim() } : {}),
        ...(s.baseLemma ? { baseLemma: s.baseLemma.trim() } : {}),
        ...(s.baseVocabId ? { baseVocabId: s.baseVocabId.trim() } : {}),
      };
      byVocabId.set(rec.vocabId.toLowerCase(), rec);
      byLemma.set(rec.lemma.toLowerCase(), rec);

      if (Array.isArray(s.aliases)) {
        for (const a of s.aliases) {
          const cleanAlias = String(a || '').trim().toLowerCase();
          if (cleanAlias && !aliasToLemma.has(cleanAlias)) {
            aliasToLemma.set(cleanAlias, rec.lemma.toLowerCase());
          }
        }
      }
      if (isIrregularList && s.baseLemma) {
        irregularToBase.set(rec.lemma.toLowerCase(), s.baseLemma.trim().toLowerCase());
      }
    }
  };

  registerSeedList(coreSeed?.items, false);
  registerSeedList(phrasesSeed?.items, false);
  registerSeedList(irregularSeed?.items, true);

  cachedIndex = { byVocabId, byLemma, aliasToLemma, irregularToBase };
  cachedRoot = projectRoot;
  return cachedIndex;
}

function generateSingleWordBases(raw: string): string[] {
  const w = raw.toLowerCase().trim();
  if (!w || w.includes(' ')) return [];
  const cands = new Set<string>();

  if (w.endsWith('ies') && w.length > 4) cands.add(`${w.slice(0, -3)}y`);
  if (w.endsWith('es') && w.length > 3) {
    cands.add(w.slice(0, -2));
    cands.add(w.slice(0, -1));
  }
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) {
    cands.add(w.slice(0, -1));
  }
  if (w.endsWith('ied') && w.length > 4) cands.add(`${w.slice(0, -3)}y`);
  if (w.endsWith('ed') && w.length > 4) {
    const stem = w.slice(0, -2);
    cands.add(stem);
    cands.add(`${stem}e`);
    if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      cands.add(stem.slice(0, -1));
    }
  }
  if (w.endsWith('ing') && w.length >= 5) {
    const stem = w.slice(0, -3);
    cands.add(stem);
    cands.add(`${stem}e`);
    if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      cands.add(stem.slice(0, -1));
    }
  }
  if (w.endsWith('ier') && w.length >= 5) {
    cands.add(`${w.slice(0, -3)}y`);
  }
  if (w.endsWith('er') && w.length > 4) {
    cands.add(w.slice(0, -2));
    cands.add(w.slice(0, -1));
  }
  if (w.endsWith('iest') && w.length >= 6) {
    cands.add(`${w.slice(0, -4)}y`);
  }
  if (w.endsWith('est') && w.length > 5) {
    cands.add(w.slice(0, -3));
    cands.add(w.slice(0, -2));
  }

  return Array.from(cands);
}

function resolveToBaseRecord(
  rec: CoreLexiconRecord,
  idx: CoreLexiconIndex
): { record: CoreLexiconRecord; redirectedToBase: boolean } {
  // For lesson vocabulary lists, prefer the base lemma over an IR01..IR02 inflected form
  // (e.g., sank -> sink, taught -> teach, women -> woman) while keeping surfaceForms for highlighting.
  if (rec.baseLemma) {
    const baseRec = idx.byLemma.get(rec.baseLemma.toLowerCase());
    if (baseRec) {
      return { record: baseRec, redirectedToBase: true };
    }
  }
  return { record: rec, redirectedToBase: false };
}

function lookupCoreRecord(
  rawWord: string,
  rawId: string,
  idx: CoreLexiconIndex
): { record: CoreLexiconRecord; method: string } | null {
  const cleanWord = rawWord.trim().toLowerCase().replace(/\s+/g, ' ');
  const cleanId = rawId.trim().toLowerCase();

  // Stage 1: Exact lemma or vocabId hit
  const exactByLemma = cleanWord ? idx.byLemma.get(cleanWord) : undefined;
  if (exactByLemma) {
    const { record, redirectedToBase } = resolveToBaseRecord(exactByLemma, idx);
    return { record, method: redirectedToBase ? 'irregular_to_base' : 'exact' };
  }
  if (cleanId) {
    const exactById = idx.byVocabId.get(cleanId);
    if (exactById) {
      const { record, redirectedToBase } = resolveToBaseRecord(exactById, idx);
      return { record, method: redirectedToBase ? 'irregular_to_base' : 'vocabId' };
    }
  }

  // Stage 2: Alias / irregular_form hit (e.g., "afraid of" -> "be afraid of", "center" -> "centre")
  const aliasedLemma = idx.aliasToLemma.get(cleanWord);
  if (aliasedLemma) {
    const rec = idx.byLemma.get(aliasedLemma);
    if (rec) return { record: rec, method: 'alias' };
  }

  // Stage 3: Multi-word phrase first-word lemmatization (e.g., "consists of" -> "consist of",
  //          "looked for" -> "look for", "was absorbed in" -> "be absorbed in")
  if (cleanWord.includes(' ')) {
    const parts = cleanWord.split(' ');
    const first = parts[0];
    const rest = parts.slice(1).join(' ');

    if (BE_FORMS.has(first)) {
      const bePhrase = `be ${rest}`;
      const hitBe = idx.byLemma.get(bePhrase);
      if (hitBe) return { record: hitBe, method: 'phrase_be_norm' };
      const hitRestAlias = idx.aliasToLemma.get(rest);
      if (hitRestAlias) {
        const rec = idx.byLemma.get(hitRestAlias);
        if (rec) return { record: rec, method: 'phrase_be_alias' };
      }
    }

    const firstBases = new Set<string>(generateSingleWordBases(first));
    const irregBase = idx.irregularToBase.get(first);
    if (irregBase) firstBases.add(irregBase);

    for (const fb of firstBases) {
      const candPhrase = `${fb} ${rest}`;
      const hit = idx.byLemma.get(candPhrase);
      if (hit) return { record: hit, method: 'phrase_head_lemma' };
      const hitAlias = idx.aliasToLemma.get(candPhrase);
      if (hitAlias) {
        const rec = idx.byLemma.get(hitAlias);
        if (rec) return { record: rec, method: 'phrase_head_alias' };
      }
    }
  }

  // Stage 4: Single-word morphological reduction (e.g., "circles" -> "circle", "emerges" -> "emerge")
  if (!cleanWord.includes(' ')) {
    const irregBase = idx.irregularToBase.get(cleanWord);
    if (irregBase) {
      const rec = idx.byLemma.get(irregBase);
      if (rec) return { record: rec, method: 'irregular_to_base' };
    }
    for (const baseCand of generateSingleWordBases(cleanWord)) {
      const rec = idx.byLemma.get(baseCand);
      if (rec) return { record: rec, method: 'morphology' };
      const aliasTarget = idx.aliasToLemma.get(baseCand);
      if (aliasTarget) {
        const aRec = idx.byLemma.get(aliasTarget);
        if (aRec) return { record: aRec, method: 'morphology_alias' };
      }
    }
  }

  return null;
}

/**
 * Aligns LLM-extracted lesson vocabulary items against the authoritative EAT Core Lexicon
 * (7,070 core words + 782 core phrases + 236 irregular forms + aliases):
 * - Core hits are locked to canonical vocabId / lemma / level while preserving article surfaceForms
 *   and contextual expansions.
 * - Non-core items have illegal levels (e.g. "雅思") normalized to "扩展" and are flagged in warnings.
 */
export async function alignLessonVocabWithCoreLexicon(
  rawItems: RawVocabItem[],
  projectRoot: string
): Promise<VocabAlignmentReport> {
  const idx = await loadCoreLexiconIndex(projectRoot);
  const mergedByVocabId = new Map<string, RawVocabItem>();
  const normalizedEntries: VocabAlignmentReport['normalizedEntries'] = [];
  const extendedCandidates: VocabAlignmentReport['extendedCandidates'] = [];
  let coreMatchedCount = 0;

  for (const item of rawItems || []) {
    const origWord = (item.word || '').trim();
    if (!origWord) continue;

    const match = lookupCoreRecord(origWord, item.id || '', idx);
    const baseSurfaces = new Set<string>([
      origWord,
      ...((item.surfaceForms || []).map((s) => String(s || '').trim()).filter(Boolean)),
    ]);

    if (match) {
      const { record, method } = match;
      coreMatchedCount += 1;
      baseSurfaces.add(record.lemma);

      if (origWord.toLowerCase() !== record.lemma.toLowerCase() || (item.id || '').toLowerCase() !== record.vocabId.toLowerCase()) {
        normalizedEntries.push({
          from: origWord,
          to: record.lemma,
          vocabId: record.vocabId,
          method,
        });
      }

      const existing = mergedByVocabId.get(record.vocabId);
      if (existing) {
        existing.surfaceForms = Array.from(new Set([...(existing.surfaceForms || []), ...baseSurfaces]));
        continue;
      }

      mergedByVocabId.set(record.vocabId, {
        ...item,
        id: record.vocabId,
        word: record.lemma,
        level: record.level,
        pos: record.pos || item.pos,
        phonetic: record.phonetic || item.phonetic,
        chinese: item.chinese?.trim() || record.chinese,
        englishDef: item.englishDef?.trim() || record.englishDef,
        collocation: item.collocation?.trim() || record.collocation,
        surfaceForms: Array.from(baseSurfaces),
      });
    } else {
      // Non-core / extended candidate: strictly disallow non-standard levels like "雅思"
      const safeLevel = VALID_EAT_LEVELS.has((item.level || '').trim())
        ? item.level.trim()
        : '扩展';
      const fallbackId = (item.id || '').trim() || `voc_${origWord.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
      extendedCandidates.push({ word: origWord, vocabId: fallbackId });

      const existing = mergedByVocabId.get(fallbackId);
      if (existing) {
        existing.surfaceForms = Array.from(new Set([...(existing.surfaceForms || []), ...baseSurfaces]));
        continue;
      }

      mergedByVocabId.set(fallbackId, {
        ...item,
        id: fallbackId,
        word: origWord,
        level: safeLevel === '扩展' ? '扩展' : '扩展', // Non-core entries always tagged 扩展
        surfaceForms: Array.from(baseSurfaces),
      });
    }
  }

  const warnings: string[] = [];
  if (normalizedEntries.length > 0) {
    const preview = normalizedEntries
      .slice(0, 6)
      .map((n) => `${n.from}→${n.to}`)
      .join('、');
    warnings.push(
      `云字典自动原型归并 ${normalizedEntries.length} 词（${preview}${normalizedEntries.length > 6 ? ' 等' : ''}），原文变形已保留在 surfaceForms。`
    );
  }
  if (extendedCandidates.length > 0) {
    warnings.push(
      `发现 ${extendedCandidates.length} 个非核心词候选（已自动标为「扩展」）：${extendedCandidates.map((c) => c.word).join('、')}。请在工作台决定剔除或用「扩展词快建」入库配音。`
    );
  }

  return {
    alignedItems: Array.from(mergedByVocabId.values()),
    coreMatchedCount,
    normalizedEntries,
    extendedCandidates,
    warnings,
  };
}

function getMasteredRank(targetLevel: LessonTargetLevel): number {
  if (targetLevel === 'none') return 0;
  return LEVEL_RANK[targetLevel] ?? 0;
}

interface SentenceWordToken {
  raw: string;
  lower: string;
  isCapitalized: boolean;
  isSentenceStart: boolean;
}

function tokenizeSentenceWords(sentenceText: string): SentenceWordToken[] {
  const tokens: SentenceWordToken[] = [];
  const regex = /[A-Za-zÀ-ÿ]+(?:['’-][A-Za-zÀ-ÿ]+)*/g;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(sentenceText)) !== null) {
    const raw = match[0];
    // Strip possessive 's / ’s for lookup
    const cleaned = raw.replace(/['’]s$/i, '');
    if (!cleaned) continue;
    tokens.push({
      raw: cleaned,
      lower: cleaned.toLowerCase(),
      isCapitalized: /^[A-Z]/.test(cleaned),
      isSentenceStart: idx === 0,
    });
    idx += 1;
  }
  return tokens;
}

/**
 * Deterministically extracts lesson vocabulary candidates directly from the article text
 * against the authoritative 8,088 EAT Core Lexicon + 195 aliases, filtered by `targetLevel`:
 * - e.g. targetLevel = "初中" excludes all 小高 & 初中 entries, keeping 高中 / 四级 / 六级 / 扩展.
 * - Greedy longest-first phrase scan (5->2 words) runs before single-word scan.
 * - Out-of-syllabus words (excluding obvious mid-sentence proper nouns) are returned in `extendedCandidates`.
 */
export async function extractLessonVocabFromCoreLexicon(
  paragraphs: RawParagraphInput[],
  targetLevel: LessonTargetLevel,
  projectRoot: string,
  maxVocabCount: number = DEFAULT_MAX_LESSON_VOCAB_COUNT
): Promise<ProgrammaticVocabExtractionResult> {
  if (targetLevel === 'auto') {
    const trials: Array<{
      level: Exclude<LessonTargetLevel, 'auto' | 'none'>;
      res: ProgrammaticVocabExtractionResult;
    }> = [];
    for (const lvl of AUTO_LEVEL_LADDER) {
      const res = await extractLessonVocabAtFixedLevel(paragraphs, lvl, projectRoot, maxVocabCount, true);
      trials.push({ level: lvl, res });
    }
    const chosen =
      trials.find((t) => t.res.coreItems.length <= maxVocabCount) || trials[trials.length - 1];
    const ladderSummary = trials.map((t) => `${t.level} ${t.res.coreItems.length}`).join(' / ');
    return {
      ...chosen.res,
      requestedTargetLevel: 'auto',
      warnings: [
        `智能学段判定：自动匹配目标学段「${chosen.level}」（核心生词 ${chosen.res.coreItems.length} 词 ≤ ${maxVocabCount} 词上限；各档试算：${ladderSummary}）。`,
        ...chosen.res.warnings,
      ],
    };
  }
  return extractLessonVocabAtFixedLevel(paragraphs, targetLevel, projectRoot, maxVocabCount, false);
}

async function extractLessonVocabAtFixedLevel(
  paragraphs: RawParagraphInput[],
  targetLevel: Exclude<LessonTargetLevel, 'auto'>,
  projectRoot: string,
  maxVocabCount: number,
  skipOverflowCheck: boolean
): Promise<ProgrammaticVocabExtractionResult> {
  const idx = await loadCoreLexiconIndex(projectRoot);
  const masteredRank = getMasteredRank(targetLevel);

  const coreMap = new Map<string, RawVocabItem>();
  const extendedMap = new Map<string, RawVocabItem>();
  const filteredBelowSet = new Set<string>();
  let totalScannedTokens = 0;
  let phraseMatchedCount = 0;

  const sentences = paragraphs.flatMap((p) => p.sentences || []);

  for (const sent of sentences) {
    const tokens = tokenizeSentenceWords(sent.text || '');
    totalScannedTokens += tokens.length;
    const consumed = new Array<boolean>(tokens.length).fill(false);

    // Step 1: Greedy longest-first phrase match (5 -> 2 words)
    for (let i = 0; i < tokens.length; i++) {
      if (consumed[i]) continue;
      for (let len = Math.min(5, tokens.length - i); len >= 2; len--) {
        if (consumed.slice(i, i + len).some(Boolean)) continue;
        const surfaceSpan = tokens
          .slice(i, i + len)
          .map((t) => t.raw)
          .join(' ');
        const match = lookupCoreRecord(surfaceSpan, '', idx);
        if (match && match.record.lemma.includes(' ')) {
          const rec = match.record;
          const rank = LEVEL_RANK[rec.level] ?? 3;
          for (let k = i; k < i + len; k++) consumed[k] = true;

          if (rank <= masteredRank) {
            filteredBelowSet.add(rec.vocabId);
          } else {
            const existing = coreMap.get(rec.vocabId);
            if (existing) {
              existing.surfaceForms = Array.from(
                new Set([...(existing.surfaceForms || []), surfaceSpan, rec.lemma])
              );
            } else {
              phraseMatchedCount += 1;
              coreMap.set(rec.vocabId, {
                id: rec.vocabId,
                word: rec.lemma,
                phonetic: rec.phonetic || '',
                pos: rec.pos || 'phrase',
                chinese: rec.chinese || '',
                englishDef: rec.englishDef || '',
                collocation: rec.collocation || '',
                exampleSentence: sent.text.trim(),
                level: rec.level,
                ...(rec.isPolyphone ? { isPolyphone: true } : {}),
                ...(rec.audioFile ? { audioFile: rec.audioFile } : {}),
                surfaceForms: Array.from(new Set([surfaceSpan, rec.lemma])),
              });
            }
          }
          break;
        }
      }
    }

    // Step 2: Single-word scan for unconsumed tokens
    for (let i = 0; i < tokens.length; i++) {
      if (consumed[i]) continue;
      const tok = tokens[i];
      if (tok.lower.length < 3) continue;
      if (BASIC_STOPWORDS.has(tok.lower)) continue;

      const match = lookupCoreRecord(tok.raw, '', idx);
      if (match) {
        const rec = match.record;
        const rank = LEVEL_RANK[rec.level] ?? 3;
        if (rank <= masteredRank) {
          filteredBelowSet.add(rec.vocabId);
          continue;
        }
        const existing = coreMap.get(rec.vocabId);
        if (existing) {
          existing.surfaceForms = Array.from(
            new Set([...(existing.surfaceForms || []), tok.raw, rec.lemma])
          );
        } else {
          coreMap.set(rec.vocabId, {
            id: rec.vocabId,
            word: rec.lemma,
            phonetic: rec.phonetic || '',
            pos: rec.pos || 'n.',
            chinese: rec.chinese || '',
            englishDef: rec.englishDef || '',
            collocation: rec.collocation || '',
            exampleSentence: sent.text.trim(),
            level: rec.level,
            ...(rec.isPolyphone ? { isPolyphone: true } : {}),
            ...(rec.audioFile ? { audioFile: rec.audioFile } : {}),
            surfaceForms: Array.from(new Set([tok.raw, rec.lemma])),
          });
        }
      } else {
        // Out-of-syllabus candidate: skip contractions, obvious mid-sentence proper nouns & very short tokens
        if (tok.lower.length < 4) continue;
        if (/['’](?:t|re|ve|ll|d|m|s)$/i.test(tok.lower)) continue;
        if (tok.isCapitalized && !tok.isSentenceStart) continue;
        if (BASIC_STOPWORDS.has(tok.lower)) continue;
        // Skip hyphenated tokens whose parts are all mastered core words? Keep real compounds like "self-reinforcing"
        const vocabId = `voc_${tok.lower.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
        const existing = extendedMap.get(vocabId);
        if (existing) {
          existing.surfaceForms = Array.from(new Set([...(existing.surfaceForms || []), tok.raw]));
        } else {
          extendedMap.set(vocabId, {
            id: vocabId,
            word: tok.lower,
            phonetic: '',
            pos: 'n.',
            chinese: '',
            englishDef: '',
            collocation: '',
            exampleSentence: sent.text.trim(),
            level: '扩展',
            surfaceForms: [tok.raw],
          });
        }
      }
    }
  }

  const coreItems = Array.from(coreMap.values());
  // Deduplicate simple plurals inside extendedCandidates (e.g. methodologies -> methodology)
  const extByWord = new Map<string, RawVocabItem>();
  for (const item of extendedMap.values()) {
    extByWord.set(item.word.toLowerCase(), item);
  }
  const dedupedExtended: RawVocabItem[] = [];
  for (const item of extendedMap.values()) {
    const w = item.word.toLowerCase();
    const singularCand = w.endsWith('ies') && w.length > 4
      ? `${w.slice(0, -3)}y`
      : w.endsWith('s') && !w.endsWith('ss') && w.length > 4
        ? w.slice(0, -1)
        : '';
    if (singularCand && extByWord.has(singularCand)) {
      const target = extByWord.get(singularCand)!;
      target.surfaceForms = Array.from(new Set([...(target.surfaceForms || []), ...(item.surfaceForms || [])]));
      continue;
    }
    dedupedExtended.push(item);
  }
  const extendedCandidates = dedupedExtended;
  const warnings: string[] = [];

  if (targetLevel !== 'none') {
    warnings.push(
      `已按目标学段「${targetLevel}」自动过滤 ≤${targetLevel} 的 ${filteredBelowSet.size} 个已掌握词，精准提取出 ${coreItems.length} 个核心生词（含 ${phraseMatchedCount} 个词组）与 ${extendedCandidates.length} 个超纲扩展候选。`
    );
    if (!skipOverflowCheck && coreItems.length > maxVocabCount) {
      const curIdx = AUTO_LEVEL_LADDER.indexOf(targetLevel);
      if (curIdx >= 0 && curIdx < AUTO_LEVEL_LADDER.length - 1) {
        let recLevel: Exclude<LessonTargetLevel, 'auto' | 'none'> = AUTO_LEVEL_LADDER[AUTO_LEVEL_LADDER.length - 1];
        let recCount = coreItems.length;
        for (let j = curIdx + 1; j < AUTO_LEVEL_LADDER.length; j++) {
          const candLvl = AUTO_LEVEL_LADDER[j];
          const trial = await extractLessonVocabAtFixedLevel(paragraphs, candLvl, projectRoot, maxVocabCount, true);
          recLevel = candLvl;
          recCount = trial.coreItems.length;
          if (recCount <= maxVocabCount) break;
        }
        warnings.push(
          `⚠️ 当前学段「${targetLevel}」提取生词 ${coreItems.length} 词，超过每课 ≤${maxVocabCount} 词建议上限，建议提升目标学段至「${recLevel}」（约 ${recCount} 词）或改用「智能匹配 (auto)」。`
        );
      }
    }
  }
  if (extendedCandidates.length > 0) {
    warnings.push(
      `超纲扩展候选（${extendedCandidates.length} 词，均标为「扩展」）：${extendedCandidates.slice(0, 12).map((c) => c.word).join('、')}${extendedCandidates.length > 12 ? ' 等' : ''}。`
    );
  }

  return {
    targetLevel,
    coreItems,
    extendedCandidates,
    stats: {
      totalScannedTokens,
      coreMatchedAboveLevel: coreItems.length,
      coreFilteredBelowLevel: filteredBelowSet.size,
      phraseMatchedCount,
      extendedCandidateCount: extendedCandidates.length,
    },
    warnings,
  };
}
