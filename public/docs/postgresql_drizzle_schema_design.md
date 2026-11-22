# English Alive Tutor — 核心数据库表结构设计文案（`article_contents` 聚合文档模型）

> **技术栈**：PostgreSQL + Drizzle ORM (`drizzle-orm/pg-core`) + NestJS  
> **前端契约基线**：1:1 映射前端 `/src/data/mock/` 下全部 **8 份核心教案 JSON**  
> **设计理念**：以 **`article_contents`** 为教案核心聚合表（8 个 `JSONB` 列承接完整教案包），辅以 `lessons` 课程目录表、`users` 用户表以及学生学习进度/作业提交表，兼顾 **“一次查询秒级加载整课 + Capacitor 离线同步 + 关系型用户状态追踪”**。

---

## 一、 架构共识与核心优势

将一篇文章（一个课时）的全部教案资产收敛至 `article_contents` 单行 `JSONB` 聚合存储，非常契合本系统的教学与产品形态：

1. **零转换成本（1:1 同构映射）**：
   前端 `MockRepository` 当前消费的 8 个核心 JSON 文件，直接对应 `article_contents` 的 8 个 `JSONB` 字段。后端仅需一条 `SELECT` 查询即可打包返回完整课时数据包，前端组件几乎 **0 重构**。
2. **强事务一致性（原子级教案治理）**：
   当教师或 AI 在教案工作台修改正文句子（`article_ast`）时，可在同一个数据库事务中同步联动校验音频时间轴（`audio_timeline`）、听力留白（`cloze_exercises`）与阅读测验（`reading_quiz`）的 `sentenceId` 引用完整性，避免多表碎片化更新导致的数据不同步。
3. **极致的端侧性能与离线友好**：
   iPadOS / Android Capacitor 客户端打开课时时，一次 HTTP 请求（或对比 `article_version` / `updated_at` 增量缓存）即可把整课离线落盘，配合音频本地存储实现零延迟点击发声。

---

## 二、 ER 实体关系图

```mermaid
erDiagram
    courses ||--o{ lessons : "contains"
    lessons ||--|| article_contents : "1:1 / versioned bundle"
    users ||--o{ teacher_private_lessons : "owns private difficult_sentences"
    lessons ||--o{ teacher_private_lessons : "overrides per teacher"
    lessons ||--o{ alignment_jobs : "runs python ASR job"
    users ||--o{ user_vocab_progress : "tracks SRS memory"
    lessons ||--o{ user_practice_submissions : "records answers/drafts"
    users ||--o{ user_practice_submissions : "submits"
```

---

## 三、 核心教案主表：`article_contents`（含 8 大 `JSONB` 教案资产列）

| 字段名 | PostgreSQL 类型 | 约束 / 默认值 | 对应 Mock 文件 & 业务含义 |
| :--- | :--- | :--- | :--- |
| `id` | `bigserial` | `PRIMARY KEY` | 自增主键 |
| `article_id` | `varchar(64)` | `UNIQUE NOT NULL FK -> lessons.id` | 关联课时/文章唯一标识（如 `methods-over-effort`） |
| `article_version` | `varchar(64)` | `NOT NULL DEFAULT 'v1.0'` | 教案内容版本号（如 `draft-audio-revision-v1.1`），供端侧离线缓存校验 |
| `article_ast` | **`jsonb`** | `NOT NULL` | 对应 `article_ast_mock.json`：含 `content: [{ id, structureRole, content: [sentenceNodes] }]` |
| `audio_timeline` | **`jsonb`** | `NOT NULL` | 对应 `audio_timeline_mock.json`：含 `durationMs`, `status`, `cues: [{ sentenceId, segmentKey, text, startMs, endMs }]`（**建 GIN 索引**） |
| `structure_mindmap` | **`jsonb`** | `NOT NULL` | 对应 `structure_mock.json`：记录 Stage 1~4“总—分—深—总”树形论证结构 |
| `difficult_sentences` | **`jsonb`** | `NOT NULL DEFAULT '[]'` | 对应 `difficult_sentences_mock.json`：保存基线难句列表、`detailHtmlView` SVG 三层剖析图与阅读法说明 |
| `patterns` | **`jsonb`** | `NOT NULL DEFAULT '[]'` | 对应 `pattern_mock.json`：保存 A 类典型句型、语法骨架与仿写模板 |
| `vocab_dictionary` | **`jsonb`** | `NOT NULL DEFAULT '{}'` | 对应 `vocab_mock.json`：保存本课关联的 38 个核心生词/短语、音标、例句与拓展词族 |
| `cloze_exercises` | **`jsonb`** | `NOT NULL DEFAULT '[]'` | **【新增】**对应 `cloze_mock.json`：听力练习“填空/拼写”共用的挖空词、音标提示及备选干扰项池 |
| `reading_quiz` | **`jsonb`** | `NOT NULL DEFAULT '[]'` | **【新增】**对应 `reading_quiz_mock.json`：阅读精读“阅读测验”题目、A~D 选项、标准答案、原文依据索引与解析 |
| `updated_at` | `timestamp` | `NOT NULL DEFAULT now()` | 教案最近更新时间 |

