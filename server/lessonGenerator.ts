/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import path from 'node:path';
import { Type } from '@google/genai';
import type {
  ArticleAST,
  AudioTimeline,
  Cloze,
  DifficultSentence,
  Pattern,
  ReadingQuiz,
  SentenceTranslation,
  SentenceTranslations,
  Structure,
  StructureNode,
} from '../src/contracts/backend/contentSchema.ts';
import { alignAudioForLesson } from './audioAligner.ts';
import {
  buildExportableVocabRecord,
  buildSentenceTranslationsResource,
  compileArticleAST,
  normalizeClozeItems,
  normalizeDifficultSentences,
  normalizeReadingQuizItems,
  normalizeStructureMindmap,
  normalizeVocabDictionary,
  type RawParagraphInput,
  type RawVocabItem,
  toFolderName,
  toKebabArticleId,
  validateGeneratedBundle,
} from './astCompiler.ts';
import {
  generateContentResilient,
  parseJsonResponse,
  requireGeminiClient,
} from './geminiClient.ts';
import { fetchVocabAudioFiles, type VocabAudioAsset } from './vocabAudioFetcher.ts';
import { buildDifficultSentencesNarrationScript } from '../src/utils/difficultNarrationScript.ts';

export interface GenerateLessonRequest {
  englishText: string;
  chineseText?: string;
  articleTitle?: string;
  audioFilename?: string;
  audioBase64: string;
  clientDurationMs?: number | null;
}

export interface GeneratedLessonResponse {
  articleId: string;
  articleVersionId: string;
  title: string;
  folderName: string;
  audioFilename: string;
  durationMs: number;
  audioSha256: string;
  alignMethod: string;
  resources: {
    article_ast: ArticleAST;
    structure_mindmap: Structure;
    vocab_dictionary: Record<string, Omit<RawVocabItem, 'surfaceForms'>>;
    difficult_sentences: DifficultSentence[];
    patterns: {
      schemaVersion: string;
      articleId: string;
      articleVersionId: string;
      patterns: Pattern[];
    };
    cloze_exercises: Cloze[];
    reading_quiz: ReadingQuiz[];
    audio_timeline: AudioTimeline;
    sentence_translations: SentenceTranslations;
  };
  vocabAudioFiles: VocabAudioAsset[];
  difficultNarrationScript: string;
  difficultNarrationScriptFilename: string;
  stats: {
    paragraphCount: number;
    sentenceCount: number;
    vocabCount: number;
    vocabAudioOkCount: number;
    difficultCount: number;
    patternCount: number;
    clozeCount: number;
    quizCount: number;
  };
  warnings: string[];
}

interface Pass1Output {
  title: string;
  paragraphs: RawParagraphInput[];
  structure: {
    label: string;
    root: StructureNode;
  };
  vocabItems: RawVocabItem[];
}

interface Pass2ATeachOutput {
  sentenceTranslations: SentenceTranslation[];
  patterns: Pattern[];
  clozeExercises: Cloze[];
  readingQuiz: ReadingQuiz[];
}

interface Pass2BDifficultOutput {
  difficultSentences: DifficultSentence[];
}

export type LessonGenerationStage =
  | 'pass1'
  | 'pass2a_audio'
  | 'pass2b'
  | 'pass3_ast'
  | 'pass4_vocab_audio'
  | 'completed';

export interface GenerateLessonOptions {
  onProgress?: (stage: LessonGenerationStage, message: string) => void;
}

