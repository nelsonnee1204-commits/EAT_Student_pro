# EAT 单目录输入转标准 Mock 包转换规则（Step 2 样板沉淀版）

> **适用场景**：给定一个包含原始素材的输入目录（`english.txt` + 可选 `chinese.txt` + `audio.m4a`），将其确定性转换为可直接导入 EAT「教案管理工作台」RDS 并在学生端完整运行（含音频同步高亮、实时中文译文、三层阅读法动画精讲）的标准教案目录（如 `src/data/mock/The_Power_of_Habits/`）。
> **样板验证**：已通过 `The Power of Habits`（6 段 / 26 句 / 28 词 / 3 难句 / 3 句型 / 8 完形 / 4 测验 / 251.307s 音频）全量契约与 SHA-256 校验。

---

## 一、输入与输出目录契约

### 1.1 输入目录规范
```text
input_dir/
├── english.txt      # 必填：纯英文文章正文（首行通常为标题）
├── chinese.txt      # 可选：已有中文参考译文（若提供则按句对齐复核；缺省由大模型直译）
└── audio.m4a        # 必填：标准 M4A 音频（AAC-LC）
```

### 1.2 输出 Mock 目录规范（缺省名 `articleMock/`，按篇命名如 `The_Power_of_Habits/`）
输出目录包含 **9 个标准 JSON 文件 + 1 个完整音频文件**（文件名严格匹配工作台 `parseEightResourceFiles` 识别规则）：

| 输出文件名 | 类型 | 用途与说明 |
| :--- | :--- | :--- |
| `article_ast.json` | 第 1 类 | 文章权威 AST 树（段落 `pXXX`、句子 `sXXX`、`audioSegmentKey: segXXX`、自动注入 `marks[]`） |
| `structure_mindmap.json` | 第 2 类 | 论证思维导图树（节点 `role` 限定枚举，`paragraphRefs` 100% 覆盖全部段落） |
| `vocab_dictionary.json` | 第 3 类 | 核心生词与短语词典（**交付以 `voc_xxx` 为键的 `Record<string, VocabItem>` 对象**，直接匹配 RDS 导入校验） |
| `difficult_sentences.json` | 第 4 类 | 3 句 B 类难句精解（含 **V2.0 `threeLayerAnalysis` 意群聚焦动画 + 时间标定**） |
| `patterns.json` | 第 5 类 | 3 句 A 类经典句型仿写（含中文译文、语法亮点、仿写模板、例句与练习提示） |
| `cloze_exercises.json` | 第 6 类 | 8 道听力完形填空（1 个原句真实单词 + 3 个同词性干扰词） |
| `reading_quiz.json` | 第 7 类 | 4 道阅读理解选择题（绑定 `relatedParagraphId` 与 `relatedSentenceId`） |
| `audio_timeline.json` | 第 8 类 | 毫秒级双边界句级时间轴（`APPROVED`，含真实 `audioSha256` 与 `durationMs`） |
| `sentence_translations.json` | 第 9 类 | 逐句中文译文（`schemaVersion: "1.0"`, `language: "zh-CN"`, 100% 覆盖全句） |
| `audio.m4a` | 音频母带 | 与输入 `audio.m4a` 字节一致（不二次有损重编码，保证哈希稳定） |
| `vocab_audio/voc_<snake>.mp3` | 生词与词组朗读音频 | 覆盖 `vocab_dictionary.json` 中**全部单词与 `pos: "phrase"` 词组**，并同步置入 `public/audio/vocab/` |
| `audio/diff_01..03_explain.m4a` | 难句讲解音轨 | 按《`EAT-难句精解TTS配音生成规范`》合成的 0.72x 双语慢速 `.m4a`，`ffprobe` 实测时间戳回填 `narrationAudio` |

---

## 二、文本预处理与权威分句规则（Layer A）

在生成任何 JSON 之前，必须按以下规则清洗 `english.txt`：
1. **文章 ID 与版本命名**：
   - `articleId`：标题转小写连字符 kebab-case（仅含 `[a-z0-9-]`，1–64 字符），如 `the-power-of-habits`。
   - `articleVersionId`：统一设为 `"draft-v2.0"`，且所有文件（AST、导图、句型、时间轴、逐句译文）保持 100% 一致。
2. **标题与冗余扫描噪音剥离**：
   - 首行为非句末标点结束的短行且未在音频开头朗读时，提取为 `article_ast.title`；
   - 自动剔除常见 OCR/扫描页脚噪音（如 `Scan to listen to the original`、页码、水印等不属正文亦未朗读的文本行）。
