# EAT 教学资源生产规范 V2.0（工具解耦 · 系统字典 · 三层阅读法工程标准）

> **版本定位**：V2.0 工程化升级版（完全兼容现有 V1.0 导入与学生端 `.json.gz` 离线包契约）。  
> **适用范围**：English Alive Tutor（EAT）教案系统、「教案管理工作台」、通用大模型辅助制课（Gemini / ChatGPT / 豆包 / 元宝）及自动化制课编译脚本。  
> **对齐契约**：`src/contracts/backend/contentSchema.ts`、`src/contracts/backend/apiContracts.ts`、`src/types/article.ts`、`src/utils/workbenchExport.ts`、`scripts/generate_audio_timeline.py`、`docs/EAT-难句精解TTS配音生成规范.md`。

---

## 一、V2.0 核心工程原则：四层职责分离

V1.0 阶段让大模型直接手写整套最终 JSON（包含 AST 词节点切分、重复词汇大词典、`detailHtmlView` 手写 SVG/HTML、甚至音频骨架），容易产生字符偏移、SVG 排版溢出和 Token 浪费。  
**V2.0 将资源生产拆解为严密的四层流水线：**

```text
[原始输入: 文章正文(txt/md)或图片(jpg/png) + 原始音频(wav/mp3/aac)]
   │
   ├─► Layer A · 确定性预处理层（人工核对 / 脚本工具）
   │      ├─ 图片 OCR 提取并人工核对纯英文正文（消除断词、标点误差）
   │      └─ ffmpeg 统一转码音频为标准 .m4a，计算真实字节 SHA-256 与 durationMs
   │
   ├─► Layer B · 大模型教研语义 IR 层（LLM 只做“教研判断”，不做繁琐排版与计算）
   │      ├─ 输出极简文章结构：段落划分 + structureRole + 分句纯文本（不手拆 marks）
   │      ├─ 输出极简词汇选词单：word + lemma + senseHint + 语境搭配 + sentenceId
   │      ├─ 输出逐句中文译文（sentence_translations）
   │      ├─ 输出句型仿写、完形目标词+3干扰项、导图、阅读理解题
   │      └─ 输出「三层阅读法」结构化 JSON（取代脆弱的手写 detailHtmlView HTML/SVG）
   │
   ├─► Layer C · 系统统一字典 & 确定性编译器（Python / Node Compiler）
   │      ├─ 读取「EAT 系统统一字典」，自动装配完整 vocab_dictionary.json（物化打包）
   │      ├─ 基于词汇单/句型/完形目标词，自动精准切分 AST TextNode 并注入 marks[]
   │      ├─ 校验 cloze 词存在于原句并自动计算 blankIndex；校验三层分段 100% 还原原句
   │      └─ 按《EAT-难句精解TTS配音生成规范》逐意群 Chunk 调用 TTS（0.72x 慢速 + 5 级停顿）+ ffmpeg 合成 diff_XX_explain.m4a 并用 ffprobe 回填 cues[]
   │
   └─► Layer D · 声学对齐层（scripts/generate_audio_timeline.py / WhisperX + VAD）
          └─ 基于 AST 全文 s001..sNNN 与 .m4a，全自动输出双边界毫秒级 audio_timeline.json
```

### 1.1 各资源职责切分矩阵

