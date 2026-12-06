# EAT 云字典与生词音频系统方案设计（V1.1）

> **文档定位**：EAT（English Alive Tutor）全链路字典与生词音频体系技术设计总纲，同时作为以下三端开发的对齐契约：  
> 1. **主后端工程（Backend AI Coding）**：`vocab_lexicon`（含 `BYTEA` 音频权威源）与 `vocab_irregular_forms` 表、OSS 公共分发镜像、Redis 缓存、两条核心流水线及全部 API。  
> 2. **教案管理工程（教案管理 AI Coding）**：工作台词汇审核/多音词编辑、DB 草稿试听与发布增量同步 OSS、AI 教案生成对接系统字典、发布期去静态音频化。  
> 3. **学生端工程（Student Pro 前端）**：`dict_manifest` + `dict_core` 本地化、**L1→L2→L3** 统一查词与播音调度、会员按需多维拓展。  
> **配套参考**：`docs/EAT-资源生产规范.md`、`src/utils/vocabLookup.ts`、`src/services/studentCatalogService.ts`、`src/services/dictionaryService.ts`、`src/services/vocabService.ts`。

> **V1.0 → V1.1 核心变更摘要**：
> 1. **核心底座扩至 ~7,071 词（覆盖 K-12 + 四级 + 六级）+ 词库分层（`dict_tier`）**：将小学高年级至大学六级核心词纲全量纳入 `dict_tier = 'core'`（`is_core_dict = true`），`dict_core.json.gz` 仅约 ~750–850KB 且音频按使用懒加载；超出大纲的教案生僻词/低频短语及长尾查词统一归入 `dict_tier = 'extended'`（`is_core_dict = false`），兼顾全学段 L2 秒查广度与超纲词 L1/L3 完备性。
> 2. **音频存储采用「Plan B：DB 权威源（`BYTEA`）+ OSS 加速镜像」**：PostgreSQL `vocab_lexicon` 直接存储 `.mp3` 二进制（`vocab_audio`、`vocab_audio_2`）与校验字段（`audio_sha256`、`oss_synced_version`、`row_version` 乐观锁），保障多人审核、多实例部署与跨系统共享下的数据一致性与灾难一键重发；OSS 仍承担线上高并发 CDN 只读分发。
> 3. **彻底取消 L3 `pending` 状态与前端轮询（Zero-`pending` 同步直出）**：长尾查词 `POST /api/dictionary/lookup` 在单次请求内并发完成释义翻译与轻量 TTS（10–30KB，~300–600ms），先落库 DB 后尝试直推 OSS；即使 OSS 短暂失败也立即兜底返回 `/api/dictionary/audio/:vocabId`（DB 流直出），前端一次请求即刻播音。
> 4. **明确同形同音跨词性与多音词边界**：同拼同音不同词性（如 `water` `n./v.`）保持 `is_polyphone = false` 共用 1 份音频；仅真同形异音词（如 `record`、`present`、`read`）启用 `is_polyphone = true` 与 `|` 分隔。

---

## 一、总体架构目标与核心设计共识

### 1.1 核心痛点解决
1. **彻底脱离前端静态资源**：废弃将 `.mp3` 打包进前端 `public/audio/vocab/` 的做法，新增教案与新词音频**无需重新构建与发布前端程序**。
2. **生词（`vocab`）与短语（`phrase`）全链路统一**：将短语视为特殊生词，在数据库、云字典、快闪、艾宾浩斯复习与播音引擎中合并为同一实体，统一复用 `pos = 'phrase'` 标识；课文 AST `marks[].type` 可保留 `"vocab" | "phrase"` 视觉区分，但底层指向同一词条记录。
3. **查词与播音统一（L1 → L2 → L3 三级漏斗，L4 暂缓）**：将「文章听读、单词训练、综合训练、语境释义（Dictionary API）」统一收敛为一套极速链路。
4. **~7,071 全学段核心底座 + 扩展词分层 + 会员按需拓展**：`dict_core.json.gz` 涵盖 **~7,071 词（K-12 + 四级 + 六级完整核心大纲，`dict_tier = 'core'`）** 且仅含核心字段与不规则变形（约 750–850KB），实现本地 O(1) 秒查；教案超纲词与长尾词标为 `dict_tier = 'extended'`（仍具备完整 DB 音频与 L1/L3 链路）；耗体积的 4 维拓展（`expansion`）并入主表按需通过 API 拉取并支持高级会员鉴权。
5. **DB 权威原子底座 + OSS 公共加速镜像**：词条释义、审核状态、多维拓展与 `.mp3` 音频二进制统一由 PostgreSQL `vocab_lexicon` 托管（ACID 原子事务 + 乐观锁），发布/同步时通过 `audio_version > oss_synced_version` 增量（或全量灾备重推）镜像至 OSS 公共 CDN，彻底消除多实例并发、多人审核覆盖与库/桶不一致风险。
6. **极简多音词与规则还原**：`poly: true` 配合 `|` 分隔紧凑表示少数同形异音多音词；90% 规则变形由程序算法（`vocabLookup.ts`）还原，顶层 `forms` 只维护程序猜不出的不规则变化与特例。

### 1.2 统一查词与播音链路（L1 → L2 → L3）

