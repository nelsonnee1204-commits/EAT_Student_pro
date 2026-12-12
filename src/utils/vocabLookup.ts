/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { VocabItem } from '../types/article';

const IRREGULAR_LEMMAS: Record<string, string[]> = {
  // Irregular verbs
  am: ['be'],
  is: ['be'],
  are: ['be'],
  was: ['be'],
  were: ['be'],
  been: ['be'],
  being: ['be'],
  arose: ['arise'],
  arisen: ['arise'],
  awoke: ['awake'],
  awoken: ['awake'],
  became: ['become'],
  began: ['begin'],
  begun: ['begin'],
  bent: ['bend'],
  bit: ['bite'],
  bitten: ['bite'],
  bled: ['bleed'],
  blew: ['blow'],
  blown: ['blow'],
  broke: ['break'],
  broken: ['break'],
  brought: ['bring'],
  built: ['build'],
  burnt: ['burn'],
  bought: ['buy'],
  caught: ['catch'],
  chose: ['choose'],
  chosen: ['choose'],
  came: ['come'],
  crept: ['creep'],
  dealt: ['deal'],
  dug: ['dig'],
  did: ['do'],
  done: ['do'],
  drew: ['draw'],
  drawn: ['draw'],
  dreamt: ['dream'],
  drank: ['drink'],
  drunk: ['drink'],
  drove: ['drive'],
  driven: ['drive'],
  ate: ['eat'],
  eaten: ['eat'],
  fell: ['fall'],
  fallen: ['fall'],
  fed: ['feed'],
  felt: ['feel'],
  fought: ['fight'],
  found: ['find'],
  fled: ['flee'],
  flew: ['fly'],
  flown: ['fly'],
  forbade: ['forbid'],
  forbidden: ['forbid'],
  forgot: ['forget'],
  forgotten: ['forget'],
  forgave: ['forgive'],
  forgiven: ['forgive'],
  froze: ['freeze'],
  frozen: ['freeze'],
  got: ['get'],
  gotten: ['get'],
  gave: ['give'],
  given: ['give'],
  went: ['go'],
  gone: ['go'],
  grew: ['grow'],
  grown: ['grow'],
  hung: ['hang'],
  had: ['have'],
  has: ['have'],
  heard: ['hear'],
  hid: ['hide'],
  hidden: ['hide'],
  held: ['hold'],
  kept: ['keep'],
  knew: ['know'],
  known: ['know'],
  laid: ['lay'],
  led: ['lead'],
  leapt: ['leap'],
  learnt: ['learn'],
  left: ['leave'],
  lent: ['lend'],
  lit: ['light'],
  lost: ['lose'],
  made: ['make'],
  meant: ['mean'],
  met: ['meet'],
  paid: ['pay'],
  ran: ['run'],
  rang: ['ring'],
  rung: ['ring'],
  rose: ['rise'],
  risen: ['rise'],
  said: ['say'],
  saw: ['see'],
  seen: ['see'],
  sought: ['seek'],
  sold: ['sell'],
  sent: ['send'],
  shook: ['shake'],
  shaken: ['shake'],
  shone: ['shine'],
  shot: ['shoot'],
  shown: ['show'],
  shrank: ['shrink'],
  shrunk: ['shrink'],
  sang: ['sing'],
  sung: ['sing'],
  sank: ['sink'],
  sunk: ['sink'],
  sat: ['sit'],
  slept: ['sleep'],
  slid: ['slide'],
  spoke: ['speak'],
  spoken: ['speak'],
  spent: ['spend'],
  spun: ['spin'],
  stood: ['stand'],
  stole: ['steal'],
  stolen: ['steal'],
  stuck: ['stick'],
  struck: ['strike'],
  stricken: ['strike'],
  swore: ['swear'],
  sworn: ['swear'],
  swept: ['sweep'],
  swam: ['swim'],
  swum: ['swim'],
  swung: ['swing'],
  took: ['take'],
  taken: ['take'],
  taught: ['teach'],
  tore: ['tear'],
  torn: ['tear'],
  told: ['tell'],
  thought: ['think'],
  threw: ['throw'],
  thrown: ['throw'],
  understood: ['understand'],
  woke: ['wake'],
  woken: ['wake'],
  wore: ['wear'],
  worn: ['wear'],
  wept: ['weep'],
  won: ['win'],
  wound: ['wind'],
  wrote: ['write'],
  written: ['write'],

  // Irregular plurals
  children: ['child'],
  men: ['man'],
  women: ['woman'],
  people: ['person'],
  feet: ['foot'],
  teeth: ['tooth'],
  geese: ['goose'],
  mice: ['mouse'],
  oxen: ['ox'],
  criteria: ['criterion'],
  phenomena: ['phenomenon'],
  analyses: ['analysis'],
  bases: ['basis'],
  crises: ['crisis'],
  theses: ['thesis'],
  hypotheses: ['hypothesis'],
  indices: ['index'],
  appendices: ['appendix'],
};

