# EAT 综合训练（单项填空 & 完形填空）后端数据表与 API 设计方案

> **交付对象**：`https://ihotelcloud.cn/eat` NestJS + PostgreSQL 主后端工程  
> **版本定位**：V1.1（对齐 `src/contracts/backend/clozeSchema.ts`、`src/contracts/backend/trainingApiSchema.ts`、`src/services/trainingService.ts` 与 `server/trainingRouter.ts`）  
> **适用范围**：`综合训练` 频道下的 **单项填空**、**完形填空（三阶段引导教练）**、**K/C/D 三维度薄弱诊断**、**1/3/7/15/30 天单空级 SRS 错题调度**，以及后续 **AI 教师辅助出题与质检入库**。

---

## 一、总体架构与既有规范对齐

1. **鉴权与账号体系**
   - 完全沿用现有 `x-eat-auth-uid` 请求头解析登录态（`actor.authUid`、`actor.role ∈ {'student','teacher','admin'}`）。
   - 所有学生端读/写接口从当前认证主体 `actor.authUid` 获取 `user_uid`，禁止客户端伪造传参越权读取他人作答与诊断数据。
   - 发布题库写入接口（`POST /api/training/passages`、`POST /api/training/single-choice`）限定 `teacher` / `admin` 角色访问，非授权角色返回 `403 Forbidden`。
2. **统一响应与错误语义**
   - 正常返回统一使用 `camelCase` JSON；错误响应沿用 NestJS 标准结构 `{ "statusCode": number, "message": string | string[], "error"?: string }`。
   - 幂等与并发冲突（如重复顺延超限、幂等事件冲突）返回 `409 Conflict`；结构化 schema 校验失败返回 `400 Bad Request`。

---

## 二、PostgreSQL 数据库表结构设计（DDL）

共设计 **5 张核心表**（题库 3 张 + 学情流水 1 张 + 单空级 SRS 调度 1 张）。设计上遵循以下两条核心原则：
1. **作答粒度下沉到“单空 / 单题”**，而非只存整篇总分，否则无法支撑线索类型（`C1–C8 / L`）和干扰项（`D1–D6`）统计。
2. **`training_attempt_logs` 冗余存储作答瞬间的 K/C/D 标签快照**，防止教研团队后续修订题目标注时歪曲历史错因统计。

