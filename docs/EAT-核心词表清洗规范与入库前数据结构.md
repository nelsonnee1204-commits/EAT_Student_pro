# EAT 核心词表清洗规范与入库前数据结构（V1.0）

> **文档定位**：规定从原始教学词表（`词表_EAT_核心字典词.csv`）进入大模型补全与 PostgreSQL `vocab_lexicon` / `vocab_irregular_forms` 持久化之前的**全量确定性清洗规范、口径边界、防错校验规则与标准中间数据结构**。  
> **配套脚本与产出物**：
> - 清洗脚本：`scripts/clean_lexicon_csv.py`
> - 入库前标准种子清单：`dataset/lexicon-seed/eat_core_seed_7071.json`
> - 人工预审对照表：`dataset/lexicon-seed/eat_preclean_review_checklist.csv`（共 142 条复核项）
> - 统计与自检报告：`dataset/lexicon-seed/eat_cleaning_summary.json`

---

## 一、已拍板的业务与数据口径

1. **核心底座覆盖范围（全学段 7,071 词纳入 Core）**：
   - 将 **`小高`（495）、`初中`（1,106）、`高中`（1,498）、`四级`（1,787）与`六级`（2,185）全部 7,071 个去重词条**统一标为 **`dict_tier = 'core'`、`is_core_dict = true`**，共同进入前端本地离线 `dict_core.json.gz`。
   - **依据**：文本扩展仅增大 `dict_core.json.gz` 约 ~250KB（全包控制在 ~750–850KB），但学生端 L2 本地查词可一步覆盖小学至六级全学段；**音频不会全量预下载**，而是继续严格按“课程 L1 预热 + 点词 L2 按需懒缓存 + L3 实时补充”调度。
   - **扩展层留白**：`dict_tier = 'extended'`（`is_core_dict = false`）专门用于承接后续**教案超纲新词/长尾划词（`ai_lookup`）**与待筛选低频短语；高频实用短语可由教研按需晋升 `core`。
2. **英美拼写变体统一口径（12 组以美式为主词）**：
   - 凡原表形如 `colour (color)`、`apologise (apologize)` 的英美双拼条目，一律**以美式拼写为主词 `lemma`**，将英式拼写提取为别名（`vocab_irregular_forms.form_type = 'alias'`）。
3. **大小写专名碰撞口径（4 组小写合并）**：
   - `China/china`、`March/march`、`May/may`、`Mercury/mercury` 统一按**小写 `lemma`** 作为数据库唯一主键合并为 1 条记录，在 `chinese` 释义中显式保留 `[China] 中国`、`[March] 三月` 等专有义项，查找时忽略大小写统一命中。

---

## 二、原始 CSV 实测体检与清洗统计（脚本实跑结果）

输入文件：`词表_EAT_核心字典词.csv`（共 **7,158 行**）→ 清洗后输出：**7,071 条唯一 `lemma` + 29 条安全 `alias`**。

| 检查维度 | 实测数量 | 说明与处理结果 |
|---|---|---|
| 原始总行数 | **7,158** | 包含 72 组同形序号多行词、12 组英美冗余行 |
| 清洗后唯一 `lemma` | **7,071** | 100% 对齐 `vocab_lexicon.lemma` UNIQUE 约束 |
| 学段分布（继承最早学段后） | 小高 **495** / 初中 **1,106** / 高中 **1,498** / 四级 **1,787** / 六级 **2,185** | 全部设为 `dict_tier='core'`, `is_core_dict=true` |
| 12 组英美变体合并 | **12 组** | 全部已在原表中另有美式行；双向去重合并，保留美式主词并继承最早学段 |
| 23 条特殊符号/缩略/大小写连字符 | **23 条** | 涵盖 `o’clock`、`according (to)`、`AI (=...)`、`a.m`、`Mr (Mr.)`、`T-shirt`、`Wi-Fi`、`X-ray` 等 |
| 72 组同形词预聚合 | **72 组** | 含 **4 组**大小写碰撞、**9 组**真同形异音候选、**59 组**同音跨词性合并 |
| 单行高频多音词预警 | **35 词** | 原表只写了一行一音，但英语中常见双音（如 `record`、`live`、`desert`、`permit`、`bow`） |
| 缺失音标 / 缺失中文 | 缺音标 **2,540 词**；缺中文 **148 词** | 将通过 LLM 批量补全 + 核对 |
| 含老式 DJ 音标符号词条 | **513 词** | 含 `∫`、`(ː)` 等旧字符，脚本先做字符预处理（`∫→ʃ`, `:→ː`），再由 LLM 统一规范化 `/IPA/` |
| 主键 / `vocab_id` / 别名冲突数 | **0 冲突** | 全部 `voc_<snake_case>` 与 `aliases` 均与主词表无重名冲突 |

---

## 三、确定性清洗规则细则（Rule Spec）

