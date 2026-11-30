/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  DifficultSentence,
  ThreeLayerAnalysis,
  ThreeLayerWalkthroughStep,
} from '../contracts/backend/contentSchema';
import { estimateNarrationDurationMs } from './narrationSpeech';

function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const h = Math.floor(clamped / 3600000);
  const m = Math.floor((clamped % 3600000) / 60000);
  const s = Math.floor((clamped % 60000) / 1000);
  const rem = clamped % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(
    2,
    '0'
  )}.${String(rem).padStart(3, '0')}`;
}

/**
 * Formats TTS-paced `narrationText` (which uses "：——", "。——", "；——") into
 * clean visual annotation lines suitable for floating anchored callout cards.
 */
export function formatCalloutAnnotationLines(narrationText: string): string[] {
  const raw = (narrationText || '').trim();
  if (!raw) return [];

  const cleaned = raw
    .replace(/[：；]\s*——+\s*/g, '：')
    .replace(/[。]\s*——+\s*/g, '。\n')
    .replace(/\s*——+\s*/g, '\n')
    .replace(/[“”「」]/g, '');

  const lines = cleaned
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return lines.length > 0 ? lines : [raw];
}

/**
 * Generates a single standalone Markdown script matching
 * docs/EAT-难句精解TTS配音生成规范.md for external TTS pipelines.
 */
export function buildDifficultSentencesNarrationScript(params: {
  articleId: string;
  title?: string;
  sentences: DifficultSentence[];
}): string {
  const safeArticle = params.articleId || 'article';
  const lines: string[] = [
    `# 难句精解 TTS 配音脚本（${params.title ? `${params.title} · ` : ''}${safeArticle}）`,
    '',
    '> 本文件由「<正文+音频> 形成教案资源」自动生成，严格遵循《EAT-难句精解TTS配音生成规范.md》。请将本脚本文案交由外部高精度 TTS 工具或录音流水线生成单声道 `.m4a` 后，回填至工作台「4. 难句精解」自动校准时间轴。',
    '',
    '## 一、配音制作技术规格（必守）',
    '- **语速节奏**：`0.72x` 沉稳精讲慢速（中文 `2.8–3.3 字/秒`，英文 `1.9–2.1 词/秒`）',
    '- **五级停顿**：中英边界 `360ms` · 短语逗号 `420ms` · 冒号/分号 `540ms` · 句号/长破折号 `760ms` · 每步结尾 `920ms`',
    '- **发音清洗**：脚本文案已避免装饰引号/括号；若遇到 `：——` / `；——` / `。——` 连续标记，只保留一次 `760ms` 停顿，勿叠加',
    '- **成品音轨规格**：单声道 AAC-LC `.m4a`，`44100 Hz`，`64–96 kbps`，响度归一化 `-16 LUFS`（峰值 `≤ -1.5 dBTP`），开启 `+faststart`',
    `- **目标命名规范**：每条难句输出 \`audio/<id>_explain.m4a\`（例如 \`audio/diff_01_explain.m4a\`）`,
    '',
  ];

  params.sentences.forEach((sent, idx) => {
    const analysis = sent.threeLayerAnalysis;
    const steps = analysis?.walkthroughSteps || [];
    let cursor = 0;
    const windows = steps.map((st) => {
      const hasExplicit =
        typeof st.startMs === 'number' && typeof st.endMs === 'number' && st.endMs > st.startMs;
      const estimated = estimateNarrationDurationMs(st.narrationText || '', 'slow');
      const dur = hasExplicit ? Math.max(estimated, (st.endMs as number) - (st.startMs as number)) : estimated;
      const startMs = cursor;
      const endMs = startMs + dur;
      cursor = endMs;
      return { startMs, endMs, dur };
    });

    const totalMs = windows.length > 0 ? windows[windows.length - 1].endMs : 0;
    const cuesTemplate = steps.map((st, sIdx) => ({
      stepId: st.stepId,
      startMs: windows[sIdx].startMs,
      endMs: windows[sIdx].endMs,
    }));

    lines.push(
      `---`,
      '',
      `## ${idx + 1}. \`${sent.id}\`（对应句段 \`${sent.sentenceId}\` · 输出 \`audio/${sent.id}_explain.m4a\`）`,
      `- **英文原句**：${sent.text}`,
      `- **中文参考译文**：${sent.translation}`,
      `- **预估 0.72x 总时长**：约 ${(totalMs / 1000).toFixed(1)} 秒（${steps.length} 步，最终以 \`ffprobe\` 实测为准）`,
      ''
    );

    steps.forEach((st, sIdx) => {
      const win = windows[sIdx];
      lines.push(
        `### Step ${sIdx + 1} · [${formatSrtTimestamp(win.startMs)} --> ${formatSrtTimestamp(
          win.endMs
        )}] (\`${st.stepId}\` · ${st.badge})`,
        `- **视觉焦点**：${st.title}（片段：\`${(st.focusSegmentIds || []).join(', ')}\`）`,
        `- **口播配音词**：${st.narrationText}`,
        ''
      );
    });

    lines.push(
      `### \`${sent.id}\` 回填参考模板（实测音频生成后请在工作台导入 \`.m4a\` 自动重算）`,
      '```json',
      JSON.stringify(
        {
          url: `audio/${sent.id}_explain.m4a`,
          durationMs: totalMs,
          cues: cuesTemplate,
        },
        null,
        2
      ),
      '```',
      ''
    );
  });

  return lines.join('\n');
}