| 序号 | 资源类型 & 标准交付文件名 | 大模型（Layer B）负责输出 | 程序编译器 / 声学工具（Layer C/D）负责生成与校验 |
| :---: | :--- | :--- | :--- |
| 1 | **`article_ast.json`** | 段落 `structureRole` + 分句纯英文文本 | 分配 `pXXX`/`sXXX`/`segXXX`；匹配词表/句型/挖空自动切分 `TextNode` 并注入 `marks` |
| 2 | **`structure_mindmap.json`** | 导图树形节点与 `role` + `paragraphRefs` | 校验 `role` 枚举合法性、校验全篇段落 100% 覆盖、自动补齐版本字段 |
| 3 | **`vocab_dictionary.json`** | **选词与上下文选义清单**（动词原形 / 名词单数 / 词组原形 + 义项 + 语境搭配） | **从「系统统一字典」自动捞取音标/释义/词族并物化装配为标准 `vocab_dictionary.json`，同时为全量单词与词组生成 `voc_<snake>.mp3` 朗读音频** |
| 4 | **`difficult_sentences.json`** | 精选 3 句 + **`threeLayerAnalysis` 结构化拆解** + 意译/亮点/含中英停顿标记的 `0.72x` 讲解词 | 校验 `segments` 拼接 100% 还原原句 `text`；按《难句精解 TTS 配音生成规范》合成 `diff_01..03_explain.m4a` 并以 `ffprobe` 实测回填 `cues[]`；前端原生动画播放器渲染 |
| 5 | **`patterns.json`** | 精选 3 句 `sourceSentenceId` + 语法亮点 + 仿写模板 + 示范句 + 练习提示 | 从 AST 自动填充 `sourceText`，从译文表填充 `chineseTranslation`，反向给 AST 注入 `pattern` mark |
| 6 | **`cloze_exercises.json`** | `sentenceId` + 目标词 `word` + `hint` + 3 个同类干扰项 `distractors` | 校验 `word` 真实存在、自动计算连续 `blankIndex`、随机混洗生成 4 项 `options`、给 AST 注入 `blank` mark |
| 7 | **`reading_quiz.json`** | 4~5 道题干、A~D 选项、答案、关联段句与中文解析 | 校验 `correctAnswer ∈ {A,B,C,D}`、校验 `relatedParagraphId`/`relatedSentenceId` 真实存在 |
| 8 | **`audio_timeline.json`** | **完全不参与** | `ffmpeg` 转码 `.m4a` + WhisperX/VAD 双边界对齐 + 回填 `audioSha256`/`durationMs`/`APPROVED` |
| 9 | **`sentence_translations.json`** | 逐句自然中文译文 + 可选 `literalNote` | 自动对齐 `articleId`/`articleVersionId` 与全篇 `s001..sNNN` 覆盖校验 |

---

## 二、EAT 系统统一字典规范（生产期共享 · 发布期物化）

### 2.1 架构定位：为什么采用“生产期统一词库 + 发布期按篇物化”

学生端支持将单篇文章 `.json.gz` 包离线缓存到浏览器 `Cache Storage`，且英文单词高度存在**一词多义与语境搭配差异**（如 `yield` 在本文中是“产生回报”，在另一篇可能是“让步屈服”）。  
因此，系统字典采用两级联动结构：
1. **生产期共享主库（Master Dictionary）**：在服务端/制课仓库维护统一的词条知识库，避免每篇文章重复生成音标、词根词缀、同义辨析和常规英汉释义。
2. **发布期按篇物化（Materialize at Build/Publish）**：编译器或工作台导入器读取文章级轻量选词单 `ArticleVocabBinding[]`，查主库补齐标准属性、叠加上下文语境覆写，**物化生成标准 `vocab_dictionary.json`** 打入教案包。学生端 `dictionaryService.ts` 与现有离线包机制 **0 破坏、全兼容**。

### 2.2 系统统一字典条目 Schema（`MasterDictionaryEntry`）

```json
{
  "lexemeId": "lex_pursuit_n",
  "word": "pursuit",
  "lemma": "pursuit",
  "phonetic": "/pərˈsuːt/",
  "level": "高中",
  "senses": [
    {
      "senseId": "n_1",
      "pos": "n.",
      "chinese": "追求；追寻",
      "englishDef": "the act of trying to achieve, get, or find something"
    },
    {
      "senseId": "n_2",
      "pos": "n.",
      "chinese": "消遣；爱好；职业",
      "englishDef": "an activity that someone spends time doing for enjoyment or work"
    }
  ],
  "expansion": {
    "similarWords": [
      { "word": "pursue", "meaning": "v. 追求；追赶", "difference": "动词原形，末尾为 -ue" }
    ],
    "synonyms": [
      { "word": "quest", "meaning": "探索；探求", "nuance": "更偏重带有长期使命感的探寻" }
    ],
    "wordFamily": {
      "root": "pursue",
      "rootMeaning": "追随，追求",
      "derivatives": [
        { "word": "pursue", "pos": "v.", "meaning": "追求；从事" },
        { "word": "pursuer", "pos": "n.", "meaning": "追求者" }
      ]
    },
    "collocationsList": [
      { "phrase": "in pursuit of", "translation": "追求……；追赶……" }
    ]
  }
}
```

