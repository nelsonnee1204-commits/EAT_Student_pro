/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { defaultApiClient } from './apiClient';
import { computeSha256Hex } from '../utils/workbenchExport';
import { generatePhraseCandidates } from '../utils/vocabLookup';
import type { VocabItem } from '../types/article';

const IDB_NAME = 'eat_cloud_dict_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'snapshots';
const IDB_CORE_KEY = 'core';

export const VOCAB_AUDIO_CACHE_NAME = 'eat.student-pro.vocab-audio.v1';

export interface CloudDictEntry {
  vocabId: string;
  lemma: string;
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  level: string;
  isPolyphone: boolean;
  audioFile: string;
  audioVersion: number;
  /** Optional explicit full URL(s) returned by L3 online lookup */
  audioUrl?: string;
  audioUrls?: string[];
}

export interface CloudDictManifest {
  schemaVersion: string;
  version: string;
  dictUrl: string;
  sha256: string;
  entryCount: number;
  audioBaseUrl: string;
  updatedAt: string;
}

interface StoredCloudSnapshot {
  key: string;
  version: string;
  sha256: string;
  audioBaseUrl: string;
  updatedAt: string;
  entries: CloudDictEntry[];
  forms: Record<string, string>;
}

export interface CloudDictLookupMatch {
  entry: CloudDictEntry;
  matchedBy: 'vocabId' | 'exact' | 'irregular_form' | 'morphology';
  resolvedLemma: string;
  audioUrls: string[];
}

export interface CloudDictStatus {
  hydrated: boolean;
  syncing: boolean;
  version: string;
  entryCount: number;
  formCount: number;
  audioBaseUrl: string;
  lastError: string | null;
}

function openDictDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredSnapshot(): Promise<StoredCloudSnapshot | null> {
  const db = await openDictDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_CORE_KEY);
      req.onsuccess = () => resolve((req.result as StoredCloudSnapshot | undefined) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

async function writeStoredSnapshot(snap: StoredCloudSnapshot): Promise<boolean> {
  const db = await openDictDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(snap);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    } finally {
      db.close();
    }
  });
}

function normalizeManifest(raw: Record<string, unknown>, apiBaseUrl: string): CloudDictManifest | null {
  const snapObj =
    raw.snapshot && typeof raw.snapshot === 'object' ? (raw.snapshot as Record<string, unknown>) : null;
  const version = String(raw.version ?? raw.snapshotVersion ?? snapObj?.version ?? '').trim();
  const rawDictUrl = String(
    raw.dictUrl ?? raw.snapshotUrl ?? raw.url ?? snapObj?.dictUrl ?? snapObj?.url ?? ''
  ).trim();
  if (!version || !rawDictUrl) return null;

  let dictUrl = rawDictUrl;
  try {
    dictUrl = new URL(rawDictUrl, apiBaseUrl.replace(/\/+$/, '') + '/').toString();
  } catch {
    return null;
  }

  const rawAudioBase = String(
    raw.audioBaseUrl ??
      raw.audioPublicBaseUrl ??
      raw.publicAudioBaseUrl ??
      snapObj?.audioBaseUrl ??
      ''
  ).trim();

  let audioBaseUrl = rawAudioBase;
  if (audioBaseUrl && !/^https?:\/\//i.test(audioBaseUrl)) {
    try {
      audioBaseUrl = new URL(audioBaseUrl, apiBaseUrl.replace(/\/+$/, '') + '/').toString();
    } catch {
      // keep raw
    }
  }
  if (audioBaseUrl && !audioBaseUrl.endsWith('/')) {
    audioBaseUrl += '/';
  }

  return {
    schemaVersion: String(raw.schemaVersion ?? '1.0'),
    version,
    dictUrl,
    sha256: String(raw.sha256 ?? snapObj?.sha256 ?? '').trim().toLowerCase(),
    entryCount: Number(
      raw.entryCount ?? raw.wordCount ?? raw.totalWords ?? raw.coreWordCount ?? raw.count ?? snapObj?.wordCount ?? 0
    ),
    audioBaseUrl,
    updatedAt: String(raw.updatedAt ?? snapObj?.updatedAt ?? new Date().toISOString()),
  };
}