```text
学生动作：点词卡片 / 背单词 / 自动闪 / 听力练 / 语境释义划词 / 拓展词小喇叭
   │
   ▼
[L1 · 当前课程离线包]（0ms，完全断网可用）
   ├─ 查词：当前文章 vocab_dictionary（含本课语境专属释义与例句覆写，同时覆盖 core 与课内 extended 词条）
   └─ 播音：读取文章离线缓存时顺带预取至 CacheStorage（eat.student-pro.vocab-audio.v1）的 .mp3
   │ (未命中)
   ▼
[L2 · 本地“全量核心云单词本”内存索引]（文本 <1ms，音频 ~30ms）
   ├─ 查词：IndexedDB 中同步的 dict_core.json.gz（~4,500 核心词 + 顶层 forms）内存哈希表
   │        查找顺序：精确原形 → 顶层 forms 不规则映射 → vocabLookup.ts 规则词干还原
   └─ 播音：先查 CacheStorage 本地音频缓存 → 未命中则直连 OSS 公共 CDN URL 播放，并异步写入 CacheStorage
   │ (未命中，说明是 4,500 核心底座之外的扩展/长尾词)
   ▼
[L3 · 云端后端同步补全接口（Zero-pending）]（POST /api/dictionary/lookup）
   ├─ 后端链路：查 Redis 热点缓存 → 查 DB vocab_lexicon（含 extended 扩充库）→ 并发请求 Dictionary API + Gemini 翻译 + 轻量 TTS
   ├─ 原子落库：单次请求内写 DB vocab_lexicon（dict_tier='extended', is_core_dict=false, source='ai_lookup', vocab_audio BYTEA）
   └─ 零等待直出：尝试直推 OSS 并返回 CDN audioUrl（置 oss_synced_version = audio_version）；若 OSS 短暂不可用，
   │             立即兜底返回 /api/dictionary/audio/:vocabId（DB BYTEA 流），前端一次请求即刻播音，无 pending 轮询
   ▼
[L4 · 端侧合成语音兜底（本期暂缓）]
   └─ 注：L4（Web Speech / 端侧 TTS 兜底）本期暂缓作为主路径开发，仅保留原有异步调用边界防异常报错；核心体验保障由 L1–L3 承担。
```

---

## 二、OSS 存储布局与 `dict_manifest.json` / `dict_core.json.gz` 契约

### 2.1 OSS 目录与缓存策略

| OSS 路径前缀 | 权限与防盗链 | CDN 缓存策略 | 说明 |
|---|---|---|---|
| `public/vocab-audio/<audio_file>` | **公开只读（无需签名与授权）** + Referer 白名单防盗链 | 强缓存 `max-age=31536000, immutable` | 存放从 DB `vocab_audio` / `vocab_audio_2` 镜像导出的标准 `.mp3`（10–40KB）；通过 URL 查询参数 `?v=<audio_version>` 控制重录刷新 |
| `public/vocab-dict/dict_manifest.json` | **公开只读** | **短缓存 `max-age=60`（配合 ETag 304）** | 全局入口清单（< 500 字节），集中定义最新版本、字典包地址、校验哈希与公共音频根路径 |
| `public/vocab-dict/dict_core_<version>.json.gz` | **公开只读** | 强缓存 `max-age=31536000, immutable` | 带版本号的核心词典 Gzip 压缩快照（~7,071 核心词约 750–850KB） |

### 2.2 `dict_manifest.json` 格式定义

```json
{
  "schemaVersion": "1.0",
  "version": "20261203.01",
  "dictUrl": "https://cdn.example.com/public/vocab-dict/dict_core_20261203.01.json.gz",
  "sha256": "8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4",
  "entryCount": 4280,
  "audioBaseUrl": "https://cdn.example.com/public/vocab-audio/",
  "updatedAt": "2026-12-03T04:00:00Z"
}
```
> **设计要点**：`audioBaseUrl` 集中定义于此，未来迁移 OSS 桶或更换 CDN 域名只需修改 `dict_manifest.json` 生成配置，前端与数据库全量记录均无需改动。

### 2.3 `dict_core.json.gz` 解压后 JSON 格式定义

```jsonc
{
  "version": "20261203.01",
  "entries": {
    "strategy": {
      "id": "voc_strategy",
      "w": "strategy",
      "p": "/ˈstrætədʒi/",
      "pos": "n.",
      "zh": "策略；战略",
      "en": "a plan that is intended to achieve a particular purpose",
      "col": "adopt the right strategies",
      "ex": "Adopting the right strategies can enhance productivity.",
      "lv": "初中",
      "au": "voc_strategy.mp3?v=1"
    },
    "look for": {
      "id": "voc_look_for",
      "w": "look for",
      "p": "/lʊk fɔːr/",
      "pos": "phrase",
      "zh": "寻找；期望",
      "en": "to hope to get something that you want or need",
      "col": "look for clues",
      "ex": "Researchers continued to look for clues under the sea.",
      "lv": "初中",
      "au": "voc_look_for.mp3?v=1"
    },
    "record": {
      "id": "voc_record",
      "w": "record",
      "poly": true,
      "pos": "n.|v.",
      "p": "/ˈrekɔːd/|/rɪˈkɔːd/",
      "zh": "记录；唱片|记录；录制",
      "en": "a thing constituting evidence about the past|set down in writing or sound",
      "col": "keep a record|record a message",
      "ex": "Keep a careful record of your progress.",
      "lv": "初中",
      "au": "voc_record.mp3?v=1|voc_record-2.mp3?v=1"
    }
  },
  "forms": {
    "sank": "sink",
    "sunk": "sink",
    "went": "go",
    "gone": "go",
    "children": "child",
    "better": "good",
    "best": "good"
  }
}
```

