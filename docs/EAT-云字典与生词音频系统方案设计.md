# EAT 云字典与生词音频系统方案设计（V1.0）

> **文档定位**：EAT（English Alive Tutor）全链路字典与生词音频体系技术设计总纲，同时作为以下三端开发的对齐契约：  
> 1. **主后端工程（Backend AI Coding）**：`vocab_lexicon` 数据库表、OSS 公共目录、Redis 缓存、两条核心流水线及全部 API。  
> 2. **教案管理工程（教案管理 AI Coding）**：工作台词汇审核/多音词编辑、AI 教案生成对接系统字典、发布期去静态音频化。  
> 3. **学生端工程（Student Pro 前端）**：`dict_manifest` + `dict_core` 本地化、**L1→L2→L3** 统一查词与播音调度、会员按需多维拓展。  
> **配套参考**：`docs/EAT-资源生产规范.md`、`src/utils/vocabLookup.ts`、`src/services/studentCatalogService.ts`、`src/services/dictionaryService.ts`、`src/services/vocabService.ts`。

---

## 一、总体架构目标与核心设计共识

### 1.1 核心痛点解决
1. **彻底脱离前端静态资源**：废弃将 `.mp3` 打包进前端 `public/audio/vocab/` 的做法，新增教案与新词音频**无需重新构建与发布前端程序**。
2. **生词（`vocab`）与短语（`phrase`）全链路统一**：将短语视为特殊生词，在数据库、云字典、快闪、艾宾浩斯复习与播音引擎中合并为同一实体，统一复用 `pos = 'phrase'` 标识；课文 AST `marks[].type` 可保留 `"vocab" | "phrase"` 视觉区分，但底层指向同一词条记录。
3. **查词与播音统一（L1 → L2 → L3 三级漏斗，L4 暂缓）**：将「文章听读、单词训练、综合训练、语境释义（Dictionary API）」统一收敛为一套极速链路。
4. **轻量核心快照 + 会员按需拓展**：`dict_core.json.gz` 仅含核心字段与不规则变形（5000 词约 500KB），实现本地 O(1) 秒查；耗体积的 4 维拓展（`expansion`）并入主表按需通过 API 拉取并支持高级会员鉴权。
5. **极简多音词与规则还原**：`poly: true` 配合 `|` 分隔紧凑表示少数多音词；90% 规则变形由程序算法（`vocabLookup.ts`）还原，顶层 `forms` 只维护程序猜不出的不规则变化与特例。

### 1.2 统一查词与播音链路（L1 → L2 → L3）

```text
学生动作：点词卡片 / 背单词 / 自动闪 / 听力练 / 语境释义划词 / 拓展词小喇叭
   │
   ▼
[L1 · 当前课程离线包]（0ms，完全断网可用）
   ├─ 查词：当前文章 vocab_dictionary（含本课语境专属释义与例句覆写）
   └─ 播音：读取文章离线缓存时顺带预取至 CacheStorage（eat.student-pro.vocab-audio.v1）的 .mp3
   │ (未命中)
   ▼
[L2 · 本地“全量核心云单词本”内存索引]（文本 <1ms，音频 ~30ms）
   ├─ 查词：IndexedDB 中同步的 dict_core.json.gz 内存哈希表
   │        查找顺序：精确原形 → 顶层 forms 不规则映射 → vocabLookup.ts 规则词干还原
   └─ 播音：先查 CacheStorage 本地音频缓存 → 未命中则直连 OSS 公共 CDN URL 播放，并异步写入 CacheStorage
   │ (未命中，说明是 5000 核心词之外的长尾生僻词)
   ▼
[L3 · 云端后端补全接口]（POST /api/dictionary/lookup）
   ├─ 后端链路：查 Redis 热点缓存 → 查 DB vocab_lexicon 扩充库 → 调用 Dictionary API + Gemini 翻译
   ├─ 自动沉淀：落库 vocab_lexicon（is_core_dict = false）+ 写 Redis + 异步生成 TTS 上传 OSS 公共目录
   └─ 返回中文翻译（展示在 English Definition 之上）、音标及 CDN 音频 URL（若已就绪）
   │
   ▼
[L4 · 端侧合成语音兜底（本期暂缓）]
   └─ 注：L4（Web Speech / 端侧 TTS 兜底）本期暂缓作为主路径开发，仅保留原有异步调用边界防异常报错；核心体验保障由 L1–L3 承担。
```

---

