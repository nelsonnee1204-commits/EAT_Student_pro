#!/usr/bin/env python3
"""
EAT Cloud Lexicon Pre-flight CSV Cleaning & Normalization Script (V1.0)

Reads the raw EAT core syllabus CSV (e.g. 词表_EAT_核心字典词.csv, 7,158 rows),
applies deterministic V1.0 pre-DB normalization rules:
  1. Unifies all curriculum tiers (小高/初中/高中/四级/六级) as dict_tier='core', is_core_dict=True.
  2. Converts 12 British-vs-American variant rows to American English primary lemmas,
     merges them with existing American entries, inherits the earliest curriculum stage,
     and extracts British spellings into aliases[] (-> vocab_irregular_forms).
  3. Cleans and normalizes the remaining 20 special-symbol / abbreviation / punctuation lemmas,
     strictly preventing alias collisions with existing standalone headwords (e.g. 'am', 'application').
  4. Aggregates duplicate lowercase homograph rows (72 groups including 4 proper-noun case collisions)
     into unique lemma records, classifying homophones vs true heteronyms / watchlists.
  5. Exports:
     - eat_core_seed_7071.json              (Full normalized Batch Lexicon Job seed manifest)
     - eat_preclean_review_checklist.csv    (Human-readable audit sheet for all merged/special/polyphone cases)
     - eat_cleaning_summary.json            (Empirical counts and integrity verification checks)
"""

from __future__ import annotations

import argparse
import collections
import csv
import datetime as dt
import hashlib
import json
import os
import re
from pathlib import Path
from typing import Any

LEVEL_PRIORITY: dict[str, int] = {
    '小高': 1,
    '初中': 2,
    '高中': 3,
    '四级': 4,
    '六级': 5,
    '雅思': 6,
}

# 12 British (American) rows -> US English primary lemma + UK alias
US_VARIANT_MAP: dict[str, tuple[str, str]] = {
    'apologise (apologize)': ('apologize', 'apologise'),
    'civilisation (civilization)': ('civilization', 'civilisation'),
    'colour (color)': ('color', 'colour'),
    'criticise (criticize)': ('criticize', 'criticise'),
    'dialogue (dialog)': ('dialog', 'dialogue'),
    'disc (disk)': ('disk', 'disc'),
    'kilometre (kilometer)': ('kilometer', 'kilometre'),
    'organisation (organization)': ('organization', 'organisation'),
    'organise (organize)': ('organize', 'organise'),
    'programme (program)': ('program', 'programme'),
    'realise (realize)': ('realize', 'realise'),
    'recognise (recognize)': ('recognize', 'recognise'),
}