```sql
-- ============================================================================
-- 1. 完形填空篇章主表
-- ============================================================================
CREATE TABLE IF NOT EXISTS training_cloze_passages (
  id                VARCHAR(64) PRIMARY KEY,                  -- 例: 'ZK-NAR-0001'
  grade             VARCHAR(8)  NOT NULL CHECK (grade IN ('J9', 'H3')),
  exam              VARCHAR(16) NOT NULL CHECK (exam IN ('zhongkao', 'gaokao')),
  genre             VARCHAR(24) NOT NULL CHECK (genre IN ('narrative', 'expository', 'argumentative', 'practical')),
  title             VARCHAR(200),
  topic             VARCHAR(200) NOT NULL,
  word_count        INTEGER NOT NULL CHECK (word_count > 0),
  difficulty        SMALLINT NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
  audio_url         TEXT,
  source_json       JSONB NOT NULL,                           -- { "type": "original|ai_generated", "ref": "..." }
  structure_map_json JSONB NOT NULL,                          -- [{ "label": "人物", "value": "..." }, ...]
  target_words_json JSONB NOT NULL DEFAULT '[]'::jsonb,       -- [{ "word": "...", "kind": "phrase|vocab|rare-sense", "zh": "..." }]
  sentences_json    JSONB NOT NULL,                           -- [{ "no": 1, "paragraphNo": 1, "text": "... {{1}} ..." }]
  status            VARCHAR(16) NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
  version           INTEGER NOT NULL DEFAULT 1,
  created_by        VARCHAR(64),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_training_passages_filter
  ON training_cloze_passages (status, grade, genre, updated_at DESC);


-- ============================================================================
-- 2. 完形填空单空标注表（1:N 关联篇章）
-- ============================================================================
CREATE TABLE IF NOT EXISTS training_cloze_blanks (
  id                BIGSERIAL PRIMARY KEY,
  passage_id        VARCHAR(64) NOT NULL REFERENCES training_cloze_passages(id) ON DELETE CASCADE,
  blank_no          SMALLINT NOT NULL CHECK (blank_no >= 1),
  sentence_no       SMALLINT NOT NULL CHECK (sentence_no >= 1),
  options_json      JSONB NOT NULL,                           -- 严格 4 项字符串数组
  correct_index     SMALLINT NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  knowledge_codes   TEXT[] NOT NULL,                          -- 例: ARRAY['K1.3'] (K1.1-K4.6)
  ability_codes     TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  clue_type         VARCHAR(4) NOT NULL CHECK (clue_type IN ('C1','C2','C3','C4','C5','C6','C7','C8','L')),
  knowledge_point   TEXT,                                     -- clue_type='L' 时必填
  evidence_sentence SMALLINT,                                 -- C1-C8 必填真实句号；L 型必须为 NULL
  evidence_scope    VARCHAR(8) CHECK (evidence_scope IN ('same', 'prev', 'next', 'far')),
  distractors_json  JSONB NOT NULL,                           -- 长度 4；correct_index 位置为 null，其余为 D1-D6
  difficulty        SMALLINT NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
  explain_json      JSONB NOT NULL,                           -- { clue, whyCorrect, whyWrong, transfer }
  qa_flag           VARCHAR(32) NOT NULL DEFAULT 'ok',

  UNIQUE (passage_id, blank_no),
  CHECK (
    (clue_type = 'L' AND evidence_sentence IS NULL AND evidence_scope IS NULL AND knowledge_point IS NOT NULL)
    OR
    (clue_type <> 'L' AND evidence_sentence IS NOT NULL AND evidence_scope IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_training_blanks_passage
  ON training_cloze_blanks (passage_id, blank_no);


-- ============================================================================
-- 3. 单项填空题库表
-- ============================================================================
CREATE TABLE IF NOT EXISTS training_single_choice_items (
  id                VARCHAR(64) PRIMARY KEY,                  -- 例: 'SC-J9-001'
  grade             VARCHAR(8)  NOT NULL CHECK (grade IN ('J9', 'H3')),
  exam              VARCHAR(16) NOT NULL CHECK (exam IN ('zhongkao', 'gaokao')),
  stem              TEXT NOT NULL,                            -- 含 '____' 占位符
  options_json      JSONB NOT NULL,
  correct_index     SMALLINT NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  knowledge_codes   TEXT[] NOT NULL,
  knowledge_point   TEXT NOT NULL,
  distractors_json  JSONB NOT NULL,                           -- 长度 4；correct_index 处为 null，其余 D1-D6
  difficulty        SMALLINT NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
  explain_json      JSONB NOT NULL,                           -- { rule, whyCorrect, whyWrong, transfer }
  status            VARCHAR(16) NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
  source_json       JSONB NOT NULL DEFAULT '{"type":"original","ref":"curated"}'::jsonb,
  created_by        VARCHAR(64),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_training_sc_filter
  ON training_single_choice_items (status, grade, updated_at DESC);


-- ============================================================================
-- 4. 单空 / 单题作答流水表（薄弱环节诊断数据源）
-- ============================================================================
CREATE TABLE IF NOT EXISTS training_attempt_logs (
  id                      BIGSERIAL PRIMARY KEY,
  user_uid                VARCHAR(128) NOT NULL,
  client_event_id         VARCHAR(128) NOT NULL,              -- 客户端生成的 UUID，用于离线重放幂等去重
  item_type               VARCHAR(16) NOT NULL CHECK (item_type IN ('cloze_blank', 'single_choice')),
  grade                   VARCHAR(8)  NOT NULL CHECK (grade IN ('J9', 'H3')),
  passage_id              VARCHAR(64),
  blank_no                SMALLINT,
  item_id                 VARCHAR(64) NOT NULL,               -- 单空可存 '<passage_id>#<blank_no>'，单选存 '<sc_id>'
  attempt_seq             SMALLINT NOT NULL DEFAULT 1,        -- 本次会话内第几次尝试 (1 = 首答)
  chosen_index            SMALLINT NOT NULL CHECK (chosen_index BETWEEN 0 AND 3),
  is_correct              BOOLEAN NOT NULL,
  first_try_correct       BOOLEAN NOT NULL,
  unsure_flag             BOOLEAN NOT NULL DEFAULT FALSE,
  duration_ms             INTEGER NOT NULL CHECK (duration_ms >= 0),
  branch                  VARCHAR(24) NOT NULL CHECK (branch IN ('steady_correct', 'lucky_guess', 'near_miss', 'far_miss')),
  hint_level_max          VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (hint_level_max IN ('none','L0','L1','L2','L3','explain')),
  circled_evidence_ok     BOOLEAN,
  -- 作答时刻的标签快照
  clue_type               VARCHAR(4) CHECK (clue_type IN ('C1','C2','C3','C4','C5','C6','C7','C8','L')),
  knowledge_codes         TEXT[] NOT NULL,
  distractor_code         VARCHAR(4) CHECK (distractor_code IN ('D1','D2','D3','D4','D5','D6')),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (user_uid, client_event_id)
);

CREATE INDEX IF NOT EXISTS idx_training_attempts_user_diag
  ON training_attempt_logs (user_uid, grade, created_at DESC)
  WHERE attempt_seq = 1;                                      -- 首答口径最纯净，诊断默认按 attempt_seq = 1 统计


-- ============================================================================
-- 5. 单空级 SRS 错题与蒙对调度队列（1 / 3 / 7 / 15 / 30 天）
-- ============================================================================
CREATE TABLE IF NOT EXISTS training_srs_cards (
  id                  BIGSERIAL PRIMARY KEY,
  user_uid            VARCHAR(128) NOT NULL,
  card_key            VARCHAR(96) NOT NULL,                   -- 例: 'cloze:ZK-NAR-0001#3' 或 'sc:SC-J9-001'
  item_type           VARCHAR(16) NOT NULL CHECK (item_type IN ('cloze_blank', 'single_choice')),
  grade               VARCHAR(8)  NOT NULL CHECK (grade IN ('J9', 'H3')),
  passage_id          VARCHAR(64),
  blank_no            SMALLINT,
  item_id             VARCHAR(64) NOT NULL,
  trigger_reason      VARCHAR(16) NOT NULL CHECK (trigger_reason IN ('wrong', 'lucky_guess')),
  stage_index         SMALLINT NOT NULL DEFAULT 0 CHECK (stage_index BETWEEN 0 AND 4),
  interval_days       SMALLINT NOT NULL DEFAULT 1 CHECK (interval_days IN (1, 3, 7, 15, 30)),
  consecutive_correct SMALLINT NOT NULL DEFAULT 0 CHECK (consecutive_correct BETWEEN 0 AND 2),
  consecutive_wrong   SMALLINT NOT NULL DEFAULT 0 CHECK (consecutive_wrong BETWEEN 0 AND 2),
  defer_count         SMALLINT NOT NULL DEFAULT 0 CHECK (defer_count BETWEEN 0 AND 3),
  status              VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'mastered')),
  last_clue_type      VARCHAR(4),
  last_knowledge_codes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  last_distractor_code VARCHAR(4),
  next_review_at      TIMESTAMPTZ NOT NULL,
  last_reviewed_at    TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (user_uid, card_key)
);

CREATE INDEX IF NOT EXISTS idx_training_srs_due
  ON training_srs_cards (user_uid, status, next_review_at ASC);
```