## 二、OSS 存储布局与 `dict_manifest.json` / `dict_core.json.gz` 契约

### 2.1 OSS 目录与缓存策略

| OSS 路径前缀 | 权限与防盗链 | CDN 缓存策略 | 说明 |
|---|---|---|---|
| `public/vocab-audio/<audio_file>` | **公开只读（无需签名与授权）** + Referer 白名单防盗链 | 强缓存 `max-age=31536000, immutable` | 存放所有标准词条与短语的 `.mp3`（10–40KB）；通过 URL 查询参数 `?v=<audio_version>` 控制重录刷新 |
| `public/vocab-dict/dict_manifest.json` | **公开只读** | **短缓存 `max-age=60`（配合 ETag 304）** | 全局入口清单（< 500 字节），集中定义最新版本、字典包地址、校验哈希与公共音频根路径 |
| `public/vocab-dict/dict_core_<version>.json.gz` | **公开只读** | 强缓存 `max-age=31536000, immutable` | 带版本号的全量核心词典 Gzip 压缩快照（5000 词约 500KB） |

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
1. `entries` 主键一律为规范小写原形 `lemma`（单词或空格分隔的短语）。
2. **`poly` 多音词规则**：仅当 `poly === true` 时，`pos / p / zh / en / col / au` 允许按英文竖线 `|` 分隔多个读音义项，下标一一对应（避免使用逗号 `,` 以防与中文释义逗号冲突）；第 2 个及后续音频固定命名 `<base>-2.mp3`、`<base>-3.mp3`。
3. **顶层 `forms` 唯一化原则**：只保留程序算法（`vocabLookup.ts`）猜不出的**不规则动词、不规则复数、不规则比较级及手工特例别名**；词条对象内部不再重复冗余局部变形字段。
4. **不包含 `expansion`**：多维拓展不打包进 `dict_core.json.gz`，严格控制整包体积在 ~500KB 级。

---

## 三、Backend 后端与数据库设计方案（交付：`Backend AI Coding`）

> 适用技术栈：`NestJS + PostgreSQL + Redis + OSS + Gemini SDK`

### 3.1 PostgreSQL 数据库 DDL（仅 2 张核心表）