function generateSingleWordCandidates(word: string): string[] {
  const lower = word.trim().toLowerCase();
  if (!lower) return [];

  const out: string[] = [];
  const push = (val: string) => {
    const cleaned = val.trim().toLowerCase();
    if (cleaned && !out.includes(cleaned)) {
      out.push(cleaned);
    }
  };

  push(lower);

  const irregulars = IRREGULAR_LEMMAS[lower];
  if (irregulars) {
    irregulars.forEach(push);
  }

  // Plurals & 3rd-person singular
  if (lower.endsWith('ies') && lower.length > 3) {
    push(`${lower.slice(0, -3)}y`);
  }
  if (lower.endsWith('ves') && lower.length > 3) {
    push(`${lower.slice(0, -3)}f`);
    push(`${lower.slice(0, -3)}fe`);
  }
  if (lower.endsWith('es') && lower.length > 3) {
    push(lower.slice(0, -2));
    push(lower.slice(0, -1));
  }
  if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 2) {
    push(lower.slice(0, -1));
  }

  // Past tense / past participle (-ied, -ed, -d)
  if (lower.endsWith('ied') && lower.length > 3) {
    push(`${lower.slice(0, -3)}y`);
  }
  if (lower.endsWith('ed') && lower.length > 3) {
    const stem = lower.slice(0, -2);
    push(stem);
    push(`${stem}e`);
    if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      push(stem.slice(0, -1));
    }
  }
  if (lower.endsWith('d') && lower.length > 3) {
    push(lower.slice(0, -1));
  }

  // Progressive / gerund (-ing)
  if (lower.endsWith('ing') && lower.length > 4) {
    const stem = lower.slice(0, -3);
    push(stem);
    push(`${stem}e`);
    if (stem.endsWith('y')) {
      push(`${stem.slice(0, -1)}ie`);
    }
    if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      push(stem.slice(0, -1));
    }
  }

  // Comparatives / superlatives
  if (lower.endsWith('ier') && lower.length > 3) {
    push(`${lower.slice(0, -3)}y`);
  }
  if (lower.endsWith('iest') && lower.length > 4) {
    push(`${lower.slice(0, -4)}y`);
  }
  if (lower.endsWith('er') && lower.length > 3) {
    const stem = lower.slice(0, -2);
    push(stem);
    push(`${stem}e`);
  }
  if (lower.endsWith('est') && lower.length > 4) {
    const stem = lower.slice(0, -3);
    push(stem);
    push(`${stem}e`);
  }

  return out;
}

