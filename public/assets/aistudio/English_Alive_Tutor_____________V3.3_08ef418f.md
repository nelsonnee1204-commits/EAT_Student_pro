# English Alive Tutor — 数据结构与数据库表设计 V3.3（正式开发基线）

> 基于上传的《数据表设计 V3.2》与《设计变更对照 V1 到 V3.2》，结合随后确定的发布锁定、独立提交和音频边界方案。
> 技术栈：PostgreSQL 15+ / NestJS / Drizzle ORM / React + Capacitor / Python Audio Worker。
> 本版本维持 **14 张核心表**，不引入 Lesson、Article 版本表、Paragraph/Sentence 明细表和额外 Article Package 表。
> 配套文件：`schema_v3_3.sql`、`V3_2_to_V3_3_变更说明.md`。DDL 为新建库基线，迁移已有 V3.2 数据须单独执行迁移策略。

---

## 一、V3.3 已确认的边界与版本口径

| 领域 | 决议 |
|---|---|
| Article | Article = Lesson，`article_contents.article_id` 唯一主键，一篇文章一套教案；没有 `lessons` 表 |
| 状态 | `draft → reviewed → published → archived`；Reviewed 可退回 Draft；**Published、Archived 内容禁止普通编辑接口修改** |
| 修正已发布内容 | 微小修正通过受控 **发布替换操作**：在服务端暂存修正对象并校验、上传新 COS 对象，最后事务性替换该文章当前发布数据；不能直接 PATCH Published；大幅内容变化可复制新 Article |
| 数据结构版本 | **仅一个 `schemaVersion` 概念**；数据库物理列 `schema_version`，原 V3.2 `article_version` 若被作为结构协议名称视为旧别名，不再用作缓存失效版本 |
| 发布版本 | **新增 `publish_version BIGINT`**（API `publishVersion`），从 0 开始，首次发布为 1；每一次成功发布替换单调 +1，用于客户端缓存比对 |
| Package | 8 个 JSONB 为正式教案资源，发布时组装一个完整 Article Package 并 gzip 上传 COS；不建 `article_packages` 表，数据库保留 `package_object_key` + `content_sha256` |
| 音频 | COS 存文章完整 MP3/AAC 和 `.json.gz` 教案资源包两个主体文件；Word audio 可按公共资源存储。Python 对齐原始结果保留 `startMs/endMs`；正式 `audio_timeline` 仅存每句 `startMs` |
| 学生记录 | 三张活动表均是**每次尝试一行**：`submission_id` 唯一，`attempt_no` 顺序号；行内 `draft → submitted`，重新练习开新行，历史不覆盖 |
| SRS | `user_vocab_state` 当前状态 + `vocab_review_logs` 追加日志，数据库事务按行锁串行计算，事件幂等 |
| 交付 | 本地缓存命中立即渲染；未命中优先 `/ast` 返回正文，完整 Package、音频异步获取；API/包版本一致 |
| 延后 | 班级、选课、课程作业、多音轨独立资产表、跨设备阅读位置服务端同步等本轮不实现 |

**状态锁定与微修正的关系**：Published 的“不允许修改”指不允许常规编辑/局部 PATCH。新的 `publish_version` 只允许由受控发布命令递增，命令原子替换已校验的完整内容及发布指针；这不是将 Published 退回 Draft 随意编辑，也不形成可同时操作的发布草稿。原发布 COS 路径须保留至少到客户端缓存迁移完成；旧正式包可供历史作答核对，虽不另设版本表。

---

## 二、设计原则

1. **文档中心**：Article 就是教案；Paragraph 和 Sentence 在 `article_ast` 中按稳定 Node ID 管理，不落独立表。全局词汇、短语和句型有各自唯一资源 ID，文内只存引用。
2. **编辑数据与交付数据一致**：`article_contents` 的 8 个 JSONB 是数据库教案本体；发布时组合为 Article Package（不写第二份大 JSONB 列），上传不可变 COS Object。发布指针对应已校验的那份包。
3. **内容状态严格**：Draft 可编辑，Reviewed 只读待发布，Published/Archived 不接受普通写入；微更正使用受控修正发布命令，成功时 `publish_version` +1。任何失败保留旧发布内容。
4. **版本极简**：`schema_version` 只描述当前 JSON 契约，`publish_version` 只描述发布更迭。客户端比较 `publishVersion`，只有更大时刷新资源；Schema 兼容依照可选字段忽略、缺失默认与低端 App 升级规则。
5. **个人数据独立**：学生行为绝不进入教案。作答独立尝试记录不可覆盖已提交内容；SRS 当前状态与事件日志分离。
6. **客户端优先体验**：先本地缓存或 AST，后教学资源与音频；不能把不同 `publishVersion` 的资源合并。音频延迟加载，不阻塞正文。
7. **可执行边界**：NestJS 只通过经身份和权限验证的 API 读写；Python Worker 不直接改 Published 数据；数据修改受 `revision` 与数据库约束保护。

