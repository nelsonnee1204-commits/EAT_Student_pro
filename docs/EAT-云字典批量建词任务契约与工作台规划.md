# EAT 云字典「按清单批量建词」任务契约与教案工作台实施方案

> **文档定位**：承接《[cloud-lexicon-rollout.md](../../public/assets/aistudio/cloud-lexicon-rollout_c5c0df6d.md)》（Backend V1.1 已落地接口与规则）与《[EAT-云字典与生词音频系统方案设计.md](./EAT-云字典与生词音频系统方案设计.md)》，面向 **AI Studio 教案工作台前端** 与 **Backend 后端服务** 提供：
> 1. 《词表_EAT_核心字典词.csv》实测体检报告与脏数据清洗归一化规则；
> 2. **「按清单批量建词（Batch Lexicon Job）」完整 API 与状态契约**（清单格式、任务状态、逐词返回、重试、审核与发布规则）；
> 3. **教案管理中 Gemini 批量补全 → RDS 分块入库 → 词条批量保存 → 审核发布工作台** 的全链路实施规划。

---

## 分卷与导入 JSON 契约 v2.1

- `npm run lexicon:enrich -- --volume=A01` 使用 v2.1 提示词和校验。分卷保存 `clientItemId` 与词条字段，供断点续跑及追溯。现有完成卷可用 `npm run lexicon:merge` 重新导出，无需再次生成。
- 分卷和合并包均不输出 `definitionChinese`、`displayWord`、`examLevel`、`dictTier`、`isCoreDict`。源清单保留原始拼写与考试级别。合并包移除 `clientItemId`，从种子清单补回 `aliases`。
- `cefrLevel` 可选，表示主教学义项的参考级别，允许 `PRE_A1 / A1 / A2 / B1 / B2 / C1 / C2`。生成建议需在入库前审核，无依据时省略。
- 多音词只支持两个读音，`pos`、`phonetic`、`chinese`、`englishDef`、`collocation`、`audioFile` 必须按两个读音组用英文竖线对齐。
- Backend 导入程序负责来源、别名和快照资格。预置词来源为 `syllabus_init`，保留首次来源。新增词根据 `level` 初始化 `is_core_dict`，小高、初中、高中、四级、六级（7,071 核心大纲词）为 `true`，扩展（超纲/长尾）为 `false`。重复导入保留人工设置，未知学段在预检报错。别名写入 `vocab_irregular_forms`。学生快照只包含已发布且有核心快照资格的词。
- 正式入库依赖 Backend 补齐上述导入规则及可空的 `cefr_level` 列。按审核批次从 RDS 调度缺失词音，试听通过后再增量发布到 OSS。

## 一、《词表_EAT_核心字典词.csv》实测体检与预处理规范

基于对 `词表_EAT_核心字典词.csv` 的全量扫描，当前原始数据特征如下：

| 指标 | 实测统计 | 处理策略建议 |
|---|---|---|
| 原始总行数 | **7,158 行** | 导入前在预处理阶段按规范清洗、并合并同形词与英美变体 |
| 小写去重后唯一 `lemma` | **7,083 词**（合并 12 组英美变体后为 **7,071 词**） | 严格对齐 Backend `vocab_lexicon.lemma` UNIQUE 约束 |
| `小高 / 初中 / 高中 / 四级 / 六级` 全量 | **7,071 词**（495 / 1,106 / 1,498 / 1,787 / 2,185） | 小高至六级 7,071 词全量纳入已发布核心快照，超纲 `扩展` 词保留为在线词条 |
| `同形序号 > 1` 的重复词组 | **72 组** | **入库前必须按 `lemma` 预聚合为 1 条记录**，并核查原有音标错误（如 `wind`、`row`、`present`、`lead`、`content`、`object`） |
| 缺失字段现状 | 缺音标 **2,610 行**（六级新增 2,379、课标补充 160、四级原表 71）；缺中文 **160 行**（全为课标补充）；**全部 7,158 行缺 `english_def` / `collocation` / `example_sentence`** | CSV 已有音标/释义作为「保留锚点」，其余全部由 LLM 结构化补全 |
| 特殊符号与大小写专名 | 非纯字母/连字符词形 **32 条**（含 12 组英美变体、7 条缩略注释、标点与短语）；首字母大写专名 66 条（含 4 组大小写碰撞）；另含老式 DJ 音标 `∫` | 执行确定性规则清洗（美式为主词、英式/缩略提取为 `aliases[]` 写 `vocab_irregular_forms`） |

