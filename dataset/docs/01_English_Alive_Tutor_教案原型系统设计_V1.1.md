# English Alive Tutor — 教案原型系统需求与实现设计 V1.1

- 日期：2026-11-01
- 交付对象：Codex Code / Google AI Studio
- 状态：可实施的 PoC 开发说明；不包含生产数据库设计
- **本文件只定义教案原型**。音频转写与时间对齐属于**预处理**，详见独立文件《02_English_Alive_Tutor_音频对齐落地方案_V1.1.md》。原型**不得**运行 MFA、WhisperX、Whisper 或自动估算时间戳。
- 基准素材：`01_音频修订工作底稿_V1.1.md`、`MethodoverEffort.mp3`、`article_ast_mock.json`、`structure_mock.json`、`pattern_mock.json`、`audio_timeline_mock.json`。

## 1. 项目目标与范围

构建 iPad / iPhone / Android Pad / Android 手机可演示的文档型教案 PoC。**一份 Article JSON AST** 驱动学生的阅读/精读、听力填空、结构速记、写作框架、典型句型，以及教师预览/审核；演示音频与文章关联。开发初期在浏览器验证 React UI，后续用 Capacitor 封装移动端。

**非目标**：生产数据库、账号和权限、在线 AI 调用、实时音频转写或对齐、真实发音评分、复杂多端同步、完整桌面端、词级同步、自动将任意 OCR 结果当作已审核原文。

## 2. 技术平台

- React + TypeScript + Vite；Tailwind CSS + shadcn/ui；可使用 Zustand / TanStack Query，但 PoC 可简化状态管理。
- iOS/iPadOS 使用 Capacitor + WKWebView；Android 使用 Capacitor + Android WebView。
- Article Renderer 基于 HTML/CSS/DOM；文章结构可先用分层卡片/HTML，后续升级 SVG/思维导图。
- 本地数据：静态 Mock JSON；教师编辑草稿优先使用浏览器内存或本地开发态持久化，明确不构成生产同步；移动端离线资源机制在 PoC 中只验证已打包资源可访问。
- 兼容性：屏幕适配手机单栏和平板双栏，触摸点击词汇、句子，键盘输入填空和写作。
- 严格分离数据适配层、视图引擎、AudioController，未来更换前端或引入 Spring Boot API 时无需更改文章权威格式。

## 3. 文章原文与工作底稿

本轮以**音频修订版**《Methods over Effort》作为示例。工作底稿保留三大教学部分：

1. 英文原文解析：七个自然段、原文、段落论证角色与结构速记。
2. 重点句子学习：A 类**仅三条**典型句，各含原句、译文、亮点、仿写结构、仿写示范；B 类**仅三条**难句分析。不得自行添加旧版本中更多的典型句。
3. 核心词汇：名词、动词、形容词/副词及短语。

原工作底稿中的独立“四、值得仿写的句型”和“五”不进入此版；A 类示范句是教学附加内容，**不得写入英文原文正文**。

该文字稿由随 MP3 提供的朗读文本修订而来，尚未通过独立 ASR 完成逐字复核；正式音频关联须由预处理流程核验。示例 Mock 可以读取该稿，但不得宣布已正式对齐。

## 4. 数据契约（强制）

### 4.1 Article JSON AST

- `schemaVersion`: V1.0 约定版本。
- `articleId`、`articleVersionId`、`title`、`content`。
- `content` 包含 `paragraph`，下含 `sentence`，再下含 `text`。保留全部正文字符、空格、标点。
- paragraph 有 `id` 和 `structureRole`；sentence 有 `id`、`audioSegmentKey`；text 可含 `marks`。
- `marks` 可以使用 `vocab / phrase / pattern / blank`（以及纯排版标记），每条有 `instanceId` 和业务 `ref`；引用资源由 Mock Resource Repository 提供。
- `audio` 在 sentence 上为 `audioSegmentKey`，不是正文里硬编码的时间戳；`structure` 在 paragraph 或独立结构资源中关联。article/paragraph/sentence 是 Node，不是需要数据库实体表的独立权威正文。
- 所有课堂视图都从 AST 和专项资源投影生成，禁止各自保留可编辑的文章副本。