---

## 三、14 张表总览

| # | 表名 | 域 | 一句话职责 |
|---|---|---|---|
| 1 | `users` | 身份 | 学生 / 教师 / 管理员的唯一身份 |
| 2 | `courses` | 目录 | 课程（教材级别） |
| 3 | `article_contents` | 资源 | **核心教案表**：一篇文章一行，8 个 JSONB |
| 4 | `course_articles` | 目录 | 课程内文章归属与排序 |
| 5 | `lexical_items` | 词库 | 词项注册表，声明 word / phrase |
| 6 | `vocabulary` | 词库 | 全局单词资源 |
| 7 | `phrases` | 词库 | 全局短语资源 |
| 8 | `sentence_patterns` | 词库 | 全局句型资源 |
| 9 | `user_vocab_state` | 学习 | **SRS 记忆盒当前状态**，每学生每词一条 |
| 10 | `vocab_review_logs` | 学习 | 每次复习评价的追加日志，幂等底座 |
| 11 | `practice_attempts` | 学习 | 阅读测验 / 听力留白 / 拼写：每次尝试独立记录 |
| 12 | `pattern_submissions` | 学习 | 句型仿写，每次尝试一行，提交后锁定 |
| 13 | `writing_submissions` | 学习 | 长篇写作，每次尝试一行，保留提交历史 |
| 14 | `alignment_jobs` | 运维 | 音频自动对齐异步任务 |

```mermaid
erDiagram
    courses ||--o{ course_articles : ""
    article_contents ||--o{ course_articles : ""
    lexical_items ||--o| vocabulary : "word"
    lexical_items ||--o| phrases : "phrase"

    users ||--o{ user_vocab_state : "SRS"
    lexical_items ||--o{ user_vocab_state : ""
    users ||--o{ vocab_review_logs : ""
    lexical_items ||--o{ vocab_review_logs : ""

    users ||--o{ practice_attempts : ""
    article_contents ||--o{ practice_attempts : "content_id"
    users ||--o{ pattern_submissions : ""
    article_contents ||--o{ pattern_submissions : "content_id"
    sentence_patterns ||--o{ pattern_submissions : ""
    users ||--o{ writing_submissions : ""
    article_contents ||--o{ writing_submissions : "content_id"
    article_contents ||--o{ alignment_jobs : ""
```

---

## 四、全局约定

| 项 | 规范 |
|---|---|
| 时间 | 所有业务日期采用 PostgreSQL `timestamptz`；音频时间使用 `startMs/durationMs` 数值毫秒，不属于数据库日期列 |
| Schema | 物理列 `schema_version varchar(16)`，JSON 中 `schemaVersion`；仅保留此一套内容结构版本。Mock 中保留的 `articleVersionId` 等兼容字段不参与缓存判定 |
| 发布 | `publish_version bigint NOT NULL DEFAULT 0`，`publishVersion` API 字段；发布成功后单调递增，绝不因编辑草稿增加 |
| 并发 | Article 草稿 `revision` 乐观锁；学生 Draft `revision` 乐观锁；提交内容锁定 |
| 主键 | Article、词库、课程为稳定字符串 ID；学生三活动表 `submission_id uuid`（可由离线端生成）；复习日志 `bigserial` |
| 访问 | 学生只读 Published；Teacher 只编辑 Draft；Reviewed/Published/Archived 禁止普通修改。受控修正发布必须具有独立的授权与审计日志 |
| 索引 | 只做明确有用途的 B-tree；当前不使用 JSONB GIN |
| 可追溯 | 不设完整文章版本表，但已发布 COS 路径不可覆盖，旧包按留存策略保留；作答存 `content_publish_version` |
| 哈希 | `content_sha256` 计算规范化未压缩 JSON 的 SHA-256；COS 上传的是同一 JSON 经 gzip 压缩后的字节。客户端解压后比对哈希 |
| 资源包 | `package_object_key` 记录 COS 的不可变对象键；音频对象键存于 `audio_timeline`，音频与文章包独立下载 |
| SRS | 同用户/词行锁，事务内幂等插入日志和推进当前状态；不信任客户端 box 值 |

---

## 五、逐表定义