### 1.1 入库前清洗归一化硬规则（Pre-flight Normalization — 已确认口径）

1. **同形词合并（72 组 + 核音防错）**：
   - **同拼同音跨词性**（约 60 组，如 `bear`、`case`、`fan`、`fair`、`flat`、`jam`、`kind` 等）：合并为 **1 条** `vocab_lexicon` 记录，`is_polyphone = false`，词性合并为斜杠格式（如 `n./v.`），中文用中文分号 `；` 合并，共享 1 份主音频。
   - **真同形异音多音词**（如 `lead` `/liːd/|/led/`、`minute` `/ˈmɪnɪt/|/maɪˈnjuːt/`、`object` `/ˈɒbdʒɪkt/|/əbˈdʒekt/`、`present` `/ˈpreznt/|/prɪˈzent/`、`row` `/rəʊ/|/raʊ/`、`tear` `/tɪə/|/teə/`、`wind` `/wɪnd/|/waɪnd/`、`content` `/ˈkɒntent/|/kənˈtent/`、`used` `/juːzd/|/juːst/`）：合并为 **1 条**，`is_polyphone = true`，`pos`、`phonetic`、`chinese`、`audio_file` 严格按英文竖线 `|` 一一对应对齐，生成主音与 `-2` 音频。
   - **原表音标勘误防护**：扫描实测发现原表多音词存在标错/串行问题（如 `lead` 两行均写 `liːd`、`object` 两行均写 `ˈɔbdʒikt`、`content` 两行均写 `kənˈtent`、`wind(n.)` 错标 `waind`、`row(n.)` 错标 `rau`、`present(n.)` 错标 `priˈzent`）。因此 **72 组多音候选必须交由 LLM 按义项逐一重核并出单预审**，不得盲目信任原表音标。
   - **大小写专名碰撞（已确认：4 组合并）**：`China` (中国) vs `china` (瓷器)、`March` (三月) vs `march` (行军)、`May` (五月) vs `may` (可能)、`Mercury` (水星) vs `mercury` (水银)。统一以小写 `lemma` 建词（`china`、`march`、`may`、`mercury`），在 `chinese` 中保留首字母大写专有义项（如 `n. 瓷器；[China] 中国`），学段取两者中最早学段，查找时忽略大小写统一命中。
2. **12 组英美变体：已确认「以美式为主词」并双向自动合并**（涉及行实测全部在原表中已另行存在美式词条！）：
   - 涉及清单：`apologise (apologize)`、`civilisation (civilization)`、`colour (color)`、`criticise (criticize)`、`dialogue (dialog)`、`disc (disk)`、`kilometre (kilometer)`、`organisation (organization)`、`organise (organize)`、`programme (program)`、`realise (realize)`、`recognise (recognize)`。
   - **合并与学段继承规则**：以括号内的美式拼写为主词 `lemma`（与原表已有美式行合并去重，不重复建词），**学段取合并两行中的最早学段**（如 `realise (realize)` 为 `初中` + `realize` 原表空课标标为 `四级` → 合并后应继承 `初中`，防止误判为四级难词），同时将英式拼写（如 `colour`、`apologise`）写入 `aliases[]` → `vocab_irregular_forms (form_type = 'alias')`，保证学生查任意拼写均可 0ms 命中同一词条与美式发音。
3. **其余 20 条特殊字符词形清洗规则**：
   - **缩写与全称注释（7 条）**：`AI (=artificial intelligence)`、`app (=application)`、`gym (=gymnasium)`、`kilo (=kilogram)`、`PE (=physical education)`、`photo (=photograph)`、`TV (=television)`。实测 `application` / `gymnasium` / `kilogram` / `photograph` / `television` 在表中已有独立词条，故主 `lemma` 取常用缩略词（`ai`、`app`、`gym`、`kilo`、`pe`、`photo`、`tv`，搭配对应 `displayWord`），将完整形式 `artificial intelligence` / `physical education` 等按需建词或做关联；`BCE (Before the Common Era)` / `CE (Common Era)` 同理处理，主词取 `bce` / `ce`。
   - **释义注释 / 标点修整（11 条）**：`o’clock`（全角右弯引号）规范为 `o'clock`；`according (to)` 规范为短语 `according to`（`pos = 'phrase'`）；`tofu (bean curd)` 主词取 `tofu`，`bean curd` 入 `aliases[]`；`a.m` 补全或建双映射 `a.m.` / `a.m`；`Mr (Mr.)` / `Mrs (Mrs.)` / `Ms (Ms.)` 主词取 `mr` / `mrs` / `ms`（或带点形式互做 `alias`）；`kung fu`、`T-shirt`、`Wi-Fi`、`X-ray`、`B.C.`、`P.M.`、`i.e.` 保留合法连字符/空格/缩写点。
