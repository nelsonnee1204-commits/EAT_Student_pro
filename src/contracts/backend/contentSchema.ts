/** Shared, browser-safe Article Package contract. */
export type SemanticMarkType = 'vocab' | 'phrase' | 'pattern' | 'blank';
export interface SemanticMark { type: SemanticMarkType; instanceId: string; ref: string }
export interface TextNode { type: 'text'; text: string; marks?: SemanticMark[] }
export interface SentenceNode { type: 'sentence'; id: string; audioSegmentKey: string; content: TextNode[] }
export interface ParagraphNode { type: 'paragraph'; id: string; structureRole: string; content: SentenceNode[] }
export interface ArticleAST { schemaVersion: string; type: string; articleId: string; articleVersionId: string; title: string; transcriptReviewStatus: string; content: ParagraphNode[] }

export interface Vocabulary { id: string; word: string; phonetic: string; pos: string; chinese: string; englishDef: string; collocation: string; exampleSentence: string; level: string; expansion?: Record<string, unknown> }
export interface Phrase { id: string; phrase: string; translation?: string; sourceSentenceId?: string }
export interface Pattern { id: string; sourceSentenceId: string; sourceText: string; chineseTranslation: string; grammarHighlight: string; template: string; example: string; reviewStatus: string; practicePrompt: string }
export interface StructureNode { id: string; role: 'thesis' | 'evidence_group' | 'example' | 'extension' | 'conclusion'; label: string; paragraphRefs?: string[]; children?: StructureNode[] }
export interface Structure { schemaVersion: string; resourceId: string; articleVersionId: string; type: string; label: string; root: StructureNode }
export type ThreeLayerBackboneRole = 'S' | 'V' | 'O' | 'C' | 'LINK';
export type ThreeLayerModifierKind =
  | 'attributive'
  | 'adverbial'
  | 'complement'
  | 'appositive'
  | 'parenthetical'
  | 'discourse';
export type ThreeLayerClauseTokenRole = 'CONN' | 'S' | 'V' | 'O' | 'C' | 'ADV' | 'ATTR';

export interface ThreeLayerSegment {
  id: string;
  text: string;
}

export interface ThreeLayerBackboneNode {
  segmentId: string;
  role: ThreeLayerBackboneRole;
  label: string;
  note?: string;
}

export interface ThreeLayerModifier {
  id: string;
  segmentIds: string[];
  kind: ThreeLayerModifierKind;
  label: string;
  targetSegmentId: string | null;
  deletable: boolean;
  detailId?: string;
}

export interface ThreeLayerClauseToken {
  text: string;
  role: ThreeLayerClauseTokenRole;
  label: string;
}

export interface ThreeLayerClauseDetail {
  id: string;
  modifierId: string;
  title: string;
  connectorNote?: string;
  innerTokens: ThreeLayerClauseToken[];
  grammarSummary: string;
}

export interface ThreeLayerWalkthroughStep {
  stepId: string;
  stage: 1 | 2 | 3 | 4;
  title: string;
  badge: string;
  focusSegmentIds: string[];
  highlightModifierIds?: string[];
  focusClauseId?: string;
  dimDeletable?: boolean;
  showTranslation?: boolean;
  narrationText: string;
  startMs?: number;
  endMs?: number;
}

export interface ThreeLayerNarrationAudio {
  url?: string;
  durationMs: number;
  cues: { stepId: string; startMs: number; endMs: number }[];
}

export interface ThreeLayerAnalysis {
  schemaVersion: '2.0';
  backbone: {
    summary: string;
    formula: string;
    nodes: ThreeLayerBackboneNode[];
  };
  segments: ThreeLayerSegment[];
  modifiers: ThreeLayerModifier[];
  clauseDetails: ThreeLayerClauseDetail[];
  walkthroughSteps: ThreeLayerWalkthroughStep[];
  narrationAudio?: ThreeLayerNarrationAudio;
}