### 5.1 `users`

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `bigserial` | PK | |
| `auth_uid` | `varchar(128)` | UNIQUE NOT NULL | Firebase UID / JWT sub |
| `display_name` | `varchar(60)` | NOT NULL | 昵称，不要求真实姓名 |
| `role` | `varchar(16)` | NOT NULL DEFAULT `'student'`，CHECK ∈ student/teacher/admin | 无班级授权，教师仅内容编辑权 |
| `age_band` | `varchar(8)` | CHECK ∈ `'8-11'`/`'12-16'`/`'adult'` | 只存年龄带 |
| `guardian_consent_status` | `varchar(16)` | DEFAULT `'not_required'`，CHECK ∈ not_required/pending/granted/revoked | |
| `consent_at` | `timestamptz` | NULL | |
| `email` | `varchar(255)` | NULL，UNIQUE | 仅教师/管理员需要 |
| `status` | `varchar(16)` | DEFAULT `'active'`，CHECK ∈ active/disabled | |

### 5.2 `courses`

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `varchar(64)` | PK | `course_high_school_01` |
| `title` | `varchar(255)` | NOT NULL | |
| `subtitle` | `varchar(255)` | NULL | |
| `grade_level` | `varchar(32)` | NULL | 高中 / 雅思 |
| `level` | `varchar(16)` | NULL | 难度标 |
| `description` | `text` | NULL | |
| `status` | `varchar(16)` | DEFAULT `'active'` | |

### 5.3 `article_contents` — 唯一文章/教案表

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `article_id` | `varchar(64)` | PK | Article 即教案；学生侧 `content_id` 参照此列 |
| `title` / `subtitle` | `varchar(255)` | title NOT NULL | 目录信息 |
| `article_status` | `varchar(16)` | CHECK draft/reviewed/published/archived | 内容状态；Published 内容普通接口锁定 |
| `schema_version` | `varchar(16)` | NOT NULL DEFAULT `'1.0'` | JSON 结构定义版本，API `schemaVersion`；**取代原 `article_version` 的含混用法** |
| **`publish_version`** | **`bigint`** | NOT NULL DEFAULT 0, CHECK >= 0 | 新增；API `publishVersion`；每次成功发布递增 |
| `revision` | `integer` | NOT NULL DEFAULT 1 | Draft 保存的乐观锁 |
| `article_ast` | `jsonb` | NOT NULL | 正文唯一权威 |
| `structure_mindmap` | `jsonb` | NOT NULL DEFAULT `'{}'` | 文章结构 |
| `audio_timeline` | `jsonb` | NOT NULL DEFAULT `'{}'` | 句子单边界播放时间轴、音频来源及对象键 |
| `difficult_sentences` | `jsonb` | NOT NULL DEFAULT `'[]'` | 难句 |
| `patterns` | `jsonb` | NOT NULL DEFAULT `'[]'` | 本篇句型实例，引用全局 ID |
| `vocab_dictionary` | `jsonb` | NOT NULL DEFAULT `'{}'` | 本课词/短语快照，键为全局 lexicalId |
| `cloze_exercises` | `jsonb` | NOT NULL DEFAULT `'[]'` | 听写填空 |
| `reading_quiz` | `jsonb` | NOT NULL DEFAULT `'[]'` | 阅读测验 |
| **`package_object_key`** | **`varchar(512)`** | NULL | 最新 Published COS 完整 JSON Gzip 文件路径 |
| `content_sha256` | `char(64)` | NULL | 规范化未压缩 Package JSON 哈希 |
| `created_by` | `bigint` | FK → users | 作者 |
| `published_at` | `timestamptz` | NULL | 最近发布时刻 |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL | 审计 |

**状态与写入规则：**

- `draft`：允许按列保存，必须核对 `revision`；`reviewed`：审核冻结，可显式退回 `draft`。
- `published`：不接受普通 `PATCH /article`。微小勘误只允许受控 `correct-and-publish`，先依据 Published 当前内容在内存/临时存储构建候选包、校验并上传不可变 COS 文件，再通过事务和预期 `publish_version` 条件，原子更新八列内容、`package_object_key`、`content_sha256`、`publish_version`、`published_at`，状态保持 Published。失败不得暴露候选文件。旧 COS 文件不得覆盖。
- `archived`：不可编辑，不再作为新学习入口；历史作答与旧包仍按策略保留。
- 初次发布：将 Reviewed 校验后生成包与音频，COS 确认存在，然后事务性写入 Published，`publish_version=1`。再次受控发布 = 旧值+1。
- **约束说明**：`article_status=published` 时允许受控发布命令原子替换，属于专用管理行为，不是普通修改。数据库应限制写权限，仅由受控服务执行；数据库触发器可进一步防护，但不是本次 schema 的默认实现。

**仅字段结构 CHECK 不能代替 Document Schema/跨引用校验**；仍由 `validateContent()` 在发布命令执行。

### 5.4 `course_articles`

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `course_id` | `varchar(64)` | FK → courses，PK 之一 | |
| `article_id` | `varchar(64)` | FK → article_contents，PK 之一 | |
| `order_index` | `integer` | NOT NULL DEFAULT 0 | |
| `stage` | `varchar(32)` | NULL | 单元标签 |
| `is_required` | `boolean` | NOT NULL DEFAULT true | |