4. **旧式音标现代化**：
   - `四级原表` 中的 `∫`（`ˈbriti∫`）、旧 DJ 长元音括号 `u(ː)`、`ɔ` 等，经 LLM 清洗统一转换为规范现代 IPA 并包裹斜杠（如 `/ˈbrɪtɪʃ/`），保留已有音节重音语义。

---

## 二、AI Studio「按清单批量建词」批量任务契约（Batch Lexicon Job Contract）

> **设计原则（严格对齐 Backend V1.1）**：
> 1. 沿用 `vocab_lexicon.vocab_id`（`voc_<snake_case>`）为主键、`lemma` 为 UNIQUE 约束，以及 `x-eat-auth-uid` + 教师/管理员角色鉴权。
> 2. 批量建词（无论来自 CSV 导入还是教案提取）**只写草稿状态（`review_status = 'draft'`）与草稿音频字节**，绝不静默覆盖已审核词条（`approved`）或人工精校拓展（`curated`），也绝不绕过审核直接对外发布 OSS 与快照。

### 2.1 接口总览（新增 Batch Job 与 Batch Approve 接口）

| Method & Path | 角色 | 用途 |
|---|---|---|
| `POST /api/workbench/lexicon/batch-jobs` | 教师/管理员 | 提交标准化清单，创建「按清单批量建词」异步任务（支持幂等键） |
| `GET /api/workbench/lexicon/batch-jobs` | 教师/管理员 | 分页查询历史批量建词任务列表与整体进度摘要 |
| `GET /api/workbench/lexicon/batch-jobs/:jobId` | 教师/管理员 | 获取任务状态、阶段计数器与**逐词返回结果明细**（支持按 `status` 筛选分页） |
| `POST /api/workbench/lexicon/batch-jobs/:jobId/retry` | 教师/管理员 | 按模式重试失败词条 / 未补音词条 / 指定词条 |
| `POST /api/workbench/lexicon/batch-jobs/:jobId/cancel` | 教师/管理员 | 取消尚未执行的排队词条（已保存草稿的数据保持不变） |
| `POST /api/workbench/lexicon/batch-upsert` | 教师/管理员 | *(可选直写通道)* 前端已完成 Gemini 结构化补全时，分块（<=50 词/次）批量保存草稿入库 RDS |
| `POST /api/workbench/lexicon/batch-approve` | 教师/管理员 | 审核工作台勾选多条或整批（携带各条 `expectedRowVersion`）批量审核置 `approved` |

*(审核通过后的发布动作直接复用 Backend V1.1 已实现接口：`POST /api/workbench/lexicon/sync-oss` 与 `POST /api/workbench/lexicon/rebuild-snapshot`)*

---

### 2.2 清单输入格式（Request Schema）

前端读取 CSV/TXT/JSON 并完成本地预检清洗后，按以下契约提交：