**字段紧凑规范约定**：
1. `entries` 主键一律为规范小写原形 `lemma`（单词或空格分隔的短语）。导出 `dict_tier = 'core'` 且 `is_core_dict = true` 的 ~7,071 核心词（K-12 + CET-4 + CET-6 底座）及高频核心短语；超纲课内扩展词与长尾查词（`dict_tier = 'extended'`）不进入全局快照，避免无限膨胀。
2. **`poly` 多音词规则（严格同形异音）**：
   - 仅当存在**不同读音**（如 `record` `/ˈrekɔːd/|/rɪˈkɔːd/`、`present`、`read`）时，才置 `poly: true` 并按英文竖线 `|` 分隔多个读音义项（下标一一对应，避免用逗号防冲突），第 2 个及后续音频固定命名 `<base>-2.mp3`、`<base>-3.mp3`。
   - **同拼同音不同词性**（如 `water` `n./v.` 同为 `/ˈwɔːtər/`）保持 `poly` 缺省（`is_polyphone = false`），仅存 1 份共享 `.mp3`，词性与释义按普通斜杠合并（如 `"pos": "n./v."`）。
3. **顶层 `forms` 唯一化原则**：只保留程序算法（`vocabLookup.ts`）猜不出的**不规则动词、不规则复数、不规则比较级及手工特例别名**；词条对象内部不再重复冗余局部变形字段。
4. **不包含 `expansion` 与二进制音频**：多维拓展与 `vocab_audio` 字节流绝不打入 `dict_core.json.gz`，严格控制整包体积在 ~500–550KB。

---

## 三、Backend 后端与数据库设计方案（交付：`Backend AI Coding`）

> 适用技术栈：`NestJS + PostgreSQL + Redis + OSS + Gemini SDK`

### 3.1 PostgreSQL 数据库 DDL（仅 2 张核心表，含 DB 权威音频二进制存储）

```sql
-- ============================================================================
-- 1. 统一核心词典表（合并生词与短语、expansion 扩展字段、DB 权威音频 BYTEA）
-- ============================================================================
CREATE TABLE IF NOT EXISTS vocab_lexicon (
  vocab_id            VARCHAR(64)  UNIQUE NOT NULL,            -- 规范ID: 'voc_strategy', 'voc_look_for'
  lemma               VARCHAR(128) PRIMARY KEY,                -- 归一化小写原形（动词/短语原形、名词单数）
  pos                 VARCHAR(64)  NOT NULL,                   -- 'n.'|'v.'|'adj.'|'adv.'|'phrase'|'n./v.'，真多音词用 '|' 分隔
  phonetic            VARCHAR(128) NOT NULL DEFAULT '',        -- 音标，多音词用 '|' 分隔
  chinese             VARCHAR(256) NOT NULL,                   -- 简明汉语释义，多音词用 '|' 分隔
  english_def         TEXT         NOT NULL DEFAULT '',        -- 英文释义（与原形严格一致）
  collocation         VARCHAR(256) NOT NULL DEFAULT '',        -- 核心搭配
  example_sentence    TEXT         NOT NULL DEFAULT '',        -- 代表例句
  level               VARCHAR(16)  NOT NULL DEFAULT '初中',    -- '小高'|'初中'|'高中'|'四级'|'雅思'
  dict_tier           VARCHAR(16)  NOT NULL DEFAULT 'core'
                      CHECK (dict_tier IN ('core', 'extended')), -- 'core': ~7071全学段核心底座; 'extended': 超纲课内词/长尾词
  is_polyphone        BOOLEAN      NOT NULL DEFAULT FALSE,     -- 仅同形异音多音词为 TRUE；同音跨词性保持 FALSE
  audio_file          VARCHAR(256) NOT NULL,                   -- 如 'voc_strategy.mp3' 或 'voc_record.mp3|voc_record-2.mp3'
  vocab_audio         BYTEA,                                   -- 权威主发音 .mp3 二进制（~15-35KB）
  vocab_audio_2       BYTEA,                                   -- 真多音词第 2 读音 .mp3 二进制（仅 is_polyphone=TRUE 时使用）
  audio_sha256        VARCHAR(64),                             -- 音频校验摘要（单音为 sha256(vocab_audio)；多音可用 '|' 拼接）
  audio_version       INTEGER      NOT NULL DEFAULT 1,         -- 业务重录版本号（导出拼 ?v=audio_version）
  oss_synced_version  INTEGER      NOT NULL DEFAULT 0,         -- 已成功同步至 OSS 的最新 audio_version（增量同步游标）
  audio_status        VARCHAR(16)  NOT NULL DEFAULT 'pending'
                      CHECK (audio_status IN ('pending', 'ready', 'failed')),
  expansion           JSONB,                                   -- 会员多维拓展: { similarWords, synonyms, wordFamily, collocationsList }
  expansion_status    VARCHAR(16)  NOT NULL DEFAULT 'empty'
                      CHECK (expansion_status IN ('empty', 'ai_generated', 'curated')),
  source              VARCHAR(24)  NOT NULL DEFAULT 'lesson'
                      CHECK (source IN ('syllabus_init', 'lesson', 'curated', 'ai_lookup')),
  review_status       VARCHAR(16)  NOT NULL DEFAULT 'draft'
                      CHECK (review_status IN ('draft', 'approved')),
  is_core_dict        BOOLEAN      NOT NULL DEFAULT TRUE,      -- TRUE: 纳入 dict_core.json.gz；FALSE: 仅走 L1 课内包或 L3 查询
  row_version         INTEGER      NOT NULL DEFAULT 1,         -- 乐观锁版本号，防止多人审核并发覆盖
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vocab_lexicon_core_export
  ON vocab_lexicon (is_core_dict, dict_tier, audio_status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_vocab_lexicon_oss_sync
  ON vocab_lexicon (oss_synced_version, audio_version)
  WHERE vocab_audio IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vocab_lexicon_pos_review
  ON vocab_lexicon (pos, review_status);


-- ============================================================================
-- 2. 不规则变形与特例映射表（导出至 dict_core.json.gz 顶层 forms）
-- ============================================================================
CREATE TABLE IF NOT EXISTS vocab_irregular_forms (
  surface_form      VARCHAR(128) PRIMARY KEY,                -- 小写变形词，如 'sank', 'children', 'went'
  lemma             VARCHAR(128) NOT NULL REFERENCES vocab_lexicon(lemma) ON DELETE CASCADE,
  form_type         VARCHAR(24)  NOT NULL DEFAULT 'irregular_verb'
                    CHECK (form_type IN ('irregular_verb', 'irregular_plural', 'irregular_adj', 'alias')),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vocab_irregular_lemma
  ON vocab_irregular_forms (lemma);
```