索引 `(course_id, order_index)`。同一篇可挂多门课。

### 5.5 `lexical_items`

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `varchar(64)` | PK | 沿用 mock 的 `voc_retention` / `voc_sheer_effort` |
| `kind` | `varchar(16)` | NOT NULL，CHECK ∈ `'word'`/`'phrase'` | 显式类型，禁止按前缀推断 |
| `canonical_form` | `varchar(255)` | NOT NULL | 去重用 |

> 有了下面的 SRS 状态表后，这张表同时承担外键锚点：`user_vocab_state.lexical_id` 与 `vocab_review_logs.lexical_id` 直接引用它，数据库才能拦住"复习了一个不存在的词"。它也保证 `vocab_dictionary` 的键→资源类型有唯一答案，导入时不至于把短语塞进单词表。

### 5.6 `vocabulary`

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `varchar(64)` | PK，FK → lexical_items | |
| `word` / `phonetic` / `pos` | varchar | word NOT NULL | |
| `chinese` / `english_def` / `collocation` / `example_sentence` | text | | |
| `level` | `varchar(32)` | NULL | |
| `audio_url` | `varchar(512)` | NULL | 单词发音 |
| `expansion_json` | `jsonb` | NOT NULL DEFAULT `'{}'` | 形近/近义/词族/搭配 |
| `review_status` | `varchar(24)` | DEFAULT `'AI_DRAFT'`，CHECK ∈ AI_DRAFT/AI_REVIEWED/TEACHER_APPROVED | |
| `revision` | `integer` | DEFAULT 1 | |

### 5.7 `phrases`

字段同构：`id`（PK + FK）、`phrase`、`meaning_zh`、`pattern_note`、`example_sentence`、`expansion_json`、`review_status`、`revision`。

### 5.8 `sentence_patterns`

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `varchar(64)` | PK | 全局唯一，如 `pat_while_contrast` |
| `name` | `varchar(120)` | NULL | |
| `template` | `text` | NOT NULL | 仿写骨架 |
| `example` | `text` | NULL | |
| `grammar_highlight` | `text` | NULL | |
| `review_status` | `varchar(24)` | DEFAULT `'AI_DRAFT'` | |
| `revision` | `integer` | DEFAULT 1 | |

文章内实例（`patternId`、`sourceSentenceId`、`sourceText`、`chineseTranslation`、`practicePrompt`）存在 `article_contents.patterns`。

### 5.9 `user_vocab_state` — SRS 记忆盒当前状态

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `user_id` | `bigint` | FK → users，PK 之一 | |
| `lexical_id` | `varchar(64)` | **FK → lexical_items**，PK 之一 | 真实外键，词不存在直接写不进 |
| `box` | `smallint` | NOT NULL DEFAULT 1，CHECK 1–4 | 1 忘记 / 2 模糊 / 3 认识 / 4 熟知 |
| `mastery` | `varchar(16)` | DEFAULT `'unlearned'`，CHECK ∈ unlearned/learning/mastered | 展示用 |
| `recognition_status` | `varchar(16)` | DEFAULT `'unlearned'` | 最近一次认识状态 |
| `streak` | `integer` | DEFAULT 0 | 连续答对次数 |
| `mistakes` | `integer` | DEFAULT 0 | 累计错误次数 |
| `last_rating` | `varchar(8)` | NULL，CHECK ∈ forgot/hard/good/easy | |
| `last_reviewed_at` | `timestamptz` | NULL | |
| `next_review_at` | `timestamptz` | NULL | 到期时间，索引 |
| `source_article_id` | `varchar(64)` | NULL，FK → article_contents | 首次出现于哪课，仅统计用，不参与唯一性 |
| `revision` | `integer` | DEFAULT 1 | 诊断用 |

主键 `(user_id, lexical_id)`，索引 `(user_id, next_review_at)`、`(user_id, box)`。

**SRS 推进规则（服务端常量，不落库）：**

| rating | box 变化 | 下次间隔 |
|---|---|---|
| `forgot` | → 1 | 10 分钟后当日再练 |
| `hard` | −1（最低 1） | 按新 box |
| `good` | +1（最高 4） | 按新 box |
| `easy` | +2（最高 4） | 按新 box |

间隔表：box1 = 1 天，box2 = 2 天，box3 = 4 天，box4 = 7 天；连续答对跨盒，答错回落。全部集中在一个 `srs.ts`，改算法只动一处。

