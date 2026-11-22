# English Alive Tutor — 系统需求、功能定义与实现逻辑 V3.3

> **文件性质**：AI Coding 正式产品实施基线（系统级）。  
> **依据**：《English Alive Tutor — 教案原型系统需求与实现设计 V2.0》（已验收原型功能说明）；《English Alive Tutor — 数据结构与数据库表设计 V3.3》（正式数据契约）；此前确认的 Monorepo 与自主开发路线。  
> **适用范围**：Backend Server / Teacher Studio / Student App 三个应用及共享包。  
> **重要说明**：本轮依据所附两份 Markdown 文件编写；**未随本次请求附上完整 V2.0 源代码和 `schema_v3_3.sql`**。因此具体 API、源码接口和 SQL 实现属于待 Codex 对照实际源码/DDL 的实施设计，不宣称已在仓库验证。  
> **冲突优先级**：正式数据模型、状态、写入与版本行为以数据库 V3.3 为准；原型已有学生端功能、UI 交互和媒体处理机制以原型 V2.0 为依据；新增正式系统能力依本文件定义。**例外（本次明确的最新决策）**：音频时间轴持久化与交付继续采用 `startMs/endMs` 双边界，以本文件的音频条款和《V3.3 音频契约修订说明》为准，覆盖数据库 V3.3 原文中的单边界表述；不改变 14 张表及 `audio_timeline JSONB` 物理字段。

---

## 1. 产品目标与系统边界

English Alive Tutor（EAT）面向约 8–16 岁的英语学习者，以**一篇 Article（等同一份教案）**为核心，将阅读精读、生词短语、听力填空/拼写、句型仿写、结构写作和音频跟读等功能融为一体。教师通过独立 Teacher Studio 导入、校验、审核和发布内容；学生通过 Student App 登录、选课程和文章，开展学习，个人记录通过 Backend 持久化。

### 1.1 三个正式应用

| 应用 | 目的 | 平台与边界 |
|---|---|---|
| `apps/backend` | 身份权限、课程文章目录、资源持久化、教案发布、学生记录、SRS、OSS 交付 | NestJS + TypeScript + Drizzle + PostgreSQL；唯一数据库访问入口 |
| `apps/teacher` | 导入已有教案资源、审核、修订 Draft、预览、发布时间轴与发布 | React + TS + Vite，优先桌面浏览器 |
| `apps/student` | 登录、选课、学习各教学视图、学习记录与离线缓存 | 沿用 AI Studio React 19 原型；Capacitor 打包 iPadOS/iOS 与 Android |

音频预处理 `workers/audio-worker` 使用 Python + FFmpeg/FFprobe + 可选 faster-whisper/VAD；它是**独立的预处理/教研工具，不是学生端运行时依赖**。AI 自动产出教案属于后续能力，V3.3 先支持导入规范化素材并人工审核。

### 1.2 已有原型 / V3.3 生产化 / 后续三种状态

- **原型已实现（应保留）**：四套 UI 主题、三种设备演示框、五个一级教学菜单、文章听读/难句精解/结构导读/阅读测验、词汇五模式、听力两模式、写作两模式、双音频引擎、在线时间边界微调、教案校验与导出、Python 离线音频处理接口。具体以 V2.0 文件和实际源码为准。
- **V3.3 必须新增或改造**：真实用户登录和角色鉴权、课程与文章选择、全局词汇资源、Article JSONB 保存、教师正式导入/审核/发布、`publishVersion` 缓存更新、个人词汇 SRS、三类多次练习提交、API Repository、iPad 原生容器和离线缓存。
- **后续范围（非 V3.3 必须）**：端到端 AI 教案自动生成、真实 AI 写作/口语评分、班级/选课/作业、多音轨、服务端跨设备阅读位置同步、精细学生能力模型和复杂的组织管理。

## 2. 设计原则（Codex 必须遵守）