> **设计说明与严守规范（极重要）**：
> 1. **存储量级评估**：~4,500 核心词 + 后续扩展至 10,000 词条时，按单条 `.mp3` ~20KB 估算，PostgreSQL 二进制总占用仅约 **90–200MB**，可常驻内存 Buffer Pool；主备/跨机房复制天然一致，更换 OSS 桶或清理 CDN 只需一键重推即可 100% 恢复。
> 2. **严格的二进制列投影隔离（Projection Isolation）**：
>    - TypeORM/Prisma 默认 Entity 定义或普通列表/查词 SQL **严禁 `SELECT *`**！必须将 `vocab_audio`、`vocab_audio_2`（以及常规查词时的 `expansion`）设为 `select: false` / 显式字段投影；
>    - 仅在 **① 工作台单条试听流接口**、**② 增量/全量同步 OSS 任务（游标批量 50 条）**、**③ L3 DB 音频流兜底接口** 中显式读取 `vocab_audio` / `vocab_audio_2`。
> 3. **多人并发保护**：工作台编辑与重录接口均须校验 `expectedRowVersion`（乐观锁 `WHERE vocab_id = $1 AND row_version = $2`），防止多教研同时审核同一词条静默覆盖。

---

### 3.2 后端两条关键流水线

#### 流水线 A：教案发布与词典自动沉淀 + DB→OSS 镜像发布流水线（Publish-Time）

当教案工作台调用发布或纠错发布接口时，后端按以下流水线处理：

1. **词元规范化校验与保护性 Upsert**：
   - 遍历本课 `vocab_dictionary`，校验 `vocab_id`（`voc_<snake_case>`）与 `lemma` 归一化合规。
   - **保护性合并写入 `vocab_lexicon`**：
     - 若库中不存在：插入新记录（超纲新词默认为 `dict_tier = 'extended'`, `is_core_dict = false`；高频实用短语可由教研标为 `core`；若随课带了 `expansion` 则置 `expansion_status = 'ai_generated'`）。
     - 若库中已存在：仅在库内 `review_status <> 'approved'` 时更新核心释义；仅在库内 `expansion_status <> 'curated'` 时补充/更新 `expansion`。
2. **音频先写 DB 权威源（TTS / 人工重录）**：
   - 检查本课词条在 DB 中是否已存在有效 `vocab_audio`（若 `is_polyphone = true` 则同时检查 `vocab_audio_2`）且 `audio_status = 'ready'`。
   - 对缺失或标为重生的词条，调用后端 TTS 合成（或接收教师上传的 `.mp3` 缓冲），计算 `sha256` 并**在同一事务中写入 `vocab_audio` / `vocab_audio_2`、`audio_sha256`、递增 `audio_version` 与 `row_version`、置 `audio_status = 'ready'`**。
   - 注意：此时尚未推送 OSS 的记录天然满足 `audio_version > oss_synced_version`。
3. **增量同步 OSS 音频镜像（支持全量灾备重推）**：
   - 扫描待同步记录：`SELECT vocab_id, audio_file, audio_version, is_polyphone, vocab_audio, vocab_audio_2 FROM vocab_lexicon WHERE audio_version > oss_synced_version AND vocab_audio IS NOT NULL`。
   - 分批上传至 OSS `public/vocab-audio/<audio_file>`（带不可变强缓存头，多音词同时上传 `<base>-2.mp3`）；上传成功后原子更新 `SET oss_synced_version = $syncedVersion`（确保仅更新与上传批次匹配的 `audio_version`，防止并发重录被旧批次误标同步）。
   - 同时保留 **「全量重推 OSS（Disaster Recovery Full Sync）」** 管理员能力，用于新桶迁移或 CDN 数据修复时从 DB 全量重建 OSS 桶。
