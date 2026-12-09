/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

export const AZURE_TTS_OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';

export interface AzureTtsConfigStatus {
  available: boolean;
  configured: boolean;
  region: string;
  defaultVoice: string;
  envProxyConfigured: boolean;
  envProxyDisplay: string;
  outputFormat: string;
}

export interface AzureTtsSynthesizeRequest {
  text: string;
  ipa?: string;
  voiceName?: string;
  region?: string;
  proxyUrl?: string;
  usePhoneme?: boolean;
}

export interface AzureTtsSynthesizeResult {
  audioBase64: string;
  byteLength: number;
  contentType: 'audio/mpeg';
  outputFormat: string;
  voiceName: string;
  region: string;
  viaProxy: boolean;
}

const REGION_RE = /^[a-z0-9-]{2,32}$/;
const VOICE_RE = /^[a-zA-Z]{2,3}-[a-zA-Z]{2,4}-[a-zA-Z0-9-]{2,48}$/;

function resolveEnvProxyRaw(): string {
  return (
    process.env.AZURE_TTS_PROXY ||
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    ''
  ).trim();
}

function maskProxyDisplay(rawProxy: string): string {
  if (!rawProxy) return '';
  try {
    const u = new URL(rawProxy);
    return `${u.protocol}//${u.hostname}${u.port ? `:${u.port}` : ''}`;
  } catch {
    return '';
  }
}

export function validateProxyUrl(rawProxy?: string): string {
  const trimmed = (rawProxy || '').trim();
  if (!trimmed) return '';
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    throw new Error('代理地址格式无效，示例：http://127.0.0.1:7890');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('代理协议仅支持 http:// 或 https://');
  }
  const hostLower = u.hostname.toLowerCase();
  if (
    hostLower === '169.254.169.254' ||
    hostLower === 'metadata.google.internal' ||
    hostLower.endsWith('.internal')
  ) {
    throw new Error('不允许使用元数据服务地址作为代理');
  }
  return u.toString();
}

export function getAzureTtsStatus(): AzureTtsConfigStatus {
  const keyConfigured = Boolean((process.env.AZURE_SPEECH_KEY || '').trim());
  const rawRegion = (process.env.AZURE_SPEECH_REGION || 'eastus').trim().toLowerCase();
  const region = REGION_RE.test(rawRegion) ? rawRegion : 'eastus';
  const rawVoice = (process.env.AZURE_TTS_VOICE || 'en-US-JennyNeural').trim();
  const defaultVoice = VOICE_RE.test(rawVoice) ? rawVoice : 'en-US-JennyNeural';
  const envProxy = resolveEnvProxyRaw();

  return {
    available: true,
    configured: keyConfigured,
    region,
    defaultVoice,
    envProxyConfigured: Boolean(envProxy),
    envProxyDisplay: maskProxyDisplay(envProxy),
    outputFormat: AZURE_TTS_OUTPUT_FORMAT,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSsml(params: {
  text: string;
  ipa?: string;
  voiceName: string;
  usePhoneme?: boolean;
}): string {
  const cleanText = params.text.trim();
  const langMatch = params.voiceName.match(/^([a-zA-Z]{2,3}-[a-zA-Z]{2,4})-/);
  const xmlLang = langMatch ? langMatch[1] : 'en-US';
  const escapedText = escapeXml(cleanText);

  const rawIpa = (params.ipa || '').trim().replace(/^\/+|\/+$/g, '').trim();
  const shouldUsePhoneme =
    Boolean(params.usePhoneme) &&
    Boolean(rawIpa) &&
    !rawIpa.includes('?') &&
    !/\s/.test(cleanText);

  const innerContent = shouldUsePhoneme
    ? `<phoneme alphabet="ipa" ph="${escapeXml(rawIpa)}">${escapedText}</phoneme>`
    : escapedText;

  return `<speak version="1.0" xml:lang="${xmlLang}"><voice xml:lang="${xmlLang}" name="${escapeXml(
    params.voiceName
  )}">${innerContent}</voice></speak>`;
}

function postHttpsDirect(params: {
  hostname: string;
  path: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}): Promise<{ status: number; buffer: Buffer }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (result: { status: number; buffer: Buffer }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = https.request(
      {
        hostname: params.hostname,
        port: 443,
        path: params.path,
        method: 'POST',
        headers: params.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', (err) => fail(err));
        res.on('end', () => {
          done({ status: res.statusCode || 500, buffer: Buffer.concat(chunks) });
        });
      }
    );
    req.setTimeout(params.timeoutMs, () => {
      req.destroy(new Error('Azure TTS 直连请求超时'));
    });
    req.on('error', (err) => fail(err));
    req.write(params.body);
    req.end();
  });
}

