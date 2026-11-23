/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BackendHealthStatus } from '../types/workbench';

const DEFAULT_API_BASE_URL = 'https://ihotelcloud.cn/eat';
const STORAGE_BASE_URL_KEY = 'eat_workbench_api_base_url';
const STORAGE_AUTH_UID_KEY = 'eat_workbench_auth_uid';

function readEnv(key: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return metaEnv?.[key]?.trim() || '';
  } catch {
    return '';
  }
}

export function normalizeApiBaseUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('请输入有效的 Backend HTTPS 域名地址，例如 https://ihotelcloud.cn/eat。');
  }
  if (url.protocol !== 'https:' || !url.hostname.includes('.') || /^[0-9.]+$/.test(url.hostname)
    || url.username || url.password || url.search || url.hash) {
    throw new Error('Backend 地址须使用 HTTPS 和域名，且不应包含账号、查询参数或片段。');
  }
  return url.origin + url.pathname.replace(/\/+$/, '');
}

export function getDefaultApiBaseUrl(): string {
  const configuredUrl = readEnv('VITE_EAT_API_BASE_URL');
  try {
    return configuredUrl ? normalizeApiBaseUrl(configuredUrl) : DEFAULT_API_BASE_URL;
  } catch {
    return DEFAULT_API_BASE_URL;
  }
}

export function getDefaultAuthUid(): string {
  return readEnv('VITE_EAT_AUTH_UID') || 'student.local';
}

export function getStoredApiConfig(): { baseUrl: string; authUid: string } {
  try {
    const savedUrl = localStorage.getItem(STORAGE_BASE_URL_KEY);
    const savedUid = localStorage.getItem(STORAGE_AUTH_UID_KEY);
    let baseUrl = getDefaultApiBaseUrl();
    if (savedUrl) {
      try {
        baseUrl = normalizeApiBaseUrl(savedUrl);
      } catch {
        // Older previews may still have a saved HTTP address.
      }
    }
    return { baseUrl, authUid: savedUid?.trim() ?? getDefaultAuthUid() };
  } catch {
    return {
      baseUrl: getDefaultApiBaseUrl(),
      authUid: getDefaultAuthUid().trim(),
    };
  }
}

export function saveStoredApiConfig(baseUrl: string, authUid: string): { baseUrl: string; authUid: string } {
  const normalizedUrl = normalizeApiBaseUrl(baseUrl);
  const normalizedUid = authUid.trim();
  try {
    localStorage.setItem(STORAGE_BASE_URL_KEY, normalizedUrl);
    localStorage.setItem(STORAGE_AUTH_UID_KEY, normalizedUid);
  } catch {
    // Ignore storage quota errors
  }
  return { baseUrl: normalizedUrl, authUid: normalizedUid };
}

export type EatErrorKind =
  | 'network'
  | 'html_trap'
  | 'auth'
  | 'not_found'
  | 'conflict'
  | 'payload_too_large'
  | 'server'
  | 'unknown';

export class EatApiError extends Error {
  status: number;
  rawBody: string;
  kind: EatErrorKind;
  url: string;

  constructor(params: { message: string; status: number; rawBody?: string; kind: EatErrorKind; url: string }) {
    super(params.message);
    this.name = 'EatApiError';
    this.status = params.status;
    this.rawBody = params.rawBody || '';
    this.kind = params.kind;
    this.url = params.url;
  }
}

export function formatEatApiError(err: unknown): string {
  if (err instanceof EatApiError) {
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

function classifyHttpStatus(status: number): EatErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 413) return 'payload_too_large';
  if (status >= 500) return 'server';
  return 'unknown';
}

function buildDiagnosticMessage(status: number, rawBody: string, url: string): string {
  let serverDetail = rawBody;
  try {
    const parsed = JSON.parse(rawBody);
    if (parsed && typeof parsed === 'object') {
      const msg = (parsed as { message?: unknown; error?: unknown }).message ?? (parsed as { error?: unknown }).error;
      if (Array.isArray(msg)) {
        serverDetail = msg.join('; ');
      } else if (typeof msg === 'string' && msg.trim()) {
        serverDetail = msg;
      }
    }
  } catch {
    // Keep rawBody text
  }

  const trimmedDetail = serverDetail.slice(0, 320);

  if (status === 401 || status === 403) {
    return `身份认证失败 (HTTP ${status})：请检查顶部 x-eat-auth-uid 是否为有效且未停用的 teacher/admin 账号。服务端返回：${trimmedDetail || 'Unauthorized'}`;
  }
  if (status === 404) {
    return `资源不存在或尚未发布 (HTTP 404)：${trimmedDetail || url}`;
  }
  if (status === 409) {
    return `并发修订冲突或状态校验未通过 (HTTP 409)：请先刷新最新数据后再试（禁止覆盖）。服务端返回：${trimmedDetail}`;
  }
  if (status === 413) {
    return `请求体积超过 Backend 16MB JSON 上限 (HTTP 413)：请压缩或分批处理后再上传。${trimmedDetail}`;
  }
  if (status >= 500) {
    return `服务端内部异常 (HTTP ${status})：已保留您当前未提交的界面状态。详情：${trimmedDetail}`;
  }
  return `请求失败 (HTTP ${status})：${trimmedDetail || url}`;
}