4. **防抖重打包发布 `dict_core.json.gz` 与 `dict_manifest.json`**：
   - 若本轮同步涉及 `is_core_dict = TRUE` 词条新增、核心释义变更或 `audio_version` 递增，向队列投递「词典快照重建任务」（建议 **60 秒防抖窗口**）。
   - 重建脚本严格使用**不含二进制列与 `expansion` 的轻量投影 SQL**：`SELECT vocab_id, lemma, pos, phonetic, chinese, english_def, collocation, example_sentence, level, is_polyphone, audio_file, audio_version FROM vocab_lexicon WHERE is_core_dict = TRUE AND dict_tier = 'core'` 与 `vocab_irregular_forms`，生成 `dict_core_<ver>.json.gz` 上传 OSS，计算 `sha256` 后原子覆盖 `public/vocab-dict/dict_manifest.json`。
5. **学生端单课包瘦身**：
   - 生成/下发单课 `.json.gz` 包时，剥离 `vocab_dictionary` 内的 `expansion` 字段，减少单课包体积并确保会员权限隔离；同时保留本课覆盖的 `extended` 超纲词核心字段与 `?v=<audio_version>` 链接，保障单课 L1 离线完整可用。

#### 流水线 B：Zero-`pending` 长尾查词与会员拓展流水线（Runtime + Redis）

1. **L3 长尾划词查词（`POST /api/dictionary/lookup`）— 取消 `pending` 与轮询**
   - 仅当学生端 L1（本课词典）和 L2（本地 `dict_core` ~7,071 词）均未命中时调用。
   - **执行顺序**：
     1. 查 Redis `dict:lookup:<word_lower>`（TTL 30 天），命中直接返回（含就绪 `audioUrl`）；
     2. 查 DB `vocab_lexicon`（含 `vocab_irregular_forms` 还原，不投影二进制列；若命中且 `vocab_audio IS NOT NULL`，检查 `oss_synced_version >= audio_version`，已同步直接拼 OSS CDN URL，未同步返回 `/api/dictionary/audio/:vocabId` 并异步补推 OSS）；
     3. 若 DB 仍未命中：**单次请求内并发执行** 权威英语词典源 + Gemini 英汉生成 + 轻量单条 TTS（10–30KB，耗时 ~300–600ms）；
     4. **原子落库 DB**：写入 `vocab_lexicon`（标 `dict_tier = 'extended'`、`is_core_dict = false`、`source = 'ai_lookup'`、`vocab_audio = <mp3_bytes>`、`audio_sha256`、`audio_version = 1`、`audio_status = 'ready'`、`oss_synced_version = 0`）；
     5. **即时直推 OSS + 零等待兜底返回**：尝试将刚生成的 `.mp3` 上传至 OSS（~40ms）：
        - **上传成功**：更新 `oss_synced_version = 1`，写入 Redis 并返回标准 OSS CDN `audioUrl`（如 `https://cdn.example.com/public/vocab-audio/voc_xxx.mp3?v=1`）；
        - **OSS 短暂抖动失败**：不返回 `pending`，直接返回后端流地址 **`/api/dictionary/audio/:vocabId?v=1`**（由 DB `vocab_audio` 直接流式响应并带 `Cache-Control: public, max-age=86400`），同时投递后台补推任务；前端**无需轮询、一次即播**。
2. **会员按需多维拓展（`GET /api/lexicon/expansion/:vocabId`）**
   - **执行顺序**：
     1. 校验用户会员权限（`actor` 是否具备有效 VIP/Pro 权益）：
        - 非会员返回 `403`（可附带脱敏摘要 `{ "locked": true, "counts": { "similarWords": 3, "synonyms": 3, "derivatives": 4, "collocations": 3 } }` 用于前端锁定提示与转化）；
     2. 会员先查 Redis `lex:exp:<vocabId>`（命中秒返）；
     3. 未命中查 `vocab_lexicon.expansion` 列（仅投影 `expansion`）；
     4. 若 `expansion` 为空（如历史旧词或长尾词），后端实时调用 Gemini 生成 4 维结构化拓展 JSON，校验后落库（`expansion_status = 'ai_generated'`）并写入 Redis 返回。

### 3.3 Backend API 清单

