import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { compileArticleAST } from '../server/astCompiler';

interface ArticleFixture {
  name: string;
  astPath: string;
  vocabPath: string;
}

const ARTICLES: ArticleFixture[] = [
  {
    name: 'Methods Over Effort',
    astPath: 'src/data/mock/article_ast_mock.json',
    vocabPath: 'src/data/mock/vocab_mock.json',
  },
  {
    name: 'Sunset Awe',
    astPath: 'src/data/mock/Sunset_Awe/article_ast.json',
    vocabPath: 'src/data/mock/Sunset_Awe/vocab_dictionary.json',
  },
  {
    name: 'The Lost City of Atlantis',
    astPath: 'src/data/mock/The_Lost_City_of_Atlantis/article_ast.json',
    vocabPath: 'src/data/mock/The_Lost_City_of_Atlantis/vocab_dictionary.json',
  },
  {
    name: 'The Power of Habits',
    astPath: 'src/data/mock/The_Power_of_Habits/article_ast.json',
    vocabPath: 'src/data/mock/The_Power_of_Habits/vocab_dictionary.json',
  },
];

// Explicit exceptions per EAT-资源生产规范:
// - plural nouns with distinct lexical meaning (remains = 遗址/遗迹)
// - uncountable lexicalized -ing noun headword (brainstorming)
const PLURAL_OR_SPECIAL_NOUN_ALLOWLIST = new Set(['remains', 'brainstorming']);
const SINGULAR_NOUNS_ENDING_IN_S = new Set(['distress', 'effectiveness', 'willingness']);

test('all existing mock articles enforce verb/noun lemmatization and resolve all AST marks', () => {
  const root = process.cwd();

  for (const article of ARTICLES) {
    const ast = JSON.parse(fs.readFileSync(path.join(root, article.astPath), 'utf8'));
    const vocab = JSON.parse(fs.readFileSync(path.join(root, article.vocabPath), 'utf8')) as Record<
      string,
      { id: string; word: string; pos: string; englishDef: string }
    >;

    for (const para of ast.content) {
      for (const sent of para.content) {
        for (const node of sent.content) {
          for (const mark of node.marks || []) {
            if (mark.type === 'vocab' || mark.type === 'phrase') {
              assert.ok(
                vocab[mark.ref],
                `${article.name}: AST mark ref "${mark.ref}" (${node.text}) must exist in vocab dictionary`
              );
            }
          }
        }
      }
    }

    for (const [key, item] of Object.entries(vocab)) {
      const word = item.word.trim();
      const lower = word.toLowerCase();
      const pos = item.pos.trim().toLowerCase();

      if (pos === 'v.' || pos === 'n./v.') {
        assert.ok(
          !/\b(went|sank|struck|reported|realized)\b/i.test(lower),
          `${article.name}: verb "${word}" (${key}) must use base infinitive`
        );
        assert.ok(
          !/(ed|ing)$/.test(lower),
          `${article.name}: verb "${word}" (${key}) must not be stored in inflected -ed/-ing form`
        );
        assert.ok(
          !/^(went|tried|gave|understood)\b/i.test(item.englishDef.trim()),
          `${article.name}: verb "${word}" (${key}) englishDef should match base lemma`
        );
      }

      if (pos === 'n.' && !PLURAL_OR_SPECIAL_NOUN_ALLOWLIST.has(lower) && !SINGULAR_NOUNS_ENDING_IN_S.has(lower)) {
        assert.ok(
          !lower.endsWith('s'),
          `${article.name}: noun "${word}" (${key}) must be singular unless distinct-meaning plural exception`
        );
      }

      if (pos === 'phrase') {
        const head = lower.split(/\s+/)[0] || '';
        const baseVerbsEndingInIng = new Set(['cling', 'bring', 'sing', 'ring', 'swing', 'spring']);
        assert.ok(
          (!/(ed|ing)$/.test(head) || baseVerbsEndingInIng.has(head)) &&
            !['consists', 'looks', 'clung', 'sank', 'struck'].includes(head),
          `${article.name}: phrase "${word}" (${key}) headword must be in base form`
        );
      }
    }
  }
});

test('all existing mock articles (including all phrases) have valid local MP3 audio in public/audio/vocab', () => {
  const root = process.cwd();
  const audioDir = path.join(root, 'public/audio/vocab');
  const files = new Set(fs.readdirSync(audioDir));

  for (const article of ARTICLES) {
    const vocab = JSON.parse(fs.readFileSync(path.join(root, article.vocabPath), 'utf8')) as Record<
      string,
      { id: string; word: string; pos: string }
    >;

    for (const [key, item] of Object.entries(vocab)) {
      const cleanKey = item.word
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const candidates = [`voc_${cleanKey}.mp3`, `${cleanKey}.mp3`, `${key}.mp3`];
      const matched = candidates.find((name) => files.has(name));
      assert.ok(
        matched,
        `${article.name}: missing audio MP3 for "${item.word}" (${item.pos}, checked ${candidates.join(', ')})`
      );
      const stat = fs.statSync(path.join(audioDir, matched));
      assert.ok(stat.size >= 400, `${article.name}: audio file ${matched} is unexpectedly small (${stat.size}B)`);
    }
  }
});

test('compileArticleAST highlights inflected phrasal verbs and irregular forms under base voc_<lemma>', () => {
  const ast = compileArticleAST({
    articleId: 'lemma-test',
    articleVersionId: 'draft-v2.0',
    title: 'Lemma Test',
    paragraphs: [
      {
        id: 'p001',
        structureRole: '示例',
        sentences: [
          { id: 's001', text: 'Explorers looked for the ship after it sank, while habits consists of cues.' },
        ],
      },
    ],
    vocabRecord: {
      voc_look_for: {
        id: 'voc_look_for',
        word: 'look for',
        phonetic: '/lʊk fɔːr/',
        pos: 'phrase',
        chinese: '寻找',
        englishDef: 'to try to find',
        collocation: 'look for clues',
        exampleSentence: 'Explorers looked for the ship.',
        level: '初中',
      },
      voc_sink: {
        id: 'voc_sink',
        word: 'sink',
        phonetic: '/sɪŋk/',
        pos: 'v.',
        chinese: '下沉',
        englishDef: 'to go down',
        collocation: 'sink into the sea',
        exampleSentence: 'It sank.',
        level: '初中',
      },
      voc_consist_of: {
        id: 'voc_consist_of',
        word: 'consist of',
        phonetic: '/kənˈsɪst əv/',
        pos: 'phrase',
        chinese: '由……组成',
        englishDef: 'to be made of',
        collocation: 'consist of parts',
        exampleSentence: 'It consists of cues.',
        level: '高中',
      },
    },
    patterns: [],
  });

  const nodes = ast.content[0].content[0].content;
  const marked = nodes.filter((n) => (n.marks || []).length > 0).map((n) => ({
    text: n.text,
    ref: n.marks![0].ref,
    type: n.marks![0].type,
  }));

  assert.deepEqual(marked, [
    { text: 'looked for', ref: 'voc_look_for', type: 'phrase' },
    { text: 'sank', ref: 'voc_sink', type: 'vocab' },
    { text: 'consists of', ref: 'voc_consist_of', type: 'phrase' },
  ]);
});