3. **跨行断句合并与句末标点切分**：
   - 若某行以逗号 `,`、连接词或非终止字符结尾，且下一行以小写字母开头（如 `...replace it with new routines,\n\nthe pattern will unfold...`），**必须合并为同一句**；
   - 若同一行包含多个以 `.` / `!` / `?` 结尾的独立句子，按句切分为连续的 `s001, s002, ...`；
   - **保留段落与跨句空格**：段落内除第 1 句外，后续句子首个 `TextNode` 必须以 `{ "type": "text", "text": " ", "marks": [] }` 开头，确保整段连续排版时不粘连。
4. **原文忠实性红线**：
   - 严禁擅自修改 `english.txt` 与录音中实际朗读的英文用词（即使出现轻微口语/印刷语法瑕疵，如 `because of the routine is reward.`），AST 与时间轴必须 100% 保留原句，仅在 `sentence_translations.json` 的 `literalNote` 中补充说明，确保与音频朗读逐词对齐。

---

## 三、音频处理与声学边界对齐规则（Layer D）

由于输入已是标准 `audio.m4a`，执行**无损复制 + 双边界声学对齐**：
1. **音频指纹提取**：
   - 将原文件直接复制为 `<OutputDir>/audio.m4a`（不重编码），使用 `ffprobe` 读取真实 `durationMs`，计算真实 `audioSha256`。
2. **双层级停顿聚类 + 5ms 静音谷底吸附**：
   - 若运行环境安装了 `faster-whisper`，优先用词级时间戳粗定位；
   - 若未安装 Whisper（如轻量容器环境），采用 `scripts/audio_pipeline/aligner.py`：
     1. 用 `compute_rms_db(..., hop_ms=5)` 提取 5ms 能量包络；
     2. 先以长停顿阈值（如 `min_pause_ms >= 1200ms`, `sil_db = -42dB`）聚类朗读句群；
     3. 当单行文本包含两句且中间存在较短停顿（`>= 400ms`）时，在对应词数比例窗口内匹配该句间停顿做二次劈分；
     4. 对每句起止执行 `refine_edge`（向 `-48dB` 静音谷底吸附 + `20ms/30ms` 安全缓冲），确保 `0 <= startMs < endMs <= durationMs` 且前后句不重叠（至少间隔 `20ms`）。
3. **语速门禁核验**：
   - 计算每句 `secPerWord = (endMs - startMs) / 1000 / wordCount`，正常朗读应落在 `0.35 ~ 0.90 s/word`，异常时输出复听告警。

---

## 四、教研语义生成规则（Layer B · 大模型职责）

由大模型（在 Step 2 为 AI Studio 控制台；在 Step 3 为调用 `@google/genai` API 的结构化输出）基于权威分句 `s001..sNNN` 产出教学数据：
1. **`structure_mindmap.json`**：
   - 按语义功能归并段落（每段赋予 `p001..pMMM` 与 `structureRole`），根节点 `root` 含 `thesis / evidence_group / example / extension / conclusion` 节点，`paragraphRefs` 覆盖全部 `pXXX`。
2. **`vocab_dictionary.json`**：
   - 挑选 20～35 个核心词或短语，遵循**词元归一化原则（Lemmatization）**：词条键名 `voc_<base_lemma>`、`word`、`phonetic` 与 `englishDef` 统一使用**动词原形**、**动词短语原形**与**名词单数**（如文中出现 `realized` / `sank` / `scientists` / `looked for`，词条统一归并为 `voc_realize` / `voc_sink` / `voc_scientist` / `voc_look_for`）；仅当单复数词义存在显著差异（如 `remains` 遗迹 vs `remain` 留下、`customs` 海关）或分词已独立形容词化（如 `lost` 失落的、`desired` 期望的）时保留特定形态；
   - **生词与词组朗读音频必达**：无论单词还是词组（`pos: "phrase"`），均必须通过词典音频抓包或 TTS 合成生成标准 `.mp3` 文件 `voc_<snake_case>.mp3`（含连字符复合词去连字符兜底），同步写入 `vocab_audio/` 与 `public/audio/vocab/`；
   - 每条配齐 `phonetic`、`pos`、`chinese`、`englishDef`、`collocation`、`exampleSentence`、`level`；重点核心词补充 `expansion`（`similarWords`、`synonyms`、`wordFamily`、`collocationsList`）。
3. **`sentence_translations.json`**：
   - 100% 覆盖 `s001..sNNN`；若输入目录含 `chinese.txt`，优先对照切分与润色，否则直译并保持主谓一致与中文自然流畅。
4. **`patterns.json`（3 条）**：
   - 精选 3 个适合中学生/四六级仿写的高价值句式，配齐 `sourceSentenceId`、`sourceText`、`chineseTranslation`、`grammarHighlight`、`template`、`example`、`practicePrompt`。