| 角色 | Method & Path | 用途与核心语义 |
|---|---|---|
| 公共/学生 | `GET /api/lexicon/manifest` *(或直连 OSS `dict_manifest.json`)* | 返回当前 `version`、`dictUrl`、`sha256`、`audioBaseUrl` |
| 会员学生 | `GET /api/lexicon/expansion/:vocabId` | 按 `voc_xxxx` 获取 4 维拓展数据；非会员返回 `403` + 维度数量摘要 |
| 学生 | `POST /api/dictionary/lookup` | L3 Zero-`pending` 长尾划词查词与同步 TTS 补全（必定返回可播 `audioUrl`：OSS CDN URL 或 `/api/dictionary/audio/:vocabId` 兜底流） |
| 学生/公共 | `GET /api/dictionary/audio/:vocabId` | DB `vocab_audio` / `?pron=2` `vocab_audio_2` 二进制流直出接口（仅作 OSS 尚未同步时的即时兜底，带 `audio/mpeg` 与强缓存头） |
| 教师/教研 | `GET /api/workbench/lexicon` | 词库分页检索（**严格不投影 `vocab_audio*` 与 `expansion`**；支持按 `dict_tier`、`pos=phrase`、`is_polyphone`、`audio_status`、`review_status`、`is_core_dict`、`unsynced_oss` 筛选） |
| 教师/教研 | `GET /api/workbench/lexicon/:vocabId/audio` | 工作台直接从 DB `vocab_audio` / `?pron=2` 流式试听当前草稿发音（无需先发 OSS 即可审校） |
| 教师/教研 | `PUT /api/workbench/lexicon/:vocabId` | 编辑词条释义、`dict_tier`/`is_core_dict`、多音词与 `|` 音标、编辑 `expansion`（须传 `expectedRowVersion` 乐观锁校验） |
| 教师/教研 | `POST /api/workbench/lexicon/:vocabId/regenerate-audio` | 上传人工录音 `.mp3` 或重调 TTS，写入 DB `vocab_audio`/`vocab_audio_2` 并递增 `audio_version` 与 `row_version`（支持单音/第2音独立更新） |
| 教师/教研 | `POST /api/workbench/lexicon/sync-oss` | 将 DB 音频同步至 OSS 镜像：`mode: 'incremental'`（仅 `audio_version > oss_synced_version`）或 `'full'`（全量灾备重推） |
| 教师/教研 | `POST /api/workbench/lexicon/irregular-forms` / `DELETE ...` | 维护 `vocab_irregular_forms` 特例变形表 |
| 教师/教研 | `POST /api/workbench/lexicon/rebuild-snapshot` | 手动立即触发一次 `dict_core_<ver>.json.gz` 与 `dict_manifest.json` 发布 |

---

## 四、教案管理实施方案（交付：`教案管理 AI Coding`）

> 适用模块：`server/lessonGenerator.ts`、`server/astCompiler.ts`、`/workbench` 教案管理工作台前端与导入导出工具。

1. **AI 生成提示词与结构对齐（`lessonGenerator.ts` & `astCompiler.ts`）**：
   - 明确输出统一词条列表：单词与短语同表生成，短语固定标注 `"pos": "phrase"`，一律严格按动词原形/名词单数/词组原形输出。
   - 支持输出 `surfaceForms`（用于编译期注入 AST `marks`），并在发现不规则新变形时提示提交至 `vocab_irregular_forms`。
   - 教案工作台提交导入后端时，优先向后端词库查重复用已审核词条（`review_status = 'approved'`），避免同一单词在不同文章中释义口径漂移。
2. **去静态化发布（不再耦合前端 `public/audio/vocab/`）**：
   - 教案工作台导出/发布单课时，**不再要求打包全量静态 `.mp3` 到前端代码库中**。
   - 发布成功后，工作台展示后端返回的词条音频就绪与 OSS 同步摘要（如 `38/38 DB ready, OSS synced`），支持对缺失词条一键重生成或增量同步 OSS。
3. **工作台新增「系统词典管理」子模块（与现有文章/课程管理并列）**：
   - **DB 草稿直接试听与重录闭环**：对某词条发音不满意时，工作台通过 `GET /api/workbench/lexicon/:vocabId/audio` **直接试听 DB 内当前音频**；上传人工录音 `.mp3` 或重调 TTS 后先写入 DB（`audio_version + 1`、`row_version + 1`），试听满意后再随发布或点击「同步至 OSS」将 `audio_version > oss_synced_version` 的差量推送到线上 CDN（无需前端维护音频历史版本）。
   - **多音词编辑器**：勾选「多音词（`isPolyphone`）」后，提供多组 `词性 + 音标 + 汉语释义 + 搭配 + 音频文件(主/-2/-3)` 行编辑，自动拼装为 `|` 分隔格式并逐组从 DB 试听；同音跨词性词保持单音，不勾选多音词。
   - **核心/扩展分层管理**：支持查看与调整词条 `dict_tier`（`core` ~7,071 全学段核心底座 vs `extended` 扩展词）及 `is_core_dict` 开关，提交编辑须携带 `row_version` 防多人覆盖。
   - **多维拓展人工精校**：支持编辑 4 维拓展卡片并保存为 `curated`，防止后续 AI 教案重生成覆盖人工精校成果。
   - **不规则变形表维护**：增删极少数规则算法无法还原的不规则词形映射到 `lemma`。

---

## 五、Student Pro 前端统一调度策略与实施方案

### 5.1 核心模块改造清单