### 设计细节建议（落地微调说明）
1. **GIN 索引优化**：为 `audio_timeline`、`vocab_dictionary` 等 `JSONB` 字段建立 `GIN (jsonb_path_ops)` 索引，后续如需按词条或句号检索仍可毫秒级响应。
2. **局部列更新，避免并发覆盖**：教案工作台微调音频时间轴时，NestJS 接口只 `UPDATE article_contents SET audio_timeline = $1, updated_at = now() WHERE article_id = $2`，不覆盖其他教案字段。
3. **版本演进预留**：当前用 `article_id UNIQUE` 最为简洁；若后续需要保留“线上已发布版 + 教师草稿版”双版本共存，只需将约束改为 `UNIQUE (article_id, article_version)` 并由 `lessons.published_version` 指向正式版即可。

---

## 四、 配套支撑表结构（课程目录 / 私有教案覆盖 / 用户学习状态）

### 1. `courses` & `lessons`（课程与课时目录表）
* **`courses`**
  * `id`: `varchar(64)` PK
  * `title`: `varchar(255)` NOT NULL
  * `grade_level`: `varchar(32)`（如 `高中`、`雅思`）
  * `created_at`: `timestamp` DEFAULT `now()`
* **`lessons`**（`article_contents.article_id` 的外键引用主表）
  * `id`: `varchar(64)` PK（如 `methods-over-effort`）
  * `course_id`: `varchar(64)` FK &rarr; `courses.id`
  * `title`: `varchar(255)` NOT NULL（`Methods over Effort`）
  * `order_index`: `integer` DEFAULT `0`
  * `status`: `varchar(20)` DEFAULT `'draft'`（`'draft' | 'reviewed' | 'published'`）
  * `audio_url`: `varchar(512)`（音频存储地址）
  * `published_version`: `varchar(64)`（当前发布版本号）
  * `created_at`: `timestamp` DEFAULT `now()`

### 2. `teacher_private_lessons`（文章私有教案扩展表 · 可选但强烈推荐）
> **呼应“将 `difficult_sentences` 看成这篇文章的私有教案”**：
> `article_contents.difficult_sentences` 作为课程默认基准教案；当系统支持**多教师独立备课**时，每位老师对本篇文章定制的私人难句笔记与 `detailHtmlView` 单独存放在本表，下发教案时按登录教师或所属班级合并/覆盖 `difficult_sentences` 字段。

* `id`: `bigserial` PK
* `article_id`: `varchar(64)` NOT NULL FK &rarr; `lessons.id`
* `owner_user_id`: `integer` NOT NULL FK &rarr; `users.id`
* `visibility`: `varchar(20)` NOT NULL DEFAULT `'private'`（`'private'` | `'class_authorized'` | `'public'`）
* `difficult_sentences`: **`jsonb`** NOT NULL（同 `difficult_sentences_mock.json` 结构）
* `updated_at`: `timestamp` DEFAULT `now()`
* **唯一约束**：`UNIQUE (article_id, owner_user_id)`

### 3. `alignment_jobs`（Python `faster-whisper` 音频对齐异步任务表）
* `id`: `varchar(64)` PK（Task ID）
* `article_id`: `varchar(64)` NOT NULL FK &rarr; `lessons.id`
* `status`: `varchar(20)` NOT NULL DEFAULT `'queued'`（`'queued' | 'processing' | 'succeeded' | 'failed'`）
* `provider`: `varchar(64)` DEFAULT `'faster-whisper-vad-v1'`
* `error_message`: `text`
* `created_at` / `finished_at`: `timestamp`

### 4. `users`（用户与角色表）
* `id`: `serial` PK
* `uid`: `varchar(128)` UNIQUE NOT NULL（Firebase Auth UID / 认证唯一标识）
* `email`: `varchar(255)` NOT NULL
* `display_name`: `varchar(100)`
* `role`: `varchar(20)` NOT NULL DEFAULT `'student'`（`'student' | 'teacher' | 'admin'`）
* `created_at`: `timestamp` DEFAULT `now()`