function normalizeCompactEntry(raw: Record<string, unknown>, fallbackKey?: string): CloudDictEntry | null {
  const lemma = String(raw.w ?? raw.lemma ?? raw.word ?? fallbackKey ?? '').trim();
  const vocabId = String(
    raw.id ??
      raw.vocabId ??
      raw.vocab_id ??
      (lemma ? `voc_${lemma.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}` : '')
  ).trim();
  if (!lemma || !vocabId) return null;

  const phonetic = String(raw.p ?? raw.phonetic ?? '').trim();
  const pos = String(raw.pos ?? '').trim();
  const chinese = String(raw.zh ?? raw.chinese ?? '').trim();
  const englishDef = String(raw.en ?? raw.englishDef ?? raw.english_def ?? '').trim();
  const collocation = String(raw.col ?? raw.collocation ?? '').trim();
  const exampleSentence = String(raw.ex ?? raw.exampleSentence ?? raw.example_sentence ?? '').trim();
  const level = String(raw.lv ?? raw.level ?? '').trim();
  const audioFile = String(raw.au ?? raw.audioFile ?? raw.audio_file ?? `${vocabId}.mp3`).trim();
  const audioVersion = Number(raw.av ?? raw.audioVersion ?? raw.audio_version ?? 1) || 1;
  const isPolyphone =
    raw.poly !== undefined
      ? Boolean(raw.poly)
      : raw.isPolyphone !== undefined
      ? Boolean(raw.isPolyphone)
      : raw.is_polyphone !== undefined
      ? Boolean(raw.is_polyphone)
      : phonetic.includes('|') || audioFile.includes('|');

  const explicitUrls: string[] = [];
  if (Array.isArray(raw.audioUrls)) {
    for (const u of raw.audioUrls) {
      if (typeof u === 'string' && u.trim()) explicitUrls.push(u.trim());
    }
  } else if (typeof raw.audioUrl === 'string' && raw.audioUrl.trim()) {
    explicitUrls.push(raw.audioUrl.trim());
  }

  return {
    vocabId,
    lemma,
    pos,
    phonetic,
    chinese,
    englishDef,
    collocation,
    exampleSentence,
    level,
    isPolyphone,
    audioFile,
    audioVersion,
    ...(explicitUrls.length > 0 ? { audioUrl: explicitUrls[0], audioUrls: explicitUrls } : {}),
  };
}

function parseSnapshotPayload(parsed: Record<string, unknown>): {
  entries: CloudDictEntry[];
  forms: Record<string, string>;
  audioBaseUrl?: string;
} {
  const entries: CloudDictEntry[] = [];
  const rawEntries = parsed.entries ?? parsed.items ?? parsed.lexicon;

  if (Array.isArray(rawEntries)) {
    for (const row of rawEntries) {
      if (row && typeof row === 'object') {
        const entry = normalizeCompactEntry(row as Record<string, unknown>);
        if (entry) entries.push(entry);
      }
    }
  } else if (rawEntries && typeof rawEntries === 'object') {
    for (const [k, v] of Object.entries(rawEntries as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        const entry = normalizeCompactEntry(v as Record<string, unknown>, k);
        if (entry) entries.push(entry);
      }
    }
  }

  const forms: Record<string, string> = {};
  const rawForms = parsed.forms ?? parsed.irregularForms ?? parsed.irregular_forms ?? parsed.aliases;
  if (Array.isArray(rawForms)) {
    for (const f of rawForms) {
      if (f && typeof f === 'object') {
        const obj = f as Record<string, unknown>;
        const sf = String(obj.surfaceForm ?? obj.surface_form ?? obj.surface ?? '').trim().toLowerCase();
        const lm = String(obj.lemma ?? '').trim().toLowerCase();
        if (sf && lm) forms[sf] = lm;
      }
    }
  } else if (rawForms && typeof rawForms === 'object') {
    for (const [k, v] of Object.entries(rawForms as Record<string, unknown>)) {
      const sf = k.trim().toLowerCase();
      const lm = String(v || '').trim().toLowerCase();
      if (sf && lm) forms[sf] = lm;
    }
  }

  const audioBaseUrl = typeof parsed.audioBaseUrl === 'string' ? parsed.audioBaseUrl.trim() : undefined;
  return { entries, forms, audioBaseUrl };
}

class CloudDictService {
  private entriesByLemma = new Map<string, CloudDictEntry>();
  private entriesByVocabId = new Map<string, CloudDictEntry>();
  private formsMap = new Map<string, string>();
  private audioBaseUrl = '';
  private currentVersion = '';
  private currentSha256 = '';
  private hydrated = false;
  private syncing = false;
  private lastError: string | null = null;
  private initPromise: Promise<void> | null = null;
  private inflightAudioCaches = new Set<string>();

