import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DictionaryService } from '../src/services/dictionaryService';

test('DictionaryService populates chinese and chineseDefinition via /api/dictionary/translate for non-glossary words', async () => {
  const originalFetch = globalThis.fetch;
  const service = new DictionaryService();
  service.clearCache();

  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.startsWith('https://api.dictionaryapi.dev/api/v2/entries/en/')) {
      return new Response(
        JSON.stringify([
          {
            word: 'ubiquitous',
            phonetic: '/juːˈbɪk.wɪ.təs/',
            meanings: [
              {
                partOfSpeech: 'adjective',
                definitions: [
                  {
                    definition: 'Present, appearing, or found everywhere.',
                    example: 'His ubiquitous influence was felt by all.',
                  },
                ],
              },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === '/api/dictionary/translate') {
      return new Response(
        JSON.stringify({
          wordChinese: 'adj. 无处不在的；普遍存在的',
          definitionChinese: '到处存在、出现或随处可见的。',
          source: 'gemini',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await service.lookupWord('ubiquitous', 'Smartphones have become ubiquitous.');
    assert.equal(res.word, 'ubiquitous');
    assert.equal(res.primaryDefinition, 'Present, appearing, or found everywhere.');
    assert.equal(res.chinese, 'adj. 无处不在的；普遍存在的');
    assert.equal(res.chineseDefinition, '到处存在、出现或随处可见的。');
    assert.equal(res.isTranslating, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('DictionaryService supports progressive onUpdate callback and MyMemory fallback when /api/dictionary/translate fails', async () => {
  const originalFetch = globalThis.fetch;
  const service = new DictionaryService();
  service.clearCache();

  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.startsWith('https://api.dictionaryapi.dev/api/v2/entries/en/')) {
      return new Response(
        JSON.stringify([
          {
            word: 'clarity',
            phonetic: '/ˈklærəti/',
            meanings: [
              {
                partOfSpeech: 'noun',
                definitions: [
                  {
                    definition: 'The quality of being coherent and intelligible.',
                  },
                ],
              },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === '/api/dictionary/translate') {
      return new Response(JSON.stringify({ error: 'unavailable' }), { status: 503 });
    }

    if (url.startsWith('https://api.mymemory.translated.net/get')) {
      const q = new URL(url).searchParams.get('q') || '';
      return new Response(
        JSON.stringify({
          responseData: {
            translatedText: q === 'clarity' ? '清晰' : '连贯且易于理解的特质。',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    let updatedResolve!: (val: Awaited<ReturnType<DictionaryService['lookupWord']>>) => void;
    const updatedPromise = new Promise<Awaited<ReturnType<DictionaryService['lookupWord']>>>((r) => {
      updatedResolve = r;
    });

    const initial = await service.lookupWord('clarity', undefined, (updated) => {
      updatedResolve(updated);
    });
    assert.equal(initial.primaryDefinition, 'The quality of being coherent and intelligible.');
    assert.equal(initial.isTranslating, true);

    const updated = await updatedPromise;
    assert.equal(updated.isTranslating, false);
    assert.equal(updated.chinese, '清晰');
    assert.equal(updated.chineseDefinition, '连贯且易于理解的特质。');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ContextPopupDictionary renders 汉语翻译 section directly above English Definition', () => {
  const filePath = path.resolve(process.cwd(), 'src/components/dictionary/ContextPopupDictionary.tsx');
  const source = fs.readFileSync(filePath, 'utf8');
  const cnIdx = source.indexOf('<span>汉语翻译</span>');
  const enIdx = source.indexOf('{/* English Definition */}');
  assert.ok(cnIdx !== -1, 'Expected 汉语翻译 label in ContextPopupDictionary.tsx');
  assert.ok(enIdx !== -1, 'Expected English Definition section in ContextPopupDictionary.tsx');
  assert.ok(cnIdx < enIdx, 'Expected 汉语翻译 to render above English Definition');
});