1. **Article = Lesson**：一篇文章是一份教案。V3.3 不得建立独立 `lessons` 表或额外 Article 版本表；同一正文需要不同教案可复制成另一个 Article。
2. **文档中心 AST**：正文只保存在 `article_contents.article_ast` JSONB；Paragraph 与 Sentence 是稳定 Node ID 的 AST 节点，不拆表。
3. **全局共享知识资源**：单词、短语、句型有稳定全局 ID；正文 `marks` 保持 `type/instanceId/ref`，Article 的七项教学附属资源与全局资源引用关系由应用层校验。
4. **八个 JSONB 是教案编辑数据**：`article_ast`、`structure_mindmap`、`audio_timeline`、`difficult_sentences`、`patterns`、`vocab_dictionary`、`cloze_exercises`、`reading_quiz`。不得新增第二份常态存储的 `package_json` 列；发布时组装完整包并上传 OSS/COS。
5. **状态锁定**：`draft → reviewed → published → archived`。Draft 可编辑（revision 乐观锁）；Reviewed 只读，可退回 Draft；Published/Archived 不允许普通 PATCH。微小勘误由独立 `correct-and-publish` 受控命令执行。
6. **一个结构版本 + 一个发布计数**：`schemaVersion` 仅用于 JSON 结构兼容；`publishVersion` 从 0 开始，仅成功发布时递增、用于客户端缓存判定；`revision` 为并发控制。旧 Mock 的 `articleVersionId` 仅作输入兼容标识，不再作缓存版本。
7. **个人数据隔离**：学生作答和 SRS 不写回教案 JSON；三张活动表每次 Attempt 独立一行；已提交原始答案锁定。
8. **首屏优先**：先本地缓存；无缓存时先 `/ast` 渲染正文；完整 Article Package 和音频异步加载；所有组合资源必须对应同一个 `publishVersion`。
9. **音轨双边界端到端一致**：沿用已验证的 V2.0 音频模型：Python 对齐结果、教师审核、`article_contents.audio_timeline`、Article Package 与学生端 Cue 均保留 `startMs/endMs`。不得要求改为仅存 `startMs`，也不得以“下一句开始时间”强制覆盖前一句的 `endMs`；保留原型播放器的精确切片、句间静音处理及防重音机制。
10. **数据层与前端模型分离**：Drizzle schema 只能被 Backend 引用；三端共享内容契约与 API DTO，而不是共享数据库 Entity。
11. **保持原型 UI/UX**：除真实业务必需的认证、课程、教师拆分与平台适配外，不重写已验收页面；保留 Mock 模式供回归测试。
12. **少人工干预、可执行验收**：Codex 自主编码、编译、测试、修复；仅在云账号、生产数据、物理签名设备、关键业务冲突等处请求批准，不允许伪称已执行外部验证。

## 3. 技术架构与目录

```text
english-alive-tutor/
├── apps/
│   ├── backend/                 # NestJS + Drizzle，独立部署
│   ├── teacher/                 # React Teacher Studio，Web 发布
│   └── student/                 # 迁入 AI Studio V2.0 源码
│       ├── src/
│       │   ├── app/             # 登录/路由/权限上下文
│       │   ├── features/        # courses, reading, vocabulary, listening, speaking, writing, review
│       │   ├── services/        # article, audio, recording, cache, platform
│       │   └── components/
│       ├── public/
│       ├── ios/                 # cap add ios 后生成并保留源码
│       ├── android/             # cap add android 后生成并保留源码
│       ├── capacitor.config.ts
│       └── vite.config.ts
├── packages/
│   ├── content-schema/         # AST、Marks、8 JSON、运行时校验与规范化
│   ├── api-contracts/          # DTO/Request/Response/错误契约
│   └── api-client/             # Web/Capacitor 共同 HTTP Client
├── workers/audio-worker/       # Python 对齐：双边界产物，审核后原样写入 JSONB
├── fixtures/                   # 原始 Mock，不修改原稿
├── docs/                       # 本文件、数据库 V3.3、相关设计与验收
├── infra/                      # 阿里云 OSS/RDS/部署配置模板
├── pnpm-workspace.yaml
├── AGENTS.md
└── TASK_PROGRESS.md
```

使用 pnpm Workspace；不必一开始引入 Turborepo/Nx。Teacher 与 Student 可选择性抽取共用播放器和 Article Renderer，但不强制共享所有 UI 页面。React 原型写在 student；原型的 `TeacherReviewView` 是教学审计/导出演示，不等于生产 Teacher Studio。

共享模型层级：`content-schema`（纯 TS+运行时 schema，无 React/网络）→ `api-contracts`（共享 DTO）→ `api-client`（请求层）→ Teacher/Student；Backend 使用前两个共享包和私有 Drizzle。

## 4. 原型 V2.0 功能清单——必须保留的 Student 体验

### 4.1 界面与导航

- **视觉主题**：Minimal（约 12–16）、Playful（约 8–12）、Adventure（约 10–15 深色）、Modern（约 12–16）；支持深色主题、字号 sm/md/lg、减少动效。
- **设备适配**：默认 iPad 横屏；另有手机竖屏及全屏响应式。迁入 Capacitor 时真实设备默认显示生产 UI，开发环境才允许展示 DeviceFrame 仿真壳。
- **五个原型主菜单**：阅读精读、生词短语、听力练习、写练习、教案编辑。生产 Student 中“教案编辑”应移至独立 Teacher 应用，Student 不向普通学生暴露教师管理操作。

### 4.2 阅读精读（4 子视图）

