/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Standalone CLI script for upgrading the existing 6 verified lessons using Combo A 2+1:
 *   Existing Verified Lesson (Candidate A) + Alibaba Cloud Bailian qwen3.7-flash (Candidate B)
 *   -> DeepSeek (Judge C) compares A vs B and outputs fused high-value teaching items + diff report,
 *   plus programmatic vocab_dictionary re-alignment against the 8,088 Core Lexicon.
 *
 * Original files are NEVER overwritten; upgraded files are written into `<dir>/cross_validated/`.
 *
 * Usage:
 *   npx tsx scripts/cross_validate_existing_lesson.ts --dir=/path/to/lesson_folder --target-level=初中
 */

import 'dotenv/config';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  ArticleAST,
  DifficultSentence,
  Pattern,
  ReadingQuiz,
  Structure,
} from '../src/contracts/backend/contentSchema.ts';
import {
  buildExportableVocabRecord,
  compileArticleAST,
  normalizeDifficultSentences,
  normalizeReadingQuizItems,
  normalizeStructureMindmap,
  normalizeVocabDictionary,
  type RawParagraphInput,
} from '../server/astCompiler.ts';
import {
  extractLessonVocabFromCoreLexicon,
  type LessonTargetLevel,
} from '../server/lessonLexiconAligner.ts';
import { fillMissingVocabExpansions } from '../server/vocabExpansionEnricher.ts';
import { crossValidateLessonTeachingItems } from '../server/lessonCrossValidator.ts';

function parseArgs(argv: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const eq = raw.indexOf('=');
    if (eq > 0) out.set(raw.slice(2, eq), raw.slice(eq + 1));
    else out.set(raw.slice(2), 'true');
  }
  return out;
}

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await fs.readFile(filePath, 'utf8')) as T;
}