### 3.1 `vocab_id` 与 `lemma` 归一化规则
- `lemma` 统一去首尾空格并转小写（极少数短语中间保留单个空格，如 `according to`、`kung fu`）。
- `vocab_id` 确定性生成规则：将 `lemma` 中的撇号 `'` 和非 `[a-z0-9]` 字符转为 `_`，合并连续 `_` 并去除首尾 `_`，加前缀 `voc_`（例如 `o'clock` → `voc_o_clock`，`a.m.` → `voc_a_m`，`according to` → `voc_according_to`）。
- 已在 7,071 词范围内校验：**0 个 `vocab_id` 碰撞**。

### 3.2 12 组英美变体清洗表（美式为主词 + 继承最早学段）

经扫描确认，下列 12 条 `课标补充` 行所括号标注的美式拼写，在原表 `四级原表` 中**均已独立存在**：

| 原始括号行 | 目标主 `lemma` (`vocab_id`) | 提取进 `aliases` | 原两行学段 | 合并继承后 `level` |
|---|---|---|---|---|
| `apologise (apologize)` | `apologize` (`voc_apologize`) | `apologise` | 高中 + 四级 | **高中** |
| `civilisation (civilization)` | `civilization` (`voc_civilization`) | `civilisation` | 高中 + 四级 | **高中** |
| `colour (color)` | `color` (`voc_color`) | `colour` | 初中 + 小高 | **小高** |
| `criticise (criticize)` | `criticize` (`voc_criticize`) | `criticise` | 高中 + 四级 | **高中** |
| `dialogue (dialog)` | `dialog` (`voc_dialog`) | `dialogue` | 初中 + 四级 | **初中** |
| `disc (disk)` | `disk` (`voc_disk`) | `disc` | 高中 + 四级 | **高中** |
| `kilometre (kilometer)` | `kilometer` (`voc_kilometer`) | `kilometre` | 初中 + 四级 | **初中** |
| `organisation (organization)` | `organization` (`voc_organization`) | `organisation` | 高中 + 四级 | **高中** |
| `organise (organize)` | `organize` (`voc_organize`) | `organise` | 初中 + 四级 | **初中** |
| `programme (program)` | `program` (`voc_program`) | `programme` | 初中 + 四级 | **初中** |
| `realise (realize)` | `realize` (`voc_realize`) | `realise` | 初中 + 四级 | **初中** |
| `recognise (recognize)` | `recognize` (`voc_recognize`) | `recognise` | 初中 + 四级 | **初中** |

> **学段继承优先级**：`小高 (1) < 初中 (2) < 高中 (3) < 四级 (4) < 六级 (5) < 雅思 (6)`，避免原表无课标字段的 `四级` 覆盖课标 `初中/高中`。

### 3.3 23 条特殊符号 / 缩略 / 标点规则（含严格 Alias 防误命中保护）

1. **防别名误伤独立主词原则（极重要）**：
   - 对 `app (=application)`、`gym (=gymnasium)`、`kilo (=kilogram)`、`photo (=photograph)`、`TV (=television)`，因 `application / gymnasium / kilogram / photograph / television` 在库中已是**独立主词**，故**严禁将全称写入缩略词的 `aliases`**（否则会导致查全称或映射表主键冲突）。主词保留 `app / gym / kilo / photo / tv`，全称仅作释义关联提示。
   - 对 `a.m` → 规范主词 `a.m.`、`aliases: ["a.m"]`，**严禁将 `"am"` 加入别名**，防止学生在文章中划选系动词 `am`（`I am...`）时误命中“上午”。
2. **其他清洗映射**：
   - `o’clock`（全角右弯引号）→ 主词 `"o'clock"`，`aliases: ["o’clock"]`；
   - `according (to)` → 规范短语主词 `"according to"`（`posHint: "phrase"`），`aliases: ["according"]`；
   - `AI (=artificial intelligence)`、`PE (=physical education)`、`BCE (...)`、`CE (...)`、`tofu (bean curd)` → 主词取 `ai` / `pe` / `bce` / `ce` / `tofu`（带标准 `displayWord` 如 `AI`），对应全称/别名（未在库中占用的）提取进 `aliases`；
   - `Mr (Mr.)` / `Mrs (Mrs.)` / `Ms (Ms.)` → 主词取 `mr` / `mrs` / `ms`（`displayWord` 分别为 `Mr.` / `Mrs.` / `Ms.`），带点形式入 `aliases`；
   - `T-shirt` / `Wi-Fi` / `X-ray` / `kung fu` / `P.M.` / `B.C.` / `i.e.` → 主词一律小写规范（如 `t-shirt` / `wi-fi`），保留原始大小写形式到 `displayWord`。

### 3.4 同形多音词与原表音标防错规则（72 组 + 35 单行预警）