```typescript
export type BatchSourceType = 'csv_import' | 'manual_list' | 'lesson_extract';

export type BatchConflictPolicy =
  | 'skip_approved'        // 默认：库内已为 approved 时跳过核心字段覆盖，保留在审核台对比
  | 'overwrite_draft_only' // 仅更新库内仍为 draft 的记录，已 approved 仍跳过
  | 'stage_candidate';     // 已 approved 的词条把 Gemini 新生成结果暂存到任务逐词结果中供人工 Diff 决定

export interface BatchLexiconInputItem {
  clientItemId: string;           // 前端生成的唯一追踪 ID（如 "row_0001" 或 "lead"）
  sourceRowNumbers?: number[];    // CSV 原始行号集合（同形合并后可能为 [3541, 3542]）
  rawWord: string;                // CSV 原始词形（如 "colour (color)"）
  lemma: string;                  // 清洗后规范小写原形（如 "colour"）
  vocabId?: string;               // 规范 ID，缺省时后端按 `voc_${snakeCase(lemma)}` 生成
  seedPos?: string;               // CSV 已有或预聚合词性（多个可用 ';' 或 '|' 提示）
  seedPhonetic?: string;          // CSV 已有音标（作为 Gemini 参考锚点，非空时优先保留语义）
  seedChinese?: string;           // CSV 已有中文释义（作为 Gemini 校准锚点）
  level?: '小高' | '初中' | '高中' | '四级' | '六级' | '扩展';
  isPolyphoneHint?: boolean;      // 前端预检标出的多音嫌疑标记
  aliases?: string[];             // 预处理拆出的美式变体/缩略别名 -> 写入 vocab_irregular_forms(alias)
  sourceTag?: string;             // 如 'syllabus_init'
}

export interface CreateBatchLexiconJobRequest {
  idempotencyKey: string;         // 防重复提交（如 CSV SHA-256 + 策略摘要）
  jobName: string;                // 如 "EAT核心字典词导入_20261205"
  sourceType: BatchSourceType;
  conflictPolicy: BatchConflictPolicy; // 建议默认 'skip_approved'
  llmMode: 'enrich_missing' | 'normalize_all' | 'skip_llm';
  // enrich_missing: 保留非空 seedPhonetic/seedChinese 核心语义，补齐缺失字段与英文释义/搭配/例句
  // normalize_all : 由 Gemini 统一清洗旧式音标并标准化 pos/chinese，同时以 seedChinese 为必保义项约束
  generateExpansion: boolean;     // 首批 7,000 词建议 false（先保核心字段高速入库，后续按需或异步补 expansion）
  synthesizeAudio: boolean;       // 是否自动触发后端 TTS 合成草稿音频（默认 true；大导入也可先文本入库再分批补音）
  items: BatchLexiconInputItem[]; // 单次建议 <= 1000 词（7,083 词可自动分 8 个 Job 或服务端分页分片）
}
```

> **关于单次提交规模**：虽然契约允许单个 Job 最多携带 `2,000`（或由服务端接受 `7,500`）个词条，但为了降低单次 HTTP 请求体风险，建议前端按每批 **500 词** 提交或先创建空 Job 再分片追加（或者后端支持最大 `10MB` JSON 请求体，7,083 条轻量输入约 `1.4MB` 即可一次提交完毕）。

---

### 2.3 任务状态机与进度模型（Job State Machine）

#### 任务主状态（`job.status`）
- `queued`：任务已持久化落库，等待调度器领取；
- `running`：正在执行（内部伴随当前主导阶段 `currentPhase`：`llm_enriching` | `saving_rds` | `synthesizing_audio`）；
- `completed`：全部词条终态为 `saved_draft` 或 `skipped_approved`（`failedCount === 0`）；
- `partial_failed`：任务执行完毕，至少 1 条成功（或跳过）且至少 1 条为 `failed` / `conflict`（**支持局部重试**）；
- `failed`：全量不可恢复失败（如鉴权配置错误或全部前置参数失败）；
- `cancelled`：用户主动取消，已处理完的词条保留在 DB 草稿中，剩余排队词条标为 `cancelled`。

#### 进度查询响应结构（`GET /api/workbench/lexicon/batch-jobs/:jobId`）

```typescript
export interface BatchLexiconJobSummary {
  jobId: string;
  jobName: string;
  sourceType: BatchSourceType;
  conflictPolicy: BatchConflictPolicy;
  status: 'queued' | 'running' | 'completed' | 'partial_failed' | 'failed' | 'cancelled';
  currentPhase: 'queued' | 'llm_enriching' | 'saving_rds' | 'synthesizing_audio' | 'done';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
  counts: {
    total: number;
    pending: number;
    enriching: number;
    savedDraft: number;       // 本次新建或更新为 draft 的数量
    skippedApproved: number;  // 库内已是 approved，按策略受保护跳过
    stagedConflict: number;   // 库内已是 approved，新候选已暂存待人工 Diff 裁决
    audioReady: number;       // 草稿音频合成成功数
    failed: number;           // 失败数（可点击重试）
  };
}
```

---

### 2.4 逐词返回结果契约（Per-Item Result Schema）

每个词条结果持久化在后端 `lexicon_batch_job_items` 表中，确保刷新页面或重启服务不丢失任何逐词状态：