### 5.10 `vocab_review_logs` — 每次评价（追加，幂等底座）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `bigserial` | PK | |
| `user_id` | `bigint` | FK → users | |
| `lexical_id` | `varchar(64)` | FK → lexical_items | |
| `rating` | `varchar(8)` | NOT NULL，CHECK ∈ 四档 | |
| `box_before` / `box_after` | `smallint` | CHECK 1–4 | 可回放算法 |
| `reviewed_at` | `timestamptz` | NOT NULL | |
| `content_id` | `varchar(64)` | NULL，FK → article_contents | 在哪课复习的 |
| `source` | `varchar(16)` | DEFAULT `'review'`，CHECK ∈ review/vocab_card/quiz | 触发场景 |
| `client_event_id` | `varchar(64)` | NOT NULL | 幂等键 |

唯一 `(user_id, client_event_id)`，索引 `(user_id, lexical_id, reviewed_at DESC)`。

**为什么状态表之外还必须有这张表**：离线端会把同一个 rating 乱序重放。只靠状态表的"最后一次"判断不了是否已计入；有事件日志才能"插入成功 → 推进状态，插入冲突 → 跳过"，同时支持错题复盘、算法调参与学习报告。

---

## 六、三张学生活动表：一次尝试一行、提交即锁定

**V3.3 替换 V3.2 的“一槽位永远一行”。** 单次 Attempt 由唯一 `submission_id` 标识，`draft → submitted` 在同一行转换；学生重做时创建新的 `submission_id` 与 `attempt_no`，已提交行不回退、不覆盖。

共用字段：`submission_id uuid PRIMARY KEY`（支持设备离线生成）、`user_id bigint`、`content_id varchar(64)`、`attempt_no integer >= 1`、`content_publish_version bigint`（开始答题时使用的已发布教案版本）、`status draft/submitted`、`revision integer >= 1`、`created_at`、`updated_at`、`submitted_at`（submitted 时非空）。

### 6.1 `practice_attempts`

- `activity_type varchar(24)`：`reading_quiz` / `cloze_fill` / `cloze_spell`
- `activity_ref varchar(64)`：本篇内稳定的题组/活动实例 ID，不能用每次随机值代替
- `answer_json jsonb`：结构如 `{attemptSchemaVersion?:1, answers:[{questionId, answer, correct?}]}`；答题结构允许变动，服务端验证
- `score numeric(6,2)`、`max_score numeric(6,2)`、`duration_ms integer`
- `UNIQUE (user_id, content_id, activity_type, activity_ref, attempt_no)`
- 部分唯一索引 `(user_id,content_id,activity_type,activity_ref) WHERE status='draft'`，限制一项活动同一时刻最多一个开放草稿

### 6.2 `pattern_submissions`

- `pattern_id varchar(64) REFERENCES sentence_patterns(id)`：全局句型资源
- `activity_ref varchar(64)`：本 Article 内练习实例 ID；不同任务允许引用同一 `pattern_id`
- `source_sentence_id varchar(64)`：AST 句子 ID，发布/写入时应用校验
- `content_json jsonb`：仿写文本及用户自评；`ai_feedback_json jsonb`、`score numeric(5,2)`
- `UNIQUE (user_id, content_id, activity_ref, attempt_no)`，且同任务只有一个 Draft（部分唯一索引）

### 6.3 `writing_submissions`

- `task_ref varchar(64)`：段落、整篇写作等固定任务 ID
- `content_json jsonb`：学生写作的结构化正文；`word_count integer`、`ai_feedback_json jsonb`、`score numeric(5,2)`
- `UNIQUE (user_id, content_id, task_ref, attempt_no)`，且同任务只有一个 Draft（部分唯一索引）

### 6.4 写入与离线规则

1. 客户端第一次开始一项练习时创建 `submission_id`（UUID），服务端在该任务槽位事务中分配 `attempt_no`。离线端可提前创建 UUID，`attempt_no` 在线同步确定；离线临时顺序只作 UI 显示，不当成数据库最终序号。
2. Draft 可自动保存，必须携带 `expectedRevision`；服务端条件更新 `status='draft' AND revision=...`，并使 `revision+1`。冲突返回 409，不覆写更晚草稿。
3. 提交时将当前行 `status` 改为 `submitted`，冻结原答案与时间；重复提交相同 `submission_id` 应返回现有提交，**不得新增行**。
4. 重做生成全新的 `submission_id` 与新的 `attempt_no`；旧行永远保持 Submitted，不再需要 `history_json/submit_count/last_client_event_id`。
5. 已提交后异步 AI 反馈允许仅更新 `ai_feedback_json/score`，不得更改学生原始作答。建议以服务端服务账号写入并记录反馈生成时间。
6. 学生内容引用 `content_id` + `content_publish_version`，避免新版题目直接重评旧作答；需要严谨复核时读取留存的旧 COS Package。

> 注意：`submission_id` 是每次尝试的幂等标识，不应因网络重试重新生成。跨设备并发新建尝试时服务端应在事务/唯一约束下顺序分配 `attempt_no` 并执行重试。

---

