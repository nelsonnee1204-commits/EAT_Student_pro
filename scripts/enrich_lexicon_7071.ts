/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import { ThinkingLevel } from '@google/genai';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  enrichSeedBatchResilient,
  LEXICON_PROMPT_VERSION,
  validateEnrichedLexiconBatch,
  type LexiconEnrichedItem,
  type LexiconQaIssue,
  type LexiconSeedItem,
} from '../server/lexiconEnricher.ts';
import {
  listLlmProviderStatuses,
  resolveDefaultModel,
  resolveDefaultProvider,
  type LlmProviderId,
  type LlmTokenUsage,
} from '../server/llmAdapter.ts';

const ROOT_DIR = path.resolve(process.cwd());
const SEED_FILE = path.join(ROOT_DIR, 'dataset', 'lexicon-seed', 'eat_core_seed_7071.json');
const OUTPUT_ROOT = path.join(ROOT_DIR, 'dataset', 'lexicon-output');
const BY_LETTER_DIR = path.join(OUTPUT_ROOT, 'by-letter');
const MANIFEST_FILE = path.join(OUTPUT_ROOT, 'lexicon_batch_manifest.json');
const MERGED_SYLLABUS_FILE = path.join(OUTPUT_ROOT, 'eat_lexicon_core_7071.syllabus.json');
const FAILURES_REPORT_FILE = path.join(OUTPUT_ROOT, 'qa_failures_report.json');

const DEFAULT_LEXICON_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const VOLUME_MAX_WORDS = 150;
const API_CALL_BATCH_SIZE = 25;
const DAILY_TARGET_WORDS = 1800; // ~4 days for full 7,071 words

interface SeedFilePayload {
  schemaVersion: string;
  items: LexiconSeedItem[];
}

interface FailureRecord {
  volumeId: string;
  clientItemId: string;
  lemma: string;
  error?: string;
  issues: LexiconQaIssue[];
}

