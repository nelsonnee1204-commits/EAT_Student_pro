/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ArticleAST,
  AudioTimeline,
  Cloze,
  DifficultSentence,
  ParagraphNode,
  Pattern,
  ReadingQuiz,
  SemanticMark,
  SentenceNode,
  SentenceTranslation,
  SentenceTranslations,
  Structure,
  StructureNode,
  TextNode,
  ThreeLayerAnalysis,
  ThreeLayerSegment,
} from '../src/contracts/backend/contentSchema.ts';
import {
  validateArticleAST,
  validateAudioTimeline,
  validateSentenceTranslations,
} from '../src/contracts/backend/contentSchema.ts';
import { estimateNarrationDurationMs } from '../src/utils/narrationSpeech.ts';

export interface RawParagraphInput {
  id: string;
  structureRole: string;
  sentences: { id: string; text: string }[];
}

export interface RawVocabItem {
  id: string;
  word: string;
  phonetic: string;
  pos: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  level: string;
  isPolyphone?: boolean;
  audioFile?: string;
  surfaceForms?: string[];
  expansion?: {
    similarWords?: { word: string; meaning: string; difference: string }[];
    synonyms?: { word: string; meaning: string; nuance: string }[];
    wordFamily?: {
      root: string;
      rootMeaning: string;
      derivatives: { word: string; pos: string; meaning: string }[];
    };
    collocationsList?: { phrase: string; translation: string }[];
  };
}

export function toKebabArticleId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || `article-${Date.now().toString(36)}`;
}

