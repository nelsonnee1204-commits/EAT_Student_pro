# AI Studio 实施提示词

请从 GitHub 同步 EAT_Student_pro 的 `main`，在现有「教案管理工作台 → 云字典」内完成批量建词、候选词条审核和配音进度界面。保持现有 Student Pro 工程结构。

## 按以下顺序阅读

1. `docs/EAT-云字典批量建词任务契约与工作台规划.md`。先读「分卷与导入 JSON 契约 v2.1」，再读接口、任务状态和工作台规划。v2.1 是本次生成与导入字段的依据。
2. `docs/EAT-核心词表清洗规范与入库前数据结构.md`。理解词元、同形多义、真多音、别名冲突，以及原始清单到目标词条的追溯规则。种子中保留的旧字段属于溯源数据。
3. `docs/EAT-云字典与生词音频系统方案设计.md`。参考 RDS、词音、审核和快照架构。遇到字段或核心快照规则与第一份文档不一致，按 v2.1 契约处理。
4. `dataset/lexicon-output/by-letter/A01_0001-0150.json` 和 `dataset/lexicon-output/eat_lexicon_core_7071.syllabus.json`。前者是可续跑的分卷，保留 `clientItemId`。后者是累积导入候选，去掉 `clientItemId`，从种子补回 `aliases`。两份样本当前均为 150 词，7071 是全批目标。对照 `server/lexiconEnricher.ts` 和 `scripts/enrich_lexicon_7071.ts` 核对实际读写字段。

## 实现边界与验收

- 两种生成文件都省略 `definitionChinese`、`displayWord`、`examLevel`、`dictTier`、`isCoreDict`。`cefrLevel` 可空，允许 `PRE_A1 / A1 / A2 / B1 / B2 / C1 / C2`。生成的建议需要审核。真多音词按两组读音用 `|` 对齐词性、音标、释义、搭配和文件名。
- 工作台展示预检、词条对照编辑、审核、失败词重试、音频试听和发布状态。分别显示生成、入库、配音和发布的数量。用 A01 做固定测试样本，并覆盖六级词、带别名词和真多音词。
- Backend 负责 Gemini 调用、RDS 导入、TTS 和 OSS 发布。导入程序将别名写入 `vocab_irregular_forms`，为新词按 `level` 初始化核心快照资格。小高至四级为核心，六级与扩展默认不进入离线快照。接口未上线前使用符合契约的 Mock，界面明确显示当前数据来源。联调时通过统一 API Client 切换真实 Backend。
- A01 已有 150 条可试导数据。先联调 A01 的导入与配音，再生成 A02。完成后报告改动文件、验收结果和仍待 Backend 提供的接口。