### 4.2 独立资源

- `structure_mock.json`：独立分层文章结构，节点引用 `paragraphId`；支持中心论点、四个例证、升华与结论。
- `pattern_mock.json`：仅三个 A 类典型句的仿写骨架、示范句和原文句子引用；B 类难句可在学习视图以笔记显示，但不额外进入 A 类。
- 词汇/短语 Mock 可由工作底稿导出；允许初期人工生成 JSON，但资源 ID 必须一致。
- `audio_timeline_mock.json`：**外部已生成的**音频时间轴，形式为 `audioAssetId`, `articleVersionId`, `status`, `cues[]`，各 cue 含 `segmentKey`, `sentenceId`, `startMs`, `endMs`, `text?`。
- `startMs/endMs` 允许 `null`，状态为 `NOT_ALIGNED` 或 `TRANSCRIPT_PENDING` 时禁止执行伪造的“精确句子播放”。可以播放整段音频并提示“时间轴待导入”。

**建议标准状态**：`NOT_ALIGNED` / `TRANSCRIPT_PENDING` / `ALIGNED_NEEDS_REVIEW` / `APPROVED` / `FAILED`。仅 `APPROVED` 允许在正式教学界面默认启用精确点句播放；PoC 允许在审核页测试 `ALIGNED_NEEDS_REVIEW`。

### 4.3 时间单位与关联

一律采用**毫秒整数**，时间区间为 `[startMs, endMs)`；对每条 cue 校验 `0 <= startMs < endMs <= durationMs`，同一音轨的句子按正文顺序排列。音频版本变化时必须提供对应的新时间轴；不能沿用旧音轨的时间值。

## 5. A 类文档视图：功能需求

| 视图 | 输入 | 显示/交互 | 验收 |
|---|---|---|---|
| 普通阅读 | AST | 自然段与句子，不显示教学色标 | 文本与原文完全一致 |
| 精读阅读 | AST + vocab/phrase/pattern | 点击词汇弹卡；高亮典型句；可折叠讲解 | 点击范围定位正确，退出后原文不变 |
| 听力留白 | AST + blank 配置 | 对选定词/短语留白、输入、提示、显示答案 | 生成视图不改变 AST 正文 |
| 结构速记 | AST + Structure | 树/提纲：论点 → 学习/商业/体育/创意 → 升华 → 结论 | 点击结构节点定位到原文段落 |
| 写作结构 | AST + Structure | 隐藏正文，仅显示段落结构提示与输入区 | 写作文本单独存草稿，不回写原文 |
| 典型句仿写 | A 类 3 句 + Pattern | 原句、译文、亮点、骨架、示范和仿写输入 | 不出现第四条 A 类典型句 |
| 难句解析 | B 类 3 句 | 原句、释义、亮点及原文定位 | 不自动升格成 A 类 |
| 教师审核 | 同一 Renderer + 编辑工具 | 选中文字加/删 Mark、查看引用、审阅音频 cue | 保存后的 AST 重开不丢 Mark，支持撤销 |

## 6. 音频交互：只消费成果

原型接收 `MethodoverEffort.mp3`（或项目内配置的音频资源）与 `audio_timeline_mock.json`/正式 `alignment.json`。

- `AudioController.load(audioAsset)`、`play()`、`pause()`、`seekTo(ms)`、`playSegment(segmentKey)`、`getPosition()`。
- `AudioSyncEngine` 建立 `segmentKey ↔ cue ↔ sentenceId` 映射。点句触发 `playSegment`；播放进度变化触发句子高亮。
- 有效 cue 才允许逐句循环；时间轴缺失时，句子显示“待对齐”，全文播放仍可使用。
- 支持切换全文和单句模式；原型至少实现播放、暂停、速度 0.75x/1x/1.25x、逐句高亮、句循环。
- **不在原型中**下载识别模型、调用云 ASR、安装 MFA、自动修改 Transcript 或静默调整时间轴。