---

## 三、核心业务状态机规则（后端实现必守）

### 3.1 入队与重置规则（`POST /api/training/attempts`）
- 只在**首答错（`firstTryCorrect === false`）**或**蒙对（`branch === 'lucky_guess'`）**时创建或重新激活对应的 `training_srs_cards` 卡片：
  - 若卡片不存在：插入新记录，固定 `stage_index = 0`（`interval_days = 1`），`consecutive_correct = 0`，`consecutive_wrong = 0`，`defer_count = 0`，`status = 'active'`，`next_review_at = NOW() + INTERVAL '1 day'`。
  - 若卡片已存在但此前已 `mastered` 如今又做错/蒙对：重新激活为 `status = 'active'`，`stage_index = 0`，`interval_days = 1`，`consecutive_correct = 0`，`defer_count = 0`，`next_review_at = NOW() + INTERVAL '1 day'`。

### 3.2 SRS 复习调度规则（`POST /api/training/srs/:cardKey/review`）
区间数组固定为：`INTERVALS = [1, 3, 7, 15, 30]`（对应 `stage_index = 0..4`）。
1. **学生答对（`result === 'correct'`）**：
   - `consecutive_wrong = 0`
   - `consecutive_correct = consecutive_correct + 1`
   - 若 **`consecutive_correct >= 2`**（即自入队或上次出错后，已在到期复习中连续两次独立做对）：
     - 直接标记 **`status = 'mastered'`**（移出激活错题队列）。
   - 否则（`consecutive_correct === 1`）：
     - `stage_index = LEAST(4, stage_index + 1)`，`interval_days = INTERVALS[stage_index]`
     - `next_review_at = NOW() + (interval_days || ' days')::interval`
     - `status = 'active'`