```typescript
export type BatchItemStatus =
  | 'queued'           // 等待处理
  | 'enriching'        // 正在调用 Gemini 清洗/生成
  | 'saving_rds'       // 正在写入 RDS 草稿
  | 'synthesizing'     // 正在生成草稿 TTS 音频
  | 'saved_draft'      // 已成功写入 vocab_lexicon（review_status='draft'）
  | 'skipped_approved' // 命中库内已审核词条（review_status='approved'），已保护跳过
  | 'staged_conflict'  // 命中已审核词条，新生成的候选数据挂在 candidatePayload 待人工比对
  | 'failed'           // 失败（见 errorCode / errorMessage）
  | 'cancelled';

export interface BatchLexiconGeneratedPayload {
  vocabId: string;
  lemma: string;
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  level: string;
  cefrLevel?: 'PRE_A1' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  isPolyphone: boolean;
  audioFile: string;
  aliases: string[];
  expansion?: Record<string, unknown> | null;
}

export interface BatchLexiconItemResult {
  itemId: string;
  clientItemId: string;
  rawWord: string;
  lemma: string;
  vocabId: string;
  status: BatchItemStatus;
  failedStage?: 'normalize' | 'llm' | 'rds_save' | 'tts';
  actionTaken?: 'created_draft' | 'updated_draft' | 'skipped_approved' | 'staged_candidate';

  // 与后端主库关联的实时状态（用于前端列表跳转审核与乐观锁编辑）
  dbReviewStatus?: 'draft' | 'approved';
  dbAudioStatus?: 'pending' | 'ready' | 'failed';
  dbRowVersion?: number;

  // 原始输入 vs Gemini 产出 vs 库内已审快照（供审核台 Diff）
  seedInput?: { pos?: string; phonetic?: string; chinese?: string };
  generatedPayload?: BatchLexiconGeneratedPayload;
  existingApprovedSnapshot?: Partial<BatchLexiconGeneratedPayload>;

  attemptCount: number;
  retryable: boolean;
  errorCode?:
    | 'INVALID_LEMMA'
    | 'LLM_RATE_LIMIT'
    | 'LLM_PARSE_ERROR'
    | 'LLM_INCOMPLETE_POLYPHONE'
    | 'DB_UNIQUE_CONFLICT'
    | 'TTS_FAILED'
    | 'INTERNAL_ERROR';
  errorMessage?: string;
  updatedAt: string;
}
```

---

### 2.5 重试、限流与幂等规则（Retry & Resilience Rules）

1. **后端自动退避重试（单块级）**：
   - Gemini 按每批 **20–25 词** 调用（含标准 JSON Schema 约束）；遇到 `429 / 503 / 超时` 时自动指数退避重试 2 次；若整批 JSON 异常，自动**二分拆批（25 → 12 → 单个）**挽救正常词条，绝不让 1 个异常词拖垮整批 25 个词。
   - **逐块独立提交事务**：每批写入 RDS 独立提交；任务中断或局部报错绝不回滚已成功的词条。
2. **人工显式重试接口（`POST /api/workbench/lexicon/batch-jobs/:jobId/retry`）**：
   ```typescript
   export interface RetryBatchLexiconJobRequest {
     retryMode:
       | 'failed_only'         // 重跑所有 status === 'failed' 的词条（从 failedStage 断点续跑）
       | 'missing_audio_only'  // 对文本已 saved_draft 但 dbAudioStatus !== 'ready' 的词条补跑 TTS
       | 'selected_items';     // 按 itemIds 精确重试指定词条
     itemIds?: string[];
     overridePromptHint?: string; // 教研可补充提示词，如 "lead 此处同时保留金属铅 /led/ 读音"
   }
   ```
   - **智能断点续跑**：如果词条已在 `rds_save` 阶段成功入库、仅在 `tts` 阶段失败（`failedStage === 'tts'`），点击重试时**跳过 Gemini LLM 调用，直接复用已入库文本重跑 TTS**，既省 Token 又防覆盖。

---

### 2.6 审核与发布规则（严格对齐 Backend V1.1 隔离模型）

1. **零直发原则（Draft-Only Batch Import）**：
   - 批量建词任务全程只操作草稿区：`review_status = 'draft'`，音频写草稿字节，**`syncImmediately` 固定为 `false`**，**不触发** `sync-oss` 与 `rebuild-snapshot`。