function extractCanonicalParagraphsFromAst(ast: ArticleAST): RawParagraphInput[] {
  const blocks = Array.isArray((ast as unknown as { content?: unknown[] }).content)
    ? ((ast as unknown as { content: Array<Record<string, unknown>> }).content)
    : [];
  return blocks.map((p, idx) => {
    const pId = String(p.id || `p${String(idx + 1).padStart(3, '0')}`);
    const role = String(p.structureRole || `第 ${idx + 1} 段`);
    const sList = Array.isArray(p.content) ? (p.content as Array<Record<string, unknown>>) : [];
    const sentences = sList.map((s, sIdx) => {
      const sId = String(s.id || `s${String(sIdx + 1).padStart(3, '0')}`);
      const nodes = Array.isArray(s.content) ? (s.content as Array<Record<string, unknown>>) : [];
      const text = nodes.map((n) => String(n.text || '')).join('').trim();
      return { id: sId, text };
    });
    return { id: pId, structureRole: role, sentences };
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const lessonDir = args.get('dir');
  const rawLevel = (args.get('target-level') || 'auto').trim();
  const targetLevel = (
    ['auto', 'none', '小高', '初中', '高中', '四级', '六级'].includes(rawLevel) ? rawLevel : 'auto'
  ) as LessonTargetLevel;

  const rawProviderB = (args.get('provider-b') || 'openai').trim().toLowerCase();
  const providerB: 'openai' | 'qwen' = rawProviderB === 'qwen' ? 'qwen' : 'openai';
  const vocabOnly = args.has('vocab-only');

  if (!lessonDir) {
    console.error(
      '用法：\n  npx tsx scripts/cross_validate_existing_lesson.ts --dir=<教案JSON目录> [--target-level=初中] [--provider-b=openai|qwen] [--vocab-only]'
    );
    process.exitCode = 1;
    return;
  }

  const absDir = path.resolve(lessonDir);
  const projectRoot = process.cwd();

  const [ast, structure, patternsRaw, readingQuiz, difficultSentences] = await Promise.all([
    readJson<ArticleAST>(path.join(absDir, 'article_ast.json')),
    readJson<Structure>(path.join(absDir, 'structure_mindmap.json')),
    readJson<{ patterns?: Pattern[] } | Pattern[]>(path.join(absDir, 'patterns.json')),
    readJson<ReadingQuiz[]>(path.join(absDir, 'reading_quiz.json')),
    readJson<DifficultSentence[]>(path.join(absDir, 'difficult_sentences.json')),
  ]);

  const patternsA: Pattern[] = Array.isArray(patternsRaw)
    ? patternsRaw
    : Array.isArray(patternsRaw?.patterns)
      ? patternsRaw.patterns
      : [];

  const title = ast.title || path.basename(absDir);
  const articleId = ast.articleId || path.basename(absDir);
  const articleVersionId = ast.articleVersionId || 'cross-validated-v2.0';
  const paragraphs = extractCanonicalParagraphsFromAst(ast);
  const sentenceList = paragraphs.flatMap((p) => p.sentences);
  const sentenceTextMap = new Map(sentenceList.map((s) => [s.id, s.text]));
  const validParaIds = new Set(paragraphs.map((p) => p.id));
  const validSentIds = new Set(sentenceList.map((s) => s.id));

  const numberedTextContext = paragraphs
    .map(
      (p) =>
        `[${p.id} · ${p.structureRole}]\n` +
        p.sentences.map((s) => `  ${s.id}: ${s.text}`).join('\n')
    )
    .join('\n\n');

  console.log(`\n🚀 开始存量教案交叉验证：「${title}」（${paragraphs.length} 段 / ${sentenceList.length} 句，目标学段=${targetLevel}）`);

  // Load existing vocab_dictionary.json (both original & previous cross_validated) to inherit rich `expansion` cards
  const existingVocabMap = new Map<string, ReturnType<typeof normalizeVocabDictionary>[string]>();
  for (const prevPath of [
    path.join(absDir, 'vocab_dictionary.json'),
    path.join(absDir, 'cross_validated', 'vocab_dictionary.json'),
  ]) {
    try {
      const prevVocabRaw = await readJson<Record<string, ReturnType<typeof normalizeVocabDictionary>[string]>>(prevPath);
      for (const [k, v] of Object.entries(prevVocabRaw || {})) {
        if (v && typeof v === 'object') {
          const id = v.id || k;
          if (!existingVocabMap.has(id) || (v as { expansion?: unknown }).expansion) {
            existingVocabMap.set(id, v);
          }
        }
      }
    } catch {
      // Optional file
    }
  }

  // 1. Programmatic vocab re-alignment against 8,088 Core Lexicon + inherit/fill expansion
  const progVocab = await extractLessonVocabFromCoreLexicon(paragraphs, targetLevel, projectRoot);
  const expRes = await fillMissingVocabExpansions(progVocab.coreItems, {
    existingByVocabId: existingVocabMap,
    onProgress: (msg) => console.log(`  ⏳ ${msg}`),
  });
  const vocabRecord = normalizeVocabDictionary(expRes.items);
  console.log(
    `📚 程序化云字典生词提取：过滤已掌握 ${progVocab.stats.coreFilteredBelowLevel} 词 → 提取核心生词 ${progVocab.stats.coreMatchedAboveLevel} 词（含 ${progVocab.stats.phraseMatchedCount} 词组），expansion 继承 ${expRes.inheritedCount} / 补齐 ${expRes.generatedCount} 词，超纲扩展候选 ${progVocab.stats.extendedCandidateCount} 词`
  );

  const outDir = path.join(absDir, 'cross_validated');
  await fs.mkdir(outDir, { recursive: true });

  if (vocabOnly) {
    let patternsForAst = patternsA;
    try {
      const cvPatRaw = await readJson<{ patterns?: Pattern[] } | Pattern[]>(
        path.join(outDir, 'patterns.json')
      );
      patternsForAst = Array.isArray(cvPatRaw)
        ? cvPatRaw
        : Array.isArray(cvPatRaw?.patterns)
          ? cvPatRaw.patterns
          : patternsA;
    } catch {
      // Fallback to original patterns
    }
    const recompiledAst = compileArticleAST({
      articleId,
      articleVersionId,
      title,
      paragraphs,
      vocabRecord,
      patterns: patternsForAst,
    });
    if ((ast as unknown as Record<string, unknown>).transcriptReviewStatus) {
      (recompiledAst as unknown as Record<string, unknown>).transcriptReviewStatus = (
        ast as unknown as Record<string, unknown>
      ).transcriptReviewStatus;
    }
    await Promise.all([
      fs.writeFile(
        path.join(outDir, 'vocab_dictionary.json'),
        `${JSON.stringify(buildExportableVocabRecord(vocabRecord), null, 2)}\n`,
        'utf8'
      ),
      fs.writeFile(
        path.join(outDir, 'article_ast.json'),
        `${JSON.stringify(recompiledAst, null, 2)}\n`,
        'utf8'
      ),
    ]);
    console.log(`✅ [--vocab-only] 已刷新 vocab_dictionary.json 与 article_ast.json → ${outDir}\n`);
    return;
  }

  // 2. 2+1 Cross-Validation (Existing A + OpenAI/Qwen B -> DeepSeek Judge C)
  const cv = await crossValidateLessonTeachingItems({
    title,
    numberedTextContext,
    candidateA: {
      structure: { label: structure.label, root: structure.root },
      patterns: patternsA,
      readingQuiz,
      difficultSentences,
    },
    labelA: '现有已验证教案 (A)',
    providerB,
    onProgress: (msg) => console.log(`  ⏳ ${msg}`),
  });

  const fusedStructure = normalizeStructureMindmap(cv.fused.structure, {
    articleId,
    articleVersionId,
    title,
    paragraphs,
  });
  const fusedPatterns = (cv.fused.patterns || []).slice(0, 3).map((p, idx) => ({
    ...p,
    id: p.id || `pattern_0${idx + 1}`,
    sourceSentenceId: validSentIds.has(p.sourceSentenceId)
      ? p.sourceSentenceId
      : sentenceList[Math.min(idx, sentenceList.length - 1)].id,
    sourceText: sentenceTextMap.get(p.sourceSentenceId) || p.sourceText,
    reviewStatus: 'AI_DRAFT' as const,
  }));
  const fusedQuiz = normalizeReadingQuizItems(cv.fused.readingQuiz, validParaIds, validSentIds);
  const fusedDifficult = normalizeDifficultSentences(cv.fused.difficultSentences, sentenceTextMap);
  const fusedAst = compileArticleAST({
    articleId,
    articleVersionId,
    title,
    paragraphs,
    vocabRecord,
    patterns: fusedPatterns,
  });
  if ((ast as unknown as Record<string, unknown>).transcriptReviewStatus) {
    (fusedAst as unknown as Record<string, unknown>).transcriptReviewStatus = (
      ast as unknown as Record<string, unknown>
    ).transcriptReviewStatus;
  }

  await Promise.all([
    fs.writeFile(path.join(outDir, 'article_ast.json'), `${JSON.stringify(fusedAst, null, 2)}\n`, 'utf8'),
    fs.writeFile(path.join(outDir, 'structure_mindmap.json'), `${JSON.stringify(fusedStructure, null, 2)}\n`, 'utf8'),
    fs.writeFile(
      path.join(outDir, 'patterns.json'),
      `${JSON.stringify({ schemaVersion: '1.0', articleId, articleVersionId, patterns: fusedPatterns }, null, 2)}\n`,
      'utf8'
    ),
    fs.writeFile(path.join(outDir, 'reading_quiz.json'), `${JSON.stringify(fusedQuiz, null, 2)}\n`, 'utf8'),
    fs.writeFile(path.join(outDir, 'difficult_sentences.json'), `${JSON.stringify(fusedDifficult, null, 2)}\n`, 'utf8'),
    fs.writeFile(
      path.join(outDir, 'vocab_dictionary.json'),
      `${JSON.stringify(buildExportableVocabRecord(vocabRecord), null, 2)}\n`,
      'utf8'
    ),
    ...(cv.candidateB
      ? [
          fs.writeFile(
            path.join(outDir, `candidate_b_${providerB}.json`),
            `${JSON.stringify(cv.candidateB, null, 2)}\n`,
            'utf8'
          ),
        ]
      : []),
  ]);

  const providerBTitle = providerB === 'openai' ? 'OpenAI' : '阿里云百炼';
  const reportLines = [
    `# 存量教案 2+1 交叉验证报告：${title}`,
    '',
    `- **对比方案**：现有已验证教案 (A) + ${providerBTitle} \`${cv.modelB}\` (B) → DeepSeek \`${cv.judgeModel}\` 裁判融合 (C)`,
    `- **执行状态**：${cv.executed ? '成功完成' : '已回退 A 方'}（耗时 ${(cv.elapsedMs / 1000).toFixed(1)}s）`,
    ...(cv.warnings.length > 0 ? [`- **运行日志**：${cv.warnings.join(' | ')}`] : []),
    `- **目标学生学段**：\`${targetLevel}\`（过滤已掌握 ${progVocab.stats.coreFilteredBelowLevel} 词，提取核心生词 ${progVocab.stats.coreMatchedAboveLevel} 词，超纲扩展候选 ${progVocab.stats.extendedCandidateCount} 词）`,
    '',
    '## 一、DeepSeek 裁判评审摘要',
    '',
    `- **总体结论**：${cv.reviewSummary?.overallNote || '无'}`,
    `- **思维导图**：${cv.reviewSummary?.structureDecision || '无'}`,
    `- **核心句型**：${cv.reviewSummary?.patternsDecision || '无'}`,
    `- **阅读测验**：${cv.reviewSummary?.quizDecision || '无'}`,
    `- **难句三层拆解**：${cv.reviewSummary?.difficultDecision || '无'}`,
    '',
    '### 关键修正与优化点',
    ...(cv.reviewSummary?.keyImprovements?.length
      ? cv.reviewSummary.keyImprovements.map((k) => `- ${k}`)
      : ['- 无']),
    '',
    '## 二、超纲扩展候选词（未在 8,088 核心云字典中）',
    '',
    progVocab.extendedCandidates.length > 0
      ? progVocab.extendedCandidates.map((c) => `- \`${c.word}\`（\`${c.id}\`）`).join('\n')
      : '- 无',
    '',
  ];

  const reportPath = path.join(outDir, 'CROSS_VALIDATION_REPORT.md');
  await fs.writeFile(reportPath, reportLines.join('\n'), 'utf8');

  console.log(`\n✅ 已输出融合版资源与评审报告至：${outDir}`);
  console.log(`   📄 评审报告：${reportPath}\n`);
}

main().catch((err) => {
  console.error('❌ 交叉验证脚本失败:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