# Remaining 20 special-character / abbreviation / punctuation lemmas
# Safe aliases will additionally be filtered against the final headword set so no real word is shadowed.
SPECIAL_RULE_MAP: dict[str, dict[str, Any]] = {
    'according (to)': {
        'lemma': 'according to',
        'displayWord': 'according to',
        'posHint': 'phrase',
        'aliases': ['according'],
        'note': '规范为短语 according to (phrase)',
    },
    'AI (=artificial intelligence)': {
        'lemma': 'ai',
        'displayWord': 'AI',
        'posHint': 'n.',
        'aliases': ['artificial intelligence'],
        'note': '缩略主词 ai/AI，全称入 aliases',
    },
    'app (=application)': {
        'lemma': 'app',
        'displayWord': 'app',
        'posHint': 'n.',
        'aliases': [],
        'relatedNote': '同义全称 application 已独立建词，不建 alias 防冲突',
        'note': '主词 app，关联已有词条 application（不覆盖）',
    },
    'BCE (Before the Common Era)': {
        'lemma': 'bce',
        'displayWord': 'BCE',
        'posHint': 'abbr.',
        'aliases': ['before the common era'],
        'note': '缩略主词 bce/BCE，全称入 aliases',
    },
    'CE (Common Era)': {
        'lemma': 'ce',
        'displayWord': 'CE',
        'posHint': 'abbr.',
        'aliases': ['common era'],
        'note': '缩略主词 ce/CE，全称入 aliases',
    },
    'gym (=gymnasium)': {
        'lemma': 'gym',
        'displayWord': 'gym',
        'posHint': 'n.',
        'aliases': [],
        'relatedNote': '全称 gymnasium 已独立建词，不建 alias 防冲突',
        'note': '主词 gym，关联已有词条 gymnasium',
    },
    'kilo (=kilogram)': {
        'lemma': 'kilo',
        'displayWord': 'kilo',
        'posHint': 'n.',
        'aliases': [],
        'relatedNote': '全称 kilogram 已独立建词，不建 alias 防冲突',
        'note': '主词 kilo，关联已有词条 kilogram',
    },
    'Mr (Mr.)': {
        'lemma': 'mr',
        'displayWord': 'Mr.',
        'posHint': 'n.',
        'aliases': ['mr.'],
        'note': '统一主词 mr（展示 Mr.），带点形式入 aliases',
    },
    'Mrs (Mrs.)': {
        'lemma': 'mrs',
        'displayWord': 'Mrs.',
        'posHint': 'n.',
        'aliases': ['mrs.'],
        'note': '统一主词 mrs（展示 Mrs.），带点形式入 aliases',
    },
    'Ms (Ms.)': {
        'lemma': 'ms',
        'displayWord': 'Ms.',
        'posHint': 'n.',
        'aliases': ['ms.'],
        'note': '统一主词 ms（展示 Ms.），带点形式入 aliases',
    },
    'o’clock': {
        'lemma': "o'clock",
        'displayWord': "o'clock",
        'posHint': 'adv.',
        'aliases': ['o’clock'],
        'note': '弯引号替换为标准 ASCII 撇号',
    },
    'PE (=physical education)': {
        'lemma': 'pe',
        'displayWord': 'PE',
        'posHint': 'n.',
        'aliases': ['physical education'],
        'note': '缩略主词 pe/PE，全称入 aliases',
    },
    'photo (=photograph)': {
        'lemma': 'photo',
        'displayWord': 'photo',
        'posHint': 'n.',
        'aliases': [],
        'relatedNote': '全称 photograph 已独立建词，不建 alias 防冲突',
        'note': '主词 photo，关联已有词条 photograph',
    },
    'tofu (bean curd)': {
        'lemma': 'tofu',
        'displayWord': 'tofu',
        'posHint': 'n.',
        'aliases': ['bean curd'],
        'note': '主词 tofu，同义短语 bean curd 入 aliases',
    },
    'TV (=television)': {
        'lemma': 'tv',
        'displayWord': 'TV',
        'posHint': 'n.',
        'aliases': [],
        'relatedNote': '全称 television 已独立建词，不建 alias 防冲突',
        'note': '主词 tv/TV，关联已有词条 television',
    },
    'a.m': {
        'lemma': 'a.m.',
        'displayWord': 'a.m.',
        'posHint': 'adv.',
        'aliases': ['a.m'],
        'note': '补齐规范缩写点 a.m.；禁建 "am" 别名以防误命中动词 am',
    },
    'P.M.': {
        'lemma': 'p.m.',
        'displayWord': 'p.m.',
        'posHint': 'adv.',
        'aliases': ['p.m', 'pm'],
        'note': '规范小写缩写 a.m./p.m.；保留 p.m / pm 别名',
    },
    'B.C.': {
        'lemma': 'b.c.',
        'displayWord': 'B.C.',
        'posHint': 'abbr.',
        'aliases': ['b.c', 'bc'],
        'note': '规范公元前缩写 b.c./B.C.',
    },
    'i.e.': {
        'lemma': 'i.e.',
        'displayWord': 'i.e.',
        'posHint': 'abbr.',
        'aliases': ['i.e'],
        'note': '规范拉丁缩写 i.e.',
    },
    'kung fu': {
        'lemma': 'kung fu',
        'displayWord': 'kung fu',
        'posHint': 'n.',
        'aliases': [],
        'note': '保留空格双词名/短语形式',
    },
    'T-shirt': {
        'lemma': 't-shirt',
        'displayWord': 'T-shirt',
        'posHint': 'n.',
        'aliases': [],
        'note': '保留连字符大小写展示形式',
    },
    'Wi-Fi': {
        'lemma': 'wi-fi',
        'displayWord': 'Wi-Fi',
        'posHint': 'n.',
        'aliases': ['wifi'],
        'note': '保留 Wi-Fi 展示形式，补充无连字符 alias wifi',
    },
    'X-ray': {
        'lemma': 'x-ray',
        'displayWord': 'X-ray',
        'posHint': 'n.',
        'aliases': [],
        'note': '保留连字符与大写展示形式',
    },
}