  public getStatus(): CloudDictStatus {
    return {
      hydrated: this.hydrated,
      syncing: this.syncing,
      version: this.currentVersion,
      entryCount: this.entriesByLemma.size,
      formCount: this.formsMap.size,
      audioBaseUrl: this.audioBaseUrl,
      lastError: this.lastError,
    };
  }

  private loadIntoMemory(snap: {
    version: string;
    sha256: string;
    audioBaseUrl: string;
    entries: CloudDictEntry[];
    forms: Record<string, string>;
  }): void {
    const nextByLemma = new Map<string, CloudDictEntry>();
    const nextById = new Map<string, CloudDictEntry>();
    const nextForms = new Map<string, string>();

    for (const entry of snap.entries) {
      nextByLemma.set(entry.lemma.toLowerCase(), entry);
      nextById.set(entry.vocabId.toLowerCase(), entry);
    }
    for (const [sf, lm] of Object.entries(snap.forms)) {
      nextForms.set(sf.toLowerCase(), lm.toLowerCase());
    }

    this.entriesByLemma = nextByLemma;
    this.entriesByVocabId = nextById;
    this.formsMap = nextForms;
    this.audioBaseUrl = snap.audioBaseUrl;
    this.currentVersion = snap.version;
    this.currentSha256 = snap.sha256;
    this.hydrated = nextByLemma.size > 0;
  }

  /**
   * Hydrate from IndexedDB immediately (0ms offline), then check /api/lexicon/manifest in background.
   */
  public initAndSync(force = false): Promise<void> {
    if (this.initPromise && !force) {
      return this.initPromise;
    }

    const run = async () => {
      this.syncing = true;
      this.lastError = null;
      try {
        if (!this.hydrated) {
          const cached = await readStoredSnapshot();
          if (cached && Array.isArray(cached.entries) && cached.entries.length > 0) {
            this.loadIntoMemory(cached);
          }
        }

        // Fetch manifest from Backend
        const rawManifest = await defaultApiClient
          .request<Record<string, unknown>>('/api/lexicon/manifest', {
            method: 'GET',
            skipAuthHeader: true,
          })
          .catch(() => null);

        if (!rawManifest) return;

        const manifest = normalizeManifest(rawManifest, defaultApiClient.getBaseUrl());
        if (!manifest) return;

        // Always keep latest audioBaseUrl if provided
        if (manifest.audioBaseUrl && !this.audioBaseUrl) {
          this.audioBaseUrl = manifest.audioBaseUrl;
        }

        const isUpToDate =
          this.hydrated &&
          this.currentVersion === manifest.version &&
          (!manifest.sha256 || !this.currentSha256 || this.currentSha256 === manifest.sha256);

        if (isUpToDate) {
          return;
        }

        // Download dict_core_<version>.json.gz
        const resp = await fetch(manifest.dictUrl, { redirect: 'error' });
        if (!resp.ok) {
          throw new Error(`下载核心词典快照失败 (HTTP ${resp.status})`);
        }
        const downloaded = await resp.arrayBuffer();
        const bytes = new Uint8Array(downloaded);
        const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

        let plainBuf = downloaded;
        if (isGzip) {
          if (typeof DecompressionStream === 'undefined') {
            throw new Error('当前浏览器不支持 DecompressionStream(gzip) 解压核心词典快照');
          }
          plainBuf = await new Response(
            new Blob([downloaded]).stream().pipeThrough(new DecompressionStream('gzip'))
          ).arrayBuffer();
        }

        if (manifest.sha256) {
          const [rawHash, plainHash] = await Promise.all([
            computeSha256Hex(downloaded),
            plainBuf === downloaded ? Promise.resolve('') : computeSha256Hex(plainBuf),
          ]);
          if (rawHash !== manifest.sha256 && plainHash !== manifest.sha256) {
            throw new Error('核心词典快照 SHA-256 校验未通过');
          }
        }

        const text = new TextDecoder('utf-8').decode(plainBuf);
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const { entries, forms, audioBaseUrl: payloadAudioBase } = parseSnapshotPayload(parsed);

        if (entries.length === 0) {
          return;
        }

        let effectiveAudioBase = manifest.audioBaseUrl || payloadAudioBase || this.audioBaseUrl;
        if (effectiveAudioBase && !effectiveAudioBase.endsWith('/')) {
          effectiveAudioBase += '/';
        }

        const stored: StoredCloudSnapshot = {
          key: IDB_CORE_KEY,
          version: manifest.version,
          sha256: manifest.sha256,
          audioBaseUrl: effectiveAudioBase,
          updatedAt: manifest.updatedAt,
          entries,
          forms,
        };

        this.loadIntoMemory(stored);
        await writeStoredSnapshot(stored);
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        console.warn('[cloudDictService] sync skipped or failed:', this.lastError);
      } finally {
        this.syncing = false;
      }
    };

    this.initPromise = run();
    return this.initPromise;
  }