| 子视图 | 已实现功能与保留要求 | 生产化要点 |
|---|---|---|
| 文章听读 | AST 正文、词汇 Mark 高亮、典型句型标记、点句原声/高亮、右侧词汇卡、划词语境词典 | 切句播放引用真实音轨；跨版本引用匹配；词典数据来源与授权受控 |
| 难句精解 | 3 条 B 类难句，译文、语法亮点、原声音频、`detailHtmlView` 三层解析图 | 从 JSONB 读取；HTML/SVG 使用隔离及清洗策略，禁止不可信脚本执行 |
| 结构导读 | Stage 1–4 树形论证、点击节点跳转 AST 段落、跟随高亮 | `paragraphRefs` 校验，结构 JSON 作为附属资源 |
| 阅读测验 | 4 道理解/词义/推理/主旨题，判卷、原文溯源、错题解析 | 题目定义来自 `reading_quiz`；提交保存 `practice_attempts` |

示例 Article `methods-over-effort` 在原型 V2.0 中为 7 段、22 句、38 条核心词汇；这些是**回归测试基准，不是所有文章的固定数量**。

### 4.3 生词短语（5 子视图）

1. **学习**：英/中搜索、难度筛选、自动发音、1.0x 与 0.75x、音标/词性/中英释义、搭配、课内例句。
2. **自动闪**：0.7s、1.0s、1.5s 三档速度，揭示词义，点击或空格暂停，左右方向键控制，定时器清理。
3. **复习闪**：正面主动回忆与翻卡，忘记/模糊/认识/熟知四档评价；将原型浏览器 localStorage 的伪状态迁移到服务端 `user_vocab_state` + `vocab_review_logs`，断网时排队等待同步。
4. **测试**：英选中四选一、听音写字；支持提示、评分、连对展示与正确发音；正式提交可使用 `practice_attempts` 统一的题组设计，如需单独词汇题型，先核对 V3.3 允许的 `activity_type`，不得擅自扩大枚举。
5. **扩展**：词形相似、近义词、词族词根、组词搭配；原型 `vocabService.ts` 中硬编码的教学扩展迁移到 `vocabulary.expansion_json` / Package 快照，禁止长期维持两套权威内容。

词汇发音引擎必须保留**本地音频 → 在线词典语音 → SpeechSynthesis** 的降级优先级及异步发音代次锁、防重音停止机制。生产化需核对第三方资源合规、缓存授权和可用性。

### 4.4 听力练习（2 子视图）

- **填空**：以 `cloze_exercises` 提供八处示例留白；逐句试听、乱序选项、自动跳转空位、判卷及重做。
- **拼写**：无备选池，通过音频和少量音标/长度提示填入单词、自动比较结果。
- 学生每次正式尝试写入 `practice_attempts`，按 `activity_type = cloze_fill/cloze_spell`、稳定 `activity_ref`、`submission_id` 与 `attempt_no` 管理历史；不向 AST 写答案。

### 4.5 写练习（2 子视图）

- **句型仿写**：原型 3 条 A 类句型，展示结构骨架、示范、练习提示、关键词、原声音轨；每次尝试写入 `pattern_submissions`，一个全局 `pattern_id` 可以被不同 `activity_ref` 任务复用。
- **结构仿写**：四段“总—分—深—总”的写作脚手架，段落提示、词数与草稿保存；每次尝试写入 `writing_submissions`。
- 已提交答案保持不变；AI 反馈与分数将来可异步补充，但当前不得声称具备真实 AI 评分功能。

### 4.6 音频引擎和跨视图清理

- 原型主音频采用 Web Audio API `AudioBufferSourceNode` 精确切片，`HTMLAudioElement` 作为冷启动或兼容降级；保留 `AudioContext.resume()` 的移动设备用户手势激活逻辑。
- 保留全文/逐句循环、0.75x/1.0x/1.25x 倍速、暂停、定位、当前句高亮及细进度轨道。
- 在切句、切词、切页面/子视图、切练习时必须停止旧音频，清除定时器、旧异步请求、音频源及 `SpeechSynthesis`；避免残余音和重复发声。
- V2.0 的示例正式媒体为 48kHz/192kbps AAC-LC `MethodoverEffort.m4a`（+faststart、约 217.985s）；V3.3 对云存储允许 MP3/AAC，**不要把 V2.0 真实 M4A 自动改回 MP3**。媒体文件须先在 iPad/WKWebView 真机测试验证。对于大文件 Web Audio 解码需关注内存占用，并保留流式播放降级。

## 5. 正式 Student App 功能新增

### 5.1 登录和角色