export function generatePhraseCandidates(rawInput: string): string[] {
  const normalized = rawInput
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ');
  if (!normalized) return [];

  const out: string[] = [];
  const push = (val: string) => {
    const c = val.trim().toLowerCase();
    if (c && !out.includes(c)) out.push(c);
  };

  push(normalized);
  if (normalized.includes('-')) {
    push(normalized.replace(/-/g, ' '));
  }

  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length === 1) {
    generateSingleWordCandidates(tokens[0]).forEach(push);
    return out;
  }

  // For multi-word phrases (e.g. "looked for", "makes up"), lemmatize head verb/noun tokens
  const firstTokenCandidates = generateSingleWordCandidates(tokens[0]);
  for (const first of firstTokenCandidates) {
    push([first, ...tokens.slice(1)].join(' '));
  }
  const lastTokenCandidates = generateSingleWordCandidates(tokens[tokens.length - 1]);
  for (const last of lastTokenCandidates) {
    push([...tokens.slice(0, -1), last].join(' '));
  }

  return out;
}

function refToPhraseCandidates(ref: string): string[] {
  const trimmed = ref.trim().toLowerCase();
  if (!trimmed) return [];
  const withoutPrefix = trimmed.replace(/^voc_/, '');
  const spaced = withoutPrefix.replace(/_/g, ' ');
  const hyphenated = withoutPrefix.replace(/_/g, '-');
  const out: string[] = [];
  for (const seed of [spaced, hyphenated]) {
    for (const c of generatePhraseCandidates(seed)) {
      if (!out.includes(c)) out.push(c);
    }
  }
  return out;
}

function toVocabId(phrase: string): string {
  return `voc_${phrase.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
}

export interface ResolvedVocabMatch {
  key: string;
  item: VocabItem;
}

/**
 * Resolves a vocabulary entry by mark `ref` (e.g. `voc_sink` or legacy `voc_sank`)
 * and/or surface text (e.g. `sank`, `Earthquakes`, `looked for`), supporting
 * lemmatized dictionaries where entries are stored under base forms (`sink`, `earthquake`, `look for`).
 */
export function resolveVocabEntry(
  vocabDictionary: Record<string, VocabItem> | null | undefined,
  query: { ref?: string | null; surfaceText?: string | null }
): ResolvedVocabMatch | null {
  if (!vocabDictionary) return null;
  const entries = Object.entries(vocabDictionary).filter(
    ([, item]) => Boolean(item && typeof item === 'object')
  );
  if (entries.length === 0) return null;

  const ref = query.ref?.trim() || '';
  const surfaceText = query.surfaceText?.trim() || '';

  // 1. Exact key or case-insensitive key / item.id match on ref
  if (ref) {
    if (vocabDictionary[ref]) {
      return { key: ref, item: vocabDictionary[ref] };
    }
    const refLower = ref.toLowerCase();
    for (const [key, item] of entries) {
      if (key.toLowerCase() === refLower || item.id?.toLowerCase() === refLower) {
        return { key, item };
      }
    }
  }

  // 2. Build ordered lemma/surface candidates from surfaceText and ref
  const candidates: string[] = [];
  const pushCandidate = (c: string) => {
    if (c && !candidates.includes(c)) candidates.push(c);
  };

  if (surfaceText) {
    generatePhraseCandidates(surfaceText).forEach(pushCandidate);
  }
  if (ref) {
    refToPhraseCandidates(ref).forEach(pushCandidate);
  }

  // 3. Match candidate forms against item.word, dict key, and item.id
  for (const cand of candidates) {
    const candVocId = toVocabId(cand);
    for (const [key, item] of entries) {
      const itemWordLower = item.word?.trim().toLowerCase() || '';
      if (
        itemWordLower === cand ||
        key.toLowerCase() === candVocId ||
        item.id?.toLowerCase() === candVocId
      ) {
        return { key, item };
      }
    }
  }

  // 4. Fallback: check wordFamily.derivatives if exact word match failed
  for (const cand of candidates) {
    for (const [key, item] of entries) {
      const derivatives = item.expansion?.wordFamily?.derivatives;
      if (
        Array.isArray(derivatives) &&
        derivatives.some((d) => d?.word?.trim().toLowerCase() === cand)
      ) {
        return { key, item };
      }
    }
  }

  return null;
}