export interface EatApiClient {
  getBaseUrl: () => string;
  getAuthUid: () => string;
  request: <T = unknown>(
    path: string,
    options?: {
      method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      body?: unknown;
      query?: Record<string, string | number | boolean | undefined | null>;
      skipAuthHeader?: boolean;
      signal?: AbortSignal;
    }
  ) => Promise<T>;
  probeHealth: () => Promise<BackendHealthStatus>;
  authLogin: (authUid?: string) => Promise<Record<string, unknown>>;
}

export function createEatApiClient(
  getConfig: () => { baseUrl: string; authUid: string } = getStoredApiConfig
): EatApiClient {
  const buildUrl = (
    path: string,
    query?: Record<string, string | number | boolean | undefined | null>
  ): string => {
    const { baseUrl } = getConfig();
    const cleanBase = normalizeApiBaseUrl(baseUrl);
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const full = `${cleanBase}${cleanPath}`;
    if (!query) return full;

    const params = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v === undefined || v === null) return;
      const str = String(v);
      if (str !== '') {
        params.set(k, str);
      }
    });
    const qs = params.toString();
    return qs ? `${full}?${qs}` : full;
  };

  const request: EatApiClient['request'] = async <T = unknown>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      body?: unknown;
      query?: Record<string, string | number | boolean | undefined | null>;
      skipAuthHeader?: boolean;
      signal?: AbortSignal;
    } = {}
  ): Promise<T> => {
    const { authUid } = getConfig();
    const trimmedUid = authUid.trim();
    const url = buildUrl(path, options.query);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (!options.skipAuthHeader && trimmedUid) {
      headers['x-eat-auth-uid'] = trimmedUid;
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method || 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
        redirect: 'error',
      });
    } catch (networkErr) {
      const msg = networkErr instanceof Error ? networkErr.message : String(networkErr);
      throw new EatApiError({
        status: 0,
        kind: 'network',
        url,
        rawBody: msg,
        message: `无法连接 Backend (${url})：${msg}。请检查 HTTPS Backend 地址、服务状态及浏览器 CORS。`,
      });
    }

    const contentType = response.headers.get('content-type') || '';
    const rawText = await response.text();

    // Detect cloud container / SPA fallback returning Vite HTML instead of NestJS JSON
    if (
      contentType.includes('text/html') ||
      rawText.trimStart().startsWith('<!doctype html') ||
      rawText.trimStart().startsWith('<html')
    ) {
      throw new EatApiError({
        status: response.status,
        kind: 'html_trap',
        url,
        rawBody: rawText.slice(0, 200),
        message: `目标地址 ${url} 返回了 HTML 页面而非 NestJS JSON。请确认 Backend 地址包含反向代理路径，例如 https://ihotelcloud.cn/eat。`,
      });
    }

    if (!response.ok) {
      throw new EatApiError({
        status: response.status,
        kind: classifyHttpStatus(response.status),
        url,
        rawBody: rawText,
        message: buildDiagnosticMessage(response.status, rawText, url),
      });
    }

    if (!rawText.trim()) {
      return undefined as T;
    }

    try {
      return JSON.parse(rawText) as T;
    } catch {
      return rawText as unknown as T;
    }
  };

  const probeHealth: EatApiClient['probeHealth'] = async () => {
    const { baseUrl, authUid } = getConfig();
    const checkedAt = new Date().toLocaleTimeString();
    try {
      const healthData = await request<Record<string, unknown>>('/health', { skipAuthHeader: true });
      // Next verify dev actor login if UID provided
      let actor: Record<string, unknown> | null = null;
      if (authUid.trim()) {
        try {
          const loginResp = await request<{ actor?: Record<string, unknown> } & Record<string, unknown>>(
            '/api/auth/login',
            {
              method: 'POST',
              body: { authUid: authUid.trim() },
            }
          );
          actor = (loginResp?.actor as Record<string, unknown>) || loginResp || null;
        } catch (authErr) {
          return {
            state: 'auth_error',
            baseUrl,
            authUid,
            checkedAt,
            message: `/health 连通，但身份校验异常：${formatEatApiError(authErr)}`,
          };
        }
      }

      const healthLabel =
        typeof healthData?.status === 'string' ? healthData.status : JSON.stringify(healthData || 'ok');
      return {
        state: 'connected',
        baseUrl,
        authUid,
        actor,
        checkedAt,
        message: `Backend 已连通 (${healthLabel}) · x-eat-auth-uid: ${authUid.trim() || '(未设置)'}`,
      };
    } catch (err) {
      if (err instanceof EatApiError && err.kind === 'html_trap') {
        return {
          state: 'html_trap',
          baseUrl,
          authUid,
          checkedAt,
          message: err.message,
        };
      }
      return {
        state: 'unreachable',
        baseUrl,
        authUid,
        checkedAt,
        message: formatEatApiError(err),
      };
    }
  };

  const authLogin: EatApiClient['authLogin'] = async (overrideUid?: string) => {
    const uid = (overrideUid ?? getConfig().authUid).trim();
    return request<Record<string, unknown>>('/api/auth/login', {
      method: 'POST',
      body: { authUid: uid },
    });
  };

  return {
    getBaseUrl: () => getConfig().baseUrl,
    getAuthUid: () => getConfig().authUid,
    request,
    probeHealth,
    authLogin,
  };
}

export const defaultApiClient = createEatApiClient(getStoredApiConfig);
