import assert from 'node:assert/strict';
import test from 'node:test';
import atlantisVocab from '../src/data/mock/The_Lost_City_of_Atlantis/vocab_dictionary.json';
import { resolveVocabEntry } from '../src/utils/vocabLookup';
import { VocabItem } from '../src/types/article';

const dict = atlantisVocab as unknown as Record<string, VocabItem>;

test('resolveVocabEntry resolves exact lemmatized refs', () => {
  assert.equal(resolveVocabEntry(dict, { ref: 'voc_sink' })?.item.word, 'sink');
  assert.equal(resolveVocabEntry(dict, { ref: 'voc_earthquake' })?.item.word, 'earthquake');
  assert.equal(resolveVocabEntry(dict, { ref: 'voc_look_for' })?.item.word, 'look for');
});

test('resolveVocabEntry resolves legacy inflected AST refs to lemmatized Atlantis dictionary entries', () => {
  const cases: Array<{ ref: string; surfaceText: string; expectedKey: string; expectedWord: string }> = [
    { ref: 'voc_sank', surfaceText: 'sank', expectedKey: 'voc_sink', expectedWord: 'sink' },
    { ref: 'voc_earthquakes', surfaceText: 'Earthquakes', expectedKey: 'voc_earthquake', expectedWord: 'earthquake' },
    { ref: 'voc_looked_for', surfaceText: 'looked for', expectedKey: 'voc_look_for', expectedWord: 'look for' },
    { ref: 'voc_reported', surfaceText: 'reported', expectedKey: 'voc_report', expectedWord: 'report' },
    { ref: 'voc_scientists', surfaceText: 'scientists', expectedKey: 'voc_scientist', expectedWord: 'scientist' },
    { ref: 'voc_realized', surfaceText: 'realized', expectedKey: 'voc_realize', expectedWord: 'realize' },
    { ref: 'voc_structures', surfaceText: 'structures', expectedKey: 'voc_structure', expectedWord: 'structure' },
    { ref: 'voc_circles', surfaceText: 'circles', expectedKey: 'voc_circle', expectedWord: 'circle' },
  ];

  for (const c of cases) {
    const byBoth = resolveVocabEntry(dict, { ref: c.ref, surfaceText: c.surfaceText });
    assert.equal(byBoth?.key, c.expectedKey, `Expected ${c.ref} + "${c.surfaceText}" -> ${c.expectedKey}`);
    assert.equal(byBoth?.item.word, c.expectedWord);

    const byRefOnly = resolveVocabEntry(dict, { ref: c.ref });
    assert.equal(byRefOnly?.key, c.expectedKey, `Expected ref-only ${c.ref} -> ${c.expectedKey}`);

    const bySurfaceOnly = resolveVocabEntry(dict, { surfaceText: c.surfaceText });
    assert.equal(bySurfaceOnly?.key, c.expectedKey, `Expected surface-only "${c.surfaceText}" -> ${c.expectedKey}`);
  }
});