function postHttpsViaHttpProxy(params: {
  proxyUrl: string;
  targetHost: string;
  targetPath: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}): Promise<{ status: number; buffer: Buffer }> {
  return new Promise((resolve, reject) => {
    const proxy = new URL(params.proxyUrl);
    const proxyPort = Number(proxy.port) || (proxy.protocol === 'https:' ? 443 : 80);
    const proxyHeaders: Record<string, string> = {
      Host: `${params.targetHost}:443`,
    };
    if (proxy.username || proxy.password) {
      const token = Buffer.from(
        `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`
      ).toString('base64');
      proxyHeaders['Proxy-Authorization'] = `Basic ${token}`;
    }

    let settled = false;
    let rawSocket: import('node:net').Socket | null = null;
    let activeTlsSocket: tls.TLSSocket | null = null;

    const cleanupSockets = () => {
      if (activeTlsSocket && !activeTlsSocket.destroyed) {
        activeTlsSocket.destroy();
      }
      if (rawSocket && !rawSocket.destroyed) {
        rawSocket.destroy();
      }
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanupSockets();
      reject(err);
    };

    const connectRequester = proxy.protocol === 'https:' ? https.request : http.request;
    const connectReq = connectRequester({
      hostname: proxy.hostname,
      port: proxyPort,
      method: 'CONNECT',
      path: `${params.targetHost}:443`,
      headers: proxyHeaders,
    });

    connectReq.setTimeout(params.timeoutMs, () => {
      connectReq.destroy(new Error(`连接代理 ${proxy.hostname}:${proxyPort} 超时`));
    });

    connectReq.on('error', (err) => {
      fail(new Error(`无法连接本地代理 (${proxy.hostname}:${proxyPort})：${err.message}`));
    });

    connectReq.on('connect', (res, socket) => {
      rawSocket = socket;
      socket.on('error', (err) => {
        fail(new Error(`代理隧道 TCP 连接异常 (${proxy.hostname}:${proxyPort})：${err.message}`));
      });

      if (res.statusCode !== 200) {
        fail(new Error(`代理握手失败 (HTTP ${res.statusCode})`));
        return;
      }

      const tlsSocket = tls.connect({
        socket,
        servername: params.targetHost,
      });
      activeTlsSocket = tlsSocket;
      tlsSocket.on('error', (err) => {
        fail(new Error(`经代理建立 TLS 连接失败：${err.message}`));
      });

      const httpsReq = https.request(
        {
          hostname: params.targetHost,
          port: 443,
          path: params.targetPath,
          method: 'POST',
          headers: params.headers,
          agent: false,
          createConnection: () => tlsSocket,
        },
        (targetRes) => {
          const chunks: Buffer[] = [];
          targetRes.on('data', (chunk: Buffer) => chunks.push(chunk));
          targetRes.on('error', (err) => {
            fail(new Error(`经代理读取 Azure TTS 响应失败：${err.message}`));
          });
          targetRes.on('end', () => {
            if (settled) return;
            settled = true;
            resolve({
              status: targetRes.statusCode || 500,
              buffer: Buffer.concat(chunks),
            });
          });
        }
      );

      httpsReq.setTimeout(params.timeoutMs, () => {
        httpsReq.destroy(new Error('经代理请求 Azure TTS 超时'));
      });
      httpsReq.on('error', (err) => {
        fail(new Error(`经代理访问 Azure TTS 失败：${err.message}`));
      });
      httpsReq.write(params.body);
      httpsReq.end();
    });

    connectReq.end();
  });
}