5. **`difficult_sentences.json`（3 条 · V2.0 三层阅读法）**：
   - 精选 3 句长难句，输出完整 `threeLayerAnalysis`（`schemaVersion: "2.0"`）：
     - `segments[]`：按意群切分，**用空格拼接必须 100% 还原 `text` 原文**；
     - `backbone`：`formula` + `summary` + `nodes[]`（主干只标 `S/V/O/C/LINK`）；
     - `modifiers[]`：`attributive / adverbial / complement / appositive / parenthetical / discourse`，标明 `targetSegmentId` 与 `deletable`；
     - `clauseDetails[]`：拆解修饰段内部的从句/短语结构（`innerTokens`）；
     - `walkthroughSteps[]` & `narrationAudio.cues[]`：按「1·抓主干 → 2·意群连线 → 3·按序逐段拆解（每个从句/修饰段独立 1 步，聚焦单个 `segmentId`）→ 4·合拢顺译」编排；`narrationText` 必须遵守《`EAT-难句精解TTS配音生成规范`》（`0.72x` 慢速节奏、使用 `：——`/`。——`/中文逗号分隔中英意群、禁用 `“”`/`""`/`（）` 等装饰标点），并按每步 `6.4s–9.6s` 预设递进 `startMs / endMs`，音频合成后以 `ffprobe` 实测时长回填。
6. **`cloze_exercises.json`（8 题）& `reading_quiz.json`（4 题）**：
   - 完形每题选 1 个原句真实存在的单个单词（不重复句子优先），`options` 含答案 + 3 个同词性干扰词；
   - 阅读理解 4 题覆盖主旨、细节、推理、词义/结构，精准绑定 `relatedParagraphId` 与 `relatedSentenceId`。

---

## 五、AST 确定性编译与全链路校验规则（Layer C · 程序职责）

**严禁由大模型手写 AST `marks[]` 切片**，必须由确定性脚本按以下步骤编译并校验：
1. **词表按长度降序匹配（含屈折词形映射）**：优先匹配多词短语（`phrase`），再匹配单词（`vocab`），通过“词元归一化键名 ← 原文屈折词形列表”（如 `voc_realize ← realized/realizes/realizing`、`voc_sink ← sank/sunk`、`voc_explorer ← explorer/explorers`）使用词边界正则精确匹配；AST `TextNode.text` 100% 保留原文实际出现的词形，同时 `marks[].ref` 指向归一化后的 `voc_<base_lemma>`；维护 `occupied[]` 字符占位数组防止同一词被多重拆碎。
2. **叠加句型标记**：计算 `vocab/phrase` 切点并集 `sorted_cuts`，生成有序 `TextNode[]`；若某句命中 `patterns.json`，给该句文本节点附加 `{ type: "pattern", ref: patternId }`（完形填空直接通过 `cloze_exercises.json` 的 `sentenceId + word` 驱动，不在 AST 中写入多余 `blank` mark）。
3. **发布前自动化强校验清单（全部通过方可交付）**：
   - `validateArticleAST(ast)`、`validateAudioTimeline(timeline)`、`validateSentenceTranslations(translations, ast)` 全部通过；
   - `audio_timeline.audioSha256 === sha256(audio.m4a)`，且 `cues.length === AST 总句数`；
   - AST 中所有 `marks[].ref`（`vocab/phrase/pattern/blank`）在对应资源文件中 100% 存在；
   - `vocab_dictionary.json` 中全部单词与 `pos: "phrase"` 词组均有对应 `voc_<snake_case>.mp3` 朗读音频文件（无零字节/HTML 假文件）；
   - 每条难句 `threeLayerAnalysis.segments.map(s => s.text).join(' ') === text` 100% 成立，且 `walkthroughSteps` 与 `narrationAudio.cues` 一一对齐。

---

## 六、第 3 步（程序化自动流水线）架构映射

依据本规则文档编写独立自动化程序（CLI 工具或工作台服务端能力）时，职责划分如下：

| 流水线步骤 | 执行引擎 | 核心机制 |
| :--- | :--- | :--- |
| **Step A**：读入 `english.txt / chinese.txt / audio.m4a` | 本地 Node / Python 程序 | 清洗噪音、提取标题、计算 `sha256` 与 `durationMs` |
| **Step B**：生成结构化教研 IR | **程序调用 Gemini API（`@google/genai`）** | 使用 `responseSchema` 强制输出分句、译文、选词、导图、句型、三层难句、完形、测验 |
| **Step C**：确定性 AST 编译与全量校验 | 本地 Node / Python 编译器 | 严格执行本文第五章规则切片 `marks[]` 并运行强校验 |
| **Step D**：声学边界自动对齐 & 难句 TTS 合成 | `scripts/audio_pipeline` + Gemini TTS + `ffmpeg`/`ffprobe` | 输出双边界 `audio_timeline.json` 及 `diff_01..03_explain.m4a`（同步回填 `narrationAudio.cues[]`） |
| **Step E（可选）**：工作台一键入库 | EAT「教案管理工作台」 | 选择输出目录，串行调用 `importDraft` → `uploadAudio` → `saveTimeline` 入库 RDS |