原表在多个同形词上存在**历史错标或跨行缺失**：
- `lead`（r3539/r3540）：两行均错标为 `liːd`，未区分 `n. 铅`（`/led/`）；
- `object`（r4214/r4215）：两行均标为 `ˈɔbdʒikt`，未区分 `vi. 反对`（`/əbˈdʒekt/`）；
- `content`（r1312/r1313）：两行均标为 `kənˈtent`，`n. 内容` 应为 `/ˈkɒntent/`；
- `wind`（r7052）：`n. 风` 错标为动词音标 `waind`（应为 `/wɪnd/`）；
- `row`（r5424）：`n. 一排` 错标为 `rau`（应为 `/rəʊ/`）；
- `present`（r4799）：`a. 现在的` 错标为动词音标 `priˈzent`（应为 `/ˈpreznt/`）。

**清洗策略**：
- 所有 72 组同形合并项（以及 `record / live / desert / permit / bow / read` 等 35 条单行高频多音预警词）均显式标入 `eat_preclean_review_checklist.csv`；
- 进入 LLM 补全与教研预审时，强制按**分义项复核读音**：仅不同读音启用 `is_polyphone = true` + `|` 分隔，同音不同词性保持 `is_polyphone = false` + `pos` `/` 合并。

---

## 四、入库前标准数据结构定义

### 4.1 清洗后种子文件：`eat_core_seed_7071.json`

该文件可直接作为「按清单批量建词」接口的标准化输入：

```typescript
export interface NormalizedSeedEntry {
  clientItemId: string;        // "seed_0001" .. "seed_7071"
  sourceRowNumbers: number[];  // 原 CSV 行号（如合并后为 [1122, 1123]）
  rawWords: string[];          // 合并前原表词形数组
  rawWord: string;             // 主来源词形
  lemma: string;               // 唯一小写规范主键，如 "color"
  vocabId: string;             // 确定性 ID，如 "voc_color"
  displayWord: string;         // 前端展示词形，如 "AI" / "Mr." / "T-shirt" / "color"
  seedPos: string;             // 从原表释义推断的初筛词性，如 "n./v."、"phrase"
  seedPhonetic: string;        // 原表音标（已预处理 ∫->ʃ, :->ː；多行用 | 拼接）
  seedChinese: string;         // 原表中文合并锚点（4 组专名带 [China] 标记）
  level: '小高' | '初中' | '高中' | '四级' | '六级' | '雅思';
  examLevel: string;           // '四级' | '六级' | ''
  dictTier: 'core';            // V1.0 已定全量 7,071 词为 'core'
  isCoreDict: true;            // 全部纳入 dict_core.json.gz 离线底座
  isPolyphoneHint: boolean;    // 是否为同形异音候选/单行多音预警词
  aliases: string[];           // 安全无冲突别名，待写 vocab_irregular_forms(alias)
  sourceTag: string;           // 如 '四级原表+课标补充'
  needsLlmEnrich: true;        // 标记待 LLM 补全 englishDef/collocation/example/IPA
  hasLegacyIpa: boolean;       // 是否含 ∫ / (ː) 等老式音标待转现代 IPA
  reviewCategory?: string;     // 命中预审清单时的分类标签
}
```

### 4.2 入库时向 Backend 两张核心表的映射关系

| 入库前种子字段 (`NormalizedSeedEntry`) | RDS 目标表及字段 | 备注 |
|---|---|---|
| `vocabId` | `vocab_lexicon.vocab_id` (PK) | 如 `voc_color` |
| `lemma` | `vocab_lexicon.lemma` (UNIQUE) | 小写唯一 |
| `seedPos` → LLM 核定 | `vocab_lexicon.pos` | 同音合并 `n./v.`；真多音 `n.\|v.`；短语 `phrase` |
| `seedPhonetic` → LLM 现代 IPA 化 | `vocab_lexicon.phonetic` | `/.../` 格式，真多音按 `|` 对齐 |
| `seedChinese` → LLM 规范排版 | `vocab_lexicon.chinese` | 不丢失原表核心义项 |
| LLM 产出 | `english_def` / `collocation` / `example_sentence` | 严格匹配原形与对应学段难度 |
| `level` | `vocab_lexicon.level` | 合并词继承最早学段 |
| `'core'` / `true` | `vocab_lexicon.dict_tier` / `is_core_dict` | 7,071 词全量为 Core |
| `isPolyphoneHint` → LLM 核定 | `vocab_lexicon.is_polyphone` / `audio_file` | `voc_xxx.mp3` 或 `voc_lead.mp3\|voc_lead-2.mp3` |
| 初始置 `'draft'` / `'pending'` | `vocab_lexicon.review_status` / `audio_status` | 等审校与 TTS 补音后再置 `approved` 并同步 OSS |
| `aliases[]` | `vocab_irregular_forms (surface_form, lemma, form_type='alias')` | `ON CONFLICT (surface_form) DO NOTHING` |