2. **学生答错（`result === 'wrong'`）**：
   - `consecutive_correct = 0`
   - `consecutive_wrong = consecutive_wrong + 1`
   - 若 **`consecutive_wrong >= 2`**（连续两次复习答错）：
     - **退回第 1 天**：`stage_index = 0`，`interval_days = 1`，`next_review_at = NOW() + INTERVAL '1 day'`
   - 否则（单次偶发错误 `consecutive_wrong === 1`）：
     - 保持当前阶段 `interval_days`（或至少 `1` 天），`next_review_at = NOW() + (interval_days || ' days')::interval`
3. 每次成功复习后将 `defer_count` 清零（新轮次重新允许最多顺延 3 次）。

### 3.3 「今天不复习」顺延规则（`POST /api/training/srs/:cardKey/defer`）
- 仅允许对 `status = 'active'` 的卡片顺延。
- 若 `defer_count >= 3`：拒绝顺延，返回 **`409 Conflict`**（提示“本轮已顺延 3 次上限，请完成本题复习”）。
- 否则：`defer_count = defer_count + 1`，`next_review_at = GREATEST(NOW(), next_review_at) + INTERVAL '1 day'`。

### 3.4 薄弱环节诊断聚合规则（`GET /api/training/diagnosis`）
- 统计口径：**以每道题/每一空的首次提交（`attempt_seq = 1`）为准**，避免重试污染首答真实水平。
- 三个独立维度：
  1. **`knowledge`（考点 `K1.1–K4.6`）**：按 `knowledge_codes` 展开统计 `sampleCount` 与 `correctCount`。
  2. **`clue`（线索 `C1–C8 / L`，仅含完形）**：按 `clue_type` 统计 `sampleCount` 与 `correctCount`。
  3. **`distractor`（干扰项 `D1–D6`）**：统计各 `distractor_code` 被误选触发的次数与对应母题样本数。
- **判定门槛**：
  - `sampleCount < 5`：**数据不足**（`status = 'insufficient_data'`，不参与薄弱排名）。
  - `sampleCount >= 5` 且 `accuracy < 0.60`：**判定为薄弱**（`status = 'weak'`）。
  - 输出只给「最弱的 Top 3 项 + 对应的证据空列表（`passageId`, `blankNo`, `itemId`）」，**不计算综合总分、不输出雷达图权重分**。

---

## 四、REST API 接口契约

> 基础前缀：`/api/training`（完整示例：`https://ihotelcloud.cn/eat/api/training/...`）  
> 所有接口除健康检查外，均建议校验 `x-eat-auth-uid`。

### 4.1 获取完形填空篇章列表
- **`GET /api/training/passages`**
- **Query**：`grade?: 'J9' | 'H3'`, `genre?: 'narrative' | 'expository' | 'argumentative' | 'practical'`, `status?: 'published' | 'draft'`（学生端默认只返回 `published`）
- **Response `200 OK`**：
```json
{
  "items": [
    {
      "id": "ZK-NAR-0001",
      "grade": "J9",
      "exam": "zhongkao",
      "genre": "narrative",
      "title": "Finding My Voice on Stage",
      "topic": "成长·克服当众讲话的恐惧",
      "wordCount": 218,
      "difficulty": 3,
      "audioUrl": null,
      "source": { "type": "original", "ref": "MVP 原型样题 A" },
      "structureMap": [{ "label": "人物", "value": "我，初二，害怕当众说话" }],
      "targetWords": [{ "word": "run away from", "kind": "phrase", "zh": "逃避" }],
      "sentences": [{ "no": 1, "paragraphNo": 1, "text": "..." }],
      "blanks": [{ "no": 1, "sentenceNo": 2, "options": ["rose","shook","dropped","disappeared"], "correctIndex": 1, "knowledge": ["K1.1"], "clueType": "C7", "knowledgePoint": null, "evidenceSentence": 2, "evidenceScope": "same", "distractors": ["D1", null, "D1", "D1"], "difficulty": 2, "explain": { "clue": "...", "whyCorrect": "...", "whyWrong": {}, "transfer": "..." }, "qaFlag": "ok" }]
    }
  ]
}
```

### 4.2 获取单篇完形详情
- **`GET /api/training/passages/:id`**
- **Response `200 OK`**：返回与 `4.1` 单个对象完全同构的 `ClozePassage`；不存在返回 `404 Not Found`。