  /**
   * Resolves a CloudDictEntry's audioFile (`au`) against `audioBaseUrl` into 1 (or 2 for polyphone) full OSS URLs.
   */
  public resolveEntryAudioUrls(entry: CloudDictEntry): string[] {
    if (entry.audioUrls && entry.audioUrls.length > 0) {
      return entry.audioUrls;
    }
    if (entry.audioUrl) {
      return [entry.audioUrl];
    }

    const segments = (entry.audioFile || `${entry.vocabId}.mp3`)
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    const out: string[] = [];
    for (const seg of segments) {
      if (/^https?:\/\//i.test(seg)) {
        out.push(seg);
        continue;
      }
      if (!this.audioBaseUrl) continue;
      const cleanSeg = seg.replace(/^\/+/, '');
      const hasQuery = cleanSeg.includes('?');
      const url = hasQuery
        ? `${this.audioBaseUrl}${cleanSeg}`
        : entry.audioVersion > 0
        ? `${this.audioBaseUrl}${cleanSeg}?v=${entry.audioVersion}`
        : `${this.audioBaseUrl}${cleanSeg}`;
      out.push(url);
    }
    return out;
  }

  /**
   * O(1) lookup against the local IndexedDB-hydrated 7,070-word cloud core snapshot.
   */
  public lookupCloudLexicon(rawTextOrRef: string, vocabIdHint?: string): CloudDictLookupMatch | null {
    if (!this.hydrated) return null;

    // 1. Direct vocabId hit
    const cleanId = (vocabIdHint || (rawTextOrRef.startsWith('voc_') ? rawTextOrRef : '')).trim().toLowerCase();
    if (cleanId) {
      const byId = this.entriesByVocabId.get(cleanId);
      if (byId) {
        return {
          entry: byId,
          matchedBy: 'vocabId',
          resolvedLemma: byId.lemma,
          audioUrls: this.resolveEntryAudioUrls(byId),
        };
      }
    }

    const cleaned = rawTextOrRef
      .trim()
      .replace(/^[^a-zA-Z0-9\u00C0-\u024F]+|[^a-zA-Z0-9\u00C0-\u024F.]+$/g, '')
      .toLowerCase();
    if (!cleaned) return null;

    // 2. Exact lemma hit
    const exact = this.entriesByLemma.get(cleaned);
    if (exact) {
      return {
        entry: exact,
        matchedBy: 'exact',
        resolvedLemma: exact.lemma,
        audioUrls: this.resolveEntryAudioUrls(exact),
      };
    }

    // 3. Irregular form / alias hit (e.g. sank -> sink, café -> cafe, fro -> to and fro)
    const mappedLemma = this.formsMap.get(cleaned);
    if (mappedLemma) {
      const byForm = this.entriesByLemma.get(mappedLemma);
      if (byForm) {
        return {
          entry: byForm,
          matchedBy: 'irregular_form',
          resolvedLemma: byForm.lemma,
          audioUrls: this.resolveEntryAudioUrls(byForm),
        };
      }
    }

    // 4. Morphological candidate reduction (plurals, -ed, -ing, -er, irregular verbs)
    const candidates = generatePhraseCandidates(cleaned);
    for (const cand of candidates) {
      if (cand === cleaned) continue;
      const mappedCand = this.formsMap.get(cand);
      const target = mappedCand ? this.entriesByLemma.get(mappedCand) : this.entriesByLemma.get(cand);
      if (target) {
        return {
          entry: target,
          matchedBy: mappedCand ? 'irregular_form' : 'morphology',
          resolvedLemma: target.lemma,
          audioUrls: this.resolveEntryAudioUrls(target),
        };
      }
    }

    return null;
  }