/**
 * Calibrates a DifficultSentence's `walkthroughSteps` and `narrationAudio` windows
 * against a real external `.m4a` file's measured total duration (preserving exact
 * weighted proportions from either existing step durations or 0.72x text length estimates).
 */
export function calibrateDifficultSentenceWithAudio(params: {
  sentence: DifficultSentence;
  totalAudioMs: number;
  audioUrl: string;
}): DifficultSentence {
  const { sentence, totalAudioMs, audioUrl } = params;
  const analysis = sentence.threeLayerAnalysis;
  if (!analysis || !Array.isArray(analysis.walkthroughSteps) || analysis.walkthroughSteps.length === 0) {
    return sentence;
  }

  const safeTotalMs = Math.max(1000, Math.round(totalAudioMs));
  const steps = analysis.walkthroughSteps;
  const rawWeights = steps.map((st) => {
    const hasExplicit =
      typeof st.startMs === 'number' && typeof st.endMs === 'number' && st.endMs > st.startMs;
    const explicitDur = hasExplicit ? (st.endMs as number) - (st.startMs as number) : 0;
    const estimated = estimateNarrationDurationMs(st.narrationText || '', 'slow');
    return Math.max(1000, explicitDur > 0 ? Math.round((explicitDur + estimated) / 2) : estimated);
  });

  const weightSum = rawWeights.reduce((acc, w) => acc + w, 0) || steps.length * 1000;

  let cursor = 0;
  const calibratedSteps: ThreeLayerWalkthroughStep[] = steps.map((st, idx) => {
    const startMs = cursor;
    const isLast = idx === steps.length - 1;
    const endMs = isLast
      ? safeTotalMs
      : Math.min(safeTotalMs, startMs + Math.max(500, Math.round((rawWeights[idx] / weightSum) * safeTotalMs)));
    cursor = endMs;
    return {
      ...st,
      startMs,
      endMs,
    };
  });

  const nextAnalysis: ThreeLayerAnalysis = {
    ...analysis,
    walkthroughSteps: calibratedSteps,
    narrationAudio: {
      url: audioUrl,
      durationMs: safeTotalMs,
      cues: calibratedSteps.map((st) => ({
        stepId: st.stepId,
        startMs: st.startMs ?? 0,
        endMs: st.endMs ?? safeTotalMs,
      })),
    },
  };

  return {
    ...sentence,
    threeLayerAnalysis: nextAnalysis,
  };
}