### 2.3 文章级轻量选词绑定（`ArticleVocabBinding` — 大模型产出格式）

大模型每篇文章只需输出以下精简列表（未命中系统词库的新词可附带 `fallback` 字段自动反哺入库）：

```json
[
  {
    "vocabId": "voc_pursuit",
    "word": "pursuit",
    "lemma": "pursuit",
    "senseId": "n_1",
    "sentenceId": "s001",
    "collocation": "in the pursuit of success (在对成功的追求中)",
    "contextualChinese": "追求"
  }
]
```

**词元归一化与收录强制规则（Lemmatization & Audio Rule）：**
1. **动词一律按原形、名词一律按单数收录**：词典键 `voc_<base_lemma>`、`word`、`phonetic` 与 `englishDef` 必须统一使用动词原形（如 `realize` / `sink` / `trigger`）或名词单数（如 `scientist` / `structure` / `earthquake`）；**动词短语/词组同样以原形作为词条头词**（如 `look for`、`consist of`、`cling to`、`free up`，不得收录 `looked for` / `consists of`）。
2. **例外清单**：仅当名词复数表达独立词义（如 `remains` 遗址/遗迹、`customs` 海关、`glasses` 眼镜）、不可数或固定动名词词条（如 `brainstorming`），或分词已独立形容词化作 `adj.` 收录（如 `lost` 失落的、`desired` 期望的）时，保留特定形态。
3. **AST 原文无损映射**：`article_ast.json` 中的 `TextNode.text` 100% 保留原文实际出现的屈折词形（如 `sank`、`Earthquakes`、`looked for`），并通过 `marks[].ref` 指向归一化后的 `voc_<base_lemma>`。
4. **单词与词组必须全部形成独立朗读音频**：所有词条（包括 `pos: "phrase"` 的多词短语，如 `behind the scenes`、`look for`、`cling to`、`common sense`、`consist of`、`so to speak`、`free up`）均须同步生成独立 `.mp3` 音频文件 `voc_<snake_case>.mp3`（存放在 `public/audio/vocab/` 与教案压缩包 `vocab_audio/`）；词典音频源未收录或连字符复合词（如 `awe-inducer`）无词条时，依次回退去连字符检索与 TTS 合成转码，**禁止遗漏词组朗读音频**。

**物化合并优先级规则：**
1. `id`：`vocabId`（规范为 `voc_<snake_case>`，短语与词组全篇唯一）。
2. `phonetic` / `level` / `englishDef` / `expansion`：优先取系统主库对应 `lexemeId` + `senseId`。
3. `chinese`：`contextualChinese`（若文章语境有特指）优先于主库 `sense.chinese`。
4. `collocation`：取本文语境搭配（若缺省再回退主库首条 `collocationsList`）。
5. `exampleSentence`：由编译器直接从 `article_ast` 中 `sentenceId` 抽取完整原句。

---

## 三、全局 ID 绑定规则与强校验契约

```text
article_ast.json (权威锚点)
 ├── articleId           ──► 与 audio_timeline / sentence_translations / patterns 一致（^[A-Za-z0-9_-]{1,64}$）
 ├── articleVersionId    ──► 与 structure_mindmap / sentence_translations / audio_timeline / patterns 一致
 ├── paragraph.id        ──► "p001", "p002"...  ──► 被 structure_mindmap[].paragraphRefs 与 reading_quiz[].relatedParagraphId 引用
 ├── sentence.id         ──► "s001", "s002"...（跨段落全局连续递增）
 │                          ──► 被 patterns / difficult_sentences / cloze / quiz / audio_timeline / sentence_translations 引用
 ├── audioSegmentKey     ──► "seg001", "seg002"...（与 audio_timeline.cues[].segmentKey 一一对应）
 └── text.marks[]        ──► 由编译器按词表/句型/完形自动注入，禁止手写悬空 ref
```

---

## 四、9 类资源最终交付 Schema（含 V2.0 三层阅读法升级）

> 工作台「8+1 目录导入」仍使用标准文件名：`article_ast.json`、`structure_mindmap.json`、`vocab_dictionary.json`、`difficult_sentences.json`、`patterns.json`、`cloze_exercises.json`、`reading_quiz.json`、`audio_timeline.json`、`sentence_translations.json`。

