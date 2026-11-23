import { computeSha256Hex } from '../utils/workbenchExport';

const CACHE_NAME = 'eat.student-pro.article.v1';

export interface ArticleCacheScope {
  baseUrl: string;
  authUid: string;
  articleId: string;
  publishVersion: number;
}

export interface ArticleCacheEntry {
  packageBytes: ArrayBuffer;
  packageSha256: string;
  audio: Blob;
  audioSha256: string;
}

export function articleCacheKey(scope: ArticleCacheScope): string {
  const origin = /^https?:$/.test(location.protocol) ? location.origin : 'https://student-pro-cache.invalid';
  const partition = encodeURIComponent(JSON.stringify([scope.baseUrl, scope.authUid, scope.articleId, scope.publishVersion]));
  return `${origin}/__eat_article_cache__/${partition}`;
}

export async function readArticleCache(key: string): Promise<ArticleCacheEntry | undefined> {
  try {
    const cache = await globalThis.caches?.open(CACHE_NAME);
    if (!cache) return undefined;
    const [packageResponse, audioResponse] = await Promise.all([cache.match(key + '/package'), cache.match(key + '/audio')]);
    if (!packageResponse || !audioResponse) return undefined;
    const packageSha256 = packageResponse.headers.get('x-eat-sha256') ?? '';
    const audioSha256 = audioResponse.headers.get('x-eat-sha256') ?? '';
    const [packageBytes, audio] = await Promise.all([packageResponse.arrayBuffer(), audioResponse.blob()]);
    const [actualPackage, actualAudio] = await Promise.all([
      computeSha256Hex(packageBytes),
      audio.arrayBuffer().then(computeSha256Hex),
    ]);
    if (actualPackage === packageSha256 && actualAudio === audioSha256) {
      return { packageBytes, packageSha256, audio, audioSha256 };
    }
    await Promise.all([cache.delete(key + '/package'), cache.delete(key + '/audio')]);
  } catch {
    // Private browsing, quota or cache corruption must not prevent an online load.
  }
  return undefined;
}

export async function writeArticleCache(key: string, entry: ArticleCacheEntry): Promise<boolean> {
  try {
    const cache = await globalThis.caches?.open(CACHE_NAME);
    if (!cache) return false;
    await cache.put(key + '/audio', new Response(entry.audio, { headers: { 'x-eat-sha256': entry.audioSha256 } }));
    await cache.put(key + '/package', new Response(entry.packageBytes, {
      headers: { 'Content-Type': 'application/json', 'x-eat-sha256': entry.packageSha256 },
    }));
    return true;
  } catch {
    return false;
  }
}