### 5. `user_vocab_progress`（学生生词记忆曲线进度表）
* `id`: `serial` PK
* `user_id`: `integer` NOT NULL FK &rarr; `users.id`
* `article_id`: `varchar(64)` NOT NULL FK &rarr; `lessons.id`
* `vocab_id`: `varchar(64)` NOT NULL（对应 `vocab_dictionary` 里的 key，如 `voc_retention`）
* `box`: `smallint` NOT NULL DEFAULT `1`（1: 忘记, 2: 模糊, 3: 认识, 4: 熟知）
* `status`: `varchar(20)` NOT NULL DEFAULT `'unlearned'`
* `recognition_status`: `varchar(20)` NOT NULL DEFAULT `'unlearned'`
* `recognition_label`: `varchar(50)`
* `last_rating`: `varchar(20)`（`'forgot' | 'hard' | 'good' | 'easy'`）
* `streak`: `integer` NOT NULL DEFAULT `0`
* `mistakes`: `integer` NOT NULL DEFAULT `0`
* `last_reviewed_at`: `bigint`
* `next_review_at`: `bigint`
* **唯一约束**：`UNIQUE (user_id, vocab_id)`

### 6. `user_practice_submissions`（学生听力、阅读测验、仿写与写作草稿表）
* `id`: `serial` PK
* `user_id`: `integer` NOT NULL FK &rarr; `users.id`
* `article_id`: `varchar(64)` NOT NULL FK &rarr; `lessons.id`
* `practice_type`: `varchar(32)` NOT NULL（`'reading_quiz' | 'cloze_fill' | 'cloze_spell' | 'pattern_draft' | 'structure_draft'`）
* `ref_key`: `varchar(64)` NOT NULL（如 `'quiz_latest'`、`'pattern_01'`、`'essay_draft'`）
* `payload`: **`jsonb`** NOT NULL（作答详情 / 错题 / 作文草稿 JSON）
* `score`: `integer`
* `updated_at`: `timestamp` DEFAULT `now()`
* **唯一约束**：`UNIQUE (user_id, article_id, practice_type, ref_key)`

---

## 五、 Drizzle ORM Schema 完整参考代码（`src/db/schema.ts`）