export async function generateLessonResourcesFromTextAndAudio(
  input: GenerateLessonRequest,
  projectRoot: string,
  options: GenerateLessonOptions = {}
): Promise<GeneratedLessonResponse> {
  const reportProgress = (stage: LessonGenerationStage, message: string) => {
    options.onProgress?.(stage, message);
  };
  const ai = requireGeminiClient();
  const articleVersionId = 'draft-v2.0';
  const cleanEnglish = input.englishText.replace(/\r\n/g, '\n').trim();
  const cleanChinese = (input.chineseText || '').replace(/\r\n/g, '\n').trim();
  const audioBuffer = Buffer.from(input.audioBase64, 'base64');

  if (!cleanEnglish) {
    throw new Error('英文正文不能为空。');
  }
  if (audioBuffer.length < 512) {
    throw new Error('音频文件内容无效或过小。');
  }

  reportProgress('pass1', '步骤 1/4：正在切分段落句子、构建思维导图与提取词典…');

  // =========================================================================
  // Pass 1: Text Cleaning, Authoritative Paragraph/Sentence Split, Structure,
  //         & Lemmatized Vocabulary Dictionary
  // =========================================================================
  const pass1Prompt = `You are a senior English curriculum editor for K-12 & college students (aged 8–18).
Analyze the raw English reading material below and produce strictly structured JSON.

${input.articleTitle?.trim() ? `Target Article Title: "${input.articleTitle.trim()}"` : 'Extract the title from the first short header line if present; otherwise create a concise English title.'}

CRITICAL RULES:
1. Paragraphs & Sentences:
   - Strip OCR footer/QR noise (e.g. "Scan to listen", page numbers) that is not part of the article body.
   - Merge broken mid-sentence line wraps (e.g. line ending with comma or lower-case continuation) into a single sentence.
   - Split multiple independent sentences on the same line at terminal punctuation (. ! ?) into sequential IDs: p001, p002... and s001, s002...
   - NEVER alter or rewrite any English words in the body sentences; preserve 100% original wording and punctuation so audio forced-alignment stays exact.
   - Assign each paragraph a concise Chinese rhetorical role (structureRole, e.g. "提出论点", "回路拆解", "结论升华").
2. Structure Mindmap:
   - Provide "label" summarizing the rhetorical flow (e.g. "总—分—深—总" or 4-step Chinese flow).
   - Provide "root" tree with nodes whose role is strictly one of: "thesis" | "evidence_group" | "example" | "extension" | "conclusion".
   - leaf/branch paragraphRefs MUST cover 100% of p001..pNNN.
3. Vocabulary Dictionary (20 to 32 core words & phrases):
   - LEMMATIZATION RULE: Always store base verb infinitives & singular nouns as the dictionary entry (e.g. "realize" instead of "realized", "scientist" instead of "scientists", "sink" instead of "sank"). Multi-word verb phrases MUST also use base infinitive headwords (e.g. "look for" instead of "looked for", "consist of" instead of "consists of", "cling to", "free up"). Exception: only keep inflected/plural forms when meaning differs distinctly (e.g. "remains" = ruins, "customs" = border tariff/agency, "lost" = missing adj.).
   - Key id must be "voc_<base_lemma>" (lowercase + underscores, e.g. "voc_cling_to", "voc_behind_the_scenes"). Both words AND phrases ("pos": "phrase") will automatically receive local .mp3 pronunciation audio keyed by id / clean word.
   - "englishDef" and "phonetic" must match the normalized base lemma (infinitive "to ..." for verbs, singular "a/an ..." for countable nouns), NOT past tense or plural phrasing.
   - In "surfaceForms", list EVERY exact inflected/plural/case form that actually appears in the article text (e.g. ["realize", "realized"], ["looked for"]) so the deterministic AST compiler highlights all occurrences!
   - Fill complete phonetic (/.../), pos ("n." | "v." | "adj." | "adv." | "phrase"), concise Chinese meaning, English definition, collocation, exampleSentence from the text, level ("初中" | "高中" | "四级" | "雅思"), and rich expansion (similarWords, synonyms, wordFamily, collocationsList).

Raw English Text:
"""
${cleanEnglish}
"""`;

  const pass1Resp = await generateContentResilient(
    ai,
    {
      contents: pass1Prompt,
      config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              paragraphs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    structureRole: { type: Type.STRING },
                    sentences: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          text: { type: Type.STRING },
                        },
                        required: ['id', 'text'],
                      },
                    },
                  },
                  required: ['id', 'structureRole', 'sentences'],
                },
              },
              structure: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  root: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      role: { type: Type.STRING },
                      label: { type: Type.STRING },
                      paragraphRefs: { type: Type.ARRAY, items: { type: Type.STRING } },
                      children: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            id: { type: Type.STRING },
                            role: { type: Type.STRING },
                            label: { type: Type.STRING },
                            paragraphRefs: { type: Type.ARRAY, items: { type: Type.STRING } },
                            children: {
                              type: Type.ARRAY,
                              items: {
                                type: Type.OBJECT,
                                properties: {
                                  id: { type: Type.STRING },
                                  role: { type: Type.STRING },
                                  label: { type: Type.STRING },
                                  paragraphRefs: { type: Type.ARRAY, items: { type: Type.STRING } },
                                },
                                required: ['id', 'role', 'label'],
                              },
                            },
                          },
                          required: ['id', 'role', 'label'],
                        },
                      },
                    },
                    required: ['id', 'role', 'label'],
                  },
                },
                required: ['label', 'root'],
              },
              vocabItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    word: { type: Type.STRING },
                    phonetic: { type: Type.STRING },
                    pos: { type: Type.STRING },
                    chinese: { type: Type.STRING },
                    englishDef: { type: Type.STRING },
                    collocation: { type: Type.STRING },
                    exampleSentence: { type: Type.STRING },
                    level: { type: Type.STRING },
                    surfaceForms: { type: Type.ARRAY, items: { type: Type.STRING } },
                    expansion: {
                      type: Type.OBJECT,
                      properties: {
                        similarWords: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              word: { type: Type.STRING },
                              meaning: { type: Type.STRING },
                              difference: { type: Type.STRING },
                            },
                            required: ['word', 'meaning', 'difference'],
                          },
                        },
                        synonyms: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              word: { type: Type.STRING },
                              meaning: { type: Type.STRING },
                              nuance: { type: Type.STRING },
                            },
                            required: ['word', 'meaning', 'nuance'],
                          },
                        },
                        wordFamily: {
                          type: Type.OBJECT,
                          properties: {
                            root: { type: Type.STRING },
                            rootMeaning: { type: Type.STRING },
                            derivatives: {
                              type: Type.ARRAY,
                              items: {
                                type: Type.OBJECT,
                                properties: {
                                  word: { type: Type.STRING },
                                  pos: { type: Type.STRING },
                                  meaning: { type: Type.STRING },
                                },
                                required: ['word', 'pos', 'meaning'],
                              },
                            },
                          },
                          required: ['root', 'rootMeaning', 'derivatives'],
                        },
                        collocationsList: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              phrase: { type: Type.STRING },
                              translation: { type: Type.STRING },
                            },
                            required: ['phrase', 'translation'],
                          },
                        },
                      },
                    },
                  },
                  required: ['id', 'word', 'phonetic', 'pos', 'chinese', 'englishDef', 'collocation', 'exampleSentence', 'level'],
                },
              },
            },
            required: ['title', 'paragraphs', 'structure', 'vocabItems'],
          },
        },
    },
    'lessonGenerator.pass1'
  );

  const pass1 = parseJsonResponse<Pass1Output>(pass1Resp.text, 'pass1');

  // Renumber paragraphs & sentences deterministically so IDs are 100% canonical (p001.., s001..)
  let sCounter = 1;
  const canonicalParagraphs: RawParagraphInput[] = (pass1.paragraphs || []).map((p, pIdx) => ({
    id: `p${String(pIdx + 1).padStart(3, '0')}`,
    structureRole: (p.structureRole || '').trim() || `第 ${pIdx + 1} 段`,
    sentences: (p.sentences || [])
      .filter((s) => s.text && s.text.trim())
      .map((s) => ({
        id: `s${String(sCounter++).padStart(3, '0')}`,
        text: s.text.trim(),
      })),
  })).filter((p) => p.sentences.length > 0);

  if (canonicalParagraphs.length === 0) {
    throw new Error('未能从正文中解析出有效段落与句子，请检查英文正文内容。');
  }

  const finalTitle = (input.articleTitle?.trim() || pass1.title || 'Untitled Article').trim();
  const articleId = toKebabArticleId(finalTitle);
  const folderName = toFolderName(finalTitle);

  const sentenceListFlat = canonicalParagraphs.flatMap((p) =>
    p.sentences.map((s) => ({
      paragraphId: p.id,
      sentenceId: s.id,
      segmentKey: `seg${s.id.slice(1)}`,
      text: s.text,
    }))
  );
  const sentenceTextMap = new Map(sentenceListFlat.map((s) => [s.sentenceId, s.text]));
  const validParaIds = new Set(canonicalParagraphs.map((p) => p.id));
  const validSentIds = new Set(sentenceListFlat.map((s) => s.sentenceId));

  // Normalize structure & vocab
  const structureMindmap = normalizeStructureMindmap(pass1.structure || {}, {
    articleId,
    articleVersionId,
    title: finalTitle,
    paragraphs: canonicalParagraphs,
  });
  const vocabRecord = normalizeVocabDictionary(pass1.vocabItems || []);

  const numberedTextContext = canonicalParagraphs
    .map(
      (p) =>
        `[${p.id} · ${p.structureRole}]\n` +
        p.sentences.map((s) => `  ${s.id}: ${s.text}`).join('\n')
    )
    .join('\n\n');

  // =========================================================================
  // Pass 2 (Parallel):
  //   2A: Sentence Translations + 3 Patterns + 8 Cloze + 4 Reading Quiz
  //   2B: 3 Difficult Sentences with V2.0 Three-Layer Walkthrough Analysis
  //   2C: Multimodal + 5ms VAD Audio Alignment
  // =========================================================================
  const pass2APrompt = `You are generating teaching exercises and 100% sentence-aligned Chinese translations for the article "${finalTitle}".
Use ONLY the exact paragraphIds (pXXX) and sentenceIds (sXXX) provided below.

1. sentenceTranslations: Must include EVERY SINGLE sentenceId (${sentenceListFlat[0].sentenceId} .. ${sentenceListFlat.at(-1)!.sentenceId}). Natural, accurate simplified Chinese.
${cleanChinese ? `Use this Chinese reference translation to align/polish sentences:\n"""\n${cleanChinese}\n"""` : ''}

2. patterns (exactly 3 items, id "pattern_01", "pattern_02", "pattern_03"):
   - Select 3 high-value writing/grammar sentence patterns from the article.
   - sourceSentenceId must match the sentenceId, sourceText must copy that exact sentence text.
   - reviewStatus = "AI_DRAFT". Include grammarHighlight, template, example, practicePrompt (Chinese guidance).

3. clozeExercises (8 items, blankIndex 1..8):
   - Pick 8 distinct sentences where possible; choose 1 real single word ("word") that exists EXACTLY inside that sentence.
   - "options": 4 choices starting with the exact answer word + 3 same-POS distractor words.
   - "hint": concise Chinese POS + meaning + phonetic hint.

4. readingQuiz (4 items, id "rq_01".."rq_04", questionNumber 1..4):
   - Cover main idea, detail, inference, and purpose/structure.
   - Options labeled "A", "B", "C", "D"; correctAnswer is "A"|"B"|"C"|"D"; bind exact relatedParagraphId & relatedSentenceId; include Chinese explanation.

Article Sentences:
${numberedTextContext}`;

  const pass2BPrompt = `You are a master English syntax teacher generating V2.0 Three-Layer Reading Method (三层阅读法) difficult sentence breakdowns for "${finalTitle}".
Select 3 of the longest or most grammatically rich sentences from the article below and generate "difficultSentences" (id: "diff_01", "diff_02", "diff_03").

STRICT SCHEMA & ANIMATION RULES:
1. "sentenceId" and "text" MUST match the exact sentence from the list below.
2. "threeLayerAnalysis":
   - "schemaVersion": "2.0"
   - "segments": split the sentence into 4 to 7 natural sense-group chunks (id: "seg1", "seg2"...). Joining segments[].text with single spaces MUST reproduce "text" accurately!
   - "backbone": "formula" (Chinese+English backbone formula), "summary" (short Chinese trunk translation), "nodes" (ONLY backbone segments with role in "S" | "V" | "O" | "C" | "LINK").
   - "modifiers": non-backbone modifier segments (kind in "attributive" | "adverbial" | "complement" | "appositive" | "parenthetical" | "discourse"), specifying segmentIds, targetSegmentId, deletable boolean, and detailId ("cl_01"...) if clause/complex phrase.
   - "clauseDetails": breakdown for modifiers, with innerTokens (role in "CONN" | "S" | "V" | "O" | "C" | "ADV" | "ATTR") and grammarSummary in Chinese.
   - "walkthroughSteps": Step-by-step animation choreography focused on "segments":
     * Stage 1 (badge "1 · 主干"): focusSegmentIds = all backbone segment IDs, dimDeletable = true
     * Stage 2 (badge "2 · 连线"): focusSegmentIds = all segment IDs, highlightModifierIds
     * Stage 3 (badge "3 · 拆解"): create ONE independent step per modifier/clause detail focusing strictly on its specific segmentIds & focusClauseId!
     * Stage 4 (badge "4 · 顺译"): focusSegmentIds = all segment IDs, showTranslation = true
     * Follow EAT-难句精解TTS配音生成规范 strictly for narrationText:
       - Separate every Chinese explanation and English phrase using explicit pause markers ("：——", "。——", "；——", and Chinese commas "，" around English snippets, e.g. "抓主干：—— Awe is the feeling。—— 意思是，敬畏感就是那种感受。" / "看连线：—— we get，修饰 feeling；—— when 从句，说明何时产生。").
       - NEVER use decorative quotes or brackets (“”, "", 「」, （）, 【】) inside narrationText so TTS never reads "引号/括号" aloud.
     * Use calm 0.72x slow pedagogical startMs/endMs windows (6400 to 9600 ms per step, e.g. 0..7400, 7400..17000...) matching the 1.5x slower bilingual pause rhythm.

Article Sentences:
${numberedTextContext}`;

  reportProgress('pass2a_audio', '步骤 2/4：正在生成逐句译文、句型/练习并对齐音频时间轴…');
  // Run Pass 2A + Audio Alignment first, then Pass 2B to avoid 3x concurrent burst spikes on Gemini
  const [pass2AResp, alignedAudio] = await Promise.all([
    generateContentResilient(
      ai,
      {
        contents: pass2APrompt,
        config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sentenceTranslations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sentenceId: { type: Type.STRING },
                      translation: { type: Type.STRING },
                      literalNote: { type: Type.STRING },
                    },
                    required: ['sentenceId', 'translation'],
                  },
                },
                patterns: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      sourceSentenceId: { type: Type.STRING },
                      sourceText: { type: Type.STRING },
                      chineseTranslation: { type: Type.STRING },
                      grammarHighlight: { type: Type.STRING },
                      template: { type: Type.STRING },
                      example: { type: Type.STRING },
                      reviewStatus: { type: Type.STRING },
                      practicePrompt: { type: Type.STRING },
                    },
                    required: [
                      'id',
                      'sourceSentenceId',
                      'sourceText',
                      'chineseTranslation',
                      'grammarHighlight',
                      'template',
                      'example',
                      'reviewStatus',
                      'practicePrompt',
                    ],
                  },
                },
                clozeExercises: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sentenceId: { type: Type.STRING },
                      word: { type: Type.STRING },
                      blankIndex: { type: Type.INTEGER },
                      hint: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['sentenceId', 'word', 'blankIndex', 'hint', 'options'],
                  },
                },
                readingQuiz: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      questionNumber: { type: Type.INTEGER },
                      question: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            label: { type: Type.STRING },
                            text: { type: Type.STRING },
                          },
                          required: ['label', 'text'],
                        },
                      },
                      correctAnswer: { type: Type.STRING },
                      relatedParagraphId: { type: Type.STRING },
                      relatedSentenceId: { type: Type.STRING },
                      explanation: { type: Type.STRING },
                    },
                    required: ['id', 'questionNumber', 'question', 'options', 'correctAnswer', 'relatedParagraphId', 'relatedSentenceId', 'explanation'],
                  },
                },
              },
              required: ['sentenceTranslations', 'patterns', 'clozeExercises', 'readingQuiz'],
            },
          },
      },
      'lessonGenerator.pass2A'
    ),
    alignAudioForLesson({
      ai,
      audioBuffer,
      audioFilename: input.audioFilename || 'audio.m4a',
      articleId,
      articleVersionId,
      sentences: sentenceListFlat.map((s) => ({
        sentenceId: s.sentenceId,
        segmentKey: s.segmentKey,
        text: s.text,
      })),
      clientDurationMs: input.clientDurationMs,
      projectRoot,
    }),
  ]);

  reportProgress('pass2b', '步骤 3/4：正在生成难句三层阅读法拆解与配音脚本…');
  const pass2BResp = await generateContentResilient(
    ai,
    {
      contents: pass2BPrompt,
      config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                difficultSentences: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      sentenceId: { type: Type.STRING },
                      text: { type: Type.STRING },
                      translation: { type: Type.STRING },
                      highlight: { type: Type.STRING },
                      notes: { type: Type.STRING },
                      threeLayerAnalysis: {
                        type: Type.OBJECT,
                        properties: {
                          schemaVersion: { type: Type.STRING },
                          segments: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                id: { type: Type.STRING },
                                text: { type: Type.STRING },
                              },
                              required: ['id', 'text'],
                            },
                          },
                          backbone: {
                            type: Type.OBJECT,
                            properties: {
                              summary: { type: Type.STRING },
                              formula: { type: Type.STRING },
                              nodes: {
                                type: Type.ARRAY,
                                items: {
                                  type: Type.OBJECT,
                                  properties: {
                                    segmentId: { type: Type.STRING },
                                    role: { type: Type.STRING },
                                    label: { type: Type.STRING },
                                  },
                                  required: ['segmentId', 'role', 'label'],
                                },
                              },
                            },
                            required: ['summary', 'formula', 'nodes'],
                          },
                          modifiers: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                id: { type: Type.STRING },
                                segmentIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                                kind: { type: Type.STRING },
                                label: { type: Type.STRING },
                                targetSegmentId: { type: Type.STRING },
                                deletable: { type: Type.BOOLEAN },
                                detailId: { type: Type.STRING },
                              },
                              required: ['id', 'segmentIds', 'kind', 'label', 'deletable'],
                            },
                          },
                          clauseDetails: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                id: { type: Type.STRING },
                                modifierId: { type: Type.STRING },
                                title: { type: Type.STRING },
                                connectorNote: { type: Type.STRING },
                                innerTokens: {
                                  type: Type.ARRAY,
                                  items: {
                                    type: Type.OBJECT,
                                    properties: {
                                      text: { type: Type.STRING },
                                      role: { type: Type.STRING },
                                      label: { type: Type.STRING },
                                    },
                                    required: ['text', 'role', 'label'],
                                  },
                                },
                                grammarSummary: { type: Type.STRING },
                              },
                              required: ['id', 'modifierId', 'title', 'innerTokens', 'grammarSummary'],
                            },
                          },
                          walkthroughSteps: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                stepId: { type: Type.STRING },
                                stage: { type: Type.INTEGER },
                                badge: { type: Type.STRING },
                                title: { type: Type.STRING },
                                focusSegmentIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                                highlightModifierIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                                focusClauseId: { type: Type.STRING },
                                dimDeletable: { type: Type.BOOLEAN },
                                showTranslation: { type: Type.BOOLEAN },
                                narrationText: { type: Type.STRING },
                                startMs: { type: Type.INTEGER },
                                endMs: { type: Type.INTEGER },
                              },
                              required: ['stepId', 'stage', 'badge', 'title', 'focusSegmentIds', 'narrationText', 'startMs', 'endMs'],
                            },
                          },
                        },
                        required: ['schemaVersion', 'segments', 'backbone', 'modifiers', 'clauseDetails', 'walkthroughSteps'],
                      },
                    },
                    required: ['id', 'sentenceId', 'text', 'translation', 'highlight', 'notes', 'threeLayerAnalysis'],
                  },
                },
              },
              required: ['difficultSentences'],
            },
          },
    },
    'lessonGenerator.pass2B'
  );

  const pass2A = parseJsonResponse<Pass2ATeachOutput>(pass2AResp.text, 'pass2A');
  const pass2B = parseJsonResponse<Pass2BDifficultOutput>(pass2BResp.text, 'pass2B');

  // Normalize teaching resources
  const patternsList: Pattern[] = (pass2A.patterns || []).slice(0, 3).map((p, idx) => ({
    id: p.id || `pattern_0${idx + 1}`,
    sourceSentenceId: validSentIds.has(p.sourceSentenceId)
      ? p.sourceSentenceId
      : sentenceListFlat[Math.min(idx, sentenceListFlat.length - 1)].sentenceId,
    sourceText:
      sentenceTextMap.get(p.sourceSentenceId) ||
      p.sourceText,
    chineseTranslation: p.chineseTranslation || '',
    grammarHighlight: p.grammarHighlight || '',
    template: p.template || '',
    example: p.example || '',
    reviewStatus: 'AI_DRAFT',
    practicePrompt: p.practicePrompt || '',
  }));

  const sentenceTranslations = buildSentenceTranslationsResource({
    articleId,
    articleVersionId,
    paragraphs: canonicalParagraphs,
    rawItems: pass2A.sentenceTranslations || [],
  });

  const difficultSentences = normalizeDifficultSentences(
    pass2B.difficultSentences || [],
    sentenceTextMap
  );
  const clozeExercises = normalizeClozeItems(pass2A.clozeExercises || [], sentenceTextMap);
  const readingQuiz = normalizeReadingQuizItems(
    pass2A.readingQuiz || [],
    validParaIds,
    validSentIds
  );

  // =========================================================================
  // Pass 3: Deterministic AST Compilation & Full Cross-Reference Validation
  // =========================================================================
  reportProgress('pass3_ast', '步骤 4/4：正在编译 article_ast.json 并下载生词发音…');
  const articleAst = compileArticleAST({
    articleId,
    articleVersionId,
    title: finalTitle,
    paragraphs: canonicalParagraphs,
    vocabRecord,
    patterns: patternsList,
  });

  const validation = validateGeneratedBundle({
    articleAst,
    audioTimeline: alignedAudio.timeline,
    sentenceTranslations,
    vocabRecord,
  });

  // =========================================================================
  // Pass 4: Download Vocab Audio + Build Difficult Sentence TTS Script
  // =========================================================================
  reportProgress('pass4_vocab_audio', '步骤 4/4：正在批量下载生词发音音频与生成配音脚本…');
  const vocabAudioFiles = await fetchVocabAudioFiles({
    ai,
    vocabRecord,
    publicVocabDir: path.resolve(projectRoot, '.generated-audio', 'vocab'),
    saveLocalCopy: true,
  });

  const difficultNarrationScript = buildDifficultSentencesNarrationScript({
    articleId,
    title: finalTitle,
    sentences: difficultSentences,
  });
  const vocabAudioOkCount = vocabAudioFiles.filter((f) => f.source !== 'failed').length;

  const warnings = [...validation.warnings];
  const failedAudioWords = vocabAudioFiles.filter((f) => f.source === 'failed').map((f) => f.word);
  if (failedAudioWords.length > 0) {
    warnings.push(`部分生词音频下载失败（${failedAudioWords.join(', ')}）`);
  }

  return {
    articleId,
    articleVersionId,
    title: finalTitle,
    folderName,
    audioFilename: path.basename(input.audioFilename || 'audio.m4a'),
    durationMs: alignedAudio.durationMs,
    audioSha256: alignedAudio.audioSha256,
    alignMethod: alignedAudio.alignMethod,
    resources: {
      article_ast: articleAst,
      structure_mindmap: structureMindmap,
      vocab_dictionary: buildExportableVocabRecord(vocabRecord),
      difficult_sentences: difficultSentences,
      patterns: {
        schemaVersion: '1.0',
        articleId,
        articleVersionId,
        patterns: patternsList,
      },
      cloze_exercises: clozeExercises,
      reading_quiz: readingQuiz,
      audio_timeline: alignedAudio.timeline,
      sentence_translations: sentenceTranslations,
    },
    vocabAudioFiles,
    difficultNarrationScript,
    difficultNarrationScriptFilename: 'difficult_narration_script.md',
    stats: {
      paragraphCount: canonicalParagraphs.length,
      sentenceCount: sentenceListFlat.length,
      vocabCount: Object.keys(vocabRecord).length,
      vocabAudioOkCount,
      difficultCount: difficultSentences.length,
      patternCount: patternsList.length,
      clozeCount: clozeExercises.length,
      quizCount: readingQuiz.length,
    },
    warnings,
  };
}