# Confirmed true English heteronyms (different pronunciations across senses)
KNOWN_TRUE_HETERONYMS: set[str] = {
    'lead',      # /liːd/ v. vs /led/ n.金属铅
    'minute',    # /ˈmɪnɪt/ n.分钟 vs /maɪˈnjuːt/ adj.微小的
    'object',    # /ˈɒbdʒɪkt/ n.物体 vs /əbˈdʒekt/ v.反对
    'present',   # /ˈpreznt/ adj./n.现在/礼物 vs /prɪˈzent/ v.赠送
    'row',       # /rəʊ/ n.一排/v.划船 vs /raʊ/ n.吵架(注: 原表两义同音 /rəʊ/，需 LLM 核对)
    'tear',      # /tɪə/ n.眼泪 vs /teə/ v.撕裂
    'wind',      # /wɪnd/ n.风 vs /waɪnd/ v.缠绕
    'content',   # /ˈkɒntent/ n.内容 vs /kənˈtent/ adj.满足的
    'used',      # /juːzd/ adj.用过的 vs /juːst/ aux./adj.过去常常/习惯于
    'record',    # /ˈrekɔːd/ n. vs /rɪˈkɔːd/ v.
    'read',      # /riːd/ 原形 vs /red/ 过去式/过去分词
    'live',      # /lɪv/ v. vs /laɪv/ adj.现场的
    'bow',       # /baʊ/ v.鞠躬 vs /bəʊ/ n.弓/蝴蝶结
    'close',     # /kləʊz/ v.关闭 vs /kləʊs/ adj./adv.近的
    'desert',    # /ˈdezət/ n.沙漠 vs /dɪˈzɜːt/ v.离弃
    'produce',   # /prəˈdjuːs/ v.生产 vs /ˈprɒdjuːs/ n.农产品
    'refuse',    # /rɪˈfjuːz/ v.拒绝 vs /ˈrefjuːs/ n.垃圾(注: 原表仅收录 vt.)
    'separate',  # /ˈsepərət/ adj. vs /ˈsepəreɪt/ v.
    'subject',   # /ˈsʌbdʒɪkt/ n. vs /səbˈdʒekt/ v.使遭受
    'permit',    # /pəˈmɪt/ v.允许 vs /ˈpɜːmɪt/ n.许可证
    'polish',    # /ˈpɒlɪʃ/ v.磨光 vs /ˈpəʊlɪʃ/ [Polish] 波兰的
    'contract',  # /ˈkɒntrækt/ n.合同 vs /kənˈtrækt/ v.收缩
    'conduct',   # /ˈkɒndʌkt/ n.行为 vs /kənˈdʌkt/ v.引导
    'conflict',  # /ˈkɒnflɪkt/ n. vs /kənˈflɪkt/ v.
    'contest',   # /ˈkɒntest/ n. vs /kənˈtest/ v.
    'contrast',  # /ˈkɒntrɑːst/ n. vs /kənˈtrɑːst/ v.
    'convert',   # /kənˈvɜːt/ v. vs /ˈkɒnvɜːt/ n.
    'decrease',  # /dɪˈkriːs/ v. vs /ˈdiːkriːs/ n.
    'increase',  # /ɪnˈkriːs/ v. vs /ˈɪnkriːs/ n.
    'export',    # /ˈekspɔːt/ n. vs /ɪkˈspɔːt/ v.
    'import',    # /ˈɪmpɔːt/ n. vs /ɪmˈpɔːt/ v.
    'progress',  # /ˈprəʊgres/ n. vs /prəˈgres/ v.
    'project',   # /ˈprɒdʒekt/ n. vs /prəˈdʒekt/ v.
    'protest',   # /ˈprəʊtest/ n. vs /prəˈtest/ v.
    'rebel',     # /ˈrebl/ n. vs /rɪˈbel/ v.
    'suspect',   # /səˈspekt/ v. vs /ˈsʌspekt/ n.
    'transfer',  # /trænsˈfɜː/ v. vs /ˈtrænsfɜː/ n.
    'transport', # /trænˈspɔːt/ v. vs /ˈtrænspɔːt/ n.
    'perfect',   # /ˈpɜːfɪkt/ adj. vs /pəˈfekt/ v.
    'estimate',  # /ˈestɪmət/ n. vs /ˈestɪmeɪt/ v.
    'graduate',  # /ˈgrædʒuət/ n. vs /ˈgrædʒueɪt/ v.
    'alternate', # /ɔːlˈtɜːnət/ adj. vs /ˈɔːltəneɪt/ v.
    'separate',
    'tear',
    'wound',     # /wuːnd/ n.伤口 vs /waʊnd/ wind过去式
    'sow',       # /səʊ/ v.播种 vs /saʊ/ n.母猪
}