- 账号认证由 Backend 验证身份并维护用户的 `auth_uid`、`role`、`status` 与必要年龄带及监护人同意状态。
- 学生、教师、管理员权限分别由服务端控制。前端隐藏教师菜单不能当作安全防护。
- Token 安全保存、会话恢复、登出、过期处理、App 兼容版本检查；不得把凭证写入公开资源包或普通 Mock。
- 未成年人信息遵循最小化收集、权限隔离及适用地区的隐私/监护要求；具体身份提供者可选，但保持 `auth_uid` 契约。

### 5.2 课程与文章选择

- 登录后课程列表来自 `courses`；一个课程关联多篇文章，顺序由 `course_articles.order_index` 定义；Article 可挂多课程。
- 文章列表含标题、难度/简介、是否 Published、`publishVersion`、本地缓存状态；学生只能访问 Published 且有权限的文章。
- 进入文章后保留原型五大类中的学生学习视图；返回课程/文章列表需停止音频并保存必要本地状态。

### 5.3 两阶段文章加载与离线

1. 进入 Article 先查询本地是否有**完整可校验的同发布版本 Package**，有则立即渲染缓存中的 AST。
2. 同时后台向 `/manifest` 检查最新 `publishVersion`；只有新值更大才下载新版，下载校验完成后再安全切换；正在进行的 Attempt 使用其创建时的 `content_publish_version`。
3. 本地无缓存时优先 GET `/ast` 返回元数据和正文 AST，尽早显示文字；异步 GET `/package` 获取其余七列资源与正文完整快照。
4. 音轨从 OSS 直接按需流式播放或后台下载，不能阻塞文章文字呈现。
5. JSON 和音轨持久缓存分开管理；音轨缓存需要资源 Hash，Package 缓存使用 `(articleId,publishVersion,contentSha256)`。
6. 从 AST 版本 N 开始加载时，后续 Package 必须同为 N，不能把 V(N) 正文拼接 V(N+1) 词汇和音频。
7. 断网时已下载完整 Package 与音频可用，学习操作保存离线队列；联网后按幂等事件上传，冲突由服务端返回，不静默覆盖已提交答案。
8. 阅读位置可只在客户端保留，本阶段不强制建设跨设备阅读位置表。

### 5.4 学生多次作答

- `practice_attempts`：阅读测验、听力填空与听力拼写；`activity_type` 严格按照数据库枚举。
- `pattern_submissions`：句型仿写，独立 `pattern_id` 与 `activity_ref`。
- `writing_submissions`：段落/整篇结构写作，独立 `task_ref`。
- 每次尝试分配一个持久 `submission_id`（UUID），并由服务端在业务槽位分配 `attempt_no`；同一提交网络重试必须复用 ID。
- 单行经历 Draft → Submitted；Draft 使用 `expectedRevision` 乐观锁；已提交答案不得修改；重做时新增 Attempt。
- 保存 `content_publish_version`，保证旧作答不被新教案题目错误重新评分；如需核查，可通过对应历史不可变 OSS 包读取题目。

### 5.5 SRS 生词复习

- 学生在任何 Article 复习同一 `lexical_id`，仅有一份当前 `user_vocab_state`。
- 每次选择评级产生 `clientEventId`，记录 `vocab_review_logs`，只在首次接受事件时推进 Box。
- 统一评级：forgot → Box1、hard 降一级、good 升一级、easy 升两级；基础间隔 Box1/2/3/4 = 1/2/4/7 天，forgot 10 分钟后再练。具体计算集中在 Backend `srs.ts`。
- 事务先创建/锁定该用户+词的状态行，再检查事件幂等、计算新 Box、插入日志和更新状态；支持离线重传且不重复推进。

## 6. Teacher Studio 正式功能定义

### 6.1 教师业务工作流

`选择/新建 Article → 导入 8 类教学资源 → Draft 编辑与引用校验 → 音频审核/导入 → Reviewed → 发布校验 → 生成 Package + 音轨上 OSS → 原子切换 Published 与 publishVersion`。

教师端应包含：

1. **登录与文章管理**：列表、搜索、新建/复制 Article、归属课程、Draft/Reviewed/Published/Archived 状态与作者信息。
2. **导入器**：批量读取与现有 Mock 对应的 8 类 JSON，尽量保留原字段和稳定 ID；给出校验失败的资源和路径，不默默丢弃标签。
3. **教案编辑器**：AST 只读学生视角预览 + 正文/Mark 受控编辑能力；处理词汇、短语、句型、难句、结构、填空、阅读题八类资源（V3.3 初期优先已有 Mock 导入/修改）。
4. **知识资源管理**：`lexical_items`、`vocabulary`、`phrases`、`sentence_patterns` 共享库，支持审核状态、引用关联及去重。
5. **Audio Review**：输入 Python 双边界对齐文件，试听并调整句间切点，导入 Draft 的 `audio_timeline`，核验音频 Hash 和 Article Revision。
6. **审核与发布**：完整性矩阵、引用一致性检查、Reviewed 冻结、发布权限、OSS 上传/验证及受控微勘误发布。
7. **学生视角预览**：直接使用正式内容契约进行阅读、点击词汇、结构图、句子音频和练习查看；不冒充已提交的学生数据。