1. **新增 `src/services/cloudDictService.ts`（L2 本地全量云词典引擎）**
   - **启动/后台静默同步**：读取 `dict_manifest.json`（失败时不影响主流程进入），对比本地 `IndexedDB`（库名 `eat_cloud_dict_v1`）记录的 `version` 与 `sha256`。
   - **流式解压与校验**：若版本变化，拉取 `dict_core_<ver>.json.gz` → 使用 `computeSha256Hex` 校验完整性 → 使用浏览器原生 `DecompressionStream('gzip')` 解压（必要时轻量化兼容）→ 存入 `IndexedDB` 并加载进内存 `entriesMap`（`Map<lemma, CompactEntry>`）和 `formsMap`（`Map<surfaceForm, lemma>`）。
   - **O(1) 统一查词函数 `lookupCloudLexicon(rawTextOrRef)`**：
     1. 清理输入并转小写，先精确查 `entriesMap`；
     2. 未命中查 `formsMap`（不规则表）获取 `lemma` 后再查 `entriesMap`；
     3. 仍未命中调用 `vocabLookup.ts` 的 `generatePhraseCandidates()` 生成候选词干，逐一查 `entriesMap`，实现 90%+ 规则变形零数据冗余命中。
   - **音频 URL 解析器 `resolveCloudAudioUrls(entry)`**：结合 `manifest.audioBaseUrl` 与 `entry.au`（若 `entry.poly` 为 true 则按 `|` 拆分），生成标准的 OSS 公共 CDN URL 列表。

2. **改造 `src/services/studentCatalogService.ts` & `src/services/articleCache.ts`（L1 课程词音预热）**
   - 当学生从课程列表打开并缓存一篇文章的 `package.json` + 主音轨 `.m4a` 后，立即从本课 `vocab_dictionary` 收集全部词条的公共音频 URL（优先使用词条自带 `audioUrl` 或通过 `cloudDictService` 解析 `audioBaseUrl + audioFile`）。
   - 使用固定并发度（如 4 路并发，低优先级后台静默拉取）将本课涉及的 20–50 个 `.mp3`（约 1MB）存入独立 `CacheStorage`（`eat.student-pro.vocab-audio.v1`）。
   - 效果：**已下载课程内的文章听读、生词卡片、自动闪、复习闪卡 100% 支持离线发声**。

3. **改造 `src/services/vocabService.ts`（`AudioPronounceEngine` L1→L2 播音统一引擎）**
   - 彻底移除硬编码的 `/audio/vocab/voc_xxx.mp3` 本地静态路径依赖，统一改由以下顺序播音（**L4 Web Speech 兜底本期暂缓主用**）：
     1. 优先命中 `CacheStorage`（`eat.student-pro.vocab-audio.v1`）中已缓存的对应 `audioUrl` Blob → 0ms 播放；
     2. 未命中则直接将 OSS 公共 CDN URL 交给 `HTMLAudioElement` 流式播放，同时后台静默 `fetch` 一份写入 `CacheStorage`（保证下次播放 0ms 且离线可用）；
     3. 拓展词卡片（如 `VocabExpansionTab` 中的形近词、近义词、衍生词）点击小喇叭时，同样先查 `cloudDictService` 获取 OSS 音频 URL 播音。
   - 支持传入可选音频下标（`pronIndex`）以支持多音词播放第 1 / 第 2 个读音。

4. **改造 `src/services/dictionaryService.ts` & `ContextPopupDictionary.tsx`（L1→L2→L3 划词与多音展示）**
   - 划词查词流程：
     1. **L1**：查当前课文 `vocabDictionary`（`resolveVocabEntry`，覆盖本课核心词与 `extended` 超纲词）；
     2. **L2**：未命中则查本地内存 `cloudDictService.lookupCloudLexicon(word)` — 命中即 **0ms 同时返回 `汉语翻译`、`English Definition`、音标与 OSS 发音**（`汉语翻译` 始终展示在 `English Definition` 之上）；
     3. **L3**：仍未命中再调用 `POST /api/dictionary/lookup` 获取云端同步补全结果（**一次请求即得完整中英释义与可直接播放的 `audioUrl`**，无 `pending` 状态、无需重试轮询）。
   - **多音词 UI 适配**：在 `VocabCard` 与 `ContextPopupDictionary` 中，当 `entry.poly === true` 时，按 `|` 拆分渲染紧凑的读音切换标签（如 `n. /ˈrekɔːd/ 🔊` | `v. /rɪˈkɔːd/ 🔊`）。
   - **词形还原提示**：若通过 `formsMap` 或算法还原命中（如划选 `sank` 命中 `sink`），在弹窗标题旁展示轻量提示 `原形: sink`。

5. **改造 `src/components/views/vocab/VocabExpansionTab.tsx`（会员按需拉取 + 移除伪兜底）**
   - 选中某词进入「扩展」视图时：
     1. 先查本地会员缓存（`IndexedDB` `eat_vip_expansion_v1`）；
     2. 若当前已加载的文章或本地缓存没有，调用 `GET /api/lexicon/expansion/:vocabId`；
     3. 若后端返回 `403`（非会员），展示清晰的 4 维拓展锁定卡片与维度数量预览，引导开通高级会员；
     4. **删除原有 `vocabService.ts` 中的硬编码 `vocabExpansions` 及 `${word}s` 伪兜底生成逻辑**，断网且本地未缓存时给予明确“联网后获取多维拓展”提示。

---

## 六、分阶段落地方案（Phased Rollout）与初始化双轨策略