2. **已审词条防覆写保护（Protected Merge）**：
   - 若 `vocab_lexicon` 中已存在同 `vocab_id` 或同 `lemma` 记录且 `review_status = 'approved'`：
     - 核心释义、音标、例句、现有音频默认**不覆写**（置 `skipped_approved` 或 `staged_conflict`）；
     - 仅当库内 `expansion_status !== 'curated'` 且本次明确开启 `generateExpansion` 时才允许补充 `expansion`；
     - 仅当 `aliases` 有新增且不冲突时，幂等追加至 `vocab_irregular_forms`（`ON CONFLICT (surface_form) DO NOTHING`）。
3. **审核通过与批审接口（`POST /api/workbench/lexicon/batch-approve`）**：
   - 审核台支持两种审校动作：
     - **逐条精审（单条编辑/重录）**：调用现有 `PUT /api/workbench/lexicon/:vocabId`（必传 `expectedRowVersion`，409 时提示刷新）与 `POST /api/workbench/lexicon/:vocabId/regenerate-audio`（试听走 `GET /api/workbench/lexicon/:vocabId/audio`）。
     - **批量审核放行**：对于校验无红灯预警（无 `staged_conflict`、音标/释义非空、音频 `ready`）的抽检合格词条，调用 `POST /api/workbench/lexicon/batch-approve`：
       ```json
       {
         "items": [
           { "vocabId": "voc_strategy", "expectedRowVersion": 1 },
           { "vocabId": "voc_obsidian", "expectedRowVersion": 2 }
         ]
       }
       ```
       后端按条校验 `expectedRowVersion` 并批量更新 `review_status = 'approved'`，返回成功列表与版本冲突项。
4. **显式发布与学生端可见（Explicit Publish Pipeline）**：
   - 批量 `approved` 完成后，教研在工作台顶部点击 **「发布并同步至线上」**，依次调用：
     1. `POST /api/workbench/lexicon/sync-oss`（`{ "mode": "incremental" }`）：将所有已审核且 `audio_version > oss_synced_version` 的词条草稿音频与文本投影推入公开态并镜像至 OSS `public/vocab-audio/v<版本>/<文件名>?v=<版本>`；
     2. `POST /api/workbench/lexicon/rebuild-snapshot`：重建 `dict_core_<ver>.json.gz`（仅包含 `is_core_dict = true && dict_tier = 'core'`）并更新 `dict_manifest.json`。

---

## 三、教案管理全链路操作规划：Gemini 批量建词 → RDS 批量保存 → 审核发布台

### 3.1 架构选型结论：**「AI Studio 前端预检清洗 + Backend 持久化异步 Batch Job」**

不建议让浏览器直接对 7,071 个词条开循环调 Gemini 再逐条调用单条 `PUT`（一旦刷新页面、睡眠断网或触发 429 限流就会半途而废且极难审计）。推荐采用以下两段协同架构：

- **AI Studio 教案工作台（浏览器端）负责「轻量解析 + 规则预检 + 审核发布交互」**：
  - 秒级解析本地 CSV/词单（或直接导入 `scripts/clean_lexicon_csv.py` 清洗后的 `eat_core_seed_7071.json`），直观展示 **72 组同形词、12 组英美变体、23 条特殊符号词形与 `core` 分层预览**。
- **Backend 服务（与 RDS 同域）负责「Gemini 批量调用 + 事务分块落库 + Azure/Gemini TTS 写 DB + 状态持久化」**：
  - 利用已有 `lexicon_batch_jobs` / `lexicon_batch_job_items` 状态机在后台稳定运行（并发 3~5 路、每批 25 词、约 5~8 分钟即可完成 7,000+ 词的 Gemini 语义补全）；
  - 前端每 3 秒轮询 `GET /batch-jobs/:jobId`，随时可关闭浏览器去干别的事，回来继续看进度与逐词结果。

> **增量过渡提示**：如果 Backend 团队需要分两步交付，AI Studio 侧（`server/`）亦可先行提供一个过渡工具脚本/接口，调用已有 `geminiClient.ts`（`gemini-3.1-flash-lite` + 结构化 JSON + 低思考延迟）将 `词表_EAT_核心字典词.csv` 批量补全导出为符合 Backend `--syllabus` 格式的 `approved-syllabus.json`（或通过 `POST /batch-upsert` 分块提交给 Backend 存库），但长期工作台界面与日常增量建词仍应统一落在上述 `batch-jobs` 契约上。

---

### 3.2 Gemini 批量 Prompt 工程规范（单批 25 词结构化输出）