### 4.1 第 1–3 类资源（`article_ast`、`structure_mindmap`、`vocab_dictionary`）
* **`article_ast.json`**：`ParagraphNode -> SentenceNode -> TextNode[]` 树结构不变；编译后确保相邻句子保留分隔空格，且所有 `marks[].ref` 100% 闭环。
* **`structure_mindmap.json`**：根节点 `root`，`role` 严格限定为 `'thesis' | 'evidence_group' | 'example' | 'extension' | 'conclusion'`，`paragraphRefs` 覆盖全篇所有 `pXXX`。
* **`vocab_dictionary.json`**：交付物化后的 **`Record<string, VocabItem>` 字典对象**（键与词条 `id` 一致，动词均以原形、名词均以单数收录，复数独立词义除外；**同步交付覆盖全部单词与 `phrase` 词组的 `vocab_audio/voc_<snake_case>.mp3`**）。

### 4.2 第 4 类：B 类难句精解与「三层阅读法」结构化模型（`difficult_sentences.json` · V2.0 核心升级）

V2.0 正式启用 **`threeLayerAnalysis`（结构化 JSON）** 驱动前端原生**分镜动画 + 讲解音频播放器**，彻底替代让大模型硬编码 `detailHtmlView` HTML/SVG 的脆弱方案（旧版 `detailHtmlView` 保留为可选兼容回退字段）。

#### 完整字段定义（`ThreeLayerAnalysis`）

1. **`segments[]`（原文无损切分块）**
   * 将难句按意群/句法边界切分为若干片段 `{ id: "seg1", text: "..." }`。
   * **强校验规则**：将 `segments.map(s => s.text).join(' ')` 做空白规范化后，必须与难句原句 `text` **100% 一致（无漏词、无改词、无多余字符）**。
2. **`backbone`（第 1 层：主干层）**
   * `formula`：极简主干公式，如 `"Companies + often outperform + those"`。
   * `summary`：主干一句话中文核心意思。
   * `nodes[]`：标注主干核心成分，每项 `{ segmentId, role: 'S'|'V'|'O'|'C'|'LINK', label, note? }`。
3. **`modifiers[]`（第 2 层：修饰挂载层）**
   * 每条修饰成分 `{ id, segmentIds, kind, label, targetSegmentId, deletable, detailId? }`：
     * `kind` 枚举：`'attributive'`（定语/定语从句）、`'adverbial'`（状语/状语从句）、`'complement'`（补语）、`'appositive'`（同位语）、`'parenthetical'`（插入语）、`'discourse'`（句首话语连接词）。
     * `targetSegmentId`：动画连线的终点锚点（指向被修饰的主干或上级 `segmentId`；若修饰整句则为 `null`）。
     * `deletable`：布尔值，用于 Step 1/2 时演示“虚线可删测试——去掉修饰主干依然成立”。
     * `detailId`：若该修饰语内部含从句或长分词结构，指向 `clauseDetails` 中的对应解析 `id`。
4. **`clauseDetails[]`（第 3 层：从句/长修饰内部剖析）**
   * 每项 `{ id, modifierId, title, connectorNote?, innerTokens[], grammarSummary }`：
     * `innerTokens[]`：`{ text, role: 'CONN'|'S'|'V'|'O'|'C'|'ADV'|'ATTR', label }`，拆解从句内部引导词与小主谓宾。
5. **`walkthroughSteps[]`（4 步分镜动画与讲解词脚本）**
   * 固定按 4 个教学阶段组织（`stage: 1 | 2 | 3 | 4`）：
     * **Stage 1（抓主干）**：退隐/虚化可删修饰语，放大高亮主干 `S-V-O`。
     * **Stage 2（挂修饰）**：动态绘制矢量连线箭头，标明定语/状语/补语分别修饰谁。
     * **Stage 3（拆从句）**：聚焦展开修饰层内部的从句/分词短语小主谓宾。
     * **Stage 4（合拢顺译）**：还原全句流畅排版，揭示整句中文意译与句型记忆点。
   * 每步必须提供符合《`EAT-难句精解TTS配音生成规范.md`》的 **`narrationText`**：
     * **0.72x 慢速精讲节奏**：较常规播报放慢 1.5 倍（中文 `2.8–3.3 字/秒`、英文 `1.9–2.1 词/秒`），单步合理时长 **`6.4 秒 – 9.6 秒`**。
     * **5 级中英意群停顿标记**：严禁中英文粘连。中英边界以空格/中文逗号隔开（停顿 `340–380ms`）；短语逗号/顿号 `，` / `、`（`400–450ms`）；冒号/分号 `：` / `；`（`520–580ms`）；句号/长破折号 `。` / `——`（`720–780ms`）；每步末尾保留 `900–950ms` 呼吸空隙。
     * **发音清洗红线**：`narrationText` 中**不得使用** `“”`、`""`、`「」`、`（）`、`【】` 等装饰标点，防止 TTS 读出“引号/括号”。