| 阶段 | 核心目标 | 交付物与关键动作 | 验收标准 |
|---|---|---|---|
| **Phase 1：契约落地与 ~7,071 核心底座建立** | 建库、DB 存音 + OSS 镜像机制、双轨初始化核心库、前端切入双通道 | 1. 后端建 `vocab_lexicon`（含 `vocab_audio` `BYTEA`、`dict_tier`、`oss_synced_version`、`row_version`）与 `vocab_irregular_forms` 表，严格隔离默认查询投影<br>2. **双轨初始化 ~7,071 核心词**：主干一次性批量导入 K-12（小高/初中/高中）+ 大学四级（CET-4）+ 六级（CET-6）标准词纲并预合成 `.mp3` 存库，全部标为 `dict_tier='core'` + `is_core_dict=true`；同时导入现有教案词音及不规则变形/别名，同步至 OSS 生成首个 `dict_manifest.json` 与 `dict_core.json.gz`<br>3. 前端上线 `cloudDictService` + `CacheStorage` 播音优先逻辑（兼容过渡期） | 启动可秒拉 `dict_manifest` 同步 ~7,071 词 `dict_core`（~750–850KB）；点词/多音词/不规则词 O(1) 命中并走 OSS CDN 播放 + 自动本地缓存 |
| **Phase 2：生产流水线、L3 同步查词与会员拓展打通** | 跑通 DB→OSS 增量同步流、Zero-`pending` L3 查词流与 VIP 拓展 API | 1. 后端上线教案发布自动入库（超纲词标 `extended`）+ TTS 写 DB + 增量推送 OSS（`audio_version > oss_synced_version`）+ 防抖重打包流水线，并提供全量灾备重推接口<br>2. 上线 `POST /api/dictionary/lookup`（Zero-`pending` 同步 TTS + DB 直出兜底）与 `GET /api/lexicon/expansion/:vocabId`（VIP 鉴权）<br>3. 教案工作台上线系统词典管理（DB 草稿直接试听、乐观锁、多音词编辑）<br>4. 前端接入 L3 与会员拓展 UI，移除硬编码 `vocabExpansions` | 工作台发布新文章无需重打包前端，学生端 1 分钟内即可查到新词与音频；L3 长尾生僻词首次点击即刻发声无等待；非会员访问拓展接口返回 `403` |
| **Phase 3：去静态化清理与全量验收** | 彻底卸除前端历史静态音频包并完善高频动态晋升机制 | 1. 确认线上 L1–L3 命中率与音频可用率达 100%<br>2. 从前端工程删除 `public/audio/vocab/*.mp3` 静态资源与旧硬编码路径<br>3. 建立教研定期巡检：将多课高频出现的 `extended` 实用短语/词汇勾选晋升为 `core`，保持词库鲜活 | 前端构建包体积显著下降；新词与重录发音全量由 DB 权威驱动 → OSS + `dict_manifest` 增量热分发 |

---

## 七、对《EAT-资源生产规范》的影响与更新点

本方案落地后，需同步将现有 `docs/EAT-资源生产规范.md`（V2.0）修订至 **V2.1**，具体影响如下 5 点：

1. **词汇音频存储方式全面去静态化（重大变更）**：
   - 原规范第 2.3 节与第 6.2 节中「同步放置至前端 `public/audio/vocab/` 与资源包 `vocab_audio/`」的条款**废弃**。
   - 变更为：**教案发布时提交归一化词表至后端流水线，由后端统一校验并在 `vocab_lexicon` 持久化权威 `.mp3` 二进制（`vocab_audio`），再增量镜像发布至 OSS `public/vocab-audio/`**，前端工程不再提交任何静态词音文件。
2. **统一 `vocab` 与 `phrase` 的词典模型，区分 `core` / `extended` 分层**：
   - 明确短语即特殊生词（`pos = 'phrase'`），统一进入 `vocab_lexicon`、快闪复习、音频生成；仅允许在 `article_ast.json` 保留 `type: "vocab" | "phrase"` 作高亮语义标记。
   - 课内出现但超出 ~7,071 核心底座的超纲词汇/低频短语照常生成完整释义与音频随单课包下发（L1 离线可用），入库时自动标为 `dict_tier = 'extended'`（`is_core_dict = false`），不撑大全局 `dict_core.json.gz`。
3. **新增「多音词（`isPolyphone`）」生产标注要求（区分同音跨词性）**：
   - 当课文选词遇到**同拼异音词**（如 `record`、`present`、`read`）时，教研与大模型选词单须明确标注具体读音与词性；若主库录入多音词，须按 `|` 分隔规范补齐对应音标与 `-2.mp3`（`vocab_audio_2`）音频。
   - 同拼同音跨词性词（如 `water` `n./v.`）保持 `is_polyphone = false`，共用 1 份音频。
4. **单课资源包 `vocab_dictionary.json` 瘦身与 `expansion` 权限归属**：
   - 教案生产阶段仍可由 AI 产出 `expansion` 反哺入库 `vocab_lexicon`（只要未覆盖 `curated` 记录）；但在学生端发布期物化下发时，`expansion` 不再打入通用公共快照，统一改由会员 API 按需提供。
5. **不规则变形纳入生产校验清单**：
   - 若大模型在某课 `surfaceForms` 中抽取出**现有程序规则（`vocabLookup.ts`）与主库 `vocab_irregular_forms` 均未覆盖**的不规则词形，工作台在审核发布前提示一键追加至 `vocab_irregular_forms`，随下一次 `dict_core` 自动下发全端。