## 七、`alignment_jobs` — 仅记录预处理任务，不直接改 Published 内容

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | `varchar(64)` PK | Audio Worker 任务 ID |
| `article_id` | `varchar(64)` FK | 所属 Article |
| `status` | `varchar(16)` | queued/processing/succeeded/failed |
| `provider` | `varchar(64)` | faster-whisper / WhisperX / MFA 等 |
| `attempt_count` | integer | 重试次数 |
| `source_article_revision` | integer | 创建任务时 Draft `revision` |
| `source_audio_sha256` | char(64) | 任务音频哈希 |
| `result_file_key` | varchar(512) | 原始双边界对齐文件位置（可暂存本地或对象存储） |
| `error_message` | text | 错误原因 |
| `started_at` / `finished_at` | timestamptz | 执行时间 |

处理流程：Python 音频对齐产出 `[{sentenceId,startMs,endMs}]`，**原始结果作为中间文件保存**；教师在审核工具试听并修改边界；导入 `article_contents.audio_timeline` 时仅保留每句 `startMs` 与音轨元信息。导入只对 Draft 文章进行，需检查源音频 Hash、句子 ID 和 `source_article_revision`，失败不覆盖；Reviewed/Published 不准由 Worker 直接写回。

---

## 八、核心流程与 API 契约

### 8.1 正文先显示、Package 与音频异步

- **有客户端本地完整缓存**：立刻显示其 `article_ast`；异步调用 `GET /api/articles/{id}/manifest` 比对 `publishVersion`。若新值更大，下载并校验新 Package，完成当前练习后才切换，避免混用。
- **无缓存**：`GET /api/articles/{id}/ast` 快速返回 `articleId`、`schemaVersion`、`publishVersion`、`article_ast`；马上渲染正文。同时 `GET /api/articles/{id}/package` 获取其余资源及同版本 AST；音频文件可独立 Range 播放/后台缓存。
- 所有 Package/AST 应可请求固定版本：若 `/ast` 得到 `publishVersion=N`，Package 必须也是 N；如果期间发布更正，则重试或提示新版，不能混合 N 和 N+1 的节点、时间轴。
- API 不暴露数据库来源；Package 可来自 COS/CDN（HTTP 302/有时效的签名 URL）、Redis（全包缓存）或 PostgreSQL（当前行合包）；权限检查统一由 NestJS 完成。首次发布默认推荐 COS。

### 8.2 发布 Article

`Draft → Reviewed → 发布构建（8 JSONB + 共享资源快照）→ Canonical JSON → SHA256 → Gzip → 上传 COS Package → 验证音频文件 → 事务切换 Published + publish_version=1`。

微更正需独立权限接口 `POST /api/articles/{id}/correct-and-publish`：以当前 Published 版本构造候选，验证后上传新 Object Key（不得覆盖旧 Key），最后在同一事务中条件核对旧 `publish_version` 并更新 8 JSONB、版本号、Hash、COS Key 和发布时刻；Published 不进入可编辑状态。失败仍展示旧版本。

### 8.3 三种学生 Attempt

`POST /attempts` 创建 Draft（稳定 submissionId）→ `PUT /attempts/{submissionId}` 带 revision 保存 → `POST /attempts/{submissionId}/submit` 提交；再次作答新建 Attempt。历史独立行按 `submitted_at` 和 `attempt_no` 排序。

### 8.4 生词 SRS（事务内锁定）

1. 在事务中 `INSERT ... ON CONFLICT DO NOTHING` 创建 `user_vocab_state` 初始行。
2. `SELECT box ... FOR UPDATE` 锁定 `(user_id,lexical_id)` 当前状态。
3. 检查 `(user_id,client_event_id)` 是否已存在；若存在直接返回已处理结果。
4. 根据锁定后最新状态、rating 和明确的离线事件策略计算 box/下次复习时间。
5. `INSERT vocab_review_logs`（唯一键确保幂等），仅插入成功才 `UPDATE user_vocab_state`；两步同一事务提交。
6. 锁只作用于该学生的该词。离线旧事件不得基于过时 Box 覆写新状态，冲突时需选择服务端处理时间策略或拒绝过期事件并告知客户端。

### 8.5 音频审核/导入

Python 文件记录全部 `startMs/endMs`。教师逐句试听修改，审核通过后导入单边界序列：第 1 句播放起点取其实际 `startMs`，**第 i+1 句的 `startMs` 优先取上一句经审核的 `endMs`**（边界取在句间停顿或可接受的音频交接处）。最终 `endMs` 为下一句 `startMs`，末句以 `durationMs` 结束。必须验证严格递增、区间非零、对应同一音频哈希。

---

## 九、JSONB 数据结构定义及校验

### 9.1 八个字段的正式数据契约