为避免 Gemini 幻觉、漏词、破坏原有四六级义项或误判多音词，Prompt 需严格遵守 5 条约束：

1. **输入锚点传递**：每条给 Gemini 传入 `{ clientItemId, lemma, seedPos, seedPhonetic, seedChinese, level, isPolyphoneHint }`。
2. **已有义项保底规则**：若 `seedChinese` 非空（如四级原表/六级新增），要求 Gemini **不得丢弃原表核心中文义项**，只允许将其排版规范化为简洁词典体（如 `n. 战略；策略`），并同步核对/现代 IPA 化 `phonetic`。
3. **真多音词严格判别**：
   - 在 System Prompt 中明确定义：*只有发音不同（音标不同）的词才置 `isPolyphone: true` 并用 `|` 分隔数组各字段；同一读音下兼作名词/动词的词保持 `isPolyphone: false`，用 `/` 合并 `pos`（如 `n./v.`）*。
   - 对已知同形词组（72 组），把原始多行合并后的所有 `seedPos` / `seedPhonetic` / `seedChinese` 一并喂给 Gemini，要求其明确给出合并判定。
4. **字段质量红线**：
   - `phonetic`：统一采用标准英式/通用国际音标并带斜杠（如 `/ˈstrætədʒi/`），禁止出现乱码 `∫` 或缺音标；
   - `englishDef`：简明学习者词典英文释义（严格对应原形，不得用目标词自身循环定义）；
   - `collocation`：1–2 个高频核心搭配（2–5 词）；
   - `exampleSentence`：贴合对应学段（`小高/初中/高中/四级`）认知水平的自然例句（10–18 词）。
5. **模型与吞吐估算**：
   - 使用 `gemini-3.1-flash-lite`（低延迟高配额，与现有 `server/dictionaryTranslator.ts` 一致）+ `responseMimeType: 'application/json'` + `responseSchema`。
   - **规模估算**：7,083 词 ÷ 25 词/批 = **284 批**；4 路并发、单批 ~3–4 秒，全量语义补全约 **4–6 分钟**，Token 成本极低。

---

### 3.3 RDS 批量入库与 TTS 合成策略（Batch Save & Synthesis）

1. **分块写入策略（Chunked Upsert）**：
   - 每完成 1 个 Gemini 25 词批次，立即在一笔 DB 事务内执行批量校验与 Upsert（避免大事务锁表或超时）。
   - 保护性写入逻辑：
     - 新词：直接 `INSERT` 进 `vocab_lexicon`（`review_status = 'draft'`，`audio_status = 'pending'`）；
     - 已有且 `review_status = 'draft'`：更新草稿字段并 `row_version + 1`；
     - 已有且 `review_status = 'approved'`：依据 `conflictPolicy` 跳过或写入 `staged_conflict` 快照，绝不覆盖正式数据。
   - 同事务写入 `aliases` 至 `vocab_irregular_forms`（`ON CONFLICT (surface_form) DO NOTHING`）。
2. **TTS 配音与音频入库节奏建议（「两段式」更稳妥）**：
   - 7,083 词一次全量合成音频约需 15–30 分钟（受 TTS 并发限流影响）。建议工作台支持两种触发方式：
     - **中小批清单（<= 200 词，如单篇/多篇教案新词）**：建词任务内自动连贯执行「Gemini 补全 → RDS 入库 → TTS 合成草稿音频」全流程；
     - **全量冷启动大词库（7,083 词）**：先跑完「Gemini + RDS 文本入库（4–6 分钟）」，再对 `audio_status = 'pending'` 的记录由后台并发队列/CLI（Azure Speech TTS 或合规单声道 24kHz 48kbps MP3 转换）流式补音写入 `vocab_audio`（`vocab_audio_2`），避免单次建词任务长时挂起。
   - **音频体积控制**：严格对齐 `server/vocabAudioFetcher.ts` 与 Backend 迁移规则：**单声道、24 kHz、48 kbps MP3（`-ac 1 -ar 24000 -b:a 48k`）**，单条约 5–10KB，7,083 词总 `BYTEA` 占用仅 **~45–75 MB**，RDS 毫无压力。

---

### 3.4 教案工作台「系统词典」界面规划（Workbench Lexicon UI）

在现有 `TeacherWorkbenchView`（文章管理 / 课程管理 / 教案审核）旁新增第四个主模块 **「系统词典」（`subView = 'lexicon'`）**，内部包含 **三个协同标签页**：

