/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getBrowserSpeechSynthesis } from './platform';
import { cloudDictService } from './cloudDictService';
import { defaultApiClient, EatApiError } from './apiClient';
import vocabMockRaw from '../data/mock/vocab_mock.json';
import {
  VocabItem,
  VocabReviewProgress,
  ReviewRating,
  VocabExpansionData,
} from '../types/article';

// Rich expansion dataset mapped to vocabulary IDs
const vocabExpansions: Record<string, VocabExpansionData> = {
  voc_pursuit: {
    similarWords: [
      { word: 'pursue', meaning: 'v. 追求；追赶', difference: '动词原形，常搭配 pursue a dream/career' },
      { word: 'suit', meaning: 'v. 适合 n. 套装/起诉', difference: '词根相同（顺应/追随），但词义偏向合适或服装' },
      { word: 'lawsuit', meaning: 'n. 诉讼；官司', difference: '法律语境专有名词，指追究法律责任的过程' },
    ],
    synonyms: [
      { word: 'quest', meaning: 'n. 探索；追寻', nuance: '带有崇高理想、艰巨探险色彩的追寻（如 quest for truth）' },
      { word: 'striving', meaning: 'n. 奋斗；奋力争取', nuance: '强调克服阻碍与竞争的拼搏姿态' },
      { word: 'chase', meaning: 'n./v. 追逐；追赶', nuance: '更侧重于直观的物理追赶或追求名利' },
    ],
    wordFamily: {
      root: 'secut / sequ / suit (追随，跟随)',
      rootMeaning: '源自拉丁语 sequi，表示“跟随、紧随、追索”',
      derivatives: [
        { word: 'pursuit', pos: 'n.', meaning: '追求；追逐；事业' },
        { word: 'pursue', pos: 'v.', meaning: '追捕；继续进行；寻求' },
        { word: 'pursuer', pos: 'n.', meaning: '追捕者；追求者' },
        { word: 'pursuable', pos: 'adj.', meaning: '可追究的；可追求的' },
      ],
    },
    collocationsList: [
      { phrase: 'in pursuit of happiness', translation: '在对幸福的追求中' },
      { phrase: 'relentless pursuit of excellence', translation: '对卓越的不懈追求' },
      { phrase: 'scholarly pursuits', translation: '学术研究与追求' },
    ],
  },
  voc_undeniably: {
    similarWords: [
      { word: 'undeniable', meaning: 'adj. 不可否认的', difference: '形容词形式，作定语或表语' },
      { word: 'denial', meaning: 'n. 否认；拒绝', difference: '名词形式，表示否认的行为或心理防御机制' },
      { word: 'reliable', meaning: 'adj. 可靠的', difference: '词形相近，但词根为 rely（依靠）' },
    ],
    synonyms: [
      { word: 'indisputably', meaning: 'adv. 无可争辩地', nuance: '证据确凿，不容任何辩驳与怀疑' },
      { word: 'unquestionably', meaning: 'adv. 毫无疑问地', nuance: '强调众人公认，无需任何质询' },
      { word: 'certainly', meaning: 'adv. 当然；确定地', nuance: '口语日常词，确定性语气略弱于 undeniably' },
    ],
    wordFamily: {
      root: 'neg / ny (否定，不)',
      rootMeaning: '表示“否认、虚无、拒绝”',
      derivatives: [
        { word: 'deny', pos: 'v.', meaning: '否认；拒绝给予' },
        { word: 'denial', pos: 'n.', meaning: '否认；拒绝接受' },
        { word: 'undeniable', pos: 'adj.', meaning: '不可否认的；无可辩驳的' },
        { word: 'undeniably', pos: 'adv.', meaning: '不可否认地' },
      ],
    },
    collocationsList: [
      { phrase: 'undeniably true', translation: '无可否认的事实' },
      { phrase: 'undeniably talented', translation: '无可争议地具备天赋' },
      { phrase: 'undeniably crucial', translation: '不可否认地至关重要' },
    ],
  },
  voc_crucial: {
    similarWords: [
      { word: 'crux', meaning: 'n. 关键；症结', difference: '名词形式，指问题的核心所在（the crux of the matter）' },
      { word: 'crude', meaning: 'adj. 粗糙的；天然的', difference: '同前缀 cr- 但含义完全无关' },
      { word: 'critical', meaning: 'adj. 关键的；批判性的', difference: '常作同义词替换，但 critical 兼具批评之意' },
    ],
    synonyms: [
      { word: 'vital', meaning: 'adj. 极其重要的；维系的', nuance: '关乎生死存亡的至关重要（源自生命 vita）' },
      { word: 'essential', meaning: 'adj. 必不可少的；本质的', nuance: '强调不可剥离的基础本质要素' },
      { word: 'pivotal', meaning: 'adj. 枢轴般的；关键的', nuance: '强调左右整个事态走向的转折性关键' },
    ],
    wordFamily: {
      root: 'cruc / crux (十字架，交叉点)',
      rootMeaning: '象征两条道路交会的抉择时刻，引申为“决定性、关键”',
      derivatives: [
        { word: 'crucial', pos: 'adj.', meaning: '至关重要的；决定性的' },
        { word: 'crucially', pos: 'adv.', meaning: '关键地；至关重要地' },
        { word: 'crucify', pos: 'v.', meaning: '折磨；处以十字架刑' },
      ],
    },
    collocationsList: [
      { phrase: 'play a crucial role in', translation: '在...中起决定性作用' },
      { phrase: 'at a crucial juncture', translation: '在关键时刻/节点' },
      { phrase: 'crucial evidence', translation: '关键证据' },
    ],
  },
  voc_strategy: {
    similarWords: [
      { word: 'strategic', meaning: 'adj. 战略性的', difference: '形容词形式，如 strategic thinking 战略思维' },
      { word: 'tragedy', meaning: 'n. 悲剧', difference: '拼写与读音相近的常见拼写干扰词' },
      { word: 'tactic', meaning: 'n. 战术；策略', difference: 'tactic 指局部短期战术，strategy 指宏观长期战略' },
    ],
    synonyms: [
      { word: 'approach', meaning: 'n. 途径；方法', nuance: '指着手处理问题的方式与态度' },
      { word: 'tactic', meaning: 'n. 战术；策略', nuance: '指为实现宏观战略而在具体执行中采取的行动' },
      { word: 'blueprint', meaning: 'n. 蓝图；规划', nuance: '生动形象的规划纲领与步骤' },
    ],
    wordFamily: {
      root: 'strat (军队，层次) + ag (引导)',
      rootMeaning: '古希腊语 strategos（将军），指统领军队的谋略',
      derivatives: [
        { word: 'strategy', pos: 'n.', meaning: '策略；战略' },
        { word: 'strategic', pos: 'adj.', meaning: '战略性的；有谋略的' },
        { word: 'strategically', pos: 'adv.', meaning: '从战略角度上' },
        { word: 'strategist', pos: 'n.', meaning: '战略家；谋士' },
      ],
    },
    collocationsList: [
      { phrase: 'learning strategies', translation: '学习策略' },
      { phrase: 'adopt a new strategy', translation: '采取新策略' },
      { phrase: 'long-term strategy', translation: '长期战略规划' },
    ],
  },
  voc_enhance: {
    similarWords: [
      { word: 'enchant', meaning: 'v. 使陶醉；施魔法', difference: '形近词，源自 chant（歌唱/咒语）' },
      { word: 'endure', meaning: 'v. 忍受；持久', difference: '词首 en- 相同，但词根 dure 表示硬/耐久' },
      { word: 'chance', meaning: 'n. 机会', difference: '拼写末尾相似但无同源关系' },
    ],
    synonyms: [
      { word: 'boost', meaning: 'v. 提升；推动', nuance: '口语中非常高频，强调迅速猛力地向上推升' },
      { word: 'elevate', meaning: 'v. 提高；举起', nuance: '带有将地位、品味或思想升华至更高境界的色彩' },
      { word: 'augment', meaning: 'v. 增加；提高', nuance: '正式书面语，指在原有基础上扩大或补充' },
    ],
    wordFamily: {
      root: 'hance / alt (高，举高)',
      rootMeaning: '源自拉丁语 altus（高），经古法语演变为 enhance，指“使更高”',
      derivatives: [
        { word: 'enhance', pos: 'v.', meaning: '提高；增加；加强' },
        { word: 'enhancement', pos: 'n.', meaning: '提升；增强；改进' },
        { word: 'enhanced', pos: 'adj.', meaning: '增强的；提高的' },
      ],
    },
    collocationsList: [
      { phrase: 'enhance learning efficiency', translation: '提高学习效率' },
      { phrase: 'enhance user experience', translation: '增强用户体验' },
      { phrase: 'enhance memory retention', translation: '提高记忆保留率' },
    ],
  },
  voc_effectiveness: {
    similarWords: [
      { word: 'efficiency', meaning: 'n. 效率', difference: 'efficiency 强调“快且节省成本”，effectiveness 强调“做对了且产生结果”' },
      { word: 'affect', meaning: 'v. 影响', difference: '动词多用 affect，名词多用 effect，切勿混淆' },
      { word: 'efficacy', meaning: 'n. 功效；效验', difference: '专业学术词汇，多用于药效或方法论的有效性' },
    ],
    synonyms: [
      { word: 'efficacy', meaning: 'n. 功效；效力', nuance: '医药、科学实验语境下特指预定效果的实现度' },
      { word: 'validity', meaning: 'n. 有效性；正当性', nuance: '侧重于符合逻辑准则或法律合同的合法有效' },
      { word: 'potency', meaning: 'n. 潜能；效力', nuance: '强调蕴含的力量之强劲与冲击力' },
    ],
    wordFamily: {
      root: 'fect / fac / fic (做，制造)',
      rootMeaning: '拉丁语 facere，表示“做、产生某种结果”',
      derivatives: [
        { word: 'effect', pos: 'n./v.', meaning: '效果；影响；使发生' },
        { word: 'effective', pos: 'adj.', meaning: '有效的；产生预期结果的' },
        { word: 'effectively', pos: 'adv.', meaning: '有效地；实际上' },
        { word: 'effectiveness', pos: 'n.', meaning: '有效性；效力' },
        { word: 'ineffective', pos: 'adj.', meaning: '无效的；不起作用的' },
      ],
    },
    collocationsList: [
      { phrase: 'measure the effectiveness', translation: '衡量有效性' },
      { phrase: 'cost-effectiveness', translation: '成本效益比 / 性价比' },
      { phrase: 'proven effectiveness', translation: '经证实有效的' },
    ],
  },
  voc_retention: {
    similarWords: [
      { word: 'retain', meaning: 'v. 保持；保留', difference: '动词形式，如 retain information 留存信息' },
      { word: 'attention', meaning: 'n. 注意力', difference: '词尾相同，attention 侧重投入注意力，retention 侧重留存记忆' },
      { word: 'detention', meaning: 'n. 拘留；课后留校', difference: '前缀 de- 表示向下扣留' },
    ],
    synonyms: [
      { word: 'recall', meaning: 'n./v. 回忆；唤起', nuance: '侧重于从记忆库中提取特定信息的主动过程' },
      { word: 'memorization', meaning: 'n. 记忆；默记', nuance: '侧重于把材料输入脑海的动作，而不是长久保留' },
      { word: 'preservation', meaning: 'n. 保存；留存', nuance: '侧重于不受侵蚀、完好如初的保存' },
    ],
    wordFamily: {
      root: 'tain / ten (拿住，握持)',
      rootMeaning: '拉丁语 tenere，表示“抓住、保持、持有”',
      derivatives: [
        { word: 'retain', pos: 'v.', meaning: '保留；保持' },
        { word: 'retention', pos: 'n.', meaning: '记忆保持；保留' },
        { word: 'retentive', pos: 'adj.', meaning: '记性好的；有保持力的' },
        { word: 'contain', pos: 'v.', meaning: '包含；容纳' },
        { word: 'maintain', pos: 'v.', meaning: '维持；主张' },
      ],
    },
    collocationsList: [
      { phrase: 'memory retention', translation: '记忆留存率' },
      { phrase: 'retention rate', translation: '留存率' },
      { phrase: 'retention of knowledge', translation: '知识掌握与长效保持' },
    ],
  },
  voc_methodology: {
    similarWords: [
      { word: 'method', meaning: 'n. 方法', difference: 'method 是单一具体方法，methodology 是整套方法论和理论体系' },
      { word: 'mythology', meaning: 'n. 神话学', difference: '拼写形态极度相似的常见易混淆词汇' },
      { word: 'technology', meaning: 'n. 科技', difference: '同为 -ology 结尾的学科与体系词' },
    ],
    synonyms: [
      { word: 'system', meaning: 'n. 系统；体系', nuance: '强调各部分协同运作的整体' },
      { word: 'framework', meaning: 'n. 框架；准则', nuance: '侧重于搭建支撑方案的基础结构' },
      { word: 'approach', meaning: 'n. 手法；途径', nuance: '更侧重于思考与面对问题的切入角度' },
    ],
    wordFamily: {
      root: 'method (方法) + ology (学说，学科)',
      rootMeaning: '探讨方法的研究与哲学体系',
      derivatives: [
        { word: 'method', pos: 'n.', meaning: '方法；办法' },
        { word: 'methodical', pos: 'adj.', meaning: '有条理的；井然有序的' },
        { word: 'methodology', pos: 'n.', meaning: '方法论；体系' },
        { word: 'methodologically', pos: 'adv.', meaning: '在方法论上' },
      ],
    },
    collocationsList: [
      { phrase: 'research methodology', translation: '研究方法论' },
      { phrase: 'teaching methodology', translation: '教学法' },
      { phrase: 'rigorous methodology', translation: '严谨的方法体系' },
    ],
  },
  voc_prioritize: {
    similarWords: [
      { word: 'priority', meaning: 'n. 优先事项', difference: '名词形式，如 top priority 首要任务' },
      { word: 'prior', meaning: 'adj. 先前的；优先的', difference: '形容词，常接 to，如 prior to the exam' },
      { word: 'privatize', meaning: 'v. 使私有化', difference: '词尾相同但前缀不同，意义完全相异' },
    ],
    synonyms: [
      { word: 'emphasize', meaning: 'v. 强调；着重', nuance: '侧重在言语或思想上加重份量' },
      { word: 'favor', meaning: 'v. 偏好；偏袒', nuance: '带有主观情感倾斜的选择' },
      { word: 'highlight', meaning: 'v. 突出；着重', nuance: '像荧光笔一样使之醒目显著' },
    ],
    wordFamily: {
      root: 'prior (在前，较早)',
      rootMeaning: '拉丁语 prior，表示“更在前方的、更优越的”',
      derivatives: [
        { word: 'prior', pos: 'adj.', meaning: '先前的；优先的' },
        { word: 'priority', pos: 'n.', meaning: '优先权；优先事项' },
        { word: 'prioritize', pos: 'v.', meaning: '优先考虑；按优先级排序' },
        { word: 'prioritization', pos: 'n.', meaning: '优先级划分' },
      ],
    },
    collocationsList: [
      { phrase: 'prioritize tasks', translation: '按优先级排列任务' },
      { phrase: 'prioritize health over work', translation: '将健康置于工作之前' },
      { phrase: 'top priority', translation: '重中之重' },
    ],
  },
  voc_optimize: {
    similarWords: [
      { word: 'optimistic', meaning: 'adj. 乐观的', difference: '同源词，optimistic 指对未来持最好预期（乐观）' },
      { word: 'optical', meaning: 'adj. 光学的；视力的', difference: '源自 opt-（眼睛），与 optimize 无关' },
      { word: 'maximize', meaning: 'v. 最大化', difference: 'maximize 追求数量最大，optimize 追求效果最优' },
    ],
    synonyms: [
      { word: 'refine', meaning: 'v. 精炼；提纯；优化', nuance: '像精炼黄金一样剔除杂质使之精益求精' },
      { word: 'perfect', meaning: 'v. 使完美', nuance: '追求达到无懈可击的理想状态' },
      { word: 'streamline', meaning: 'v. 精简；使成流线型', nuance: '去掉多余环节以提升流转顺畅度' },
    ],
    wordFamily: {
      root: 'optim (最好，最佳)',
      rootMeaning: '拉丁语 optimus（最好），如 optimum 最佳状态',
      derivatives: [
        { word: 'optimum', pos: 'adj./n.', meaning: '最适宜的；最佳状态' },
        { word: 'optimal', pos: 'adj.', meaning: '最佳的；最理想的' },
        { word: 'optimize', pos: 'v.', meaning: '使最优化；充分利用' },
        { word: 'optimization', pos: 'n.', meaning: '最优化；最佳化' },
        { word: 'optimist', pos: 'n.', meaning: '乐观主义者' },
      ],
    },
    collocationsList: [
      { phrase: 'optimize study routine', translation: '优化学习日程' },
      { phrase: 'search engine optimization', translation: '搜索引擎优化 (SEO)' },
      { phrase: 'optimize for performance', translation: '针对效能进行优化' },
    ],
  },
  voc_subpar: {
    similarWords: [
      { word: 'superb', meaning: 'adj. 极佳的；卓越的', difference: '反义兼形近词！superb 极优，subpar 欠佳' },
      { word: 'subtle', meaning: 'adj. 微妙的；含蓄的', difference: '读音 b 不发音，拼写常被学生混淆' },
      { word: 'standard', meaning: 'n. 标准', difference: 'par 即标准杆/基准，subpar 即低于此标准' },
    ],
    synonyms: [
      { word: 'inferior', meaning: 'adj. 低下的；较劣的', nuance: '指在质量、地位或等级上低于平均水平' },
      { word: 'mediocre', meaning: 'adj. 平庸的；中等的', nuance: '不高不低，普普通通毫无亮点' },
      { word: 'unsatisfactory', meaning: 'adj. 令人不满意的', nuance: '明确表达未达到预期期望的评价' },
    ],
    wordFamily: {
      root: 'sub (在...下方) + par (对等，标准杆)',
      rootMeaning: '源自高尔夫运动术语 par（标准杆），subpar 指“低于平均标准”',
      derivatives: [
        { word: 'par', pos: 'n.', meaning: '标准；平价；同等' },
        { word: 'subpar', pos: 'adj.', meaning: '低于平均水准的；欠佳的' },
        { word: 'on a par with', pos: 'phrase', meaning: '与...平起平坐；同等' },
      ],
    },
    collocationsList: [
      { phrase: 'subpar performance', translation: '欠佳的表现' },
      { phrase: 'subpar quality', translation: '不合格的质量' },
      { phrase: 'far below par', translation: '远低于应有水准' },
    ],
  },
};