6. **`narrationAudio`（音频绑定与全端发声刚需）**
   * `{ url: ".../diff_01_explain.m4a", durationMs: 46800, cues: [{ stepId, startMs, endMs }] }`，前端据音频实时播放进度精确切换动画分镜。
   * **技术规格**：单声道 AAC-LC `.m4a`，`44100 Hz`，`64–96 kbps`，响度归一化 `-16 LUFS`（峰值 `≤ -1.5 dBTP`），开启 `-movflags +faststart`。
   * **全端兼容性提醒**：iOS / iPad 原生学生端已禁用浏览器本地 `speechSynthesis`，**只有回填了真实可访问的 `narrationAudio.url`（`.m4a`），iPad/非 AI Studio 环境下的难句精解才能正常发声**。

```json
[
  {
    "id": "diff_01",
    "sentenceId": "s008",
    "text": "Companies that prioritize optimizing their methods through lean management, agile methodologies, or continuous improvement practices often outperform those that rely solely on employee effort.",
    "translation": "通过精益管理、敏捷方法论或持续改进实践来优先优化工作方法的公司，往往胜过那些仅依赖员工努力的公司。",
    "highlight": "双 that 定语从句对称对比 + through 方式状语长修饰。",
    "notes": "先抓住主干 Companies often outperform those，再逐层挂载两条定语从句。",
    "threeLayerAnalysis": {
      "schemaVersion": "2.0",
      "segments": [
        { "id": "seg1", "text": "Companies" },
        { "id": "seg2", "text": "that prioritize optimizing their methods" },
        { "id": "seg3", "text": "through lean management, agile methodologies, or continuous improvement practices" },
        { "id": "seg4", "text": "often outperform" },
        { "id": "seg5", "text": "those" },
        { "id": "seg6", "text": "that rely solely on employee effort." }
      ],
      "backbone": {
        "formula": "Companies (S) + often outperform (V) + those (O)",
        "summary": "某些公司往往胜过另一类公司",
        "nodes": [
          { "segmentId": "seg1", "role": "S", "label": "主语 S" },
          { "segmentId": "seg4", "role": "V", "label": "谓语 V（often 频度副词）" },
          { "segmentId": "seg5", "role": "O", "label": "宾语 O（指代 those companies）" }
        ]
      },
      "modifiers": [
        {
          "id": "mod1",
          "segmentIds": ["seg2"],
          "kind": "attributive",
          "label": "定语从句① · 修饰主语 Companies",
          "targetSegmentId": "seg1",
          "deletable": true,
          "detailId": "cl_01"
        },
        {
          "id": "mod2",
          "segmentIds": ["seg3"],
          "kind": "parenthetical",
          "label": "方式状语（可删） · 修饰 optimizing",
          "targetSegmentId": "seg2",
          "deletable": true,
          "detailId": "cl_02"
        },
        {
          "id": "mod3",
          "segmentIds": ["seg6"],
          "kind": "attributive",
          "label": "定语从句② · 修饰宾语 those",
          "targetSegmentId": "seg5",
          "deletable": true,
          "detailId": "cl_03"
        }
      ],
      "clauseDetails": [
        {
          "id": "cl_01",
          "modifierId": "mod1",
          "title": "定语从句① 内部结构（修饰 Companies）",
          "connectorNote": "that 作关系代词，指代 Companies 并在从句中作主语",
          "innerTokens": [
            { "text": "that", "role": "S", "label": "关系代词 / 从句主语" },
            { "text": "prioritize", "role": "V", "label": "从句谓语" },
            { "text": "optimizing their methods", "role": "O", "label": "动名词宾语" }
          ],
          "grammarSummary": "prioritize doing sth. 表示“优先做某事”。"
        }
      ],
      "walkthroughSteps": [
        {
          "stepId": "step1",
          "stage": 1,
          "badge": "1 · 主干",
          "title": "锁定主谓宾主干",
          "focusSegmentIds": ["seg1", "seg4", "seg5"],
          "dimDeletable": true,
          "startMs": 0,
          "endMs": 7400,
          "narrationText": "抓主干：—— Companies often outperform those。—— 意思是，某些公司往往胜过另一类公司。"
        }
      ],
      "narrationAudio": {
        "url": "https://<oss-bucket-domain>/articles/<articleId>/audio/diff_01_explain.m4a",
        "durationMs": 46800,
        "cues": [
          { "stepId": "step1", "startMs": 0, "endMs": 7400 }
        ]
      }
    }
  }
]
```