```sql
-- ============================================================================
-- 1. 统一核心词典表（合并生词与短语，合并 expansion 扩展字段）
-- ============================================================================
CREATE TABLE IF NOT EXISTS vocab_lexicon (
  vocab_id          VARCHAR(64)  UNIQUE NOT NULL,            -- 规范ID: 'voc_strategy', 'voc_look_for'
  lemma             VARCHAR(128) PRIMARY KEY,                -- 归一化小写原形（动词/短语原形、名词单数）
  pos               VARCHAR(64)  NOT NULL,                   -- 'n.'|'v.'|'adj.'|'adv.'|'phrase'，多音词用 '|' 分隔
  phonetic          VARCHAR(128) NOT NULL DEFAULT '',        -- 音标，多音词用 '|' 分隔
  chinese           VARCHAR(256) NOT NULL,                   -- 简明汉语释义，多音词用 '|' 分隔
  english_def       TEXT         NOT NULL DEFAULT '',        -- 英文释义（与原形严格一致）
  collocation       VARCHAR(256) NOT NULL DEFAULT '',        -- 核心搭配
  example_sentence  TEXT         NOT NULL DEFAULT '',        -- 代表例句
  level             VARCHAR(16)  NOT NULL DEFAULT '初中',    -- '小高'|'初中'|'高中'|'四级'|'雅思'
  is_polyphone      BOOLEAN      NOT NULL DEFAULT FALSE,     -- 是否多音词
  audio_file        VARCHAR(256) NOT NULL,                   -- 如 'voc_strategy.mp3' 或 'voc_record.mp3|voc_record-2.mp3'
  audio_version     INTEGER      NOT NULL DEFAULT 1,         -- 重录版本号（导出拼 ?v=audio_version）
  audio_status      VARCHAR(16)  NOT NULL DEFAULT 'pending'
                    CHECK (audio_status IN ('pending', 'ready', 'failed')),
  expansion         JSONB,                                   -- 会员多维拓展: { similarWords, synonyms, wordFamily, collocationsList }
  expansion_status  VARCHAR(16)  NOT NULL DEFAULT 'empty'
                    CHECK (expansion_status IN ('empty', 'ai_generated', 'curated')),
  source            VARCHAR(24)  NOT NULL DEFAULT 'lesson'
                    CHECK (source IN ('lesson', 'curated', 'ai_lookup')),
  review_status     VARCHAR(16)  NOT NULL DEFAULT 'draft'
                    CHECK (review_status IN ('draft', 'approved')),
  is_core_dict      BOOLEAN      NOT NULL DEFAULT TRUE,      -- TRUE: 纳入 dict_core.json.gz；FALSE: 仅走 L3 后端查询
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vocab_lexicon_core_export
  ON vocab_lexicon (is_core_dict, audio_status, updated_at DESC);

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

> **设计说明**：
> - `vocab_lexicon` 单表同时服务**教案审核后台**、**`dict_core.json.gz` 导出（投影不取 `expansion` 列）**与**会员拓展 API（仅取 `expansion` 列）**，消除跨表 JOIN 与级联维护成本。
> - `vocab_lexicon` 的 `review_status` 与 `expansion_status='curated'` 用于保护教研人工精校成果不被 AI 教案导入反向覆盖。

---

### 3.2 后端两条关键流水线

#### 流水线 A：教案发布与词典自动沉淀流水线（Publish-Time）

当教案工作台调用发布或纠错发布接口时，后端按以下流水线异步/事务处理：

1. **词元规范化校验与 Upsert**：
   - 遍历本课 `vocab_dictionary`，校验 `vocab_id`（`voc_<snake_case>`）与 `lemma` 归一化合规。
   - **保护性合并写入 `vocab_lexicon`**：
     - 若库中不存在：插入新记录（`is_core_dict = true`，若随课带了 `expansion` 则置 `expansion_status = 'ai_generated'`）。
     - 若库中已存在：仅在库内 `review_status <> 'approved'` 时更新核心释义；仅在库内 `expansion_status <> 'curated'` 时补充/更新 `expansion`。
2. **OSS 公共音频自动化生产与增量校验**：
   - 检查本课词条对应 `audio_file`（含多音词 `|` 拆分后的全部文件名）在 `vocab_lexicon` 中是否已 `audio_status = 'ready'` 且 OSS 公共目录对象存在。
   - 对缺失或标记重生的词条，调用后端 TTS 服务合成单条标准 `.mp3`（支持单词与 `pos = 'phrase'` 词组），上传至 OSS `public/vocab-audio/<audio_file>`，更新 `audio_status = 'ready'`。
3. **防抖重打包发布 `dict_core.json.gz` 与 `dict_manifest.json`**：
   - 若本轮发布触发了 `is_core_dict = true` 词条新增、核心释义变更或 `audio_version` 递增，向队列投递「词典快照重建任务」（建议 **60 秒防抖窗口**，老师连续发布多篇文章只重建一次）。
   - 重建脚本执行字段投影查询 `SELECT vocab_id, lemma, pos, phonetic, chinese, english_def, collocation, example_sentence, level, is_polyphone, audio_file, audio_version FROM vocab_lexicon WHERE is_core_dict = TRUE` 与 `vocab_irregular_forms`，生成 Gzip 压缩流 `dict_core_<ver>.json.gz` 上传 OSS，计算 `sha256` 后原子覆盖 `public/vocab-dict/dict_manifest.json`。
4. **学生端单课包瘦身**：
   - 生成/下发单课 `.json.gz` 包时，可选择剥离 `vocab_dictionary` 内的 `expansion` 字段（或仅对非 VIP 剥离），减少单课包体积并确保会员权限隔离。

#### 流水线 B：长尾查词与会员拓展流水线（Runtime + Redis）

1. **L3 长尾划词查词（`POST /api/dictionary/lookup`）**
   - 仅当学生端 L1（本课词典）和 L2（本地 `dict_core`）均未命中时调用。
   - **执行顺序**：
     1. 查 Redis `dict:lookup:<word_lower>`（TTL 30 天），命中直接返回；
     2. 查 DB `vocab_lexicon`（含 `vocab_irregular_forms` 还原），命中则回写 Redis 返回；
     3. 仍未命中：并发请求权威英语词典源（`dictionaryapi.dev`）+ Gemini 生成准确 `chinese`（词性+核心汉语词义）与 `chineseDefinition`（English Definition 的汉语翻译）以及标准字段；
     4. 将新词写入 `vocab_lexicon`（标 `source = 'ai_lookup'`、`is_core_dict = false`，避免污染核心 5000 词表）并写入 Redis；
     5. 异步触发 TTS 生成该词 `.mp3` 上传 OSS `public/vocab-audio/`，更新 `audio_status = 'ready'` 并刷新 Redis 缓存。
2. **会员按需多维拓展（`GET /api/lexicon/expansion/:vocabId`）**
   - **执行顺序**：
     1. 校验用户会员权限（`actor` 是否具备有效 VIP/Pro 权益）：
        - 非会员返回 `403`（可附带脱敏摘要 `{ "locked": true, "counts": { "similarWords": 3, "synonyms": 3, "derivatives": 4, "collocations": 3 } }` 用于前端锁定提示与转化）；
     2. 会员先查 Redis `lex:exp:<vocabId>`（命中秒返）；
     3. 未命中查 `vocab_lexicon.expansion` 列；
     4. 若 `expansion` 为空（如历史旧词或长尾词），后端实时调用 Gemini 生成 4 维结构化拓展 JSON，校验后落库（`expansion_status = 'ai_generated'`）并写入 Redis 返回。

### 3.3 Backend API 清单

| 角色 | Method & Path | 用途与核心语义 |
|---|---|---|
| 公共/学生 | `GET /api/lexicon/manifest` *(或直连 OSS `dict_manifest.json`)* | 返回当前 `version`、`dictUrl`、`sha256`、`audioBaseUrl` |
| 会员学生 | `GET /api/lexicon/expansion/:vocabId` | 按 `voc_xxxx` 获取 4 维拓展数据；非会员返回 `403` + 维度数量摘要 |
| 学生 | `POST /api/dictionary/lookup` | L3 长尾划词查词与英汉翻译（返回 `wordChinese`、`definitionChinese`、`englishDef`、`audioUrl` 等） |
| 教师/教研 | `GET /api/workbench/lexicon` | 词库分页检索（支持按 `pos=phrase`、`is_polyphone`、`audio_status`、`review_status`、`is_core_dict` 筛选） |
| 教师/教研 | `PUT /api/workbench/lexicon/:vocabId` | 编辑词条释义、标记多音词与 `|` 分隔音标、编辑 `expansion` 并设 `expansion_status='curated'`、`review_status='approved'` |
| 教师/教研 | `POST /api/workbench/lexicon/:vocabId/regenerate-audio` | 重录/重新合成发音，递增 `audio_version` 并重新上传 OSS 覆盖，触发重建快照 |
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
   - 发布成功后，工作台展示后端返回的词条音频就绪摘要（如 `38/38 ready` 或 `2 pending`），支持对状态为 `failed`/`pending` 的词条一键重生成。
3. **工作台新增「系统词典管理」子模块（与现有文章/课程管理并列）**：
   - **多音词编辑器**：勾选「多音词（`isPolyphone`）」后，提供多组 `词性 + 音标 + 汉语释义 + 搭配 + 音频文件(主/-2/-3)` 行编辑，自动拼装为 `|` 分隔格式并试听每组发音。
   - **音频重录与版本号刷新**：对某词条发音不满意时，支持教师上传人工录音 `.mp3` 或重调 TTS，提交后自动 `audio_version + 1`。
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
     1. **L1**：查当前课文 `vocabDictionary`（`resolveVocabEntry`）；
     2. **L2**：未命中则查本地内存 `cloudDictService.lookupCloudLexicon(word)` — 命中即 **0ms 同时返回 `汉语翻译`、`English Definition`、音标与 OSS 发音**（`汉语翻译` 始终展示在 `English Definition` 之上）；
     3. **L3**：仍未命中再调用 `POST /api/dictionary/lookup` 获取云端 Redis/DB/Gemini 补全结果。
   - **多音词 UI 适配**：在 `VocabCard` 与 `ContextPopupDictionary` 中，当 `entry.poly === true` 时，按 `|` 拆分渲染紧凑的读音切换标签（如 `n. /ˈrekɔːd/ 🔊` | `v. /rɪˈkɔːd/ 🔊`）。
   - **词形还原提示**：若通过 `formsMap` 或算法还原命中（如划选 `sank` 命中 `sink`），在弹窗标题旁展示轻量提示 `原形: sink`。

5. **改造 `src/components/views/vocab/VocabExpansionTab.tsx`（会员按需拉取 + 移除伪兜底）**
   - 选中某词进入「扩展」视图时：
     1. 先查本地会员缓存（`IndexedDB` `eat_vip_expansion_v1`）；
     2. 若当前已加载的文章或本地缓存没有，调用 `GET /api/lexicon/expansion/:vocabId`；
     3. 若后端返回 `403`（非会员），展示清晰的 4 维拓展锁定卡片与维度数量预览，引导开通高级会员；
     4. **删除原有 `vocabService.ts` 中的硬编码 `vocabExpansions` 及 `${word}s` 伪兜底生成逻辑**，断网且本地未缓存时给予明确“联网后获取多维拓展”提示。

---

## 六、分阶段落地方案（Phased Rollout）

| 阶段 | 核心目标 | 交付物与关键动作 | 验收标准 |
|---|---|---|---|
| **Phase 1：契约落地与云字典底座搭建** | 建库、建桶、前端切入双通道兼容模式 | 1. 后端建 `vocab_lexicon` 与 `vocab_irregular_forms` 表并配置 OSS 公共目录+CDN<br>2. 将现有 4 篇文章共 125 条词音及常见 ~200 条不规则变形导入库，生成首个 `dict_manifest.json` 与 `dict_core.json.gz`<br>3. 前端上线 `cloudDictService` + `CacheStorage` 播音优先逻辑（兼容过渡期） | 启动可秒拉 `dict_manifest` 同步 `dict_core`；点词/多音词/不规则词 O(1) 命中并走 OSS CDN 播放 + 自动本地缓存 |
| **Phase 2：生产流水线与会员拓展打通** | 跑通教案沉淀流、L3 长尾查词流与 VIP 拓展 API | 1. 后端上线教案发布自动入库+TTS+防抖重打包流水线<br>2. 上线 `POST /api/dictionary/lookup`（Redis+Gemini）与 `GET /api/lexicon/expansion/:vocabId`（VIP 鉴权）<br>3. 教案工作台上线系统词典管理、多音词编辑器与审核保护<br>4. 前端接入 L3 与会员拓展 UI，移除硬编码 `vocabExpansions` | 工作台发布新文章无需重打包前端，学生端 1 分钟内即可查到新词与音频；非会员访问拓展接口返回 `403` |
| **Phase 3：去静态化清理与全量验收** | 彻底卸除前端历史静态音频包 | 1. 确认线上 L1–L3 命中率与音频可用率达 100%<br>2. 从前端工程删除 `public/audio/vocab/*.mp3` 静态资源与旧硬编码路径<br>3. 补充 `dict_core` 扩充至小高/初中/高中 4000–5000 核心词库 | 前端构建包体积显著下降；新词与重录发音全量由 OSS + `dict_manifest` 热驱动 |

---

## 七、对《EAT-资源生产规范》的影响与更新点

本方案落地后，需同步将现有 `docs/EAT-资源生产规范.md`（V2.0）修订至 **V2.1**，具体影响如下 5 点：

1. **词汇音频存储方式全面去静态化（重大变更）**：
   - 原规范第 2.3 节与第 6.2 节中「同步放置至前端 `public/audio/vocab/` 与资源包 `vocab_audio/`」的条款**废弃**。
   - 变更为：**教案发布时提交归一化词表至后端流水线，由后端统一校验并在 OSS `public/vocab-audio/` 生产或复用标准 `.mp3`**，前端工程不再提交任何静态词音文件。
2. **统一 `vocab` 与 `phrase` 的词典模型**：
   - 明确短语即特殊生词（`pos = 'phrase'`），统一进入 `vocab_lexicon`、快闪复习、音频生成与 `dict_core.json.gz`；仅允许在 `article_ast.json` 保留 `type: "vocab" | "phrase"` 作高亮语义标记。
3. **新增「多音词（`isPolyphone`）」生产标注要求**：
   - 当课文选词遇到同拼异音词（如 `record`、`present`、`read`）时，教研与大模型选词单须明确标注具体读音与词性；若主库录入多音词，须按 `|` 分隔规范补齐对应音标与 `-2.mp3` 音频。
4. **单课资源包 `vocab_dictionary.json` 瘦身与 `expansion` 权限归属**：
   - 教案生产阶段仍可由 AI 产出 `expansion` 反哺入库 `vocab_lexicon`（只要未覆盖 `curated` 记录）；但在学生端发布期物化下发时，`expansion` 不再打入通用公共快照，统一改由会员 API 按需提供。
5. **不规则变形纳入生产校验清单**：
   - 若大模型在某课 `surfaceForms` 中抽取出**现有程序规则（`vocabLookup.ts`）与主库 `vocab_irregular_forms` 均未覆盖**的不规则词形，工作台在审核发布前提示一键追加至 `vocab_irregular_forms`，随下一次 `dict_core` 自动下发全端。