### 6.2 Published 锁定与微更正

- Published、Archived 禁止常规 PATCH 编辑。
- 小范围勘误需要独立授权的 `POST /api/articles/:id/correct-and-publish`。服务端临时构建候选八 JSONB → 校验 → 上传新不可变资源包 → 确认音频对象 → 在同一数据库事务中比较旧 `publish_version` 并切换八列数据、`content_sha256`、`package_object_key`、`published_at` 与版本号；任何失败保留旧发布指针。
- 大范围教学改造可以创建新的 Article；不在此阶段加入通用 Article 历史版本表或复杂的已发布编辑分支系统。
- 旧 Package 对象不可覆盖，并按留存政策保留供已提交作答追溯。

## 7. 音频预处理与 V3.3 双边界契约（本次修订）

### 7.1 统一的数据格式

**沿用 V2.0 已验收原型的 `startMs/endMs` 双边界模型，不再设计单边界导入转换。**

| 环节 | 结构 | 处理要求 |
|---|---|---|
| Python 对齐输出 | `segments: [{sentenceId,startMs,endMs}]` | 保存完整的自动检测结果，保留校对前原始文件 |
| 教师审核编辑 | `[{sentenceId,startMs,endMs}]` | 起点和终点都可按需单独微调、试听与审核 |
| PostgreSQL `article_contents.audio_timeline` | `cues: [{sentenceId,segmentKey,startMs,endMs}]` | 完整持久化审核后的两个时间边界 |
| 发布 Article Package | 同上 | 保持与数据库发布内容完全一致，不剔除 `endMs` |
| Student 播放器 | 同上 | 直接按审核后的起止时间切片；无需推算 `endMs` |

正式 Cue 示例（时间值仅用于演示，非真实音轨数据）：

```json
{
  "audioAssetId": "audio_methods_01",
  "audioSha256": "<actual-sha256>",
  "durationMs": 217985,
  "status": "APPROVED",
  "cues": [
    {"sentenceId":"s001","segmentKey":"seg001","startMs":520,"endMs":3900},
    {"sentenceId":"s002","segmentKey":"seg002","startMs":4180,"endMs":8200}
  ]
}
```

### 7.2 自动对齐、人工审核及导入规则

1. Python/FFmpeg/faster-whisper/VAD 生成并保存含 `startMs/endMs` 的原始时间表；此结果是候选标定，不直接视为已审核成果。
2. Teacher Studio 提供两边界试听与微调，保留 V2.0 原型已经验证的功能；句间停顿允许存在，不需要强制令 `endMs(S_i)=startMs(S_{i+1})`。
3. 教师确认后，将两个时间值原样写入 Draft 的 `audio_timeline.cues`；除字段映射和毫秒数校验外，不执行单边界转换。
4. 单 Cue 必须满足 `0 <= startMs < endMs <= durationMs`。Cue 按句子顺序列出，每个 `sentenceId/segmentKey` 与 AST 相应节点一致；正常连续朗读的 Cue 应按时间有序。相邻区间出现重叠或异常空隙时提醒教师核验，不擅自移动边界。
5. 导入必须匹配实际音频 `audioSha256` 和提交任务时的 `source_article_revision`；旧任务不得覆盖较新内容；只允许对 Draft 导入。
6. 对齐不完整或未审核时保留原型的安全降级提示，不能标注 `APPROVED` 以规避校验。
7. Student 精确单句播放使用 Cue 本身的 `startMs` 和 `endMs`；不得使用下一句起点覆盖终点。原型的 `AudioEngine`、降级播放器、`clearPlaybackCache()` 与防重音逻辑保持不变。

### 7.3 两个主要云对象

- `article-package.json.gz`：由八 JSONB + 本次引用的共享词汇/短语/句型资源快照组装。
- 文章完整音频：原型为正式 M4A/AAC（也支持 MP3），保存单条音轨；按音频 Hash 和对象键识别，不默认转码覆盖原音轨。

图片和公共单词音频可以放共享资源目录，学生个人音频绝不能进入公共包。阿里云采用 OSS；如已有腾讯 COS，交付服务应有 Storage Provider 抽象。

## 8. Backend 模块及业务实现逻辑