export function toFolderName(title: string): string {
  const words = title
    .replace(/[^a-zA-Z0-9\s_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.join('_').slice(0, 64) || 'Article_Mock';
}

export function sanitizeVocabId(rawId: string, word: string): string {
  const baseSource = (rawId || word)
    .toLowerCase()
    .replace(/^voc_/, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `voc_${baseSource || 'term'}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const IRREGULAR_SURFACE_FORMS: Record<string, string[]> = {
  arise: ['arose', 'arisen'],
  begin: ['began', 'begun'],
  break: ['broke', 'broken'],
  bring: ['brought'],
  build: ['built'],
  catch: ['caught'],
  choose: ['chose', 'chosen'],
  cling: ['clung'],
  come: ['came'],
  do: ['did', 'done', 'does'],
  draw: ['drew', 'drawn'],
  drive: ['drove', 'driven'],
  fall: ['fell', 'fallen'],
  feel: ['felt'],
  find: ['found'],
  fly: ['flew', 'flown'],
  forget: ['forgot', 'forgotten'],
  get: ['got', 'gotten'],
  give: ['gave', 'given'],
  go: ['went', 'gone', 'goes'],
  grow: ['grew', 'grown'],
  have: ['has', 'had', 'having'],
  hold: ['held'],
  keep: ['kept'],
  know: ['knew', 'known'],
  lead: ['led'],
  leave: ['left'],
  lose: ['lost'],
  make: ['made'],
  meet: ['met'],
  pay: ['paid'],
  put: ['putting'],
  read: ['reading'],
  rise: ['rose', 'risen'],
  run: ['ran', 'running'],
  say: ['said'],
  see: ['saw', 'seen'],
  seek: ['sought'],
  send: ['sent'],
  set: ['setting'],
  show: ['shown', 'showed'],
  sink: ['sank', 'sunk'],
  speak: ['spoke', 'spoken'],
  spend: ['spent'],
  stand: ['stood'],
  stick: ['stuck'],
  strike: ['struck', 'stricken'],
  take: ['took', 'taken'],
  teach: ['taught'],
  tell: ['told'],
  think: ['thought'],
  understand: ['understood'],
  wear: ['wore', 'worn'],
  win: ['won', 'winning'],
  write: ['wrote', 'written'],
};

function buildSingleWordInflections(token: string): string[] {
  const lower = token.toLowerCase();
  const forms = new Set<string>([
    lower,
    `${lower}s`,
    `${lower}es`,
    `${lower}ed`,
    `${lower}d`,
    `${lower}ing`,
  ]);
  if (lower.endsWith('y') && lower.length > 2) {
    forms.add(`${lower.slice(0, -1)}ies`);
    forms.add(`${lower.slice(0, -1)}ied`);
  }
  if (lower.endsWith('e') && lower.length > 2) {
    forms.add(`${lower.slice(0, -1)}ing`);
  }
  const irregulars = IRREGULAR_SURFACE_FORMS[lower];
  if (irregulars) {
    for (const f of irregulars) forms.add(f);
  }
  return Array.from(forms);
}

function buildAutoSurfaceForms(word: string): string[] {
  const clean = word.trim().replace(/\s+/g, ' ');
  if (!clean) return [];
  const forms = new Set<string>([clean]);
  const tokens = clean.split(' ');
  if (tokens.length === 1) {
    for (const f of buildSingleWordInflections(clean)) {
      forms.add(f);
    }
  } else {
    // Support phrasal verbs / noun phrases (e.g. "look for" -> "looks for", "looked for"; "common sense" -> "common senses")
    const headForms = buildSingleWordInflections(tokens[0]);
    for (const hf of headForms) {
      forms.add([hf, ...tokens.slice(1)].join(' '));
    }
  }
  return Array.from(forms);
}

interface CompiledMatch {
  vocabId: string;
  markType: 'vocab' | 'phrase';
  form: string;
  regex: RegExp;
}

/**
 * Deterministic AST compiler implementing EAT-单目录生成Mock转换规则 §5:
 * - Never lets the LLM slice AST `marks[]` directly.
 * - Matches phrases first, then longest inflected/base tokens with word boundaries.
 * - Preserves 100% original text casing and characters.
 */
export function compileArticleAST(params: {
  articleId: string;
  articleVersionId: string;
  title: string;
  paragraphs: RawParagraphInput[];
  vocabRecord: Record<string, RawVocabItem>;
  patterns: Pattern[];
}): ArticleAST {
  const { articleId, articleVersionId, title, paragraphs, vocabRecord, patterns } = params;

  const matchers: CompiledMatch[] = [];
  for (const item of Object.values(vocabRecord)) {
    const isPhrase = item.pos.toLowerCase().includes('phrase') || item.word.trim().includes(' ');
    const candidateForms = new Set<string>([
      item.word.trim(),
      ...(item.surfaceForms || []).map((f) => f.trim()),
      ...buildAutoSurfaceForms(item.word),
    ]);
    for (const form of candidateForms) {
      if (!form || !/[a-zA-Z]/.test(form)) continue;
      matchers.push({
        vocabId: item.id,
        markType: isPhrase ? 'phrase' : 'vocab',
        form,
        regex: new RegExp(`(?<![a-zA-Z0-9])${escapeRegExp(form)}(?![a-zA-Z0-9])`, 'gi'),
      });
    }
  }
  // Longer forms & phrases match first
  matchers.sort((a, b) => b.form.length - a.form.length);

  const patternBySentence = new Map<string, Pattern>();
  for (const p of patterns) {
    if (p.sourceSentenceId) {
      patternBySentence.set(p.sourceSentenceId, p);
    }
  }

  let markSeq = 1;
  const nextInstanceId = (prefix: string) => `${prefix}_${String(markSeq++).padStart(4, '0')}`;

  const compiledParagraphs: ParagraphNode[] = paragraphs.map((para) => {
    const compiledSentences: SentenceNode[] = para.sentences.map((sent, sIdx) => {
      const rawText = sent.text.trim();
      const occupied = new Array<boolean>(rawText.length).fill(false);

      interface SpanHit {
        start: number;
        end: number;
        vocabId: string;
        markType: 'vocab' | 'phrase';
      }
      const hits: SpanHit[] = [];

      for (const m of matchers) {
        m.regex.lastIndex = 0;
        let execResult: RegExpExecArray | null;
        while ((execResult = m.regex.exec(rawText)) !== null) {
          const start = execResult.index;
          const end = start + execResult[0].length;
          let collides = false;
          for (let i = start; i < end; i++) {
            if (occupied[i]) {
              collides = true;
              break;
            }
          }
          if (!collides && end > start) {
            for (let i = start; i < end; i++) {
              occupied[i] = true;
            }
            hits.push({
              start,
              end,
              vocabId: m.vocabId,
              markType: m.markType,
            });
          }
        }
      }

      hits.sort((a, b) => a.start - b.start);

      const contentNodes: TextNode[] = [];
      if (sIdx > 0) {
        contentNodes.push({ type: 'text', text: ' ', marks: [] });
      }

      const matchedPattern = patternBySentence.get(sent.id);
      const patternMark: SemanticMark | null = matchedPattern
        ? {
            type: 'pattern',
            instanceId: nextInstanceId('mk_pat'),
            ref: matchedPattern.id,
          }
        : null;

      let cursor = 0;
      for (const hit of hits) {
        if (hit.start > cursor) {
          contentNodes.push({
            type: 'text',
            text: rawText.slice(cursor, hit.start),
            marks: patternMark ? [{ ...patternMark }] : [],
          });
        }
        const marks: SemanticMark[] = [
          {
            type: hit.markType,
            instanceId: nextInstanceId('mk_voc'),
            ref: hit.vocabId,
          },
        ];
        if (patternMark) {
          marks.push({ ...patternMark });
        }
        contentNodes.push({
          type: 'text',
          text: rawText.slice(hit.start, hit.end),
          marks,
        });
        cursor = hit.end;
      }

      if (cursor < rawText.length) {
        contentNodes.push({
          type: 'text',
          text: rawText.slice(cursor),
          marks: patternMark ? [{ ...patternMark }] : [],
        });
      }

      if (contentNodes.length === 0) {
        contentNodes.push({ type: 'text', text: rawText, marks: [] });
      }

      const segNum = sent.id.replace(/^[a-zA-Z]+/, '') || String(sIdx + 1).padStart(3, '0');
      return {
        type: 'sentence',
        id: sent.id,
        audioSegmentKey: `seg${segNum}`,
        content: contentNodes,
      };
    });

    return {
      type: 'paragraph',
      id: para.id,
      structureRole: para.structureRole,
      content: compiledSentences,
    };
  });

  return {
    schemaVersion: '1.0',
    type: 'article_ast',
    articleId,
    articleVersionId,
    title,
    transcriptReviewStatus: 'APPROVED',
    content: compiledParagraphs,
  };
}

export function normalizeVocabDictionary(rawItems: RawVocabItem[]): Record<string, RawVocabItem> {
  const record: Record<string, RawVocabItem> = {};
  for (const item of rawItems) {
    const word = (item.word || '').trim();
    if (!word) continue;
    const id = sanitizeVocabId(item.id, word);
    const mergedForms = Array.from(
      new Set([...(item.surfaceForms || []), word].map((s) => s.trim()).filter(Boolean))
    );
    record[id] = {
      id,
      word,
      phonetic: item.phonetic?.trim() || `/${word.toLowerCase()}/`,
      pos: item.pos?.trim() || (word.includes(' ') ? 'phrase' : 'n.'),
      chinese: item.chinese?.trim() || '',
      englishDef: item.englishDef?.trim() || '',
      collocation: item.collocation?.trim() || word,
      exampleSentence: item.exampleSentence?.trim() || '',
      level: item.level?.trim() || '高中',
      ...(item.isPolyphone ? { isPolyphone: true } : {}),
      ...(item.audioFile?.trim() ? { audioFile: item.audioFile.trim() } : {}),
      surfaceForms: mergedForms,
      ...(item.expansion ? { expansion: item.expansion } : {}),
    };
  }
  return record;
}

export function normalizeStructureMindmap(
  raw: {
    label?: string;
    root?: StructureNode;
  },
  params: {
    articleId: string;
    articleVersionId: string;
    title: string;
    paragraphs: RawParagraphInput[];
  }
): Structure {
  const validParaIds = new Set(params.paragraphs.map((p) => p.id));
  const coveredParaIds = new Set<string>();

  const validRoles = new Set(['thesis', 'evidence_group', 'example', 'extension', 'conclusion']);
  const cleanNode = (node: StructureNode, fallbackIdx: number): StructureNode => {
    const refs = (node.paragraphRefs || []).filter((pid) => {
      if (!validParaIds.has(pid)) return false;
      coveredParaIds.add(pid);
      return true;
    });
    const children = (node.children || []).map((c, idx) => cleanNode(c, idx));
    return {
      id: node.id || `struct_node_${fallbackIdx + 1}`,
      role: validRoles.has(node.role) ? node.role : 'example',
      label: (node.label || '').trim() || `阶段 ${fallbackIdx + 1}`,
      ...(refs.length ? { paragraphRefs: refs } : {}),
      ...(children.length ? { children } : {}),
    };
  };

  let root: StructureNode = raw.root
    ? cleanNode(raw.root, 0)
    : {
        id: 'struct_root',
        role: 'thesis',
        label: params.title,
        children: params.paragraphs.map((p, idx) => ({
          id: `struct_${p.id}`,
          role:
            idx === 0
              ? 'thesis'
              : idx === params.paragraphs.length - 1
              ? 'conclusion'
              : 'example',
          label: p.structureRole || `第 ${idx + 1} 段`,
          paragraphRefs: [p.id],
        })),
      };

  // Ensure 100% of AST paragraphs are covered in the tree
  const uncovered = params.paragraphs.filter((p) => !coveredParaIds.has(p.id));
  if (uncovered.length > 0) {
    const children = root.children ? [...root.children] : [];
    for (const p of uncovered) {
      const idx = params.paragraphs.findIndex((x) => x.id === p.id);
      children.push({
        id: `struct_auto_${p.id}`,
        role:
          idx === 0
            ? 'thesis'
            : idx === params.paragraphs.length - 1
            ? 'conclusion'
            : 'example',
        label: p.structureRole || `第 ${idx + 1} 段`,
        paragraphRefs: [p.id],
      });
    }
    root = { ...root, children };
  }

  return {
    schemaVersion: '1.0',
    resourceId: `structure_${params.articleId.replace(/-/g, '_')}_001`,
    articleVersionId: params.articleVersionId,
    type: 'argument_structure',
    label: (raw.label || '').trim() || '总—分—深—总',
    root,
  };
}

export function normalizeDifficultSentences(
  items: DifficultSentence[],
  sentenceTextMap: Map<string, string>
): DifficultSentence[] {
  return items.slice(0, 3).map((item, idx) => {
    const id = item.id || `diff_0${idx + 1}`;
    const authoritativeText = sentenceTextMap.get(item.sentenceId) || item.text;
    let analysis: ThreeLayerAnalysis | undefined = item.threeLayerAnalysis;

    if (analysis) {
      let segments: ThreeLayerSegment[] = Array.isArray(analysis.segments)
        ? analysis.segments.filter((s) => s && s.id && s.text && s.text.trim())
        : [];
      const joined = segments.map((s) => s.text.trim()).join(' ').replace(/\s+/g, ' ').trim();
      const targetNorm = authoritativeText.replace(/\s+/g, ' ').trim();

      // Reconcile if segment join drifts from authoritative sentence text
      if (segments.length === 0 || (joined.toLowerCase() !== targetNorm.toLowerCase() && Math.abs(joined.length - targetNorm.length) > 12)) {
        const words = targetNorm.split(' ');
        const mid = Math.max(1, Math.floor(words.length / 2));
        segments = [
          { id: 'seg1', text: words.slice(0, mid).join(' ') },
          { id: 'seg2', text: words.slice(mid).join(' ') },
        ].filter((s) => s.text.trim().length > 0);
      }

      const validSegIds = new Set(segments.map((s) => s.id));
      const steps = (analysis.walkthroughSteps || []).map((step, sIdx) => {
        const estimatedSlowMs = estimateNarrationDurationMs(step.narrationText || '', 'slow');
        const startMs = typeof step.startMs === 'number' ? Math.max(0, Math.round(step.startMs)) : sIdx * estimatedSlowMs;
        const rawDur =
          typeof step.endMs === 'number' && step.endMs > startMs
            ? Math.round(step.endMs) - startMs
            : estimatedSlowMs;
        const calibratedDur = Math.max(5400, estimatedSlowMs, rawDur);
        const focusSegmentIds = (step.focusSegmentIds || []).filter((sid) => validSegIds.has(sid));
        return {
          ...step,
          stepId: step.stepId || `${id}_step${sIdx + 1}`,
          focusSegmentIds: focusSegmentIds.length ? focusSegmentIds : [segments[0]?.id || 'seg1'],
          startMs,
          endMs: startMs + calibratedDur,
        };
      });

      // Keep step cues strictly non-overlapping & monotonically increasing with 0.72x calm pacing floor
      let cursorMs = 0;
      const fixedSteps = steps.map((step) => {
        const dur = Math.max(5400, step.endMs - step.startMs);
        const startMs = cursorMs;
        const endMs = startMs + dur;
        cursorMs = endMs;
        return { ...step, startMs, endMs };
      });

      analysis = {
        ...analysis,
        schemaVersion: '2.0',
        segments,
        backbone: {
          summary: analysis.backbone?.summary || item.translation,
          formula: analysis.backbone?.formula || '',
          nodes: (analysis.backbone?.nodes || []).filter((n) => validSegIds.has(n.segmentId)),
        },
        modifiers: (analysis.modifiers || []).map((m) => ({
          ...m,
          segmentIds: (m.segmentIds || []).filter((sid) => validSegIds.has(sid)),
          targetSegmentId:
            m.targetSegmentId && validSegIds.has(m.targetSegmentId) ? m.targetSegmentId : null,
        })),
        clauseDetails: analysis.clauseDetails || [],
        walkthroughSteps: fixedSteps,
        narrationAudio: {
          durationMs: cursorMs,
          cues: fixedSteps.map((st) => ({
            stepId: st.stepId,
            startMs: st.startMs,
            endMs: st.endMs,
          })),
        },
      };
    }

    return {
      id,
      sentenceId: item.sentenceId,
      text: authoritativeText,
      translation: item.translation,
      highlight: item.highlight,
      notes: item.notes,
      ...(analysis ? { threeLayerAnalysis: analysis } : {}),
    };
  });
}

export function validateGeneratedBundle(params: {
  articleAst: ArticleAST;
  audioTimeline: AudioTimeline;
  sentenceTranslations: SentenceTranslations;
  vocabRecord: Record<string, RawVocabItem>;
}): { ok: boolean; warnings: string[] } {
  const warnings: string[] = [];

  const astCheck = validateArticleAST(params.articleAst);
  if (!astCheck.success) {
    warnings.push(...astCheck.issues.map((i) => `article_ast.${i.path}: ${i.message}`));
  }

  const timelineCheck = validateAudioTimeline(params.audioTimeline);
  if (!timelineCheck.success) {
    warnings.push(...timelineCheck.issues.map((i) => `audio_timeline.${i.path}: ${i.message}`));
  }

  const transCheck = validateSentenceTranslations(params.sentenceTranslations, params.articleAst);
  if (!transCheck.success) {
    warnings.push(...transCheck.issues.map((i) => `sentence_translations.${i.path}: ${i.message}`));
  }

  // Verify zero dangling vocab refs (prevents HTTP 409 Unresolved vocab ref)
  for (const para of params.articleAst.content) {
    for (const sent of para.content) {
      for (const node of sent.content) {
        if (!node.marks?.length) continue;
        node.marks = node.marks.filter((m) => {
          if ((m.type === 'vocab' || m.type === 'phrase') && !params.vocabRecord[m.ref]) {
            warnings.push(`移除未定义词汇引用 ${m.ref}`);
            return false;
          }
          return true;
        });
      }
    }
  }

  return { ok: warnings.length === 0, warnings };
}

export function buildExportableVocabRecord(
  vocabRecord: Record<string, RawVocabItem>
): Record<string, Omit<RawVocabItem, 'surfaceForms'>> {
  const out: Record<string, Omit<RawVocabItem, 'surfaceForms'>> = {};
  for (const [key, item] of Object.entries(vocabRecord)) {
    const { surfaceForms: _omit, ...rest } = item;
    out[key] = rest;
  }
  return out;
}

export function buildSentenceTranslationsResource(params: {
  articleId: string;
  articleVersionId: string;
  paragraphs: RawParagraphInput[];
  rawItems: SentenceTranslation[];
}): SentenceTranslations {
  const byId = new Map<string, SentenceTranslation>();
  for (const item of params.rawItems) {
    if (item?.sentenceId && item?.translation?.trim()) {
      byId.set(item.sentenceId, {
        sentenceId: item.sentenceId,
        translation: item.translation.trim(),
        ...(item.literalNote?.trim() ? { literalNote: item.literalNote.trim() } : {}),
      });
    }
  }

  const items: SentenceTranslation[] = [];
  for (const para of params.paragraphs) {
    for (const sent of para.sentences) {
      const matched = byId.get(sent.id);
      items.push(
        matched ?? {
          sentenceId: sent.id,
          translation: '（待补充译文）',
        }
      );
    }
  }

  return {
    schemaVersion: '1.0',
    articleId: params.articleId,
    articleVersionId: params.articleVersionId,
    language: 'zh-CN',
    items,
  };
}

export function normalizeClozeItems(
  items: Cloze[],
  sentenceTextMap: Map<string, string>
): Cloze[] {
  const valid = items.filter((item) => {
    const sent = sentenceTextMap.get(item.sentenceId);
    if (!sent || !item.word) return false;
    const regex = new RegExp(`(?<![a-zA-Z0-9])${escapeRegExp(item.word.trim())}(?![a-zA-Z0-9])`, 'i');
    return regex.test(sent);
  });
  return valid.slice(0, 8).map((item, idx) => {
    const opts = Array.from(new Set([item.word.trim(), ...(item.options || []).map((o) => o.trim())]))
      .filter(Boolean)
      .slice(0, 4);
    return {
      sentenceId: item.sentenceId,
      word: item.word.trim(),
      blankIndex: idx + 1,
      hint: item.hint || '',
      options: opts.length >= 2 ? opts : [item.word.trim(), 'optionA', 'optionB', 'optionC'],
    };
  });
}

export function normalizeReadingQuizItems(
  items: ReadingQuiz[],
  validParaIds: Set<string>,
  validSentIds: Set<string>
): ReadingQuiz[] {
  return items.slice(0, 4).map((q, idx) => ({
    id: q.id || `rq_0${idx + 1}`,
    questionNumber: idx + 1,
    question: q.question,
    options: (q.options || []).slice(0, 4),
    correctAnswer: q.correctAnswer || 'A',
    ...(q.relatedParagraphId && validParaIds.has(q.relatedParagraphId)
      ? { relatedParagraphId: q.relatedParagraphId }
      : {}),
    ...(q.relatedSentenceId && validSentIds.has(q.relatedSentenceId)
      ? { relatedSentenceId: q.relatedSentenceId }
      : {}),
    ...(q.explanation ? { explanation: q.explanation } : {}),
  }));
}