### 4.3 第 5–9 类资源（`patterns`、`cloze_exercises`、`reading_quiz`、`audio_timeline`、`sentence_translations`）
* **`patterns.json`**：每条必须配齐 `id`, `sourceSentenceId`, `sourceText`, `chineseTranslation`, `grammarHighlight`, `template`, `example`, `reviewStatus`, `practicePrompt`。
* **`cloze_exercises.json`**：6–10 题，`options` 严格 4 项（含 `word` 本身 + 3 个同词性形近/意近干扰词），`blankIndex` 从 1 递增。
* **`reading_quiz.json`**：4–5 题，`options` 固定 A–D，`relatedParagraphId` / `relatedSentenceId` 精准绑定 AST。
* **`audio_timeline.json`**：必须由音频工具生成真实 `.m4a` 的 `audioSha256`、`durationMs`、`status: "APPROVED"` 与双边界 `startMs < endMs`。
* **`sentence_translations.json`**：`schemaVersion: "1.0"`, `language: "zh-CN"`, `articleId` 与 `articleVersionId` 严格与 AST 一致，全句覆盖。

---

## 五、V2.0 极简大模型 IR 分轮 Prompt 模板（推荐）

> **与 V1.0 的最大区别**：V2.0 Prompt **不再要求大模型手动切分 AST `marks`、不再重复写整本词典字段、不再手写 `detailHtmlView` HTML/SVG 代码、也不生成 `audio_timeline`**，从而大幅降低截断率并提高结构准确率。

### 第 0 步（图片输入时）：OCR 文本提取与人工校对
```text
请识别我上传的图片中的英语文章，仅输出纯英文文本（标题 + 自然段），保留原始分段与标点。
要求：自动复核形近词（如 rn/m、l/I）并合并换行断词连字符，剔除页码、水印或非正文题号，不要翻译或附加解释。
```

### 第 1 轮：生成「分句基准文本 + 逐句中文译文 + 导图骨架」
```text
你是 EAT 系统的英语教研工程师。请基于下方已校对的英文文章，设定 articleId="<articleId>"，完成基础文本切分与理解，输出 3 个 JSON 代码块（严禁增删英文原文任何单词或标点）：

1. `article_sentences_ir.json`（供编译器生成 article_ast）
- 格式：{"articleId":"<articleId>", "articleVersionId":"draft-v2.0", "title":"英文标题", "paragraphs":[{"id":"p001", "structureRole":"段落功能简述", "sentences":[{"id":"s001", "text":"单句纯英文文本"}]}]}
- 要求：句子 ID（s001, s002...）跨段落全局连续递增。

2. `sentence_translations.json`
- 格式：{"schemaVersion":"1.0", "articleId":"<articleId>", "articleVersionId":"draft-v2.0", "language":"zh-CN", "items":[{"sentenceId":"s001", "translation":"自然流畅的中文译文", "literalNote":"可选的句式点拨"}]}
- 要求：100% 覆盖上面全部句子，不得遗漏。

3. `structure_mindmap.json`
- 格式符合 EAT StructureData，node.role 严格限定为 thesis | evidence_group | example | extension | conclusion，通过 paragraphRefs 覆盖全部 pXXX。

【英文正文】
<在此粘贴已核对好的英文正文>
```