CASE_COLLISION_LEMMAS: set[str] = {'china', 'march', 'may', 'mercury'}


def to_vocab_id(lemma: str) -> str:
    """Deterministic vocab_id: voc_<snake_case>."""
    slug = lemma.lower().strip()
    slug = slug.replace("'", '_')
    slug = re.sub(r'[^a-z0-9]+', '_', slug)
    slug = re.sub(r'_+', '_', slug).strip('_')
    return f'voc_{slug}'


def normalize_old_ipa_hint(raw_ph: str) -> str:
    """Best-effort deterministic cleanup of legacy DJ phonetics to modern IPA hints."""
    ph = (raw_ph or '').strip()
    if not ph:
        return ''
    ph = ph.replace('∫', 'ʃ').replace(':', 'ː')
    return ph


def infer_pos_hint(raw_chinese: str, fallback: str = '') -> str:
    zh = (raw_chinese or '').strip()
    if not zh:
        return fallback
    tags: list[str] = []
    pos_map = {
        'a.': 'adj.',
        'adj.': 'adj.',
        'ad.': 'adv.',
        'adv.': 'adv.',
        'aux.v.': 'aux.v.',
        'v.aux.': 'aux.v.',
        'vt.': 'v.',
        'vi.': 'v.',
        'v.': 'v.',
        'n.': 'n.',
        'prep.': 'prep.',
        'conj.': 'conj.',
        'pron.': 'pron.',
        'num.': 'num.',
        'art.': 'art.',
        'int.': 'int.',
    }
    pattern = re.compile(
        r'\b(aux\.v\.|v\.aux\.|prep\.|conj\.|pron\.|adj\.|adv\.|art\.|num\.|int\.|vt\.|vi\.|ad\.|n\.|v\.|a\.)',
        re.IGNORECASE,
    )
    for m in pattern.finditer(zh):
        norm = pos_map.get(m.group(1).lower(), m.group(1).lower())
        if norm not in tags:
            tags.append(norm)
    if '(缩)' in zh and not tags:
        return 'abbr.'
    return '/'.join(tags) if tags else fallback


def pick_earliest_level(levels: list[str]) -> str:
    valid = [lv for lv in levels if lv and lv.strip()]
    if not valid:
        return '四级'
    return min(valid, key=lambda lv: LEVEL_PRIORITY.get(lv, 99))