| NestJS 模块 | 责任 | V3.3 对应表 |
|---|---|---|
| `AuthModule` / `UsersModule` | 登录验证、用户、角色、授权、身份/会话 | `users` |
| `CoursesModule` | 课程目录、课程文章关系/排序 | `courses`, `course_articles` |
| `ArticlesModule` | Article 八 JSONB 的 Draft 保存、单独 AST 查询、只读 Published | `article_contents` |
| `LexiconModule` | 词库、短语、句型全局资源维护与状态 | `lexical_items`, `vocabulary`, `phrases`, `sentence_patterns` |
| `PublishingModule` | Reviewed/Published、构建、校验、OSS 交付、修订版本 | `article_contents` |
| `PracticesModule` | Attempt Draft/Submit/查询、三类活动 | `practice_attempts`, `pattern_submissions`, `writing_submissions` |
| `VocabularyReviewModule` | 四档 Leitner SRS、事务/幂等/跨文章状态 | `user_vocab_state`, `vocab_review_logs` |
| `AudioJobsModule` | Python 对齐任务调度、审查结果导入 | `alignment_jobs`, `article_contents.audio_timeline` |

Backend 为**模块化单体**，不为这八类模块单独拆微服务；跨模块共享 Drizzle 事务、统一鉴权/错误响应与日志。

## 9. API 合约草案（名称可核对原型后微调，语义不可随意改变）

### 9.1 认证与目录

```http
POST /api/auth/login                     # 选定身份提供者后确定请求体
GET  /api/auth/me
POST /api/auth/logout
GET  /api/courses
GET  /api/courses/:courseId/articles
```

### 9.2 Article 快速读取与交付

```http
GET  /api/articles/:articleId/manifest
GET  /api/articles/:articleId/ast
GET  /api/articles/:articleId/package
GET  /api/articles/:articleId/versions/:publishVersion/package
```

统一返回或解析出 `articleId`、`schemaVersion`、`publishVersion`；后端可返回 JSON 或经过授权的 OSS/CDN 下载信息/重定向，但客户端最终使用同一 Content Schema。Package 存在于静态云对象，通常不再每次从 8 JSONB 重新构建；PostgreSQL 可作为兜底只读数据源。

### 9.3 Teacher 专用

```http
POST  /api/teacher/articles/import
GET   /api/teacher/articles
PATCH /api/teacher/articles/:articleId/draft
POST  /api/teacher/articles/:articleId/submit-review
POST  /api/teacher/articles/:articleId/return-draft
POST  /api/teacher/articles/:articleId/publish
POST  /api/teacher/articles/:articleId/correct-and-publish
POST  /api/teacher/articles/:articleId/audio-timeline/import
```

所有状态更改和数据库写入以服务端角色校验与预期 `revision` / `publishVersion` 控制；教师端表单不能直接访问 Drizzle。

### 9.4 学生作答与 SRS

```http
POST /api/attempts
PUT  /api/attempts/:submissionId
POST /api/attempts/:submissionId/submit
GET  /api/me/attempts?articleId=...
POST /api/me/vocabulary/reviews
GET  /api/me/vocabulary/state?articleId=...
```

`POST /attempts` 必须明确尝试类型、稳定 task/activity Ref 和当前 Article 发布版本；`PUT` 带 expectedRevision；`submit` 幂等。词汇评价必须带 clientEventId，以服务端计算结果为准。

**接口兼容原则**：新增响应字段可以被旧 App 忽略；旧资源缺少非关键标签/字段时由统一规范化层提供默认行为；核心结构不兼容时通过最低 App 支持版本要求升级。只有一个 `schemaVersion` 概念，不新增 `packageSchemaVersion`。

## 10. 数据存取与事务的关键时序

### 10.1 Article Draft 导入 / 发布

```text
Teacher 导入现有 Mock
  → Content Schema 运行时校验 + 全局知识引用检查
  → 保存 article_contents 八 JSONB 与目录/词库资源（Draft，revision）
  → Teacher 审查（Reviewed）
  → Publisher 固定候选快照并校验
  → 构建 Canonical JSON + SHA-256 + Gzip
  → 上传新的不可变 OSS Key（Package）+ 确认文章音频可获取
  → 数据库事务切换 article_status=published / publishVersion++ / hash / key
  → Student Manifest 获得最新版，缓存按版本更新
```

失败时发布版本不变、旧文件可用；不能出现 Published 指向尚未上传完成的文件。已发布内容更新只走 `correct-and-publish`。

### 10.2 单次作答

```text
学生开始题组/句型/写作
  → 生成并持续保存 submissionId(UUID)
  → Backend 在业务槽位分配 attemptNo，创建 Draft
  → 自动保存 Draft（expectedRevision）
  → 正式提交 → Submitted（submittedAt 固定、原答案锁定）
  → AI 反馈可后补到评语/分数，但不改学生答案
  → 重做 = 创建全新 submissionId + attemptNo
```