### 第 2 轮：生成「极简选词表（对接系统字典）」+「完形 / 阅读理解 IR」
```text
请严格基于上一轮的 `article_sentences_ir.json`，输出以下 3 个教研 JSON 代码块：

1. `vocab_bindings_ir.json`（极简选词清单，供系统字典装配编译器补全完整词卡）
- 挑选 20~35 个值得学习的核心词汇或短语，输出数组：
  [{"vocabId":"voc_<snake_case>", "word":"词元原形（动词用原形、可数名词用单数、动词短语用原形如 look for；仅复数独立词义如 remains 或独立形容词化分词如 lost 例外）", "lemma":"词典原形", "surfaceForms":["文中实际出现的所有屈折或大小写词形"], "pos":"n./v./adj./adv./phrase", "senseHint":"中文核心义项", "collocation":"文中地道搭配（附中文）", "sentenceId":"sXXX", "level":"初中|高中|四级|雅思", "needExpansion": true|false}]
- 要求：`englishDef` 与 `phonetic` 须与归一化后的原形严格一致，不可保留过去式或复数释义；所有词条（含 `pos: "phrase"` 词组）均需触发生成 `voc_<snake_case>.mp3` 朗读音频。

2. `cloze_ir.json`（8 道听力完形，供编译器计算下标与混洗选项）
- 输出数组：[{"sentenceId":"sXXX", "word":"必须是该句中精确出现的单个单词", "hint":"词性+中文+音标", "distractors":["同词性干扰词1","干扰词2","干扰词3"]}]

3. `reading_quiz.json`（4~5 道阅读理解）
- 每题包含 id ("rq_01"...), questionNumber, question, options (A/B/C/D 四项), correctAnswer, relatedParagraphId, relatedSentenceId, explanation。
```

### 第 3 轮：生成「A 类句型仿写」+「B 类难句三层阅读法结构化 IR」
```text
请严格基于第 1 轮 `article_sentences_ir.json`，输出最后 2 个核心教学文件（不要输出 HTML 或 SVG 代码）：

1. `patterns_ir.json`（精选 3 句典型句型）
- 输出数组：[{"id":"pattern_01", "sourceSentenceId":"sXXX", "matchFragment":"句中需在AST高亮的典型结构片段", "grammarHighlight":"语法亮点总结", "template":"可套用的英文仿写模板", "example":"全新话题示范句", "practicePrompt":"给学生的中文仿写任务提示"}]

2. `difficult_sentences.json`（精选 3 句长难句，采用 V2.0 三层阅读法结构化模型）
- 每条包含：id ("diff_01"~"diff_03"), sentenceId, text（与原句100%一致）, translation, highlight, notes, threeLayerAnalysis。
- threeLayerAnalysis 字段要求：
  a) schemaVersion: "2.0"
  b) segments: [{"id":"seg1","text":"..."}] 按意群无损切分原句，用空格连接所有 segments[].text 必须 100% 还原 text 原文。
  c) backbone: {"formula":"S+V+O简式", "summary":"主干中文", "nodes":[{"segmentId":"seg1","role":"S|V|O|C|LINK","label":"中文角色标注"}]}
  d) modifiers: [{"id":"mod1","segmentIds":["seg2"],"kind":"attributive|adverbial|complement|appositive|parenthetical|discourse","label":"修饰说明","targetSegmentId":"被修饰的segId或null","deletable":true|false,"detailId":"若含从句/长短语则对应cl_01"}]
  e) clauseDetails: [{"id":"cl_01","modifierId":"mod1","title":"从句内部剖析标题","connectorNote":"引导词作用","innerTokens":[{"text":"...","role":"CONN|S|V|O|C|ADV|ATTR","label":"成分标注"}],"grammarSummary":"一句话点拨"}]
  f) walkthroughSteps: 按时间顺序编排的 4 大阶段步序（stage 1=抓主干, stage 2=意群连线, stage 3=按出现顺序逐个聚焦修饰/从句片段（每个从句/长修饰单独 1 步，均设 stage: 3 与 focusClauseId）, stage 4=合拢顺译）；每步含 stepId, stage, badge, title, focusSegmentIds, highlightModifierIds?, focusClauseId?, dimDeletable?, showTranslation?, startMs, endMs, narrationText。narrationText 必须遵守《EAT-难句精解TTS配音生成规范》：用“：——”“。——”“；——”与中文逗号分隔中英意群，禁用“”/""/（）等装饰引号括号（示例："抓主干：—— Awe is the feeling。—— 意思是，敬畏感就是那种感受。"），并按 0.72x 慢速精讲节奏设定连续递增的 startMs/endMs（单步通常 6400~9600 ms，不得使用 3~4s 的过快旧节奏），同步生成 narrationAudio.cues。
```