export async function synthesizeWithAzureTts(
  req: AzureTtsSynthesizeRequest
): Promise<AzureTtsSynthesizeResult> {
  const apiKey = (process.env.AZURE_SPEECH_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      '本地工作台服务端尚未配置 AZURE_SPEECH_KEY。请在项目根目录 .env 中设置 AZURE_SPEECH_KEY 与 AZURE_SPEECH_REGION 后重启 npm run dev。'
    );
  }

  const text = (req.text || '').trim();
  if (!text || text.length > 200) {
    throw new Error('待合成英文词条 text 须为 1~200 个字符。');
  }

  const rawRegion = (req.region || process.env.AZURE_SPEECH_REGION || 'eastus').trim().toLowerCase();
  if (!REGION_RE.test(rawRegion)) {
    throw new Error(`无效的 Azure Speech region: "${rawRegion}"`);
  }

  const rawVoice = (req.voiceName || process.env.AZURE_TTS_VOICE || 'en-US-JennyNeural').trim();
  if (!VOICE_RE.test(rawVoice)) {
    throw new Error(`无效的 Azure TTS voiceName: "${rawVoice}"`);
  }

  const effectiveProxyRaw = (req.proxyUrl !== undefined ? req.proxyUrl : resolveEnvProxyRaw()).trim();
  const validatedProxy = validateProxyUrl(effectiveProxyRaw);

  const ssml = buildSsml({
    text,
    ipa: req.ipa,
    voiceName: rawVoice,
    usePhoneme: req.usePhoneme,
  });

  const targetHost = `${rawRegion}.tts.speech.microsoft.com`;
  const targetPath = '/cognitiveservices/v1';
  const headers: Record<string, string> = {
    'Ocp-Apim-Subscription-Key': apiKey,
    'Content-Type': 'application/ssml+xml',
    'X-Microsoft-OutputFormat': AZURE_TTS_OUTPUT_FORMAT,
    'User-Agent': 'EAT-Workbench-Lexicon-TTS/1.0',
    'Content-Length': String(Buffer.byteLength(ssml, 'utf8')),
  };

  let lastErr: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = validatedProxy
        ? await postHttpsViaHttpProxy({
            proxyUrl: validatedProxy,
            targetHost,
            targetPath,
            headers,
            body: ssml,
            timeoutMs: 12_000,
          })
        : await postHttpsDirect({
            hostname: targetHost,
            path: targetPath,
            headers,
            body: ssml,
            timeoutMs: 12_000,
          });

      if (resp.status >= 200 && resp.status < 300) {
        if (!resp.buffer || resp.buffer.length < 128) {
          throw new Error('Azure TTS 返回空音频或字节过短');
        }
        return {
          audioBase64: resp.buffer.toString('base64'),
          byteLength: resp.buffer.length,
          contentType: 'audio/mpeg',
          outputFormat: AZURE_TTS_OUTPUT_FORMAT,
          voiceName: rawVoice,
          region: rawRegion,
          viaProxy: Boolean(validatedProxy),
        };
      }

      const detail = resp.buffer.toString('utf8').slice(0, 240);
      const err = new Error(`Azure TTS 返回 HTTP ${resp.status}${detail ? `: ${detail}` : ''}`);
      if (resp.status === 429 || resp.status >= 500) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, attempt * 600));
        continue;
      }
      throw err;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, attempt * 600));
        continue;
      }
    }
  }

  throw lastErr || new Error('Azure TTS 合成失败');
}
