/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * One-shot CLI script to push Mode 1 aliases patch (98 forms across 98 core words)
 * into Backend RDS via `/api/workbench/lexicon/batch-upsert` + `/api/workbench/lexicon/batch-approve`,
 * preserving existing audio and reviewStatus.
 *
 * Usage:
 *   EAT_BACKEND_URL=https://ihotelcloud.cn/eat TEACHER_TOKEN="<your_jwt>" npx tsx scripts/sync_aliases_patch.ts --dry-run
 *   EAT_BACKEND_URL=https://ihotelcloud.cn/eat TEACHER_TOKEN="<your_jwt>" npx tsx scripts/sync_aliases_patch.ts
 */

import 'dotenv/config';
import { promises as fs } from 'node:fs';
import path from 'node:path';

interface AliasPatchVocab {
  vocabId: string;
  lemma: string;
  addAliases: string[];
  categories: string[];
}

interface AliasPatchFile {
  totalForms: number;
  totalVocabEntries: number;
  byVocab: AliasPatchVocab[];
}

async function fetchJson<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${url}: ${text.slice(0, 300)}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const baseUrl = (
    process.env.EAT_BACKEND_URL ||
    process.env.VITE_API_BASE_URL ||
    'https://ihotelcloud.cn/eat'
  ).replace(/\/+$/, '');
  const token = (process.env.TEACHER_TOKEN || process.env.EAT_TEACHER_TOKEN || '').trim();

  const patchPath = path.resolve(process.cwd(), 'dataset', 'lexicon-seed', 'eat_aliases_patch.json');
  const patch = JSON.parse(await fs.readFile(patchPath, 'utf8')) as AliasPatchFile;

  console.log(
    `📦 已加载模式 1 别名补齐表：${patch.totalForms} 条映射 / ${patch.totalVocabEntries} 个核心词（dryRun=${dryRun}）`
  );

  if (!token) {
    console.error(
      '\n❌ 缺少教师登录令牌 TEACHER_TOKEN。\n' +
        '请在浏览器工作台 DevTools → Application → Local Storage 复制 eat_auth_token 后执行：\n' +
        '  TEACHER_TOKEN="<token>" npx tsx scripts/sync_aliases_patch.ts --dry-run\n' +
        '  TEACHER_TOKEN="<token>" npx tsx scripts/sync_aliases_patch.ts\n'
    );
    process.exitCode = 1;
    return;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // 1. Fetch current RDS records for each target vocabId (preserve all existing fields & audio!)
  const upsertItems: Array<Record<string, unknown>> = [];
  const previouslyApprovedIds: string[] = [];
  const missingInRds: string[] = [];

  for (const entry of patch.byVocab) {
    try {
      const detail = await fetchJson<Record<string, unknown>>(
        `${baseUrl}/api/workbench/lexicon/${encodeURIComponent(entry.vocabId)}`,
        { method: 'GET', headers }
      );
      const existingAliases = Array.isArray(detail.aliases)
        ? detail.aliases.map((a) => String(a).trim()).filter(Boolean)
        : [];
      const mergedAliases = Array.from(new Set([...existingAliases, ...entry.addAliases]));
      if (mergedAliases.length === existingAliases.length) {
        continue; // Already synced
      }
      if (String(detail.reviewStatus || detail.review_status || '') === 'approved') {
        previouslyApprovedIds.push(entry.vocabId);
      }
      upsertItems.push({
        vocabId: entry.vocabId,
        lemma: String(detail.lemma || entry.lemma),
        pos: String(detail.pos || ''),
        phonetic: String(detail.phonetic || ''),
        chinese: String(detail.chinese || ''),
        englishDef: String(detail.englishDef || detail.english_def || ''),
        collocation: String(detail.collocation || ''),
        exampleSentence: String(detail.exampleSentence || detail.example_sentence || ''),
        level: String(detail.level || ''),
        ...(detail.cefrLevel || detail.cefr_level
          ? { cefrLevel: String(detail.cefrLevel || detail.cefr_level) }
          : {}),
        isPolyphone: Boolean(detail.isPolyphone ?? detail.is_polyphone),
        audioFile: String(detail.audioFile || detail.audio_file || `${entry.vocabId}.mp3`),
        aliases: mergedAliases,
        expectedRowVersion: Number(detail.rowVersion ?? detail.row_version ?? 1),
      });
    } catch (err) {
      missingInRds.push(`${entry.vocabId} (${err instanceof Error ? err.message : String(err)})`);
    }
  }

  console.log(
    `🔍 校验完成：待更新 ${upsertItems.length} 词（其中原为 approved: ${previouslyApprovedIds.length}），跳过已存在/异常 ${missingInRds.length} 词`
  );
  if (missingInRds.length > 0) {
    console.warn('⚠️ 未拉取成功的词条：', missingInRds.slice(0, 10));
  }
  if (upsertItems.length === 0) {
    console.log('✅ 所有 98 条模式 1 别名均已在 RDS 中，无需重复写入。');
    return;
  }

  // 2. Batch upsert in chunks of 50
  const CHUNK_SIZE = 50;
  let succeeded = 0;
  let failed = 0;
  for (let i = 0; i < upsertItems.length; i += CHUNK_SIZE) {
    const chunk = upsertItems.slice(i, i + CHUNK_SIZE);
    const res = await fetchJson<{
      items?: Array<{ vocabId?: string; status?: string; message?: string }>;
    }>(`${baseUrl}/api/workbench/lexicon/batch-upsert`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ dryRun, items: chunk }),
    });
    for (const r of res.items || []) {
      if (r.status === 'error' || r.status === 'failed' || r.status === 'conflict') {
        failed += 1;
        console.error(`  ❌ ${r.vocabId}: ${r.message || r.status}`);
      } else {
        succeeded += 1;
      }
    }
    console.log(`  [${Math.min(i + CHUNK_SIZE, upsertItems.length)}/${upsertItems.length}] ok=${succeeded}, fail=${failed}`);
  }

  // 3. Re-approve previously approved entries if batch-upsert moved them to draft
  if (!dryRun && previouslyApprovedIds.length > 0 && failed === 0) {
    for (let i = 0; i < previouslyApprovedIds.length; i += 100) {
      const ids = previouslyApprovedIds.slice(i, i + 100);
      await fetchJson(`${baseUrl}/api/workbench/lexicon/batch-approve`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ vocabIds: ids }),
      });
    }
    console.log(`✅ 已自动恢复 ${previouslyApprovedIds.length} 条原有词条的 approved 状态（保留原音频不变）。`);
  }

  console.log(
    dryRun
      ? '\n🧪 dry-run 完成，未写入数据库。去掉 --dry-run 即可正式写入。'
      : '\n🎉 模式 1 别名补齐写入完成！下一步请在工作台点一次「重建核心快照」即可生效。'
  );
}

main().catch((err) => {
  console.error('❌ 执行失败:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