export interface DifficultSentence { id: string; sentenceId: string; text: string; translation: string; highlight: string; notes: string; detailHtmlView?: string; threeLayerAnalysis?: ThreeLayerAnalysis }
export interface Cloze { sentenceId: string; word: string; blankIndex: number; hint: string; options: string[] }
export interface ReadingQuizOption { label: string; text: string }
export interface ReadingQuiz { id: string; questionNumber: number; question: string; options: ReadingQuizOption[]; correctAnswer: string; relatedParagraphId?: string; relatedSentenceId?: string; explanation?: string }

export type AudioTimelineStatus = 'NOT_ALIGNED' | 'TRANSCRIPT_PENDING' | 'ALIGNED_NEEDS_REVIEW' | 'APPROVED' | 'FAILED';
/** `endMs` is required: it must never be inferred from the following cue. */
export interface AudioCue { sentenceId: string; segmentKey: string; text: string; startMs: number; endMs: number }
export interface AudioTimeline { schemaVersion: string; articleId: string; articleVersionId: string; audioAssetId: string; audioSha256: string; sourceFile: string; durationMs: number; status: AudioTimelineStatus; method: string | null; cues: AudioCue[] }

export interface SentenceTranslation {
  sentenceId: string;
  translation: string;
  literalNote?: string;
}

/** Optional ninth Article resource. References the AST source version, not the package publish version. */
export interface SentenceTranslations {
  schemaVersion: '1.0';
  articleId: string;
  articleVersionId: string;
  language: 'zh-CN';
  items: SentenceTranslation[];
}

export interface ArticleResourceManifest { schemaVersion: string; publishVersion: number; articleId: string; contentSha256: string }
export type ValidationIssue = { path: string; message: string };
export type ValidationResult<T> = { success: true; data: T } | { success: false; issues: ValidationIssue[] };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const string = (value: unknown) => typeof value === 'string' && value.length > 0;
const integer = (value: unknown) => typeof value === 'number' && Number.isInteger(value);

export function validateAudioTimeline(value: unknown): ValidationResult<AudioTimeline> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(value)) return { success: false, issues: [{ path: '', message: 'AudioTimeline must be an object' }] };
  for (const key of ['schemaVersion', 'articleId', 'articleVersionId', 'audioAssetId', 'audioSha256', 'sourceFile']) if (!string(value[key])) issues.push({ path: key, message: 'must be a non-empty string' });
  if (!integer(value.durationMs) || (value.durationMs as number) <= 0) issues.push({ path: 'durationMs', message: 'must be a positive integer' });
  if (!string(value.status)) issues.push({ path: 'status', message: 'must be a non-empty string' });
  if (!(value.method === null || typeof value.method === 'string')) issues.push({ path: 'method', message: 'must be a string or null' });
  if (!Array.isArray(value.cues)) issues.push({ path: 'cues', message: 'must be an array' });
  else value.cues.forEach((cue, index) => {
    const path = `cues[${index}]`;
    if (!isRecord(cue)) { issues.push({ path, message: 'must be an object' }); return; }
    for (const key of ['sentenceId', 'segmentKey', 'text']) if (!string(cue[key])) issues.push({ path: `${path}.${key}`, message: 'must be a non-empty string' });
    if (!integer(cue.startMs)) issues.push({ path: `${path}.startMs`, message: 'must be an integer' });
    if (!integer(cue.endMs)) issues.push({ path: `${path}.endMs`, message: 'must be an integer; single-boundary cues are invalid' });
    const duration = value.durationMs;
    const startMs = cue.startMs;
    const endMs = cue.endMs;
    if (integer(startMs) && integer(endMs) && integer(duration)) {
      const start = startMs as number;
      const end = endMs as number;
      const total = duration as number;
      if (!(0 <= start && start < end && end <= total)) issues.push({ path, message: 'requires 0 <= startMs < endMs <= durationMs' });
    }
  });
  return issues.length ? { success: false, issues } : { success: true, data: value as unknown as AudioTimeline };
}