## 7. 教师审核工具

- 在学生视图同一文档上进入审核模式；教师可以选中原文添加/删除 vocab、phrase、blank 等 Mark，或管理 pattern 引用。
- 所有变更通过受控 AST 操作（例如 `addMark`, `removeMark`, `setParagraphRole`, `linkPattern`），禁止直接拼接字符串改 JSON。
- 实现 schema 验证、节点 ID 唯一、资源 ID 有效、选择范围有效、原文不被不经确认的 AI 操作修改。
- 修改原文时，应要求用户确认，标记依赖的音频和练习资源需要复核。
- 提供 Article JSON 下载/导入、Mock 重置、操作记录（至少本会话内）。

## 8. 目录与组件建议

```text
src/
  data/{article_ast_mock.json,structure_mock.json,pattern_mock.json,audio_timeline_mock.json}
  domain/{articleTypes.ts,schema.ts,resourceTypes.ts,audioTimelineTypes.ts}
  services/{mockRepository.ts,articleOperations.ts,audioController.ts,audioSync.ts}
  components/article/{ArticleRenderer.tsx,SentenceView.tsx,SemanticMark.tsx}
  views/{ReadingView.tsx,ListeningBlankView.tsx,StructureView.tsx,WritingView.tsx,PatternsView.tsx,TeacherReviewView.tsx}
  app/{App.tsx,routes.ts}
public/audio/MethodoverEffort.mp3
```

目录是建议，不限定实现细节；请保持界面组件和业务数据层可替换。

## 9. 开发阶段与验收测试

1. **P0 数据契约**：验证 AST 格式与引用，加载七段文章、三条典型句和三条难句。
2. **P1 阅读/精读**：普通阅读、教学标注、词汇卡、典型句引用。逐字符抽取正文与工作底稿一致。
3. **P2 听力留白**：选定文字隐藏、检查、显示答案；保留原文不变。
4. **P3 结构与写作**：结构层级、段落定位、写作草稿。
5. **P4 教师审核**：增加/删除 Mark、操作撤销、导出并重新导入 AST。
6. **P5 音频消费**：导入外部对齐产物；有 cue 时点句播与高亮，无 cue 时安全降级为全文播放。
7. **P6 移动验收**：iPad / iPhone / Android Pad / Android 手机触摸、横竖屏、离线资源。

**关键自动化测试**：正文完整性；重复 ID；未知 Mark Type；不存在的资源引用；多标签重叠；音频 cue 的顺序/时间范围；cue 缺失降级；同一 AST 不同视图不产生正文差异。

## 10. 给 Codex / Google AI Studio 的主任务指令

> 使用本文件与 `mock/` 中的 JSON 实现一个 React + TypeScript + Vite 的 English Alive Tutor 文档视图 PoC。以 Article JSON AST 为唯一原文。优先做普通阅读、精读高亮、听力留白、文章结构、三条典型句仿写、教师审核，最后接入音频播放器。素材采用 Mock，暂不建后端/数据库、不接 AI API。不运行 ASR/MFA/WhisperX；只消费独立预处理生成的 audio timeline。若 cue 为 null，则应提示未对齐，绝不模拟为真实同步。实现所有组件和接口、数据验证、基本测试及 README，并确保 iPad / 手机自适应。

## 11. 风险与边界

- 教学工作底稿里的部分历史 OCR 表述与 MP3 不一致，当前修订稿仍标为“待独立 ASR 复核”。发布正式句子播放须校对文字和音轨。
- 从 Mock 生成的字词标注可能不完全，PoC 允许部分标注；不能为了填充 UI 而编造更多 A 类典型句。
- 页面展示的精读说明、英中翻译等均来源于工作底稿或在 Mock 中明确标识为示例；AI 自动评价不在范围内。
- 资源版权和商业分发权限由生产发布流程另行审核，本次只是本地教学技术验证。