### 4.3 发布 / 保存完形篇章（Step 5 教师出题入库）
- **`POST /api/training/passages`**（主后端需校验 `teacher` / `admin` 权限）
- **Request Body**：完整 `ClozePassage` JSON（服务端须校验 `options.length === 4`、`distractors[correctIndex] === null`、`clueType === 'L'` 与 `C1–C8` 证据规则及 `evidenceScope` 句距对应关系）。
- **Response `201 Created` / `200 OK`**：`{ "passage": ClozePassage, "created": boolean }`（新建返回 `201`，更新既有 ID 返回 `200`）。

### 4.4 获取单项填空列表 & 保存单题
- **`GET /api/training/single-choice`**
  - **Query**：`grade?: 'J9' | 'H3'`, `knowledge?: KnowledgeCode`, `status?: 'published' | 'draft'`
  - **Response `200 OK`**：`{ "items": SingleChoiceItem[] }`
- **`POST /api/training/single-choice`**（主后端需校验 `teacher` / `admin` 权限）
  - **Request Body**：完整 `SingleChoiceItem` JSON
  - **Response `201 Created` / `200 OK`**：`{ "item": SingleChoiceItem, "created": boolean }`

### 4.5 提交单空 / 单题作答记录（并自动调度 SRS 入队）
- **`POST /api/training/attempts`**
- **Request Body**：
```json
{
  "clientEventId": "8f2b9d10-4b2c-4f2e-9a8d-112233445566",
  "itemType": "cloze_blank",
  "grade": "J9",
  "passageId": "ZK-NAR-0001",
  "blankNo": 3,
  "itemId": "ZK-NAR-0001#3",
  "attemptSeq": 1,
  "chosenIndex": 1,
  "isCorrect": false,
  "firstTryCorrect": false,
  "unsureFlag": false,
  "durationMs": 4200,
  "branch": "near_miss",
  "hintLevelMax": "L1",
  "circledEvidenceOk": null,
  "clueType": "C3",
  "knowledgeCodes": ["K1.3"],
  "distractorCode": "D1"
}
```
- **Response `201 Created` / `200 OK`（幂等重放）**：
```json
{
  "recorded": true,
  "deduplicated": false,
  "attemptId": 1024,
  "srsEnqueued": true,
  "srsCard": {
    "cardKey": "cloze:ZK-NAR-0001#3",
    "stageIndex": 0,
    "intervalDays": 1,
    "nextReviewAt": "2026-12-03T06:20:00.000Z"
  }
}
```

### 4.6 获取三维度薄弱诊断（K / C / D）
- **`GET /api/training/diagnosis`**
- **Query**：`grade?: 'J9' | 'H3'`
- **Response `200 OK`**：
```json
{
  "userUid": "student.local",
  "minSampleThreshold": 5,
  "weakAccuracyThreshold": 0.6,
  "totalFirstAttempts": 28,
  "weakestTop3": [
    {
      "dimension": "clue",
      "code": "C3",
      "label": "反义对比",
      "sampleCount": 6,
      "correctCount": 2,
      "accuracy": 0.333,
      "status": "weak",
      "evidenceRefs": [
        { "itemType": "cloze_blank", "passageId": "ZK-NAR-0001", "blankNo": 3, "itemId": "ZK-NAR-0001#3" }
      ]
    }
  ],
  "dimensions": {
    "knowledge": [
      { "dimension": "knowledge", "code": "K1.1", "label": "词义辨析·动词", "sampleCount": 8, "correctCount": 6, "accuracy": 0.75, "status": "ok", "evidenceRefs": [] }
    ],
    "clue": [
      { "dimension": "clue", "code": "C3", "label": "反义对比", "sampleCount": 6, "correctCount": 2, "accuracy": 0.333, "status": "weak", "evidenceRefs": [{ "itemType": "cloze_blank", "passageId": "ZK-NAR-0001", "blankNo": 3, "itemId": "ZK-NAR-0001#3" }] }
    ],
    "distractor": [
      { "dimension": "distractor", "code": "D1", "label": "同范畴近义干扰", "sampleCount": 14, "correctCount": 7, "hitCount": 7, "accuracy": 0.5, "status": "weak", "evidenceRefs": [{ "itemType": "cloze_blank", "passageId": "ZK-NAR-0001", "blankNo": 1, "itemId": "ZK-NAR-0001#1" }] }
    ]
  }
}
```
> 注：`dimensions.distractor` 中 `correctCount` 表示出现该干扰项的母题中未落入该干扰陷阱的次数，`hitCount` 为被误选触发次数，`accuracy = correctCount / sampleCount`（未踩坑率），当 `sampleCount >= 5` 且 `accuracy < 0.60` 时标记 `status: "weak"`。