| 字段 | 兼容 AI Studio Mock 的结构（仅突出关键字段） |
|---|---|
| `article_ast` | `{schemaVersion, articleId, title, content:[{type:'paragraph',id,structureRole,content:[{type:'sentence',id,audioSegmentKey,content:[{type:'text',text,marks:[{type,instanceId,ref}]}]}]}]}` |
| `structure_mindmap` | `{type:'argument_structure',root:{id,role,label,paragraphRefs[],children[]}}` |
| `audio_timeline` | `{audioAssetId,sourceFile,audioObjectKey,audioSha256,durationMs,status,method,cues:[{sentenceId,segmentKey,startMs}]}` |
| `difficult_sentences` | `[{id,sentenceId,text,translation,highlight,notes,detailHtmlView}]` |
| `patterns` | `[{patternId,sourceSentenceId,sourceText,chineseTranslation,practicePrompt,reviewStatus,activityRef?}]` |
| `vocab_dictionary` | `{[lexical_id]:{word,phonetic,pos,chinese,englishDef,collocation,exampleSentence,level,expansion}}` |
| `cloze_exercises` | `[{id,sentenceId,word,blankIndex,hint,options[]}]` |
| `reading_quiz` | `[{id,questionType,stem,options[],answer,evidenceSentenceId,explanation}]` |

`schemaVersion` **只作为一个契约版本**，不需要另外的 packageSchemaVersion；物理列 `schema_version` 与 AST 中的值一致。Published 教案的 `publishVersion` 在 API 包装元数据中返回，可由 `article_contents.publish_version` 得到，不必复制进每一个 JSONB 节点。

### 9.2 Audio Timeline 的两个阶段（必须区分）

Python 对齐中间产物：

```json
{"audioSha256":"...","durationMs":218070,"segments":[{"sentenceId":"s001","startMs":520,"endMs":3900},{"sentenceId":"s002","startMs":4180,"endMs":8200}]}
```

导入前教师审核后的学生端 `audio_timeline`（*示例时间不代表已真实对齐*）：

```json
{"audioAssetId":"audio_methods_01","audioObjectKey":"articles/methods-over-effort/audio.mp3","audioSha256":"...","durationMs":218070,"status":"APPROVED","cues":[{"sentenceId":"s001","segmentKey":"seg001","startMs":520},{"sentenceId":"s002","segmentKey":"seg002","startMs":3900},{"sentenceId":"s003","segmentKey":"seg003","startMs":8200}]}
```

**边界算法**：本句结束时间为下一 Cue 的 `startMs`；从 Python 结果中将 `endMs(S_i)` 作为导入的 `startMs(S_{i+1})`。首句取其真实 `startMs`；最后一句结束默认 `durationMs`。如果相邻句有重叠朗读/极短重叠，边界必须先经教师校对为单调序列，不能直接拷贝造成时间逆序；句间静音会归入后一段或前一段，属于 UX 取舍。若没有完整的后续句子 Cue，禁止发布 `APPROVED`。

**与既有 Mock 兼容**：前端统一 `normalizeTimeline()`，若旧 Mock cue 包含 `endMs`，在导入时读取但不作为新版持久字段；播放器 `getEndMs(i) = cues[i+1]?.startMs ?? durationMs`。不应静默修改已发布旧包中的原始时间数据。

### 9.3 发布前的校验清单

1. 段落/句子 Node ID 在当前 Article 唯一，文章可提取的纯文本不丢失。
2. `vocab/phrase/pattern` Mark `ref` 存在且类型匹配；`vocab_dictionary` 引用的词条可解析。
3. Structure 的 `paragraphRefs` 引用存在。
4. 难句 `sentenceId` 和英文纯文本与 AST 一致。
5. `patterns` 的 `patternId/sourceSentenceId` 与全局表、AST 一致；`activityRef` 在本篇唯一。
6. 听写/阅读题目的 `sentenceId` 和题目引用合法。
7. `audio_timeline.cues` 与 AST Sentence ID 一一对应（需要同步的句子）；`segmentKey` 一致，`startMs` 严格递增且 < `durationMs`。
8. `status=APPROVED` 时 `audioSha256` 与实际文件一致，正式 Package 与音频文件已可获取。
9. `schema_version` 和 AST `schemaVersion` 一致，`title` 与 AST 题名一致。
10. Package 使用规范化 JSON，`content_sha256` 与压缩前字节一致；COS Gzip 与签名访问、内容编码经过验证。
11. `publish_version` 只在发布成功时增加，初次为 1；Cos 对象键不可覆盖。

校验集中在共享 `packages/content-schema` 的 `validateContent()` 和 `normalizeTimeline()`；数据库端只检查 JSONB 类型、主键、唯一和状态约束。

---

## 十、接受的边界和成本