export function validateArticleAST(value: unknown): ValidationResult<ArticleAST> {
  if (!isRecord(value) || !Array.isArray(value.content)) return { success: false, issues: [{ path: 'content', message: 'must be a paragraph array' }] };
  const required = ['schemaVersion', 'type', 'articleId', 'articleVersionId', 'title', 'transcriptReviewStatus'];
  const issues = required.filter((key) => !string(value[key])).map((key) => ({ path: key, message: 'must be a non-empty string' }));
  value.content.forEach((paragraph, p) => {
    if (!isRecord(paragraph) || !string(paragraph.id) || !Array.isArray(paragraph.content)) issues.push({ path: `content[${p}]`, message: 'must have id and sentence content' });
    else paragraph.content.forEach((sentence, s) => { if (!isRecord(sentence) || !string(sentence.id) || !string(sentence.audioSegmentKey)) issues.push({ path: `content[${p}].content[${s}]`, message: 'must have sentence id and audioSegmentKey' }); });
  });
  return issues.length ? { success: false, issues } : { success: true, data: value as unknown as ArticleAST };
}

export function validateSentenceTranslations(value: unknown, ast: ArticleAST): ValidationResult<SentenceTranslations> {
  if (!isRecord(value)) {
    return { success: false, issues: [{ path: '', message: 'SentenceTranslations must be an object' }] };
  }

  const issues: ValidationIssue[] = [];
  if (value.schemaVersion !== '1.0') issues.push({ path: 'schemaVersion', message: 'must be 1.0' });
  if (value.language !== 'zh-CN') issues.push({ path: 'language', message: 'must be zh-CN' });
  if (value.articleId !== ast.articleId) issues.push({ path: 'articleId', message: 'must match the Article AST' });
  if (value.articleVersionId !== ast.articleVersionId) {
    issues.push({ path: 'articleVersionId', message: 'must match the Article AST source version' });
  }
  if (!Array.isArray(value.items)) {
    issues.push({ path: 'items', message: 'must be an array' });
    return { success: false, issues };
  }

  const sentenceCounts = new Map<string, number>();
  for (const paragraph of ast.content) {
    for (const sentence of paragraph.content) {
      sentenceCounts.set(sentence.id, (sentenceCounts.get(sentence.id) ?? 0) + 1);
    }
  }
  const seen = new Set<string>();
  const items: SentenceTranslation[] = [];
  value.items.forEach((item, index) => {
    const path = `items[${index}]`;
    if (!isRecord(item)) {
      issues.push({ path, message: 'must be an object' });
      return;
    }

    const { sentenceId, translation, literalNote } = item;
    const id = typeof sentenceId === 'string' ? sentenceId : '';
    if (sentenceCounts.get(id) !== 1) {
      issues.push({ path: `${path}.sentenceId`, message: 'must reference exactly one sentence in the Article AST' });
    }
    if (seen.has(id)) issues.push({ path: `${path}.sentenceId`, message: 'duplicate sentence translation' });
    seen.add(id);

    if (typeof translation !== 'string' || !translation.trim()) {
      issues.push({ path: `${path}.translation`, message: 'must be non-blank text' });
      return;
    }
    if (literalNote !== undefined && typeof literalNote !== 'string') {
      issues.push({ path: `${path}.literalNote`, message: 'must be text when provided' });
      return;
    }
    items.push({ sentenceId: id, translation, ...(literalNote === undefined ? {} : { literalNote }) });
  });

  if (issues.length) return { success: false, issues };
  return {
    success: true,
    data: { schemaVersion: '1.0', articleId: ast.articleId, articleVersionId: ast.articleVersionId, language: 'zh-CN', items },
  };
}

export function countArticleSentences(ast: ArticleAST): number { return ast.content.reduce((count, paragraph) => count + paragraph.content.length, 0); }