---

## 六、编译组装、音频处理与上线前质检清单

### 6.1 自动化后处理流程
1. **音频转码与正文时间轴**：
   * 使用 `ffmpeg` 将原始 `.wav` 转码为标准 `.m4a`（体积控制在 11.5 MB 以内以满足后端 Base64 上传限制）；
   * 调用 `scripts/generate_audio_timeline.py` / `scripts/align_audio_vad.py`（或 WhisperX）读取 `article_ast.json` 生成完整双边界 `audio_timeline.json` 并回填 `audioSha256`、`durationMs`、`status: "APPROVED"`。
2. **难句精解配音脚本生成与外部 TTS 联调校准（解耦架构）**：
   * **教案生成阶段（稳定优先，不调服务端难句 TTS）**：`<正文+音频> 形成教案资源` 仅输出结构化 `difficult_sentences.json` 与标准配音脚本 **`difficult_narration_script.md`**（含 `0.72x` 预估分镜窗口与 5 级中英停顿标记），确保 9 份 JSON、原文时间轴与生词音频高可靠极速生成；无音频时前端采用“锚定原文焦点片段 + 悬浮批注精讲卡”展示图文精讲。
   * **外部高精度配音与自动时间校准**：将 `difficult_narration_script.md` 交由外部 TTS 或人工配音流水线按《`EAT-难句精解TTS配音生成规范.md`》（`44100 Hz` 单声道 AAC-LC `.m4a`、`-16 LUFS`、`+faststart`）生成 `diff_01_explain.m4a`..`diff_03_explain.m4a` 后，在工作台「4. 难句精解」或播放器一键导入外部 `.m4a`，系统自动测量实测时长并按权重重算 `walkthroughSteps[]` 与 `narrationAudio.cues[]` 实现精确音画同步。

### 6.2 发布前强校验清单（Compiler & Workbench Checklist）
- [ ] **文本无损校验**：`article_ast` 拼接纯文本与核对稿一致；每条难句 `threeLayerAnalysis.segments` 拼接后与原句 `text` **100% 一致**。
- [ ] **词元归一化与音频闭环**：`vocab_dictionary.json` 中动词全部为原形、普通名词全部为单数（复数独立词义除外），`englishDef` 与原形一致；**全部生词与 `pos: "phrase"` 词组均已生成对应 `voc_<snake_case>.mp3` 音频文件**（`public/audio/vocab/` 与资源包 `vocab_audio/` 100% 覆盖）。
- [ ] **全局 ID 闭环**：`articleId`、`articleVersionId` 在 AST、导图、时间轴、句型、逐句译文中完全同步；`pXXX` / `sXXX` / `segXXX` 连续无断号、无悬空引用。
- [ ] **词典与标记闭环**：AST 中所有 `vocab`/`phrase` 的 `ref` 均能在已物化的 `vocab_dictionary.json` 中找到；所有 `pattern` 的 `ref` 均存在。
- [ ] **三层动画引用闭环**：`backbone.nodes[].segmentId`、`modifiers[].segmentIds` / `targetSegmentId`、`clauseDetails[].modifierId` 与 `walkthroughSteps[].focusSegmentIds` 均指向真实存在的 ID。
- [ ] **难句慢速配音与时间轴合规**：`walkthroughSteps[].narrationText` 符合中英停顿标记且无装饰引号括号；已生成 `diff_01..03_explain.m4a`（AAC-LC 44.1kHz 单声道 `-16 LUFS` `+faststart`），且 `walkthroughSteps[].startMs/endMs` 与 `narrationAudio.cues[]` 均与 `ffprobe` 实测时长 100% 一致。
- [ ] **音频双边界合规**：`audio_timeline.cues` 逐条满足 `0 <= startMs < endMs <= durationMs`，且 `audioSha256` 与待上传 `.m4a` 一致。
- [ ] **工作台验证**：在「教案管理工作台」完成 `8+1` 导入与音频上传，并在学生端「文章听读」与「难句精解」分别验证“实时中文翻译卡片”与“三层阅读法动画精讲”（含 `.m4a` 音画同步）。