对于题组 JSON `answer_json`、句型 `content_json` 和写作 `content_json`，后端分别校验其业务结构；不得把三种完全不同的答案混到一个大型 `user_progress` JSONB。

### 10.3 SRS 事件事务

```text
POST /vocabulary/reviews (lexicalId, rating, clientEventId)
  → 事务 INSERT state ON CONFLICT DO NOTHING
  → SELECT state FOR UPDATE（仅同一用户同一词）
  → 检查 (userId,clientEventId) 幂等日志
  → 依据当前状态和 rating 算 box_after / next_review_at
  → 插入日志（唯一 clientEventId）
  → 更新 state（同事务）
  → 返回最新 state 与事件处理结果
```

多设备/离线重放不得按客户端声称的旧 Box 覆写当前状态。以数据库顺序或明确过期事件拒绝策略作为 V3.3 实现基线。

## 11. PostgreSQL 14 表数据模型总览

| 范畴 | 表 |
|---|---|
| 用户与目录 | `users`, `courses`, `course_articles` |
| 教案与知识 | `article_contents`, `lexical_items`, `vocabulary`, `phrases`, `sentence_patterns` |
| 学生词汇记忆 | `user_vocab_state`, `vocab_review_logs` |
| 学生学习提交 | `practice_attempts`, `pattern_submissions`, `writing_submissions` |
| 音频处理 | `alignment_jobs` |

**DDL 和列类型由《数据结构与数据库表设计 V3.3》及 `schema_v3_3.sql` 决定，本文件不重新定义另一套 SQL。** Backend 只使用 Drizzle 私有 Schema。应对照正式 DDL 为唯一键、状态 CHECK、SRS 行锁、Draft 部分唯一索引和乐观锁编写集成测试。

## 12. 实施计划、任务依赖与自动验收

| 阶段 | AI Coding 任务 | 验收结果 |
|---|---|---|
| A01 | 初始化 pnpm Monorepo、共享 Content Schema/API Contracts/API Client、归档 Fixtures | Workspace 识别三端；Mock 契约测试通过 |
| A02 | 原型 V2.0 迁入 `apps/student`，保持现有 UI 与双音频引擎 | Student Web 可运行；7 段/22 句/38 词示例回归 |
| A03 | 初始化 Capacitor iOS，做 iPad 模拟器及真机早期验证 | 真实设备上文本/音频/交互通过；缺设备时报告阻塞 |
| A04 | NestJS + Drizzle + 阿里云 RDS 开发环境 + Teacher Studio 基础工程 | 14 表迁移、权限和教案导入 API、Teacher Web 可用 |
| A05 | Student 替换同步 Mock Repository，支持登录/课程/AST 优先/Package/个人记录/缓存 | 真实后端的 Web 学生业务可用 |
| A06 | iPadOS 全流程回归、Android 平台生成和兼容 | 真机/模拟器功能报告，双端工程可构建 |
| B01–B06 | Methods over Effort 最小业务闭环：Mock 导入→DB→审核发布→登录→选课→听读→复习→记录恢复 | 完整 E2E 报告，不能仅凭 Mock 页面宣称通过 |

AI 教案资源自动生成（文字、图片、音频 → 原文核验、词汇句型结构、题目与音频对齐）作为随后独立开发阶段；将其输出对接 Teacher 导入器，不引入第二套教案 Schema。

## 13. Codex 工作规范与范围控制

1. 首先读取本文件、V2.0 原型设计、数据库 V3.3 及真实源码/DDL；如不存在某个输入文件，明确指出，不要假定已读。
2. 优先保存现有原型、保留原始 Mock Fixture；禁止为“统一代码风格”重写已验收 UI 或音频系统。
3. 每个阶段自行分析、编码、运行 typecheck/lint/build/test、修复，维护 `TASK_PROGRESS.md`；技术细节不必反复要求人工批准。
4. 不得自动执行生产数据库危险迁移、开放公网权限、购买云资源、提交真实签名证书或 App Store 发布；缺授权时完成其余可独立工作。
5. 内容 Schema 或 API 契约的变更必须同步验证 Backend、Teacher、Student，特别是 `schemaVersion`、`publishVersion`、`SemanticMark`、`AudioTimeline` 和 Attempt IDs。
6. 不得用前端角色开关代替服务端鉴权；学生数据隔离依据认证身份，不允许客户端自由指定他人的 userId。
7. `Published` 不可普通编辑；所有包发布必须原子切换元数据、维护可追溯的不可变 OSS Key。
8. 对未知数据字段采取兼容性读取，但教师回写不能静默丢失无法识别的字段；关键 Schema 不兼容时拒绝编辑或要求客户端升级。
9. 报告中把**已在源码实现 / 已经过测试 / 文档设计待实现 / 外部环境阻塞**明确分开，不得笼统称“完成”。

