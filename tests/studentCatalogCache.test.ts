import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { createStudentCatalogService } from '../src/services/studentCatalogService';
import { articleCacheKey } from '../src/services/articleCache';
import type { EatApiClient } from '../src/services/apiClient';

const baseUrl = 'https://example.test/eat';
const authUid = 'student.local';
const articleId = 'test-article';

function createFixture() {
  const buckets = new Map<string, Response>();
  const calls: string[] = [];
  const mock = { baseUrl, authUid, astVersion: 1, packageVersion: 1, badAudio: false, badPackage: false };
  const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
  const ast = {
    articleId, title: 'Test article', articleVersionId: 'source-1',
    content: [{ id: 'p1', content: [{ id: 's1', content: [{ text: 'Test sentence.' }] }] }],
  };
  const audio = () => Buffer.from('same reviewed audio');
  const translations = {
    schemaVersion: '1.0', articleId, articleVersionId: ast.articleVersionId,
    language: 'zh-CN', items: [{ sentenceId: 's1', translation: '测试句子。' }],
  };
  const packageBytes = () => Buffer.from(JSON.stringify({
    articleId, publishVersion: mock.packageVersion, articleAst: ast,
    ...(mock.packageVersion === 2 ? { sentenceTranslations: translations } : {}),
    audioTimeline: {
      articleId, durationMs: 1000, audioSha256: sha(audio()),
      cues: [{ sentenceId: 's1', startMs: 10, endMs: 900 }],
    },
  }));
  const client = {
    getBaseUrl: () => mock.baseUrl,
    getAuthUid: () => mock.authUid,
    async request(path: string) {
      calls.push(path);
      if (path.endsWith('/ast')) return { publishVersion: mock.astVersion, ast };
      return {
        articleId, publishVersion: mock.packageVersion,
        package: { url: 'https://objects.example.test/article.json.gz', sha256: sha(packageBytes()) },
        audio: { url: 'https://objects.example.test/article.m4a', sha256: sha(audio()) },
      };
    },
  } as unknown as EatApiClient;
  const cache = {
    match: async (key: string) => buckets.get(key)?.clone(),
    put: async (key: string, response: Response) => { buckets.set(key, response.clone()); },
    delete: async (key: string) => buckets.delete(key),
  };
  const fetchResource = async (request: URL | string) => {
    const url = typeof request === 'string' ? new URL(request, 'http://localhost:5176') : request;
    if (url.hostname !== 'objects.example.test') {
      return new Response('{}', { status: 404 });
    }
    calls.push(url.pathname);
    const isPackage = url.pathname.endsWith('.gz');
    const bytes = isPackage ? gzipSync(packageBytes()) : audio();
    const corrupt = isPackage ? mock.badPackage : mock.badAudio;
    return new Response(Uint8Array.from(corrupt ? Buffer.from('corrupt') : bytes));
  };
  return { buckets, cache, calls, client, fetchResource, mock, translations };
}

type Fixture = ReturnType<typeof createFixture>;

