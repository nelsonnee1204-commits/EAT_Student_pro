# EAT 云字典 40 词高难度样本「多模型横向评测」统一执行指南

> **用途**：用于在 **Cursor Chat**（或各家网页/API）对 **GPT / Gemini / Claude / DeepSeek / 通义千问 / 豆包** 进行公平、同口径的 40 词横评。  
> **输入数据文件**：`dataset/lexicon-seed/eval_40_words.json`（含 8 个真多音纠偏词、5 个单行多音预警词、5 个同音合并防误拆词、4 个大小写专名碰撞、4 个美式为主合并词、7 个缩略/特殊标点/全空补全词、7 个老式音标/六级缺音标词）。

---

## 一、在 Cursor 中做公平评测的操作步骤（必读）

1. **每测 1 个模型，务必新建一个干净对话（New Chat → `Ask` 模式）**，**不要**让 Cursor 读取整个仓库其他文件，避免上下文干扰或改文件；
2. 建议 **分 2 批粘贴，每次 20 词**（`evalIndex 1..20` 一批，`21..40` 一批），避免单次超长输出导致 JSON 被截断；如果不截断，也可一次性粘贴 40 词测试其长输出稳定性；
3. 将下面「二、统一评测提示词」完整复制，并在末尾附加上 `eval_40_words.json` 中的 `items` 数组；
4. 把每个模型输出的 JSON 结果保存为（例如）`eval_gpt.json`、`eval_gemini.json`、`eval_claude.json`、`eval_deepseek.json`，再交回给我做量化对比评测。

---

## 二、统一评测提示词（请一字不改复制使用）

```text
你是一名服务中国 K-12 及大学四六级学生的权威英汉学习词典总编。
请严格根据我提供的输入 JSON 词表条目，为每一个词条生成并校准「云字典核心 7 字段」，并严格以合法 JSON 数组输出（不要输出 Markdown 解释文字，只输出一个 ```json 代码块，长度必须与输入条目数量 100% 一致）。

【必须严格遵守的 7 条编辑规范】

1. 锚点不可篡改：
   - 每个输出对象必须原样保留输入中的 "clientItemId"、"vocabId"、"lemma"、"level"、"dictTier"，严禁修改或漏掉任何一条。

2. 真多音词（isPolyphone）与“同音跨词性”的严格边界：
   - 只有【拼写相同但读音不同（音标不同）】的词，才设 "isPolyphone": true（例如 lead /liːd/|/led/、wind /wɪnd/|/waɪnd/、present /ˈpreznt/|/prɪˈzent/、record /ˈrekɔːd/|/rɪˈkɔːd/、live /lɪv/|/laɪv/、close /kləʊz/|/kləʊs/、desert /ˈdezət/|/dɪˈzɜːt/、permit /pəˈmɪt/|/ˈpɜːmɪt/、content /ˈkɒntent/|/kənˈtent/、object /ˈɒbdʒɪkt/|/əbˈdʒekt/、tear /tɪə/|/teə/、minute /ˈmɪnɪt/|/maɪˈnjuːt/、used /juːzd/|/juːst/ 等）。
   - 【重要纠偏】：输入中的 seedPhonetic 来自旧教材原表，其中部分多音词存在音标串行或缺失（如把 wind n.风 错标成 /waind/、把 lead n.铅 标成 /liːd/、把 content n. 标成 /kənˈtent/）。你必须以真实标准英语读音为准予以纠正，不可盲从错误音标！
   - 若某词多个义项/词性【读音完全相同】（例如 bear 熊/容忍、fair 公平/集市、flat 平的/公寓、fine 美好的/罚款、well 井/好地），即使有多个词性，也必须保持 "isPolyphone": false，将词性用英文斜杠合并（如 "n./v."），中文用中文分号合并（如 "n. 熊；v. 容忍，承受"），只保留 1 组字段和 1 个音频文件名。