## 14. 交付与验收清单

### 14.1 必须可运行

- [ ] 根 Workspace 安装、构建与类型检查成功；三应用独立启动。
- [ ] Student 原型所有主要学习视图仍可运行；原始 Mock Fixtures 保留。
- [ ] iPad WebView 可以正常渲染、播放音频、定位句子，无切换残留音。
- [ ] Backend 可连接开发 PostgreSQL，V3.3 的 14 张表及关键约束经过真实执行验证。
- [ ] Teacher 可以导入/审核/发布《Methods over Effort》，文章与共享词汇引用校验通过。
- [ ] 学生可登录、选课程、看 Article AST、异步加载 Package/音轨。
- [ ] `publishVersion` 缓存更新正确，断网时至少可读已缓存文章。
- [ ] 词汇复习状态与日志真实持久化，同一 event 重试不双计。
- [ ] 练习历史每个 Attempt 单独一行，提交锁定与 revision 冲突正常。
- [ ] 对应 iOS/Android 构建及实际设备测试的状态有可审计报告。

### 14.2 必须覆盖的核心自动化用例

1. 原始 Mock JSON → 共享 schema 校验 → PostgreSQL 八 JSONB 还原一致（ID/Text/Marks 不丢失）。
2. AST 22 句与时间轴 22 Cue、`audioSegmentKey/segmentKey` 对应一致；数据库、Package 与原型播放 Cue 均保留 `startMs/endMs`，并校验 `0 <= startMs < endMs <= durationMs`；不得在导入或发布时删除 `endMs`。
3. Published 的普通 PATCH 返回权限/状态拒绝；受控纠错发布后 `publishVersion` 恰好增加 1。
4. OSS 上传失败/Hash 不一致时旧 Published Package 仍可读取，版本不变。
5. `GET /ast` 与后续 Package 版本一致，不混合不同版本资源。
6. 学生 A 无法读取学生 B 的作答和 SRS 状态；角色不可由前端状态伪造。
7. 同 submissionId 重复 Submit 不新增行；新 Attempt 获得新的 attemptNo；已提交原文不被覆盖。
8. 同 clientEventId 重复复习不额外推进 Box；并发不同事件不会丢失日志或状态更新。
9. Student 切页/切句/切词后旧音频停止，旧异步词音不重放。
10. App 本地缓存有旧版时先展示可用版本，再安全下载并切换新版本；离线队列不能覆盖较新的已提交内容。

---

## 附录 A：原型 V2.0 具体兼容关注点

- V2.0 报告的正式演示音频文件为 `public/audio/MethodoverEffort.m4a`，非早期 MP3。迁移时保持 AAC/M4A，并真实验证在目标 WebView 播放。
- V2.0 `audio_timeline_mock.json` 为含 `startMs/endMs` 的 22 句已对齐示例；V3.3 持久层同样保存 `startMs/endMs`。保留既有 AudioEngine 的两个边界和播放缓存清理机制，不加入“下一句起点推导结束时间”的改造。
- V2.0 `audio_timeline_unaligned_mock.json` 用于模拟安全降级，不应作为 Published 的正式时间轴。
- `detailHtmlView` 是原型能力，但属于 HTML 注入面；在生产导入、持久化与 iframe 渲染前必须限制脚本、外部资源及危险协议。
- 词汇扩展内容存在于 `vocabService.ts` 等原型代码中；正式系统的数据权威来源应转移至词库与 Article Package。
- V2.0 的“教案编辑”是审计与导出工作台，不具备完整 AST 可视化打标、正式登录权限和持久化；独立 Teacher Studio 要补全这些业务。
- V2.0 声称已实现的精密播放、Word 自动发音、主题切换和教学视图应通过**真实源码与运行结果**核对后保留，不仅依赖文档描述。

## 附录 B：后续尚未冻结的实现细节（不阻塞基础建设）

- 身份提供者及登录方式（OAuth/Firebase/自建认证等）需结合部署地域、学生隐私和运营方式选定；数据库通过 `auth_uid` 保持中立。
- 阿里云 RDS、OSS、服务运行环境、域名、TLS、CDN、密钥和资源权限按独立部署文档配置；只在授权开发环境执行。
- 写作/录音真实 AI 评分、AI 自动教案生成等后续功能采用相同 Content Schema，不提前扩展核心 14 表。
- 目录与 Package 外部字段具体命名由真实 Mock、API Contracts 与 DDL 对照校准；本文件 API 路由是正式语义建议，并非已经存在的运行接口。