### 4.7 获取到期 SRS 复习队列 & 复习 / 顺延操作
- **`GET /api/training/srs/due`**
  - **Query**：`includeUpcoming?: 'true' | 'false'`（默认 `false`，若 `true` 一并返回未到期的 `activeCards` 与 `masteredCount` 以便前端展示计划队列）
  - **Response `200 OK`**：
  ```json
  {
    "dueCount": 2,
    "activeCount": 5,
    "masteredCount": 3,
    "dueCards": [
      {
        "cardKey": "cloze:ZK-NAR-0001#3",
        "itemType": "cloze_blank",
        "grade": "J9",
        "passageId": "ZK-NAR-0001",
        "blankNo": 3,
        "itemId": "ZK-NAR-0001#3",
        "triggerReason": "wrong",
        "stageIndex": 0,
        "intervalDays": 1,
        "consecutiveCorrect": 0,
        "consecutiveWrong": 1,
        "deferCount": 0,
        "status": "active",
        "nextReviewAt": "2026-12-02T06:00:00.000Z"
      }
    ],
    "upcomingCards": []
  }
  ```
- **`POST /api/training/srs/:cardKey/review`**
  - **注意**：`cardKey` 中包含 `:` 或 `#`，前端会做 `encodeURIComponent(cardKey)`，后端路由参数须正常解码。
  - **Request Body**：`{ "result": "correct" | "wrong" }`
  - **Response `200 OK`**：返回更新后的 `SrsCard`（含新的 `stageIndex`、`intervalDays`、`status`、`nextReviewAt`）。
- **`POST /api/training/srs/:cardKey/defer`**
  - **Request Body**：`{}`
  - **Response `200 OK`**：返回更新后的 `SrsCard`；若 `deferCount >= 3` 返回 `409 Conflict`。

---

## 五、联调与平滑切换说明

前端已实现配置化路由 (`src/services/trainingService.ts`)：
- 当前过渡阶段默认走本工程 BFF `/api/training/*`（由 `server/trainingRouter.ts` + `server/trainingStore.ts` 持久化至 `.generated-data/training-db.json`）；
- 待 `https://ihotelcloud.cn/eat` 主后端实现上述表结构与接口后，前端只需开启 `VITE_EAT_TRAINING_USE_MAIN_BACKEND=true`（指向 `defaultApiClient`），即可零改动切换至主后端真实持久化服务。

---

## 六、当前原型已落地边界与实现口径说明

1. **单项填空 (`SingleChoiceWorkspaceView`)**：已按与完形同构的 `K1.1–K4.6` / `D1–D6` 体系扩展出 `SingleChoiceItem` 与 10 道 J9/H3 样题；前端采用“点选即判并直接展示规则/对错解析/迁移规律”的快节奏交互，不设 `L0–L3` 提示梯和“我不确定”开关，固定按 `attemptSeq: 1`、`branch: 'steady_correct' | 'near_miss'`、`hintLevelMax: 'none' | 'explain'` 写入 `/api/training/attempts` 并参与诊断与 SRS 入队。
2. **完形填空 (`ClozeWorkspaceView` & `ClozeCoachSession`)**：已实现「通读定脉络 → 四分支引导解题 → 线索链复盘」三阶段引擎，并在 `L3` 采用基于 `clueType` + `distractors` 生成的中性语义排查提问（不直接透出 `explain.whyWrong`，避免剧透答案）；`far_miss` 除 `D5` 与远距 `D6` 外，亦将 `D2 + K1.5` 纳入先补后重选拦截。
3. **当前原型尚未对接前端 UI 的后端能力**：`GET /api/training/diagnosis`（K/C/D 薄弱诊断面板）、`GET /api/training/srs/due` + `/review` + `/defer`（1/3/7/15/30 天错题复习队列界面）以及 `circledEvidenceOk` 圈句自测回传目前仅完成服务端存储与 API 接口，前端 UI 仍待 Step 4 补齐；本地 BFF 写入接口暂未强制校验 `teacher`/`admin` 角色，主后端接入时须补全 `403` 鉴权。
