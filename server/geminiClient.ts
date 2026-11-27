/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI } from '@google/genai';

export class GeminiConfigError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.name = 'GeminiConfigError';
    this.status = status;
  }
}

export function getGeminiApiKey(): string {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return '';
  }
  return key;
}

export function hasGeminiApiKey(): boolean {
  return getGeminiApiKey().length > 0;
}

export function requireGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new GeminiConfigError(
      '服务端尚未配置有效的 GEMINI_API_KEY。请在 AI Studio「Settings > Secrets」或本地项目根目录 .env 文件中设置 GEMINI_API_KEY 后重试。',
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function callWithRetry<T>(
  fn: () => Promise<T>,
  label: string,
  maxRetries = 3
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        /429|503|500|RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
          msg
        );
      if (!isTransient || attempt === maxRetries) {
        break;
      }
      const jitter = Math.floor(Math.random() * 400);
      const delayMs = 1500 * Math.pow(2, attempt) + jitter;
      console.warn(
        `[${label}] transient error (attempt ${attempt + 1}/${maxRetries + 1}), retrying in ${delayMs}ms:`,
        msg
      );
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}

const FALLBACK_MODEL_CHAIN = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

export async function generateContentResilient(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'> & {
    model?: string;
  },
  label: string
) {
  const models = params.model
    ? [params.model, ...FALLBACK_MODEL_CHAIN.filter((m) => m !== params.model)]
    : [...FALLBACK_MODEL_CHAIN];

  let lastError: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const retries = i === 0 ? 2 : 1;
    try {
      return await callWithRetry(
        () =>
          ai.models.generateContent({
            ...params,
            model,
          }),
        `${label}.${model}`,
        retries
      );
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isOverloaded = /429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|NOT_FOUND/i.test(msg);
      if (!isOverloaded || i === models.length - 1) {
        throw err;
      }
      console.warn(`[${label}] ${model} unavailable/congested, falling back to ${models[i + 1]}...`);
    }
  }
  throw lastError;
}

export function formatGeminiFriendlyError(err: unknown): { status: number; message: string } {
  if (err instanceof GeminiConfigError) {
    return { status: err.status, message: err.message };
  }
  const raw = err instanceof Error ? err.message : String(err);
  if (/503|UNAVAILABLE|high demand/i.test(raw)) {
    return {
      status: 503,
      message:
        'Gemini 模型当前访问高峰期临时拥堵（503 UNAVAILABLE，属上游服务暂时性波动）。系统已自动多次重试并尝试备用模型但均受限，请稍等 15–30 秒后直接点击「生成」重试（已选文件无需重选）。',
    };
  }
  if (/429|RESOURCE_EXHAUSTED/i.test(raw)) {
    return {
      status: 429,
      message:
        '当前 API Key 请求频率或配额暂时达到上限（429 RESOURCE_EXHAUSTED），请稍等片刻后重试，或在 Secrets / .env 中更换配额更高的 GEMINI_API_KEY。',
    };
  }
  if (/401|403|API_KEY_INVALID|PERMISSION_DENIED/i.test(raw)) {
    return {
      status: 403,
      message:
        'GEMINI_API_KEY 校验未通过或无权调用该模型，请检查 AI Studio「Settings > Secrets」或本地 .env 中的密钥是否正确。',
    };
  }
  return {
    status: 500,
    message: raw || '生成教案资源失败，请稍后重试。',
  };
}

export function parseJsonResponse<T>(rawText: string | undefined, label: string): T {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new Error(`[${label}] Gemini 返回了空内容，无法解析 JSON。`);
  }
  const unwrapped = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unwrapped) as T;
  } catch (err) {
    throw new Error(
      `[${label}] JSON 解析失败：${err instanceof Error ? err.message : String(err)}`
    );
  }
}