let activeVocabOverride: Record<string, VocabItem> | null = null;

export const setActiveVocabDictionary = (dict: Record<string, VocabItem> | null) => {
  activeVocabOverride = dict;
};

// Build comprehensive list of vocabulary items
export const getAllVocabItems = (): VocabItem[] => {
  const rawMap = activeVocabOverride ?? (vocabMockRaw as Record<string, VocabItem>);
  return Object.values(rawMap).map((item) => {
    const ext = item.expansion || vocabExpansions[item.id];
    return ext ? { ...item, expansion: ext } : item;
  });
};

export type VocabExpansionFetchResult =
  | { status: 'ok'; expansion: VocabExpansionData }
  | { status: 'not_found' }
  | { status: 'locked' }
  | { status: 'error'; message: string };

const expansionCache = new Map<string, VocabExpansionFetchResult>();

export const fetchVocabExpansion = async (vocabId: string): Promise<VocabExpansionFetchResult> => {
  const cleanId = (vocabId || '').trim();
  if (!cleanId) return { status: 'not_found' };

  const cached = expansionCache.get(cleanId);
  if (cached) return cached;

  try {
    const res = await defaultApiClient.request<{ vocabId?: string; expansion?: VocabExpansionData }>(
      `/api/lexicon/expansion/${encodeURIComponent(cleanId)}`,
      { method: 'GET' }
    );
    if (res?.expansion && typeof res.expansion === 'object') {
      const result: VocabExpansionFetchResult = { status: 'ok', expansion: res.expansion };
      expansionCache.set(cleanId, result);
      return result;
    }
    const notFound: VocabExpansionFetchResult = { status: 'not_found' };
    expansionCache.set(cleanId, notFound);
    return notFound;
  } catch (err) {
    if (err instanceof EatApiError) {
      if (err.status === 403) {
        return { status: 'locked' };
      }
      if (err.status === 404) {
        const notFound: VocabExpansionFetchResult = { status: 'not_found' };
        expansionCache.set(cleanId, notFound);
        return notFound;
      }
      return { status: 'error', message: err.message };
    }
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
};

// Universal Audio & Speech Pronunciation Engine
class AudioPronounceEngine {
  private synth: SpeechSynthesis | null = null;
  private currentAudio: HTMLAudioElement | null = null;
  private activeUtterances: Set<SpeechSynthesisUtterance> = new Set();
  private activeGeneration = 0;
  private pendingTimers: Set<number> = new Set();
  private abortActiveUrlPlayback: (() => void) | null = null;

  private scheduleTimer(fn: () => void, delayMs: number): number {
    const id = window.setTimeout(() => {
      this.pendingTimers.delete(id);
      fn();
    }, delayMs);
    this.pendingTimers.add(id);
    return id;
  }

  /**
   * Cleans text for pronunciation (strips non-word characters and excess whitespace)
   */
  private cleanText(raw: string): string {
    return raw
      .trim()
      .replace(/["'“”‘’]/g, '')
      .replace(/\s+/g, ' ');
  }

  /**
   * Main pronounce method:
   * 1. First Priority: Cloud Dictionary OSS MP3 via CacheStorage (`eat.student-pro.vocab-audio.v1`, 0ms offline hit -> stream + background cache)
   * 2. Second Priority: Local high-fidelity studio MP3 (same-origin)
   * 3. Third Priority: Online authoritative dictionary human audio stream (no-cors HTML5 Audio)
   * 4. Fourth Priority: Hardened Web Speech API fallback
   */
  public async speak(
    text: string,
    rate = 1.0,
    options?: { vocabId?: string; pronIndex?: 0 | 1; audioUrl?: string }
  ): Promise<boolean> {
    const clean = this.cleanText(text);
    if (!clean) return false;

    // Immediately cancel & clear any ongoing or pending playback before starting new speech
    this.stop();
    const gen = this.activeGeneration;

    const isSingleWord = !clean.includes(' ');
    const safeVocabId =
      options?.vocabId && /^voc_[a-z0-9_]{1,64}$/i.test(options.vocabId.trim())
        ? options.vocabId.trim().toLowerCase()
        : '';

    // 0. Cloud Dictionary OSS URLs (CacheStorage 0ms hit -> OSS stream + background cache)
    const cloudUrls: string[] = [];
    const pushCloudUrl = (u: string) => {
      if (u && /^https?:\/\//i.test(u) && !cloudUrls.includes(u)) {
        cloudUrls.push(u);
      }
    };
    if (options?.audioUrl) {
      pushCloudUrl(options.audioUrl);
    }
    const resolvedCloud = cloudDictService.resolveCloudAudioUrls({
      vocabId: safeVocabId || undefined,
      word: clean,
    });
    if (resolvedCloud.length > 0) {
      const idx = options?.pronIndex ?? 0;
      if (resolvedCloud[idx]) pushCloudUrl(resolvedCloud[idx]);
      resolvedCloud.forEach(pushCloudUrl);
    } else if (safeVocabId) {
      // Extended word (isCoreDict = false) not in dict_core.json.gz: hit Backend public audio stream
      const base = defaultApiClient.getBaseUrl().replace(/\/+$/, '');
      if (/^https?:\/\//i.test(base)) {
        const pronSuffix = options?.pronIndex === 1 ? '?pron=2' : '';
        pushCloudUrl(`${base}/api/dictionary/audio/${encodeURIComponent(safeVocabId)}${pronSuffix}`);
      }
    }

    for (const remoteUrl of cloudUrls) {
      if (gen !== this.activeGeneration) return false;
      const cachedBlobUrl = await cloudDictService.getCachedAudioObjectUrl(remoteUrl);
      if (gen !== this.activeGeneration) {
        if (cachedBlobUrl) URL.revokeObjectURL(cachedBlobUrl);
        return false;
      }
      if (cachedBlobUrl) {
        const ok = await this.playAudioUrl(cachedBlobUrl, rate, gen);
        URL.revokeObjectURL(cachedBlobUrl);
        if (gen !== this.activeGeneration) return false;
        if (ok) return true;
      }
      const streamed = await this.playAudioUrl(remoteUrl, rate, gen);
      if (gen !== this.activeGeneration) return false;
      if (streamed) {
        void cloudDictService.cacheAudioUrl(remoteUrl);
        return true;
      }
    }

    const candidateUrls: string[] = [];
    const pushUrl = (url: string) => {
      if (url && !candidateUrls.includes(url)) {
        candidateUrls.push(url);
      }
    };

    // 1. Online authoritative dictionary audio CDNs (Youdao dictvoice supports both single words & multi-word phrases)
    if (isSingleWord || (!clean.includes('.') && clean.length <= 60)) {
      pushUrl(`https://dict.youdao.com/dictvoice?type=2&audio=${encodeURIComponent(clean)}`);
      pushUrl(`https://dict.youdao.com/dictvoice?type=1&audio=${encodeURIComponent(clean)}`);
    }
    if (!isSingleWord) {
      pushUrl(
        `https://translate.google.com/translate_tts?ie=UTF-8&tl=en&client=tw-ob&q=${encodeURIComponent(
          clean.slice(0, 180)
        )}`
      );
    }

    // Try HTML5 Audio candidate URLs
    for (const url of candidateUrls) {
      if (gen !== this.activeGeneration) return false;
      const success = await this.playAudioUrl(url, rate, gen);
      if (gen !== this.activeGeneration) return false;
      if (success) {
        return true;
      }
    }

    if (gen !== this.activeGeneration) return false;

    // 3. Web Speech API fallback
    return this.speakWithSpeechSynthesis(clean, rate, gen);
  }

  /**
   * Plays standard HTML5 Audio with error handling, timeout, and instant abort on stop()
   */
  private playAudioUrl(url: string, rate: number, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (gen !== this.activeGeneration) {
        resolve(false);
        return;
      }

      try {
        const audio = new Audio();
        // Do NOT set audio.crossOrigin = 'anonymous' as it triggers CORS rejection on audio CDNs
        audio.preload = 'auto';
        audio.playbackRate = Math.max(0.5, Math.min(2.0, rate));
        this.currentAudio = audio;

        let resolved = false;
        let timeoutId = 0;

        const cleanup = (success: boolean) => {
          if (!resolved) {
            resolved = true;
            if (timeoutId) {
              clearTimeout(timeoutId);
              this.pendingTimers.delete(timeoutId);
            }
            audio.onended = null;
            audio.onerror = null;
            audio.oncanplay = null;
            if (this.abortActiveUrlPlayback === abortHandler) {
              this.abortActiveUrlPlayback = null;
            }
            resolve(success);
          }
        };

        const abortHandler = () => {
          cleanup(false);
        };
        this.abortActiveUrlPlayback = abortHandler;

        timeoutId = this.scheduleTimer(() => {
          cleanup(false);
        }, 4000);

        audio.onended = () => cleanup(true);
        audio.onerror = () => cleanup(false);

        audio.src = url;
        if (gen !== this.activeGeneration) {
          cleanup(false);
          return;
        }

        const playPromise = audio.play();
        if (playPromise !== undefined) {
          playPromise.catch((err) => {
            console.warn('[AudioPronounceEngine] Audio play prevented or failed for', url, err);
            cleanup(false);
          });
        }
      } catch (err) {
        console.warn('[AudioPronounceEngine] Audio initialization failed:', err);
        resolve(false);
      }
    });
  }

  /**
   * Fallback Web Speech API with Chromium GC and cancel bug fixes applied
   */
  private speakWithSpeechSynthesis(text: string, rate: number, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || gen !== this.activeGeneration) {
        resolve(false);
        return;
      }

      try {
        this.synth ??= getBrowserSpeechSynthesis() ?? null;
        if (!this.synth) {
          resolve(false);
          return;
        }
        // Fix Chrome stalled speech synthesis state
        if (this.synth.paused) {
          this.synth.resume();
        }

        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = Math.max(0.5, Math.min(2.0, rate));
        utterance.pitch = 1.0;
        utterance.lang = 'en-US';

        // Select an English voice if currently available
        const voices = this.synth.getVoices();
        if (voices && voices.length > 0) {
          const enVoice = voices.find(
            (v) =>
              (v.lang === 'en-US' || v.lang === 'en-GB') &&
              (v.name.includes('Natural') ||
                v.name.includes('Google') ||
                v.name.includes('Samantha') ||
                v.name.includes('Daniel') ||
                v.name.includes('Alex'))
          ) || voices.find((v) => v.lang.startsWith('en'));

          if (enVoice) {
            utterance.voice = enVoice;
          }
        }

        // Prevent Chromium garbage collection bug by keeping a strong reference
        this.activeUtterances.add(utterance);

        let finished = false;
        const finish = (result: boolean) => {
          if (!finished) {
            finished = true;
            this.activeUtterances.delete(utterance);
            resolve(result);
          }
        };

        utterance.onend = () => finish(true);
        utterance.onerror = (e) => {
          console.warn('[AudioPronounceEngine] SpeechSynthesis error:', e);
          finish(false);
        };

        // Chromium cancel bug workaround: small 25ms delay guarded by activeGeneration
        this.scheduleTimer(() => {
          if (gen !== this.activeGeneration || !this.synth) {
            finish(false);
            return;
          }
          this.synth.speak(utterance);
        }, 25);
      } catch (e) {
        console.warn('[AudioPronounceEngine] SpeechSynthesis exception:', e);
        resolve(false);
      }
    });
  }

  public stop() {
    this.activeGeneration++;

    this.pendingTimers.forEach((id) => clearTimeout(id));
    this.pendingTimers.clear();

    if (this.abortActiveUrlPlayback) {
      const abort = this.abortActiveUrlPlayback;
      this.abortActiveUrlPlayback = null;
      try {
        abort();
      } catch {}
    }

    if (this.currentAudio) {
      try {
        this.currentAudio.onended = null;
        this.currentAudio.onerror = null;
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
        this.currentAudio.removeAttribute('src');
        this.currentAudio.load();
      } catch {}
      this.currentAudio = null;
    }

    if (this.synth) {
      try {
        this.synth.cancel();
      } catch {}
    }

    this.activeUtterances.clear();
  }
}