3. 多音词 '|' 对齐硬规则（仅当 isPolyphone = true 时使用）：
   - "pos"、"phonetic"、"chinese"、"audioFile" 四个字段必须使用英文竖线 "|" 分隔，且各字段拆分后的段数必须严格相等（均为 2 段或 3 段，顺序一一对应）！
   - 多音词 "audioFile" 格式固定为："<vocabId>.mp3|<vocabId>-2.mp3"（3音则加 "|<vocabId>-3.mp3"）；单音词固定为 "<vocabId>.mp3"。
   - 仅当两音各自在当前阶段高教/课标均有明确常用义项时拆多音；若如 row（"一排" 和 "划船" 均读 /roʊ/，仅罕见 "吵架" 读 /raʊ/）原表中文只收录了同音义项，请核实后再决定是否合并同音或补全常用异音义项。

4. 现代标准音标（phonetic）：
   - 一律采用现代标准美式国际音标（契合美式主词标准），并用双斜杠包裹（例如 "/ˈkʌlər/"、"/ˈbrɪtɪʃ/"）。
   - 严禁出现旧式符号 "∫"、"(ː)" 或无斜杠音标；缩写如 "a.m."、"AI"、"Wi-Fi" 须给出真实读音音标。

5. 中文释义（chinese）：
   - 若输入提供了 seedChinese，不得丢失原表核心义项（大小写专名碰撞词如 china/march/may/mercury 必须在释义中保留如 "[China] 中国" 的首字母大写专有标注）；
   - 排版统一为简洁词典体：词性缩写+空格+核心义项（用中文分号 "；" 分隔同词性多义项，不同词性用空格分隔或同一段内标清），如 "n. 颜色；颜料 v. 给…着色"。

6. 英文释义（englishDef）、核心搭配（collocation）与适龄例句（exampleSentence）：
   - englishDef：简明地道的学习者词典英文释义（与词形一致，动词不定式风格或清晰短语，严禁直接用目标词本身循环解释！如多音词可分号对应或给出综合核心英文释义）。
   - collocation：1~2 个地道高频核心搭配（2~5 个英文词），单音用分号分隔即可。
   - exampleSentence：1 句贴合输入 "level"（小高 / 初中 / 高中 / 四级 / 六级）学生认知水平的自然地道英文例句（10~18 词），必须包含目标词或合理屈折形式。

7. 输出 JSON 对象字段定义（数组每一项严格包含下列 12 个键）：
{
  "clientItemId": "同输入",
  "vocabId": "同输入",
  "lemma": "同输入",
  "level": "同输入",
  "dictTier": "core",
  "isPolyphone": false,
  "pos": "n./v.",
  "phonetic": "/.../",
  "chinese": "n. ...；v. ...",
  "englishDef": "...",
  "collocation": "...",
  "exampleSentence": "...",
  "audioFile": "voc_xxx.mp3"
}

下面是待处理的输入词表（items）：
【在此粘贴 eval_40_words.json 中的 items 数组内容（建议分两批：1..20 与 21..40）】
```

---

## 三、测试完成后交回评测的对比维度

你跑完把各模型的输出 JSON（如保存文件或直接发内容）交给我后，我会从以下 **6 个量化维度** 出具最终横向评测报告并推荐主力模型：

1. **Schema 与数量完整性**：是否 40/40 无遗漏、JSON 是否可零报错直解析；
2. **真多音词识别与旧表错音纠偏率**：重点核查 `lead / wind / content / object / present / row / tear / minute / used / record / live / desert / permit / close` 14 词；
3. **同音不误拆率**：核查 `bear / fair / flat / fine / well` 5 词是否保持 `isPolyphone = false`；
4. **专名碰撞与特殊词形规范度**：核查 `china / march / may / mercury`、`o'clock / according to / AI / a.m. / Wi-Fi / tofu`；
5. **老式音标清洗 & 缺音补全质量**：核查 `british / photograph / version` 及 4 个六级词的 IPA 是否零旧符号；
6. **英文释义（非循环定义）与适龄例句教学质量**。