#### Tab 1：词库总览与精审列表（对应已上线 `GET / PUT / regenerate-audio / audio`）
- **多维筛选条**：搜索词形/中文、核心快照资格（`isCoreDict`，工作台状态）、`level`（小高/初中/高中/四级/六级）、`reviewStatus` (`draft` / `approved`)、`audioStatus` (`pending` / `ready` / `failed`)、`unsyncedOss`（待同步 OSS）、`isPolyphone`（仅看多音词）、`batchJobId`（按某次批量建词任务过滤）。
- **列表核心列**：词条 `lemma` + `vocab_id`、分层徽标（`Core` / `Extended` + `level`）、音标与多音标签、中文释义、音频试听按钮（**直连 `GET /api/workbench/lexicon/:vocabId/audio` 试听 DB 最新草稿，多音词提供 🔊1 / 🔊2 两个试听键**）、审校状态、OSS 同步状态（已同步 `v3` / 草稿待发布）。
- **右侧/弹窗精审抽屉（Detail Editor）**：
  - 编辑 `pos`、`phonetic`、`chinese`、`englishDef`、`collocation`、`exampleSentence`、`cefrLevel`、`isCoreDict`（工作台维护）；
  - **多音词开关编辑器**：开启 `isPolyphone` 后切换为结构化多行表（第 1 音 / 第 2 音），自动校验并用 `|` 拼接各字段长度是否严格相等；
  - **独立草稿重录与上传**：点击「重调 TTS」或上传本地 `.mp3`，写入 DB 草稿并立即用草稿试听流验证，确认无误再保存；
  - **乐观锁提示**：提交带 `expectedRowVersion`，若遇到 HTTP `409` 提示「该词条已被其他教研更新，请刷新后合并」。
- **多选批量动作条**：批量置为 `Core` / `Extended`、批量重跑 TTS、批量审核通过（`batch-approve`）。

#### Tab 2：按清单批量建词工作台（对接本契约 `batch-jobs`）
采用 **四步向导 + 历史任务监控台** 设计：
1. **导入与预检步（Pre-flight）**：
   - 拖拽上传 `CSV` / `TXT` / `JSON` 或粘贴词表；
   - **自动体检看板**立即高亮：总行数、去重合并数（如 `7,158 → 7,071`）、同形合并组数（`72 组` 展开可点检）、英美变体与特殊符号拆解（`12+23 条` 展示原词→规范词+别名预览）、缺失音标/释义统计、默认 `Core/Extended` 映射规则开关（默认全部 `7,071` 词纲为 `core`，可按需调整）。
2. **生成策略确认步**：
   - 选择冲突策略（默认「跳过已审核词条 / 暂存差异待比对」）、Gemini 模式（`保留原表义项并补全缺失` vs `统一清洗音标与释义`）、是否本次自动合成音频；
   - 点击「提交批量建词任务」。
3. **实时进度与逐词诊断步**：
   - 顶部阶段进度条（`Gemini 补全` → `RDS 草稿入库` → `TTS 合成`）+ 计数卡片（已入草稿 / 已保护跳过 / 待裁决冲突 / 失败）；
   - 下方 Tab 过滤查看 **「失败词条（支持勾选重试或补充提示词重跑）」「冲突词条（库内已有 approved，并排展示原库 vs Gemini 新生成，一键选保留或采用新草稿）」「全部草稿结果（一键跳入 Tab 1 审校）」**。
4. **一键批审与发布引导**：
   - 当任务完成且无阻塞冲突时，支持在当前任务页直接对「抽检通过 / 无冲突且音义齐全」的词条点击「批量标记已审核（`approved`）」，随后触发工作台顶部统一发布按钮。

#### Tab 3：发布同步与不规则变形维护
- **待发布仪表盘**：展示当前「已审核但尚未同步 OSS 的草稿数量（`unsyncedOss`）」及上次 `dict_core` 快照版本号/发布时间。
- **发布动作区**：
  - 「增量同步 OSS 并更新核心快照」（普通教研可用，调用 `sync-oss(incremental)` + `rebuild-snapshot`）；
  - 「全量灾备重推 OSS」（仅管理员账号可见，调用 `sync-oss(full)`）。
- **不规则变形表管理（`vocab_irregular_forms`）**：支持检索与增删 `surfaceForm → lemma (formType)` 映射（重点核对批量导入自动提取的 `alias` 变体）。