def main() -> None:
    parser = argparse.ArgumentParser(description='EAT 核心词表 V1.0 入库前清洗与预审脚本')
    parser.add_argument(
        '--input',
        default='public/assets/aistudio/___EAT_______d99c96a2.csv',
        help='原始 CSV 文件路径',
    )
    parser.add_argument(
        '--out-dir',
        default='dataset/lexicon-seed',
        help='导出清洗结果与预审表的目录',
    )
    args = parser.parse_args()

    input_path = Path(args.input)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    raw_bytes = input_path.read_bytes()
    csv_sha256 = hashlib.sha256(raw_bytes).hexdigest()

    with input_path.open('r', encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))

    # Group rows by target normalized lemma
    grouped: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    rule_hits: list[dict[str, Any]] = []

    for row_no, r in enumerate(rows, start=2):
        raw_word = r['词形'].strip()
        us_rule = US_VARIANT_MAP.get(raw_word)
        sp_rule = SPECIAL_RULE_MAP.get(raw_word)

        aliases: list[str] = []
        rule_tag = ''
        pos_override = ''

        if us_rule:
            target_lemma, uk_alias = us_rule
            display_word = target_lemma
            aliases = [uk_alias]
            rule_tag = 'us_variant_merge'
            pos_override = ''
        elif sp_rule:
            target_lemma = sp_rule['lemma']
            display_word = sp_rule['displayWord']
            aliases = list(sp_rule['aliases'])
            rule_tag = 'special_symbol_rule'
            pos_override = sp_rule.get('posHint', '')
        else:
            target_lemma = raw_word.lower()
            display_word = raw_word
            rule_tag = ''
            pos_override = ''

        grouped[target_lemma].append(
            {
                'rowNo': row_no,
                'rawWord': raw_word,
                'displayWord': display_word,
                'phonetic': (r['音标'] or '').strip(),
                'phoneticIpaHint': normalize_old_ipa_hint(r['音标']),
                'chinese': (r['释义'] or '').strip(),
                'level': (r['level'] or '').strip(),
                'examLevel': (r['考试级别'] or '').strip(),
                'curriculumStage': (r['课标学段'] or '').strip(),
                'source': (r['来源'] or '').strip(),
                'homographSeq': (r['同形序号'] or '').strip(),
                'aliases': aliases,
                'ruleTag': rule_tag,
                'posOverride': pos_override,
            }
        )

        if rule_tag:
            rule_hits.append(
                {
                    'rowNo': row_no,
                    'rawWord': raw_word,
                    'targetLemma': target_lemma,
                    'ruleTag': rule_tag,
                }
            )

    all_target_lemmas = set(grouped.keys())

    # Build cleaned entries
    cleaned_entries: list[dict[str, Any]] = []
    checklist_rows: list[dict[str, str]] = []
    vocab_id_owners: dict[str, str] = {}
    alias_pairs_all: list[dict[str, str]] = []
    shadowed_aliases_skipped: list[dict[str, str]] = []

    stats = {
        'rawRowCount': len(rows),
        'cleanedUniqueLemmaCount': len(grouped),
        'byLevel': collections.Counter(),
        'byDictTier': collections.Counter(),
        'bySourceTag': collections.Counter(),
        'missingPhoneticBeforeLlm': 0,
        'missingChineseBeforeLlm': 0,
        'legacyIpaDetectedCount': 0,
        'usUkMergedCount': 0,
        'specialRuleCount': 0,
        'caseCollisionGroupCount': 0,
        'duplicateHomographGroupCount': 0,
        'trueHeteronymCandidateCount': 0,
        'singleRowHeteronymWatchCount': 0,
        'aliasCount': 0,
        'vocabIdCollisions': [],
    }

    for lemma in sorted(grouped.keys()):
        group = grouped[lemma]
        vocab_id = to_vocab_id(lemma)
        if vocab_id in vocab_id_owners:
            stats['vocabIdCollisions'].append(
                {'vocabId': vocab_id, 'lemmas': [vocab_id_owners[vocab_id], lemma]}
            )
        vocab_id_owners[vocab_id] = lemma

        # Earliest level across merged rows
        merged_level = pick_earliest_level([item['level'] for item in group])
        stats['byLevel'][merged_level] += 1
        stats['byDictTier']['core'] += 1  # Confirmed: ALL 7,071 (K12+CET4+CET6) -> core

        # Choose preferred displayWord (preserve proper-noun capitalization if single-row capitalized,
        # or explicit rule displayWord, otherwise lowercase lemma if mixed China/china)
        raw_words = [g['rawWord'] for g in group]
        special_display = next((g['displayWord'] for g in group if g['ruleTag'] == 'special_symbol_rule'), '')
        if special_display:
            display_word = special_display
        elif lemma in CASE_COLLISION_LEMMAS:
            display_word = lemma
        elif len(group) == 1 and group[0]['rawWord'] != lemma:
            display_word = group[0]['rawWord']
        else:
            display_word = lemma

        # Collect aliases and guard against shadowing any real lemma in vocab_lexicon
        safe_aliases: list[str] = []
        seen_alias = set()
        for g in group:
            for al in g['aliases']:
                al_clean = al.strip()
                al_lower = al_clean.lower()
                if not al_clean or al_lower == lemma:
                    continue
                if al_lower in all_target_lemmas:
                    shadowed_aliases_skipped.append(
                        {'alias': al_clean, 'sourceLemma': lemma, 'reason': '已存在同名独立主词'}
                    )
                    continue
                if al_lower not in seen_alias:
                    seen_alias.add(al_lower)
                    safe_aliases.append(al_clean)
                    alias_pairs_all.append(
                        {'surfaceForm': al_clean, 'lemma': lemma, 'formType': 'alias'}
                    )

        # Merge raw phonetic & chinese anchors
        non_empty_phonetics = [g['phoneticIpaHint'] for g in group if g['phoneticIpaHint']]
        raw_phonetics_all = [g['phonetic'] for g in group]
        has_legacy_ipa = any(('∫' in g['phonetic'] or '(ː)' in g['phonetic']) for g in group)
        if has_legacy_ipa:
            stats['legacyIpaDetectedCount'] += 1

        # Combine chinese anchors preserving [Capitalized] note for case-collision pairs
        chinese_parts: list[str] = []
        pos_parts: list[str] = []
        for g in group:
            zh = g['chinese']
            if lemma in CASE_COLLISION_LEMMAS and g['rawWord'][:1].isupper() and zh:
                zh = f"[{g['rawWord']}] {zh}"
            if zh and zh not in chinese_parts:
                chinese_parts.append(zh)
            pos_hint = g['posOverride'] or infer_pos_hint(g['chinese'])
            if pos_hint and pos_hint not in pos_parts:
                pos_parts.append(pos_hint)

        seed_chinese = '；'.join(chinese_parts)
        seed_phonetic = ' | '.join(dict.fromkeys(non_empty_phonetics))
        seed_pos = '/'.join(pos_parts)

        if not seed_phonetic:
            stats['missingPhoneticBeforeLlm'] += 1
        if not seed_chinese:
            stats['missingChineseBeforeLlm'] += 1

        # Classify review category
        is_us_uk_merge = any(g['ruleTag'] == 'us_variant_merge' for g in group)
        is_special_rule = any(g['ruleTag'] == 'special_symbol_rule' for g in group)
        is_case_collision = lemma in CASE_COLLISION_LEMMAS
        is_multi_row = len(group) > 1 and not (is_us_uk_merge and len(group) == 2)
        distinct_phonetics = {p.replace('ˈ', '').replace('ˌ', '') for p in non_empty_phonetics if p}
        is_known_heteronym = lemma in KNOWN_TRUE_HETERONYMS
        has_multi_pos_single_row = (
            len(group) == 1
            and ('v.' in seed_pos or 'vt.' in seed_chinese or 'vi.' in seed_chinese)
            and ('n.' in seed_pos or 'a.' in seed_pos or 'adj.' in seed_pos)
        )

        review_category = ''
        is_polyphone_hint = False
        review_action = ''

        if is_case_collision:
            stats['caseCollisionGroupCount'] += 1
            stats['duplicateHomographGroupCount'] += 1
            review_category = '4组_大小写专名碰撞合并'
            is_polyphone_hint = False
            review_action = '已按小写 lemma 合并，中文保留 [专名] 义项，LLM 补齐缺漏音标'
        elif is_us_uk_merge:
            stats['usUkMergedCount'] += 1
            review_category = '12组_英美变体合并(美式为主)'
            is_polyphone_hint = False
            review_action = (
                f"已合并为美式主词 '{lemma}'，继承最早学段 '{merged_level}'，英式拼写进 aliases"
            )
        elif is_multi_row:
            stats['duplicateHomographGroupCount'] += 1
            if is_known_heteronym or len(distinct_phonetics) > 1:
                is_polyphone_hint = True
                stats['trueHeteronymCandidateCount'] += 1
                review_category = '72组同形词_疑似真多音异音'
                review_action = '必须启用 isPolyphone=true 或逐义项核对不同读音（严防原表音标串行）'
            else:
                review_category = '72组同形词_待核同音合并'
                review_action = '初步判定同音跨词性合并(isPolyphone=false)，送 LLM 复核音标是否一致'
        elif is_special_rule:
            stats['specialRuleCount'] += 1
            review_category = '特殊字符/缩略/标点规范'
            review_action = next(
                (SPECIAL_RULE_MAP[g['rawWord']]['note'] for g in group if g['rawWord'] in SPECIAL_RULE_MAP),
                '规则规范化',
            )
        elif is_known_heteronym:
            is_polyphone_hint = True
            stats['singleRowHeteronymWatchCount'] += 1
            review_category = '单行高频真多音词预警'
            review_action = '原表仅录单音但属英语经典多音词(如 record/live/permit)，建议确认是否拆为 | 多音'

        sources_joined = '+'.join(dict.fromkeys(g['source'] for g in group if g['source']))
        stats['bySourceTag'][sources_joined] += 1

        entry = {
            'clientItemId': f"seed_{len(cleaned_entries) + 1:04d}",
            'sourceRowNumbers': [g['rowNo'] for g in group],
            'rawWords': raw_words,
            'rawWord': raw_words[0],
            'lemma': lemma,
            'vocabId': vocab_id,
            'displayWord': display_word,
            'seedPos': seed_pos,
            'seedPhonetic': seed_phonetic,
            'seedChinese': seed_chinese,
            'level': merged_level,
            'examLevel': next((g['examLevel'] for g in group if g['examLevel']), ''),
            'dictTier': 'core',
            'isCoreDict': True,
            'isPolyphoneHint': is_polyphone_hint,
            'aliases': safe_aliases,
            'sourceTag': sources_joined or 'syllabus_init',
            'needsLlmEnrich': True,
            'hasLegacyIpa': has_legacy_ipa,
            'reviewCategory': review_category or None,
            'rawRowsDetail': [
                {
                    'rowNo': g['rowNo'],
                    'rawWord': g['rawWord'],
                    'phonetic': g['phonetic'],
                    'chinese': g['chinese'],
                    'level': g['level'],
                    'source': g['source'],
                }
                for g in group
            ]
            if len(group) > 1 or is_special_rule
            else None,
        }
        # Omit None fields to keep JSON lean
        entry = {k: v for k, v in entry.items() if v is not None}
        cleaned_entries.append(entry)

        if review_category:
            checklist_rows.append(
                {
                    '审核分类': review_category,
                    '规范lemma': lemma,
                    'vocabId': vocab_id,
                    'displayWord': display_word,
                    '来源行号': ','.join(str(g['rowNo']) for g in group),
                    '原始词形列表': ' | '.join(raw_words),
                    '合并后学段': merged_level,
                    'dictTier': 'core',
                    '提取aliases': ', '.join(safe_aliases),
                    '原表音标序列': ' | '.join(p or '(空)' for p in raw_phonetics_all),
                    '原表释义序列': ' | '.join(g['chinese'] or '(空)' for g in group),
                    'isPolyphone初判': 'TRUE(多音候选)' if is_polyphone_hint else 'FALSE',
                    '处理规则与人工核对要点': review_action,
                }
            )

    stats['aliasCount'] = len(alias_pairs_all)

    generated_at = dt.datetime.now(dt.timezone.utc).isoformat()

    seed_payload = {
        'schemaVersion': '1.0',
        'generatedAt': generated_at,
        'sourceFile': str(input_path),
        'sourceSha256': csv_sha256,
        'policy': {
            'dictTierPolicy': 'ALL_CORE (小高+初中+高中+四级+六级 全部 dict_tier=core, is_core_dict=true)',
            'usUkVariantPolicy': 'American English primary lemma + earliest level inheritance + UK alias',
            'caseCollisionPolicy': 'Lowercase unique lemma + [ProperNoun] sense preserved in chinese',
        },
        'summary': {
            'rawRowCount': stats['rawRowCount'],
            'uniqueLemmaCount': len(cleaned_entries),
            'byLevel': dict(stats['byLevel']),
            'byDictTier': dict(stats['byDictTier']),
            'aliasCount': stats['aliasCount'],
            'vocabIdCollisionCount': len(stats['vocabIdCollisions']),
        },
        'aliases': alias_pairs_all,
        'items': cleaned_entries,
    }

    seed_json_path = out_dir / 'eat_core_seed_7071.json'
    seed_json_path.write_text(json.dumps(seed_payload, ensure_ascii=False, indent=2), encoding='utf-8')

    # Sort checklist by category priority so reviewers can scan logically
    cat_order = {
        '72组同形词_疑似真多音异音': 1,
        '4组_大小写专名碰撞合并': 2,
        '12组_英美变体合并(美式为主)': 3,
        '特殊字符/缩略/标点规范': 4,
        '单行高频真多音词预警': 5,
        '72组同形词_待核同音合并': 6,
    }
    checklist_rows.sort(key=lambda r: (cat_order.get(r['审核分类'], 99), r['规范lemma']))

    checklist_csv_path = out_dir / 'eat_preclean_review_checklist.csv'
    fieldnames = [
        '审核分类',
        '规范lemma',
        'vocabId',
        'displayWord',
        '来源行号',
        '原始词形列表',
        '合并后学段',
        'dictTier',
        '提取aliases',
        '原表音标序列',
        '原表释义序列',
        'isPolyphone初判',
        '处理规则与人工核对要点',
    ]
    with checklist_csv_path.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(checklist_rows)

    summary_payload = {
        'generatedAt': generated_at,
        'sourceFile': str(input_path),
        'sourceSha256': csv_sha256,
        'outputs': {
            'seedJson': str(seed_json_path),
            'reviewChecklistCsv': str(checklist_csv_path),
        },
        'counts': {
            'rawRowCount': stats['rawRowCount'],
            'cleanedUniqueLemmaCount': len(cleaned_entries),
            'checklistRowCount': len(checklist_rows),
            'byLevel': dict(stats['byLevel']),
            'byDictTier': dict(stats['byDictTier']),
            'missingPhoneticBeforeLlm': stats['missingPhoneticBeforeLlm'],
            'missingChineseBeforeLlm': stats['missingChineseBeforeLlm'],
            'legacyIpaDetectedCount': stats['legacyIpaDetectedCount'],
            'usUkMergedCount': stats['usUkMergedCount'],
            'specialRuleCount': stats['specialRuleCount'],
            'caseCollisionGroupCount': stats['caseCollisionGroupCount'],
            'duplicateHomographGroupCount': stats['duplicateHomographGroupCount'],
            'trueHeteronymCandidateCount': stats['trueHeteronymCandidateCount'],
            'singleRowHeteronymWatchCount': stats['singleRowHeteronymWatchCount'],
            'aliasCount': stats['aliasCount'],
            'shadowedAliasesSkipped': shadowed_aliases_skipped,
            'vocabIdCollisions': stats['vocabIdCollisions'],
        },
    }
    summary_json_path = out_dir / 'eat_cleaning_summary.json'
    summary_json_path.write_text(json.dumps(summary_payload, ensure_ascii=False, indent=2), encoding='utf-8')

    print(json.dumps(summary_payload['counts'], ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