```typescript
import {
  pgTable,
  bigserial,
  serial,
  varchar,
  text,
  integer,
  smallint,
  bigint,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

// ==========================================
// 1. 用户与角色表
// ==========================================
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: varchar('uid', { length: 128 }).notNull().unique(),
  email: varchar('email', { length: 255 }).notNull(),
  displayName: varchar('display_name', { length: 100 }),
  role: varchar('role', { length: 20 }).notNull().default('student'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// ==========================================
// 2. 课程与课时目录表
// ==========================================
export const courses = pgTable('courses', {
  id: varchar('id', { length: 64 }).primaryKey(),
  title: varchar('title', { length: 255 }).notNull(),
  gradeLevel: varchar('grade_level', { length: 32 }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const lessons = pgTable('lessons', {
  id: varchar('id', { length: 64 }).primaryKey(),
  courseId: varchar('course_id', { length: 64 }).references(() => courses.id),
  title: varchar('title', { length: 255 }).notNull(),
  orderIndex: integer('order_index').notNull().default(0),
  status: varchar('status', { length: 20 }).notNull().default('draft'), // 'draft' | 'reviewed' | 'published'
  audioUrl: varchar('audio_url', { length: 512 }),
  publishedVersion: varchar('published_version', { length: 64 }).default('v1.0'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// ==========================================
// 3. 核心教案聚合资源表 (article_contents)
//    1:1 映射前端 8 份 Mock JSON 数据包
// ==========================================
export const articleContents = pgTable(
  'article_contents',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    articleId: varchar('article_id', { length: 64 })
      .notNull()
      .unique()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    articleVersion: varchar('article_version', { length: 64 }).notNull().default('v1.0'),
    articleAst: jsonb('article_ast').notNull(),             // 对应 article_ast_mock.json
    audioTimeline: jsonb('audio_timeline').notNull(),       // 对应 audio_timeline_mock.json
    structureMindmap: jsonb('structure_mindmap').notNull(), // 对应 structure_mock.json
    difficultSentences: jsonb('difficult_sentences').notNull().default([]), // 对应 difficult_sentences_mock.json
    patterns: jsonb('patterns').notNull().default([]),      // 对应 pattern_mock.json
    vocabDictionary: jsonb('vocab_dictionary').notNull().default({}), // 对应 vocab_mock.json
    clozeExercises: jsonb('cloze_exercises').notNull().default([]),   // 对应 cloze_mock.json
    readingQuiz: jsonb('reading_quiz').notNull().default([]),         // 对应 reading_quiz_mock.json
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('idx_article_contents_timeline_gin').using('gin', table.audioTimeline),
  ],
);

// ==========================================
// 4. 教师私有难句教案覆盖表 (支持多教师独立备课)
// ==========================================
export const teacherPrivateLessons = pgTable(
  'teacher_private_lessons',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    articleId: varchar('article_id', { length: 64 })
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    ownerUserId: integer('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    visibility: varchar('visibility', { length: 20 }).notNull().default('private'), // 'private' | 'class_authorized' | 'public'
    difficultSentences: jsonb('difficult_sentences').notNull().default([]),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_teacher_private_article_owner').on(table.articleId, table.ownerUserId),
  ],
);

// ==========================================
// 5. Python 音频对齐异步任务表
// ==========================================
export const alignmentJobs = pgTable('alignment_jobs', {
  id: varchar('id', { length: 64 }).primaryKey(),
  articleId: varchar('article_id', { length: 64 })
    .notNull()
    .references(() => lessons.id, { onDelete: 'cascade' }),
  status: varchar('status', { length: 20 }).notNull().default('queued'),
  provider: varchar('provider', { length: 64 }).default('faster-whisper-vad-v1'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  finishedAt: timestamp('finished_at'),
});

// ==========================================
// 6. 学生学习进度与练习提交表
// ==========================================
export const userVocabProgress = pgTable(
  'user_vocab_progress',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    articleId: varchar('article_id', { length: 64 })
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    vocabId: varchar('vocab_id', { length: 64 }).notNull(),
    box: smallint('box').notNull().default(1),
    status: varchar('status', { length: 20 }).notNull().default('unlearned'),
    recognitionStatus: varchar('recognition_status', { length: 20 }).notNull().default('unlearned'),
    recognitionLabel: varchar('recognition_label', { length: 50 }),
    lastRating: varchar('last_rating', { length: 20 }),
    streak: integer('streak').notNull().default(0),
    mistakes: integer('mistakes').notNull().default(0),
    lastReviewedAt: bigint('last_reviewed_at', { mode: 'number' }),
    nextReviewAt: bigint('next_review_at', { mode: 'number' }),
  },
  (table) => [uniqueIndex('uq_user_vocab').on(table.userId, table.vocabId)],
);

export const userPracticeSubmissions = pgTable(
  'user_practice_submissions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    articleId: varchar('article_id', { length: 64 })
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    practiceType: varchar('practice_type', { length: 32 }).notNull(), // 'reading_quiz' | 'cloze_fill' | 'cloze_spell' | 'pattern_draft' | 'structure_draft'
    refKey: varchar('ref_key', { length: 64 }).notNull(),
    payload: jsonb('payload').notNull(),
    score: integer('score'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_user_article_practice').on(
      table.userId,
      table.articleId,
      table.practiceType,
      table.refKey,
    ),
  ],
);
```

---

## 六、 推荐 NestJS API 接口契约一览

| 接口方法 & 路径 | 职责说明 | 对应读写表 |
| :--- | :--- | :--- |
| `GET /api/v1/lessons/:articleId/bundle` | **学生端核心接口**：一次查询下发该课时的全部 8 份教案 JSON（若有授权教师私有难句教案则自动合并） | `lessons` + `article_contents` + `teacher_private_lessons` |
| `PATCH /api/v1/admin/lessons/:articleId/timeline` | **教案编辑端**：局部更新 `audio_timeline` JSONB，实时保存教师微调的起止毫秒 | `article_contents.audio_timeline` |
| `PUT /api/v1/admin/lessons/:articleId/private-difficult` | **私有教案保存**：仅更新当前教师的难句精解与 SVG 图解，不污染课程主包 | `teacher_private_lessons` |
| `POST /api/v1/admin/lessons/:articleId/align-audio` | **Python 微服务接入**：发起 `faster-whisper` 自动对齐任务，完成后写回 `audio_timeline` | `alignment_jobs` + `article_contents` |
| `POST /api/v1/progress/vocab` | **复习闪 / 词卡**：持久化艾宾浩斯遗忘盒进度 | `user_vocab_progress` |
| `PUT /api/v1/practice/submissions` | **阅读测验 / 听力 / 仿写**：持久化答题得分与四段写作草稿 | `user_practice_submissions` |