  /**
   * Resolves OSS audio URL(s) for a word or vocabId from the synced cloud dictionary.
   */
  public resolveCloudAudioUrls(query: { vocabId?: string; word?: string }): string[] {
    const match = this.lookupCloudLexicon(query.word || query.vocabId || '', query.vocabId);
    return match ? match.audioUrls : [];
  }

  /**
   * L3 online lookup for extended / out-of-core words via Backend POST /api/dictionary/lookup.
   */
  public async lookupOnlineDictionary(
    word: string,
    contextSentence?: string
  ): Promise<{ entry: CloudDictEntry; audioUrls: string[] } | null> {
    const clean = word.trim();
    if (!clean) return null;
    try {
      const res = await defaultApiClient.request<Record<string, unknown>>('/api/dictionary/lookup', {
        method: 'POST',
        body: {
          word: clean,
          ...(contextSentence ? { contextSentence } : {}),
        },
      });
      const rawEntry =
        res.entry && typeof res.entry === 'object'
          ? (res.entry as Record<string, unknown>)
          : res.item && typeof res.item === 'object'
          ? (res.item as Record<string, unknown>)
          : res;
      const entry = normalizeCompactEntry(rawEntry, clean);
      if (!entry) return null;

      // Capture top-level audioUrl(s) if returned outside nested entry
      if (!entry.audioUrl && typeof res.audioUrl === 'string' && res.audioUrl.trim()) {
        entry.audioUrl = res.audioUrl.trim();
        entry.audioUrls = [res.audioUrl.trim()];
      }
      const audioUrls = this.resolveEntryAudioUrls(entry);
      return { entry, audioUrls };
    } catch {
      return null;
    }
  }

  /**
   * Checks CacheStorage (`eat.student-pro.vocab-audio.v1`) by exact versioned URL.
   * Returns a temporary Blob Object URL if cached (0ms offline playback), or null on miss.
   */
  public async getCachedAudioObjectUrl(url: string): Promise<string | null> {
    if (!url || typeof globalThis.caches === 'undefined') return null;
    try {
      const cache = await globalThis.caches.open(VOCAB_AUDIO_CACHE_NAME);
      const hit = await cache.match(url);
      if (!hit || !hit.ok) return null;
      const blob = await hit.blob();
      if (!blob || blob.size < 128) return null;
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }

  /**
   * Fetches and stores a single versioned audio URL in CacheStorage in the background.
   */
  public async cacheAudioUrl(url: string): Promise<boolean> {
    if (!url || typeof globalThis.caches === 'undefined') return false;
    if (this.inflightAudioCaches.has(url)) return false;
    this.inflightAudioCaches.add(url);
    try {
      const cache = await globalThis.caches.open(VOCAB_AUDIO_CACHE_NAME);
      const existing = await cache.match(url);
      if (existing && existing.ok) return true;

      const resp = await fetch(url, { mode: 'cors', redirect: 'error' });
      if (!resp.ok) return false;
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/json')) return false;
      await cache.put(url, resp.clone());
      return true;
    } catch {
      return false;
    } finally {
      this.inflightAudioCaches.delete(url);
    }
  }

  /**
   * Pre-warms all vocabulary MP3s of a loaded article into CacheStorage (concurrency = 4).
   */
  public async prewarmArticleVocabAudio(
    vocabDictionary: Record<string, VocabItem> | null | undefined,
    concurrency = 4
  ): Promise<void> {
    if (!vocabDictionary || typeof globalThis.caches === 'undefined') return;

    // Ensure local cloud snapshot is at least hydrated from IndexedDB
    if (!this.hydrated) {
      await this.initAndSync().catch(() => {});
    }

    const urls: string[] = [];
    const seen = new Set<string>();
    const pushUrl = (u: string) => {
      if (u && /^https?:\/\//i.test(u) && !seen.has(u)) {
        seen.add(u);
        urls.push(u);
      }
    };

    for (const [key, item] of Object.entries(vocabDictionary)) {
      if (!item || typeof item !== 'object') continue;
      const resolved = this.resolveCloudAudioUrls({ vocabId: item.id || key, word: item.word });
      resolved.forEach(pushUrl);
    }

    if (urls.length === 0) return;

    let cursor = 0;
    const worker = async () => {
      while (cursor < urls.length) {
        const idx = cursor++;
        await this.cacheAudioUrl(urls[idx]);
      }
    };

    const workers = Math.min(concurrency, urls.length);
    await Promise.all(Array.from({ length: workers }, () => worker()));
  }
}

export const cloudDictService = new CloudDictService();