| 选择 | 收益 | 已知代价或处理方式 |
|---|---|---|
| 一篇文章一行且不建版本表 | 管理与读取最简单 | `Published` 禁止直接 PATCH；修正只能走受控发布替换或复制新 Article。旧 COS 包按策略保留但 DB 只存最新当前版 |
| 8 JSONB，不另存 `package_json` | 教师按功能面板更新清楚，无重复大对象 | 发布时 Builder 把八列合并，构建失败旧发布保持不变 |
| 两个主要 COS 对象 | 缓存/下载简单 | 词汇发音、图片等可作为独立公共媒体，不要求塞进两个对象 |
| Attempt 一次一行 | 历史天然留存、可比较修订 | 比原单行模型多一些历史记录但无需历史 JSON 数组 |
| 一个 SchemaVersion + publishVersion | 清晰分离格式与发布更替 | 格式不兼容时由客户端最低版本策略控制；移动端旧字段忽略与缺失默认要测试 |
| 句子单边界音轨 | 审核只调一个句间切点 | 不能准确区分纯朗读和句间静音；如需独立切音，Worker 可保留精细结果 |
| 阅读进度只保存在客户端 | 更少后端事务 | 不支持跨设备续读；后续可增加表 |
| 无班级组织 | 开发范围可控 | 暂无班级作业或教学报表 |

---

## 十一、后续待定与触发条件

| 功能 | 触发条件 | 建议后续方案 |
|---|---|---|
| 跨设备阅读进度 | 用户明确需要 | `user_article_progress` |
| 班级、选课、作业 | 学校/教师协作需求 | 加关系表，不改变 Article AST |
| 多音轨 | 需要多口音/角色/音频版本 | 建立 Audio Asset 独立资源管理 |
| 持久化未发布修订草稿 | Published 经常需要勘误且要多轮审核 | 增加受控临时修订库/文章编辑工作流；当前受控修正只处理小更正 |
| 长期精确还原旧教案 | 要求多年追溯/撤销发布 | 引入修订历史表或保留可访问的 COS 历史包目录 |
| 更多音频可视化工具 | 要求音素级或逐词切割 | 保留 Python 对齐中间文件，不改变学生端简版 Timeline |
| 复杂 SRS | 基础 4 盒效果不足 | 利用 review logs 调整算法（可迁移 FSRS） |

---

## 十二、给 Codex / AI Studio 的实现硬约束

1. 保留 14 张表与 Article = Lesson；不建独立 `lessons`、Article 版本表、`article_packages`、Paragraph 或 Sentence 表。
2. `schema_version` / `schemaVersion` 仅用于 JSON 结构契约。**`publish_version` / `publishVersion` 是新增的单调递增正整数**；替换 V3.2 把 `article_version` 当缓存键的规则；如前端存在同名字段，提供兼容映射，禁止双重含义。
3. `Published` 不允许普通字段编辑；微小勘误的受控发布命令必须校验、上传新 Gzip 包、比较原版本并原子更新 Published 当前指针；任何失败不得暴露未准备好的包。
4. 两个 COS 主体文件：`article-package.json.gz` 和一条完整 MP3/AAC。文内词/短语发音可以是全局公共音频资源。
5. 首屏加载只依赖缓存 AST 或 `/ast`，其余教案与音频异步；`publishVersion` 不一致不得合并。
6. 学生三张活动表每次尝试一行，`submission_id UUID` 唯一，`attempt_no` 按任务递增，`draft → submitted`，再次作答新建记录，禁止覆盖 Submitted；按 `revision` 保护 Draft。
7. `pattern_id` 是全球知识资源标识，`activity_ref` 是本篇练习实例标识。唯一槽位包含 `activity_ref`，不要只以 `pattern_id` 唯一。
8. SRS 必须先锁定 `(user_id,lexical_id)` 状态行，事务内检查 `client_event_id`、插入日志、更新 Box；事件重复不得二次推进。
9. Python Worker 产出 `startMs/endMs` 原始文件；教师审核后导入时间轴只保存 `startMs`，优先采用上一句的 `endMs` 作为下一句 `startMs`；播放器用相邻切点推导 end。
10. 音频对齐任务须带源音轨 Hash 与 Draft Revision，绝不直接覆盖 Published。
11. AI Studio Mock 的语义和字段尽量不变；通过 `MockRepository → ApiRepository` 异步替换，新增兼容适配器而非重写 React 组件。
12. JSONB 存储校验与引用检查必须执行；SQL 约束也必须落入迁移，不能只靠 TS 类型。

## 十三、DDL 与验证范围

`schema_v3_3.sql` 为新数据库初始化草案，包含 14 张表、外键、CHECK、B-tree 索引、三活动表按 Draft 的部分唯一索引，以及发布元信息。**尚未对实际 PostgreSQL 实例执行迁移/回归测试**。对已有 V3.2 数据库，尤其三张活动表和版本字段，需要专门迁移计划，不可直接对生产库运行初始化 DDL。