function usingBrowser(f: Fixture, run: () => Promise<void>) {
  const globals = {
    window: { crypto: globalThis.crypto },
    location: new URL('http://localhost:5176'),
    caches: { open: async () => f.cache },
    fetch: f.fetchResource,
  };
  const original = Object.entries(globals).map(([key, value]) => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    return { key, descriptor };
  });
  return run().finally(() => {
    for (const { key, descriptor } of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
}

const openOptions = { articleId, courseId: 'course-a', courseTitle: 'Course A', publishVersion: 1 };

function keyFor(version: number, uid = authUid, endpoint = baseUrl) {
  return articleCacheKey({ baseUrl: endpoint, authUid: uid, articleId, publishVersion: version });
}

test('skips redundant /ast fetch on cache miss and reopens verified bytes after recreating the catalogue service', async () => {
  const f = createFixture();
  await usingBrowser(f, async () => {
    const phases: string[] = [];
    const first = await createStudentCatalogService(f.client).loadArticleForLearning({
      ...openOptions, onPhaseChange: (phase) => phases.push(phase),
    });
    assert.deepEqual(f.calls, ['/api/articles/test-article/package', '/article.json.gz', '/article.m4a']);
    assert.deepEqual(phases, ['checking_cache', 'fetching_descriptor', 'downloading_assets', 'verifying']);
    assert.ok(first.audioUrl.startsWith('blob:'));
    URL.revokeObjectURL(first.audioUrl);
    f.calls.length = 0;
    const reopened = await createStudentCatalogService(f.client).loadArticleForLearning(openOptions);
    assert.deepEqual(f.calls, []);
    assert.equal(reopened.publishVersion, 1);
    URL.revokeObjectURL(reopened.audioUrl);
  });
});

test('new versions, accounts, and Backend addresses do not reuse previous entries', async () => {
  const f = createFixture();
  await usingBrowser(f, async () => {
    const service = createStudentCatalogService(f.client);
    URL.revokeObjectURL((await service.loadArticleForLearning(openOptions)).audioUrl);
    f.mock.astVersion = f.mock.packageVersion = 2;
    URL.revokeObjectURL((await service.loadArticleForLearning({ ...openOptions, publishVersion: 2 })).audioUrl);
    f.mock.authUid = 'another.student';
    URL.revokeObjectURL((await service.loadArticleForLearning({ ...openOptions, publishVersion: 2 })).audioUrl);
    f.mock.baseUrl = 'https://another.example.test/eat';
    URL.revokeObjectURL((await service.loadArticleForLearning({ ...openOptions, publishVersion: 2 })).audioUrl);
    for (const key of [keyFor(1), keyFor(2), keyFor(2, 'another.student'), keyFor(2, 'another.student', f.mock.baseUrl)]) {
      assert.ok(f.buckets.has(key + '/package'));
      assert.ok(f.buckets.has(key + '/audio'));
    }
    assert.equal(f.calls.filter(path => path.endsWith('/package')).length, 4);
  });
});

test('corrupt cached audio is fetched again, and corrupt downloads are not stored', async () => {
  const f = createFixture();
  await usingBrowser(f, async () => {
    const service = createStudentCatalogService(f.client);
    URL.revokeObjectURL((await service.loadArticleForLearning(openOptions)).audioUrl);
    const key = keyFor(1);
    const headers = f.buckets.get(key + '/audio')?.headers;
    f.buckets.set(key + '/audio', new Response('bad bytes', { headers }));
    f.mock.badAudio = true;
    await assert.rejects(service.loadArticleForLearning(openOptions), /音轨 SHA-256/);
    assert.equal(f.buckets.has(key + '/audio'), false);
    assert.equal(f.buckets.has(key + '/package'), false);
    f.mock.badAudio = false;
    URL.revokeObjectURL((await service.loadArticleForLearning(openOptions)).audioUrl);
    assert.ok(f.buckets.has(key + '/audio'));
  });
});

test('rejects a corrupt downloaded Package before storing its audio', async () => {
  const f = createFixture();
  f.mock.badPackage = true;
  await usingBrowser(f, async () => {
    await assert.rejects(createStudentCatalogService(f.client).loadArticleForLearning(openOptions), /教学包 SHA-256/);
    assert.equal(f.buckets.size, 0);
  });
});

test('rejects a mismatched release before downloading or caching mixed resources', async () => {
  const f = createFixture();
  f.mock.packageVersion = 2;
  await usingBrowser(f, async () => {
    await assert.rejects(createStudentCatalogService(f.client).loadArticleForLearning(openOptions), /版本已变化/);
    assert.deepEqual(f.calls, ['/api/articles/test-article/package']);
    assert.equal(f.buckets.size, 0);
  });
});

test('unavailable persistent storage falls back to downloading and using verified resources', async () => {
  const f = createFixture();
  await usingBrowser(f, async () => {
    Object.defineProperty(globalThis, 'caches', { value: undefined, configurable: true });
    const service = createStudentCatalogService(f.client);
    URL.revokeObjectURL((await service.loadArticleForLearning(openOptions)).audioUrl);
    f.calls.length = 0;
    URL.revokeObjectURL((await service.loadArticleForLearning(openOptions)).audioUrl);
    assert.deepEqual(f.calls, []);
  });
});

test('a translation-only release uses its own cache entry with the same audio and AST', async () => {
  const f = createFixture();
  await usingBrowser(f, async () => {
    const old = await createStudentCatalogService(f.client).loadArticleForLearning(openOptions);
    URL.revokeObjectURL(old.audioUrl);
    assert.equal(old.sentenceTranslations, undefined);
    f.mock.astVersion = f.mock.packageVersion = 2;
    const latest = { ...openOptions, publishVersion: 2 };
    const fresh = await createStudentCatalogService(f.client).loadArticleForLearning(latest);
    URL.revokeObjectURL(fresh.audioUrl);
    assert.deepEqual(fresh.sentenceTranslations, f.translations);
    assert.deepEqual(fresh.articleAST, old.articleAST);
    assert.deepEqual(fresh.audioTimeline, old.audioTimeline);
    f.calls.length = 0;
    const cached = await createStudentCatalogService(f.client).loadArticleForLearning(latest);
    URL.revokeObjectURL(cached.audioUrl);
    assert.deepEqual(cached.sentenceTranslations, f.translations);
    assert.deepEqual(f.calls, []);
  });
});
