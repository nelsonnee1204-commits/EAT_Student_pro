/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThinkingLevel, type Schema } from '@google/genai';
import {
  callWithRetry,
  generateContentResilient,
  hasGeminiApiKey,
  requireGeminiClient,
} from './geminiClient.ts';

export type LlmProviderId = 'gemini' | 'deepseek' | 'qwen' | 'openai' | 'openai_compatible';

export interface LlmTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface StructuredJsonRequest {
  provider?: LlmProviderId;
  model?: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema?: Schema;
  jsonObjectMode?: boolean;
  thinkingLevel?: ThinkingLevel;
  timeoutMs?: number;
  label: string;
}

export interface StructuredJsonResponse<T> {
  provider: LlmProviderId;
  model: string;
  data: T;
  rawText: string;
  elapsedMs: number;
  usage: LlmTokenUsage;
}

export interface LlmProviderStatus {
  provider: LlmProviderId;
  configured: boolean;
  defaultModel: string;
  baseUrl?: string;
}

export function resolveDefaultProvider(): LlmProviderId {
  const raw = (process.env.LEXICON_LLM_PROVIDER || '').trim().toLowerCase();
  if (raw === 'deepseek' || raw === 'qwen' || raw === 'openai' || raw === 'openai_compatible' || raw === 'gemini') {
    return raw;
  }
  return 'gemini';
}

export function resolveDefaultModel(provider: LlmProviderId): string {
  if (provider === 'gemini') {
    return (process.env.LEXICON_GEMINI_MODEL || '').trim() || 'gemini-4-hydrogen';
  }
  if (provider === 'deepseek') {
    return (process.env.DEEPSEEK_MODEL || '').trim() || 'deepseek-flash';
  }
  if (provider === 'qwen') {
    return (process.env.QWEN_MODEL || process.env.DASHSCOPE_MODEL || '').trim() || 'qwen3.7-plus';
  }
  if (provider === 'openai') {
    return (process.env.OPENAI_MODEL || '').trim() || 'gpt-4o-mini';
  }
  return (process.env.LLM_MODEL || '').trim() || 'deepseek-chat';
}

export function listLlmProviderStatuses(): LlmProviderStatus[] {
  return [
    {
      provider: 'gemini',
      configured: hasGeminiApiKey(),
      defaultModel: resolveDefaultModel('gemini'),
    },
    {
      provider: 'deepseek',
      configured: Boolean((process.env.DEEPSEEK_API_KEY || '').trim()),
      defaultModel: resolveDefaultModel('deepseek'),
      baseUrl: (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').trim(),
    },
    {
      provider: 'qwen',
      configured: Boolean((process.env.DASHSCOPE_API_KEY || process.env.QWEN_API_KEY || '').trim()),
      defaultModel: resolveDefaultModel('qwen'),
      baseUrl: (process.env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1').trim(),
    },
    {
      provider: 'openai',
      configured: Boolean((process.env.OPENAI_API_KEY || '').trim()),
      defaultModel: resolveDefaultModel('openai'),
      baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim(),
    },
    {
      provider: 'openai_compatible',
      configured: Boolean((process.env.LLM_API_KEY || '').trim() && (process.env.LLM_BASE_URL || '').trim()),
      defaultModel: resolveDefaultModel('openai_compatible'),
      baseUrl: (process.env.LLM_BASE_URL || '').trim() || undefined,
    },
  ];
}

export function stripMarkdownJsonWrapper(rawText: string): string {
  let txt = (rawText || '').trim();
  // Strip ```json ... ``` or ``` ... ```
  txt = txt.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  // Handle bare leading "json\n[..." or "json\n{..."
  if (/^json\s*[\r\n]+[\[{]/i.test(txt)) {
    txt = txt.replace(/^json\s*[\r\n]+/i, '').trim();
  }
  return txt;
}

function tryParseJsonWithRepair<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    // Repair common LLM trailing commas before } or ]
    const repaired = text.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(repaired) as T;
  }
}

export function parseFlexibleJson<T>(rawText: string | undefined, label: string): T {
  const cleaned = stripMarkdownJsonWrapper(rawText || '');
  if (!cleaned) {
    throw new Error(`[${label}] LLM 返回空文本，无法解析 JSON。`);
  }
  try {
    return tryParseJsonWithRepair<T>(cleaned);
  } catch (firstErr) {
    // Attempt extracting outermost JSON array or object
    const arrStart = cleaned.indexOf('[');
    const arrEnd = cleaned.lastIndexOf(']');
    if (arrStart >= 0 && arrEnd > arrStart) {
      try {
        return tryParseJsonWithRepair<T>(cleaned.slice(arrStart, arrEnd + 1));
      } catch {
        // Fall through to object attempt
      }
    }
    const objStart = cleaned.indexOf('{');
    const objEnd = cleaned.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) {
      try {
        return tryParseJsonWithRepair<T>(cleaned.slice(objStart, objEnd + 1));
      } catch {
        // Fall through to throw original error
      }
    }
    throw new Error(
      `[${label}] JSON 解析失败：${firstErr instanceof Error ? firstErr.message : String(firstErr)}`
    );
  }
}

export function extractArrayFromParsed<T>(parsed: unknown, label: string): T[] {
  if (Array.isArray(parsed)) {
    return parsed as T[];
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const key of ['items', 'data', 'words', 'results', 'entries']) {
      if (Array.isArray(obj[key])) {
        return obj[key] as T[];
      }
    }
  }
  throw new Error(`[${label}] 返回的 JSON 不是数组（或含 items 数组的对象）。`);
}