export const speechEngine = new AudioPronounceEngine();

// Spaced Repetition (SRS) LocalStorage Store
const STORAGE_KEY = 'ea_vocab_review_progress_v1';

export const getStoredReviewProgress = (): Record<string, VocabReviewProgress> => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (e) {
    console.error('Failed to parse vocab review progress', e);
    return {};
  }
};

export const saveStoredReviewProgress = (progress: Record<string, VocabReviewProgress>) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch (e) {
    console.error('Failed to save vocab review progress', e);
  }
};

export const updateWordRating = (
  wordId: string,
  rating: ReviewRating
): VocabReviewProgress => {
  const allProgress = getStoredReviewProgress();
  const current = allProgress[wordId] || {
    wordId,
    box: 1,
    status: 'unlearned',
    recognitionStatus: 'unlearned',
    recognitionLabel: '尚未评级',
    lastReviewedAt: 0,
    nextReviewAt: 0,
    streak: 0,
    mistakes: 0,
  };

  const now = Date.now();
  let nextBox: 1 | 2 | 3 | 4 = 1;
  let recognitionLabel = '忘记 (第1盒)';
  let nextReviewIntervalMs = 0;
  let streak = current.streak;
  let mistakes = current.mistakes;

  // Direct 1-to-1 mapping based on user's selected rating
  switch (rating) {
    case 'forgot':
      nextBox = 1;
      recognitionLabel = '忘记 (第1盒)';
      streak = 0;
      mistakes += 1;
      nextReviewIntervalMs = 10 * 60 * 1000; // 10 minutes
      break;
    case 'hard':
      nextBox = 2;
      recognitionLabel = '模糊 (第2盒)';
      streak = Math.max(0, streak - 1);
      nextReviewIntervalMs = 24 * 3600 * 1000; // 1 day
      break;
    case 'good':
      nextBox = 3;
      recognitionLabel = '认识 (第3盒)';
      streak += 1;
      nextReviewIntervalMs = 3 * 24 * 3600 * 1000; // 3 days
      break;
    case 'easy':
      nextBox = 4;
      recognitionLabel = '熟知 (第4盒)';
      streak += 2;
      nextReviewIntervalMs = 7 * 24 * 3600 * 1000; // 7 days
      break;
  }

  const updated: VocabReviewProgress = {
    wordId,
    box: nextBox,
    status: nextBox === 4 ? 'mastered' : 'learning',
    recognitionStatus: rating,
    recognitionLabel,
    lastRating: rating,
    lastReviewedAt: now,
    nextReviewAt: now + nextReviewIntervalMs,
    streak,
    mistakes,
  };

  allProgress[wordId] = updated;
  saveStoredReviewProgress(allProgress);
  return updated;
};

export const resetAllReviewProgress = () => {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
};
