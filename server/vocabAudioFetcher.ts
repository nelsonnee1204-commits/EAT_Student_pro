/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { GoogleGenAI } from '@google/genai';
import type { RawVocabItem } from './astCompiler.ts';

export interface VocabAudioAsset {
  id: string;
  word: string;
  filename: string;
  mimeType: string;
  base64: string;
  source: 'dictvoice_us' | 'dictvoice_uk' | 'gemini_tts' | 'failed';
  sizeBytes: number;
  error?: string;
}

function isLikelyAudioBuffer(buf: Buffer, contentType: string): boolean {
  if (buf.length < 400) return false;
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json')) return false;
  // Reject HTML pages returned as 200
  const head = buf.subarray(0, 32).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{')) {
    return false;
  }
  return true;
}

async function fetchAllowlistedDictVoice(
  word: string,
  accentType: 1 | 2
): Promise<Buffer | null> {
  // Strictly allowlisted dictionary audio CDN host (no arbitrary SSRF URLs)
  const url = `https://dict.youdao.com/dictvoice?type=${accentType}&audio=${encodeURIComponent(word)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; EnglishAliveTutor/1.0)',
      },
    });
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    const contentType = res.headers.get('content-type') || '';
    return isLikelyAudioBuffer(buf, contentType) ? buf : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function convertWavToMp3(wavBuffer: Buffer): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const child = execFile(
      'ffmpeg',
      ['-y', '-v', 'error', '-f', 'wav', '-i', 'pipe:0', '-codec:a', 'libmp3lame', '-ac', '1', '-ar', '24000', '-b:a', '48k', '-f', 'mp3', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 4 * 1024 * 1024, timeout: 10000 },
      (err, stdout) => {
        if (err || !stdout || stdout.length < 256) {
          resolve(null);
          return;
        }
        resolve(stdout);
      }
    );
    if (child.stdin) {
      child.stdin.write(wavBuffer);
      child.stdin.end();
    }
  });
}

async function generateVocabWithGeminiTts(
  ai: GoogleGenAI,
  word: string
): Promise<{ buffer: Buffer; ext: 'mp3' | 'wav'; mimeType: string } | null> {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: word,
              speechMetadata: {
                style: 'Clear, standard American English dictionary pronunciation, slow and crisp.',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });

    const base64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64) return null;
    const wavBuf = Buffer.from(base64, 'base64');
    const mp3Buf = await convertWavToMp3(wavBuf);
    if (mp3Buf) {
      return { buffer: mp3Buf, ext: 'mp3', mimeType: 'audio/mpeg' };
    }
    return { buffer: wavBuf, ext: 'wav', mimeType: 'audio/wav' };
  } catch {
    return null;
  }
}

async function saveVocabAudioLocally(
  publicVocabDir: string,
  filename: string,
  buffer: Buffer
): Promise<void> {
  const safeName = path.basename(filename);
  if (!/^(voc_)?[a-z0-9_]+\.(mp3|wav)$/.test(safeName)) {
    return;
  }
  await fs.mkdir(publicVocabDir, { recursive: true });
  const baseWithSep = publicVocabDir.endsWith(path.sep) ? publicVocabDir : publicVocabDir + path.sep;
  const target = path.resolve(publicVocabDir, safeName);
  if (!target.startsWith(baseWithSep)) {
    throw new Error('Invalid target path for vocab audio.');
  }
  await fs.writeFile(target, buffer);
}

async function fetchAllowlistedGoogleTts(word: string): Promise<Buffer | null> {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=en&client=tw-ob&q=${encodeURIComponent(
    word.slice(0, 180)
  )}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; EnglishAliveTutor/1.0)',
      },
    });
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    const contentType = res.headers.get('content-type') || '';
    return isLikelyAudioBuffer(buf, contentType) ? buf : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchVocabAudioFiles(params: {
  ai?: GoogleGenAI;
  vocabRecord: Record<string, RawVocabItem>;
  publicVocabDir: string;
  saveLocalCopy?: boolean;
}): Promise<VocabAudioAsset[]> {
  const items = Object.values(params.vocabRecord);
  const results: VocabAudioAsset[] = new Array(items.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      const item = items[idx];
      const safeVocId = /^voc_[a-z0-9_]{1,64}$/.test(item.id)
        ? item.id
        : `voc_${item.word.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;

      let audioBuf: Buffer | null = null;
      let source: VocabAudioAsset['source'] = 'failed';
      let ext: 'mp3' | 'wav' = 'mp3';
      let mimeType = 'audio/mpeg';

      // 1. Dictionary US human audio (exact word/phrase, then hyphen-to-space variant for compounds)
      audioBuf = await fetchAllowlistedDictVoice(item.word, 2);
      if (audioBuf) {
        source = 'dictvoice_us';
      } else {
        // 2. Dictionary UK fallback
        audioBuf = await fetchAllowlistedDictVoice(item.word, 1);
        if (audioBuf) {
          source = 'dictvoice_uk';
        } else if (item.word.includes('-')) {
          const dehyphenated = item.word.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
          audioBuf = await fetchAllowlistedDictVoice(dehyphenated, 2);
          if (audioBuf) {
            source = 'dictvoice_us';
          } else {
            audioBuf = await fetchAllowlistedDictVoice(dehyphenated, 1);
            if (audioBuf) source = 'dictvoice_uk';
          }
        }
      }

      // 3. Gemini TTS fallback (especially useful for multi-word phrases or neologisms)
      if (!audioBuf && params.ai) {
        const tts = await generateVocabWithGeminiTts(params.ai, item.word);
        if (tts) {
          audioBuf = tts.buffer;
          ext = tts.ext;
          mimeType = tts.mimeType;
          source = 'gemini_tts';
        }
      }

      // 4. Google TTS MP3 fallback if Gemini TTS unavailable
      if (!audioBuf) {
        const gtts = await fetchAllowlistedGoogleTts(item.word);
        if (gtts) {
          audioBuf = gtts;
          ext = 'mp3';
          mimeType = 'audio/mpeg';
          source = 'gemini_tts';
        }
      }

      if (!audioBuf) {
        results[idx] = {
          id: safeVocId,
          word: item.word,
          filename: `${safeVocId}.mp3`,
          mimeType: 'audio/mpeg',
          base64: '',
          source: 'failed',
          sizeBytes: 0,
          error: '词典音频下载与 TTS 合成均失败',
        };
        continue;
      }

      const filename = `${safeVocId}.${ext}`;
      if (params.saveLocalCopy) {
        await saveVocabAudioLocally(params.publicVocabDir, filename, audioBuf).catch(() => {});
      }

      results[idx] = {
        id: safeVocId,
        word: item.word,
        filename,
        mimeType,
        base64: audioBuf.toString('base64'),
        source,
        sizeBytes: audioBuf.length,
      };
    }
  };

  const concurrency = Math.min(5, Math.max(1, items.length));
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results;
}