function resolveOpenAiCompatibleEndpoint(provider: Exclude<LlmProviderId, 'gemini'>): {
  apiKey: string;
  baseUrl: string;
  envHint: string;
} {
  if (provider === 'deepseek') {
    return {
      apiKey: (process.env.DEEPSEEK_API_KEY || '').trim(),
      baseUrl: (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, ''),
      envHint: 'DEEPSEEK_API_KEY',
    };
  }
  if (provider === 'qwen') {
    return {
      apiKey: (process.env.DASHSCOPE_API_KEY || process.env.QWEN_API_KEY || '').trim(),
      baseUrl: (
        process.env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1'
      ).replace(/\/+$/, ''),
      envHint: 'DASHSCOPE_API_KEY',
    };
  }
  if (provider === 'openai') {
    return {
      apiKey: (process.env.OPENAI_API_KEY || '').trim(),
      baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      envHint: 'OPENAI_API_KEY',
    };
  }
  return {
    apiKey: (process.env.LLM_API_KEY || '').trim(),
    baseUrl: (process.env.LLM_BASE_URL || '').replace(/\/+$/, ''),
    envHint: 'LLM_API_KEY / LLM_BASE_URL',
  };
}

async function callOpenAiCompatibleJson<T>(
  provider: Exclude<LlmProviderId, 'gemini'>,
  req: StructuredJsonRequest
): Promise<StructuredJsonResponse<T>> {
  const { apiKey, baseUrl, envHint } = resolveOpenAiCompatibleEndpoint(provider);
  if (!apiKey || !baseUrl) {
    throw new Error(`未配置 ${provider} 凭据，请在 Secrets 或 .env 中设置 ${envHint}。`);
  }

  const model = req.model || resolveDefaultModel(provider);
  const timeoutMs = req.timeoutMs ?? 90_000;
  const endpoint = `${baseUrl}/chat/completions`;
  const t0 = Date.now();

  const omitTemperature =
    provider === 'openai' && /^(?:gpt-[5-9]|o[1-9])/i.test(model);

  const payload: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: req.systemInstruction },
      { role: 'user', content: req.userPrompt },
    ],
    ...(omitTemperature ? {} : { temperature: 0.2 }),
  };

  if (provider === 'deepseek' && model === 'deepseek-flash') {
    payload.thinking = { type: 'disabled' };
  }
  if (provider === 'deepseek') {
    payload.max_tokens = 8192;
  }
  if (provider === 'qwen') {
    payload.enable_thinking = false;
  }

  // Enforce strict JSON object mode when requested (supported natively by Qwen Bailian, DeepSeek, OpenAI)
  const forceJsonObject =
    Boolean(req.jsonObjectMode) || (process.env.OPENAI_COMPAT_JSON_OBJECT || '').trim() === 'true';
  if (forceJsonObject) {
    payload.response_format = { type: 'json_object' };
  }

  const json = await callWithRetry(
    async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(payload),
        });
        const bodyText = await res.text();
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} (${provider}/${model}): ${bodyText.slice(0, 400)}`);
        }
        return JSON.parse(bodyText) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        };
      } finally {
        clearTimeout(timer);
      }
    },
    `${req.label}.${provider}`,
    2
  );

  const rawText = json.choices?.[0]?.message?.content || '';
  const data = parseFlexibleJson<T>(rawText, `${req.label}.${provider}`);
  const usage: LlmTokenUsage = {
    inputTokens: Number(json.usage?.prompt_tokens || 0),
    outputTokens: Number(json.usage?.completion_tokens || 0),
    totalTokens: Number(json.usage?.total_tokens || 0),
  };

  return {
    provider,
    model,
    data,
    rawText,
    elapsedMs: Date.now() - t0,
    usage,
  };
}

export async function generateStructuredJson<T>(
  req: StructuredJsonRequest
): Promise<StructuredJsonResponse<T>> {
  const provider = req.provider || resolveDefaultProvider();
  if (provider !== 'gemini') {
    return callOpenAiCompatibleJson<T>(provider, req);
  }

  const ai = requireGeminiClient();
  const model = req.model || resolveDefaultModel('gemini');
  const timeoutMs = req.timeoutMs ?? 90_000;
  const t0 = Date.now();

  const resp = await generateContentResilient(
    ai,
    {
      model,
      timeoutMs,
      contents: req.userPrompt,
      config: {
        systemInstruction: req.systemInstruction,
        responseMimeType: 'application/json',
        ...(req.responseSchema ? { responseSchema: req.responseSchema } : {}),
        thinkingConfig: { thinkingLevel: req.thinkingLevel ?? ThinkingLevel.LOW },
      },
    },
    req.label
  );

  const rawText = resp.text || '';
  const data = parseFlexibleJson<T>(rawText, `${req.label}.gemini`);
  const um = (resp as unknown as {
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  }).usageMetadata;

  const inputTokens = Number(um?.promptTokenCount || 0);
  const outputTokens = Number(um?.candidatesTokenCount || 0);
  const totalTokens = Number(um?.totalTokenCount || inputTokens + outputTokens);

  return {
    provider: 'gemini',
    model,
    data,
    rawText,
    elapsedMs: Date.now() - t0,
    usage: { inputTokens, outputTokens, totalTokens },
  };
}