interface VolumePlanEntry {
  volumeId: string; // e.g. A01, A02, B01
  letter: string; // e.g. A..Z
  dayIndex: number; // 1..4
  startWordIndex: number; // 1-based inclusive
  endWordIndex: number; // 1-based inclusive
  wordCount: number;
  firstLemma: string;
  lastLemma: string;
  filename: string; // e.g. "A01_0001-0150.json"
  status: 'pending' | 'partial' | 'completed';
  completedCount: number;
  failedCount: number;
  provider?: string;
  model?: string;
  updatedAt?: string;
  usage?: LlmTokenUsage;
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getLetterTag(lemma: string): string {
  const ch = (lemma || '').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(ch) ? ch : 'OTHER';
}

function buildVolumePlans(seeds: LexiconSeedItem[]): VolumePlanEntry[] {
  const grouped = new Map<string, Array<{ order: number; seed: LexiconSeedItem }>>();
  seeds.forEach((seed, idx) => {
    const letter = getLetterTag(seed.lemma);
    const list = grouped.get(letter) || [];
    list.push({ order: idx + 1, seed });
    grouped.set(letter, list);
  });

  const plans: VolumePlanEntry[] = [];
  for (const [letter, rows] of grouped.entries()) {
    const totalVols = Math.ceil(rows.length / VOLUME_MAX_WORDS);
    for (let v = 0; v < totalVols; v++) {
      const slice = rows.slice(v * VOLUME_MAX_WORDS, (v + 1) * VOLUME_MAX_WORDS);
      const volumeId = `${letter}${pad2(v + 1)}`;
      const startWordIndex = slice[0].order;
      const endWordIndex = slice[slice.length - 1].order;
      const dayIndex = Math.min(4, Math.floor((startWordIndex - 1) / DAILY_TARGET_WORDS) + 1);
      plans.push({
        volumeId,
        letter,
        dayIndex,
        startWordIndex,
        endWordIndex,
        wordCount: slice.length,
        firstLemma: slice[0].seed.lemma,
        lastLemma: slice[slice.length - 1].seed.lemma,
        filename: `${volumeId}_${pad4(startWordIndex)}-${pad4(endWordIndex)}.json`,
        status: 'pending',
        completedCount: 0,
        failedCount: 0,
      });
    }
  }
  return plans;
}

async function ensureOutputDirs(): Promise<void> {
  await fs.mkdir(BY_LETTER_DIR, { recursive: true });
}

async function readVolumeItemsSafe(filename: string): Promise<LexiconEnrichedItem[]> {
  const fullPath = path.join(BY_LETTER_DIR, filename);
  try {
    const text = await fs.readFile(fullPath, 'utf8');
    const parsed: Array<LexiconEnrichedItem & Record<string, unknown>> = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    for (const item of parsed) {
      for (const key of ['definitionChinese', 'displayWord', 'examLevel', 'dictTier', 'isCoreDict']) {
        delete item[key];
      }
    }
    return parsed;
  } catch {
    return [];
  }
}

async function readExistingManifestMeta(): Promise<
  Map<string, Pick<VolumePlanEntry, 'provider' | 'model' | 'updatedAt' | 'usage' | 'failedCount'>>
> {
  const map = new Map<
    string,
    Pick<VolumePlanEntry, 'provider' | 'model' | 'updatedAt' | 'usage' | 'failedCount'>
  >();
  try {
    const raw = JSON.parse(await fs.readFile(MANIFEST_FILE, 'utf8')) as {
      volumes?: VolumePlanEntry[];
    };
    for (const vol of raw.volumes || []) {
      map.set(vol.volumeId, {
        provider: vol.provider,
        model: vol.model,
        updatedAt: vol.updatedAt,
        usage: vol.usage,
        failedCount: vol.failedCount || 0,
      });
    }
  } catch {
    // Manifest doesn't exist yet
  }
  return map;
}

async function syncManifestFromDisk(seeds: LexiconSeedItem[]): Promise<{
  plans: VolumePlanEntry[];
  itemsByVolume: Map<string, LexiconEnrichedItem[]>;
}> {
  await ensureOutputDirs();
  const plans = buildVolumePlans(seeds);
  const prevMeta = await readExistingManifestMeta();
  const itemsByVolume = new Map<string, LexiconEnrichedItem[]>();

  for (const plan of plans) {
    const items = await readVolumeItemsSafe(plan.filename);
    itemsByVolume.set(plan.volumeId, items);
    plan.completedCount = items.length;
    const prev = prevMeta.get(plan.volumeId);
    if (prev) {
      plan.provider = prev.provider;
      plan.model = prev.model;
      plan.updatedAt = prev.updatedAt;
      plan.usage = prev.usage;
      plan.failedCount = prev.failedCount;
    }
    if (items.length >= plan.wordCount) {
      plan.status = 'completed';
      plan.failedCount = 0;
    } else if (items.length > 0) {
      plan.status = 'partial';
    } else {
      plan.status = 'pending';
    }
  }

  await writeManifest(seeds.length, plans);
  return { plans, itemsByVolume };
}

async function writeManifest(totalSeeds: number, plans: VolumePlanEntry[]): Promise<void> {
  const daySummary = [1, 2, 3, 4].map((d) => {
    const dayVols = plans.filter((p) => p.dayIndex === d);
    const totalWords = dayVols.reduce((sum, v) => sum + v.wordCount, 0);
    const doneWords = dayVols.reduce((sum, v) => sum + v.completedCount, 0);
    const doneVols = dayVols.filter((v) => v.status === 'completed').length;
    return {
      dayIndex: d,
      volumeRange: `${dayVols[0]?.volumeId || ''}..${dayVols[dayVols.length - 1]?.volumeId || ''}`,
      wordRange: `${pad4(dayVols[0]?.startWordIndex || 0)}-${pad4(dayVols[dayVols.length - 1]?.endWordIndex || 0)}`,
      totalVolumes: dayVols.length,
      completedVolumes: doneVols,
      totalWords,
      completedWords: doneWords,
    };
  });

  const manifest = {
    schemaVersion: '2.0',
    outputLayout: 'by-letter-only (max 150 words/volume, pure JSON array)',
    promptVersion: LEXICON_PROMPT_VERSION,
    generatedAt: new Date().toISOString(),
    volumeMaxWords: VOLUME_MAX_WORDS,
    apiCallBatchSize: API_CALL_BATCH_SIZE,
    dailyTargetWords: DAILY_TARGET_WORDS,
    totalSeeds,
    totalVolumes: plans.length,
    completedVolumes: plans.filter((p) => p.status === 'completed').length,
    completedWords: plans.reduce((sum, p) => sum + p.completedCount, 0),
    days: daySummary,
    volumes: plans,
  };

  await fs.writeFile(MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

function parseCliArgs(argv: string[]) {
  const args = new Map<string, string | boolean>();
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const eq = raw.indexOf('=');
    if (eq > 0) {
      args.set(raw.slice(2, eq), raw.slice(eq + 1));
    } else {
      args.set(raw.slice(2), true);
    }
  }
  return args;
}

function parseRangeString(spec: string): { start: number; end: number } | null {
  const m = spec.trim().match(/^(\d+)(?:\.\.|-|,)(\d+)$/);
  if (m) return { start: Number(m[1]), end: Number(m[2]) };
  const single = spec.trim().match(/^(\d+)$/);
  if (single) {
    const n = Number(single[1]);
    return { start: n, end: n };
  }
  return null;
}

function selectVolumesBySpec(plans: VolumePlanEntry[], spec: string): VolumePlanEntry[] {
  const trimmed = spec.trim().toUpperCase();
  if (trimmed.includes('..')) {
    const [a, b] = trimmed.split('..').map((s) => s.trim());
    const idxA = plans.findIndex((p) => p.volumeId === a);
    const idxB = plans.findIndex((p) => p.volumeId === b);
    if (idxA >= 0 && idxB >= idxA) {
      return plans.slice(idxA, idxB + 1);
    }
  }
  const tokens = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  return plans.filter((p) =>
    tokens.some((tok) => (tok.length === 1 ? p.letter === tok : p.volumeId === tok))
  );
}

function printStatusSummary(plans: VolumePlanEntry[]): void {
  const totalWords = plans.reduce((s, p) => s + p.wordCount, 0);
  const doneWords = plans.reduce((s, p) => s + p.completedCount, 0);
  const doneVols = plans.filter((p) => p.status === 'completed').length;
  const totalTokens = plans.reduce((s, p) => s + (p.usage?.totalTokens || 0), 0);

  console.log('\n=== EAT 云字典 7,071 词分卷建设进度（by-letter 单轨目录） ===');
  console.log(`分卷目录: ${BY_LETTER_DIR}`);
  console.log(`总进度  : ${doneWords}/${totalWords} 词 (${doneVols}/${plans.length} 卷完成, 累计 Token=${totalTokens})`);
  console.log('------------------------------------------------------------');
  for (const d of [1, 2, 3, 4]) {
    const dv = plans.filter((p) => p.dayIndex === d);
    const dw = dv.reduce((s, p) => s + p.completedCount, 0);
    const tw = dv.reduce((s, p) => s + p.wordCount, 0);
    const dc = dv.filter((p) => p.status === 'completed').length;
    console.log(
      `Day ${d} [${dv[0]?.volumeId}..${dv[dv.length - 1]?.volumeId} | ${pad4(dv[0]?.startWordIndex || 0)}-${pad4(dv[dv.length - 1]?.endWordIndex || 0)}]: ` +
        `${dw}/${tw} 词 (${dc}/${dv.length} 卷)`
    );
  }
  console.log('');
}

async function mergeOutputs(
  seeds: LexiconSeedItem[],
  plans: VolumePlanEntry[],
  itemsByVolume: Map<string, LexiconEnrichedItem[]>,
  failures: FailureRecord[] = []
): Promise<void> {
  const seedByClientId = new Map(seeds.map((s, idx) => [s.clientItemId, { seed: s, order: idx + 1 }]));
  const allItems: LexiconEnrichedItem[] = [];

  for (const plan of plans) {
    const list = itemsByVolume.get(plan.volumeId);
    if (list && list.length > 0) {
      allItems.push(...list);
    }
  }

  allItems.sort((a, b) => {
    const oa = seedByClientId.get(a.clientItemId)?.order ?? 999999;
    const ob = seedByClientId.get(b.clientItemId)?.order ?? 999999;
    return oa - ob;
  });

  const syllabusRecords = allItems.map((item) => {
    const seed = seedByClientId.get(item.clientItemId)?.seed;
    return {
      vocabId: item.vocabId,
      lemma: item.lemma,
      pos: item.pos,
      phonetic: item.phonetic,
      chinese: item.chinese,
      englishDef: item.englishDef,
      collocation: item.collocation,
      exampleSentence: item.exampleSentence,
      level: item.level,
      ...(item.cefrLevel ? { cefrLevel: item.cefrLevel } : {}),
      isPolyphone: item.isPolyphone,
      audioFile: item.audioFile,
      aliases: seed?.aliases || [],
    };
  });

  await fs.writeFile(MERGED_SYLLABUS_FILE, `${JSON.stringify(syllabusRecords, null, 2)}\n`, 'utf8');
  await fs.writeFile(FAILURES_REPORT_FILE, `${JSON.stringify(failures, null, 2)}\n`, 'utf8');

  console.log(
    `[merge] 已合并 ${allItems.length} 词 →\n` +
      `  - 全量入库/发布包: ${MERGED_SYLLABUS_FILE}\n` +
      `  - 失败明细清单 (${failures.length} 条): ${FAILURES_REPORT_FILE}`
  );
}

async function runQaSelfCheckOnEvalFixture(seeds: LexiconSeedItem[]): Promise<void> {
  const h2Path = path.join(ROOT_DIR, 'public', 'assets', 'aistudio', 'hydrogen-2_4aed4c77.json');
  const raw = (await fs.readFile(h2Path, 'utf8')).trim();
  const clean = raw.startsWith('json') ? raw.slice(raw.indexOf('[')) : raw;
  const h2Items = JSON.parse(clean) as LexiconEnrichedItem[];
  const seedById = new Map(seeds.map((s) => [s.clientItemId, s]));
  const matchedSeeds = h2Items.map((it) => seedById.get(it.clientItemId)!).filter(Boolean);
  // The historical evaluation fixture predates two-group fields in prompt v2.1.
  const qa = validateEnrichedLexiconBatch(matchedSeeds, h2Items, true);
  console.log(
    `[qa-selfcheck] hydrogen-2 40词验证: valid=${qa.validItems.length}/${matchedSeeds.length}, errors=${qa.errors.length}, warnings=${qa.warnings.length}`
  );
  if (qa.errors.length > 0) {
    console.error(qa.errors);
    process.exitCode = 1;
  }
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const seedRaw = JSON.parse(await fs.readFile(SEED_FILE, 'utf8')) as SeedFilePayload;
  const seeds = seedRaw.items;

  if (args.has('qa-selfcheck')) {
    await runQaSelfCheckOnEvalFixture(seeds);
    return;
  }

  const { plans, itemsByVolume } = await syncManifestFromDisk(seeds);

  if (args.has('prepare')) {
    printStatusSummary(plans);
    console.log(`[prepare] 已生成/刷新分卷清单 (${plans.length} 卷): ${MANIFEST_FILE}`);
    console.log(
      `[prepare] 示例分卷文件: ${plans[0].filename}, ${plans[1].filename} ... ${plans[plans.length - 1].filename}`
    );
    return;
  }

  if (args.has('status')) {
    printStatusSummary(plans);
    console.log('已配置大模型环境变量状态:', listLlmProviderStatuses());
    return;
  }

  if (args.has('merge')) {
    await mergeOutputs(seeds, plans, itemsByVolume);
    return;
  }

  const provider = (String(args.get('provider') || '') || resolveDefaultProvider()) as LlmProviderId;
  const defaultModel = provider === 'gemini'
    ? process.env.LEXICON_GEMINI_MODEL?.trim() || DEFAULT_LEXICON_GEMINI_MODEL
    : resolveDefaultModel(provider);
  const model = String(args.get('model') || '') || defaultModel;
  const thinkingLevel = provider === 'gemini' &&
    (model === DEFAULT_LEXICON_GEMINI_MODEL || model === 'gemini-2.5-flash')
    ? ThinkingLevel.MINIMAL
    : undefined;
  const rpm = Math.max(1, Number(args.get('rpm') || 6));
  const minIntervalMs = Math.ceil(60_000 / rpm);
  const force = Boolean(args.has('force'));
  const retryFailedOnly = Boolean(args.has('retry-failed'));

  let targetPlans: VolumePlanEntry[] = [];
  if (retryFailedOnly) {
    targetPlans = plans.filter((p) => p.status !== 'completed');
  } else if (typeof args.get('volume') === 'string' || typeof args.get('volumes') === 'string') {
    const spec = String(args.get('volume') || args.get('volumes'));
    targetPlans = selectVolumesBySpec(plans, spec);
  } else if (typeof args.get('day') === 'string') {
    const dayNum = Number(args.get('day'));
    targetPlans = plans.filter((p) => p.dayIndex === dayNum);
  } else if (typeof args.get('range') === 'string') {
    const wr = parseRangeString(String(args.get('range')));
    if (!wr) throw new Error(`无效 --range 参数: ${args.get('range')}`);
    targetPlans = plans.filter((p) => p.endWordIndex >= wr.start && p.startWordIndex <= wr.end);
  } else if (args.has('all')) {
    targetPlans = plans;
  } else {
    console.log(
      '提示：请指定执行范围，例如：\n' +
        '  --volume=A01           (试跑第1卷 150词)\n' +
        '  --volumes=A01..A04     (跑完整个字母 A)\n' +
        '  --day=1                (跑第1天 ~1800词)\n' +
        '  --range=1..200         (按词序范围试跑)\n' +
        '  --retry-failed         (补跑未完成词条)'
    );
    printStatusSummary(plans);
    return;
  }

  if (!force) {
    targetPlans = targetPlans.filter((p) => p.status !== 'completed');
  }

  if (targetPlans.length === 0) {
    console.log('✅ 目标范围内所有分卷均已完成，无需重复调用 API。可用 --merge 合并导出总包。');
    printStatusSummary(plans);
    return;
  }

  const providerStatus = listLlmProviderStatuses().find((p) => p.provider === provider);
  if (!providerStatus?.configured) {
    const requiredSettings = {
      gemini: 'GEMINI_API_KEY',
      deepseek: 'DEEPSEEK_API_KEY',
      openai: 'OPENAI_API_KEY',
      openai_compatible: 'LLM_API_KEY 和 LLM_BASE_URL',
    };
    const settings = requiredSettings[provider];
    console.error(settings
      ? `\n❌ [${provider}] 缺少配置，请在项目根目录 .env 或环境变量中设置 ${settings} 后重试。\n`
      : `\n❌ 未知模型供应商：${provider}。\n`);
    printStatusSummary(plans);
    process.exitCode = 1;
    return;
  }

  console.log(
    `🚀 启动 EAT 云字典分卷建词：provider=${provider}, model=${model}, prompt=${LEXICON_PROMPT_VERSION}, ` +
      `目标分卷=${targetPlans.map((p) => p.volumeId).join(',')}, API切片=${API_CALL_BATCH_SIZE}词/次, 控速=${rpm} RPM`
  );

  let lastCallStartedAt = 0;
  const runFailures: FailureRecord[] = [];

  for (let vIdx = 0; vIdx < targetPlans.length; vIdx++) {
    const plan = targetPlans[vIdx];
    const volumeSeeds = seeds.slice(plan.startWordIndex - 1, plan.endWordIndex);
    const seedOrderMap = new Map(volumeSeeds.map((s, idx) => [s.clientItemId, idx]));

    const existingItems = force ? [] : itemsByVolume.get(plan.volumeId) || [];
    const itemMap = new Map(existingItems.map((it) => [it.clientItemId, it]));
    const pendingSeeds = volumeSeeds.filter((s) => !itemMap.has(s.clientItemId));

    if (pendingSeeds.length === 0) continue;

    const totalSubBatches = Math.ceil(pendingSeeds.length / API_CALL_BATCH_SIZE);
    let volumeUsage: LlmTokenUsage = plan.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    let volFailedCount = 0;

    console.log(
      `\n📦 [${vIdx + 1}/${targetPlans.length}] 开始分卷 ${plan.filename}（待生成 ${pendingSeeds.length}/${plan.wordCount} 词，分 ${totalSubBatches} 次 API 调用）`
    );

    for (let b = 0; b < totalSubBatches; b++) {
      const subSeeds = pendingSeeds.slice(b * API_CALL_BATCH_SIZE, (b + 1) * API_CALL_BATCH_SIZE);

      const waitMs = Math.max(0, minIntervalMs - (Date.now() - lastCallStartedAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      lastCallStartedAt = Date.now();

      const t0 = Date.now();
      const result = await enrichSeedBatchResilient(subSeeds, {
        provider,
        model,
        thinkingLevel,
        label: `lexicon.${plan.volumeId}.${b + 1}`,
      });

      for (const item of result.items) {
        itemMap.set(item.clientItemId, item);
      }
      for (const fail of result.failures) {
        volFailedCount += 1;
        runFailures.push({
          volumeId: plan.volumeId,
          clientItemId: fail.seed.clientItemId,
          lemma: fail.seed.lemma,
          error: fail.error,
          issues: fail.issues,
        });
      }

      volumeUsage = {
        inputTokens: volumeUsage.inputTokens + result.usage.inputTokens,
        outputTokens: volumeUsage.outputTokens + result.usage.outputTokens,
        totalTokens: volumeUsage.totalTokens + result.usage.totalTokens,
      };

      // Immediately persist updated pure JSON array after every 25-word call (resumable!)
      const orderedItems = Array.from(itemMap.values()).sort(
        (a, b2) => (seedOrderMap.get(a.clientItemId) ?? 0) - (seedOrderMap.get(b2.clientItemId) ?? 0)
      );
      await fs.writeFile(
        path.join(BY_LETTER_DIR, plan.filename),
        `${JSON.stringify(orderedItems, null, 2)}\n`,
        'utf8'
      );
      itemsByVolume.set(plan.volumeId, orderedItems);

      plan.completedCount = orderedItems.length;
      plan.failedCount = volFailedCount;
      plan.status = orderedItems.length >= plan.wordCount ? 'completed' : 'partial';
      plan.provider = result.provider;
      plan.model = result.model;
      plan.updatedAt = new Date().toISOString();
      plan.usage = volumeUsage;
      await writeManifest(seeds.length, plans);

      console.log(
        `   [${plan.volumeId} ${b + 1}/${totalSubBatches}] +${result.items.length}/${subSeeds.length} 词 ` +
          `(累计 ${orderedItems.length}/${plan.wordCount}), fail=${result.failures.length}, ` +
          `tokens=${result.usage.totalTokens}, ${Date.now() - t0}ms`
      );
    }
  }

  const finalState = await syncManifestFromDisk(seeds);
  printStatusSummary(finalState.plans);
  await mergeOutputs(seeds, finalState.plans, finalState.itemsByVolume, runFailures);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error('\n❌ 批量建词任务终止:', msg);
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ConnectTimeoutError/i.test(msg)) {
    console.error(
      '\n💡 网络连接排查提示（macOS / 国内本地终端常见原因）：\n' +
        '   Node.js 原生 fetch 默认不会读取浏览器/系统 HTTP 代理。\n' +
        '   请选择以下任一方式后重试（已完成分片会自动断点续跑）：\n' +
        '   1. 打开代理软件的系统级【TUN / 增强模式】后再运行；\n' +
        '   2. 或在命令前显式指定 Node 代理端口（把 7890 改为你本机代理端口）：\n' +
        '      NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7890 npm run lexicon:enrich -- --volume=A01\n' +
        '   3. 或改用国内直连模型：在 .env 配 DEEPSEEK_API_KEY 后加 --provider=deepseek\n'
    );
  }
  process.exitCode = 1;
});
