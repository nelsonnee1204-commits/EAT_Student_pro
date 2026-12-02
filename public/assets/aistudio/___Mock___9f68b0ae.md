# 原型题 Mock 数据

> 用途：给原型系统一个可直接加载的题目样本，以及说明字段含义的结构定义。
>
> 只有一个原则：**每个空必须能指认唯一一句证据句**。这份样本里每个字段的存在，都是为了支撑这条原则。

---

## 一、结构定义

数据分两层：语篇（Passage）和空（Blank）。一个语篇含 1 个句子列表和 10 个空，空通过 `sentenceNo` 挂到句子上。

### 1.1 语篇级字段

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | ✓ | 语篇编号，规则 `ZK-{体裁3}-{四位序号}` |
| `grade` | string | ✓ | 学段，中考为 `J9` |
| `exam` | string | ✓ | 考试类型，`zhongkao` |
| `genre` | string | ✓ | `narrative` / `expository` / `argumentative` / `practical` |
| `topic` | string | ✓ | 主题，用于去重（近 20 篇不重复） |
| `wordCount` | number | ✓ | 全文词数（不含选项） |
| `difficulty` | number | ✓ | 整篇难度 1–5 |
| `sentences` | array | ✓ | 句子列表，编号从 1 开始，**后续一切定位都基于这套编号** |
| `structureMap` | array | ✓ | 结构图，体裁不同字段不同（记叙：人物/事件/转折/升华） |
| `targetWords` | array | ○ | 本篇值得收进复习队列的词与搭配 |
| `blanks` | array | ✓ | 空列表，长度 10 |
| `audioUrl` | string \| null | ○ | 音频地址；原型阶段可留空 |
| `source` | object | ✓ | 来源类型与出处，入库后不可改 |

**`sentences[].text` 的写法**：用 `{{n}}` 标记第 n 空，例如 `my voice {{1}}.`。前端把它们替换成下划线或已选词。

**断句规则**（影响证据句能否指认，边界要说清）：以句号、问号、叹号切分；引号内的独立句子单独编号；分号不切。

### 1.2 空级字段

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `no` | number | ✓ | 空号，与 `{{n}}` 对应 |
| `sentenceNo` | number | ✓ | 设空所在句编号 |
| `options` | string[4] | ✓ | 四个选项 |
| `correctIndex` | number | ✓ | 正确项下标，0–3 |
| `knowledge` | string[] | ✓ | 考点编码，如 `K1.3`；可多个 |
| `ability` | string[] | ○ | 预留字段，本期不参与计算 |
| `clueType` | string | ✓ | `C1`–`C8` 或 `L`；**只能一个** |
| `evidenceSentence` | number \| null | ✓ | 证据句编号；**L 型必须为 null** |
| `evidenceScope` | string \| null | ✓ | `same` / `prev` / `next` / `far` |
| `knowledgePoint` | string \| null | ✓ | **L 型必填**，如 `focus on 固定搭配` |
| `distractors` | array | ✓ | 与 `options` 等长，正确项填 `null`，其余填 D1–D6 |
| `difficulty` | number | ✓ | 单空难度 1–5 |
| `explain` | object | ✓ | 四段解析，见下 |
| `qaFlag` | string | ✓ | 质检标记，正常为 `ok` |

**`evidenceScope` 的四个取值**

| 值 | 含义 |
|---|---|
| `same` | 证据在同一句内 |
| `prev` | 紧邻上一句 |
| `next` | 紧邻下一句 |
| `far` | 隔两句以上，或跨段 |

这个字段不是给标注人看的，是给诊断用的：证据在 `far` 而学生答错，多半是「只见局部」。

**`explain` 的四段**

| 键 | 内容要求 | 反例 |
|---|---|---|
| `clue` | 一句话说清线索在哪、什么关系 | ✗「根据上下文可知」 |
| `whyCorrect` | 为什么只有这个答案成立 | ✗「A 是正确答案」 |
| `whyWrong` | 三个错项逐一说明，指出错在方向/范畴/搭配 | ✗「其余选项不符合题意」 |
| `transfer` | 一句可迁移的规则，必须可操作 | ✗「注意积累词汇」 |

`whyWrong` 是对象，键为选项文本。**学生八成时间在看「我选的那个为什么不对」**，这一段省了，解析就废了。

### 1.3 这份数据支撑哪些功能

| 字段 | 用在哪 |
|---|---|
| `clueType` + `evidenceSentence` | 线索链连线的两端 |
| `evidenceScope` | 提示文案（「证据在下一句」）+ 只见局部判定 |
| `explain.clue` | L2 提问的素材 |
| `explain.whyWrong` | L3 逐项点评 |
| `distractors` | 判错分支（D1/D3 走近错，D5 走远错）+ 错因统计 |
| `knowledgePoint` | L 型空的提示文案 |
| `targetWords` | 单篇结束时的「可迁移表达」 |

---

## 二、原题数据（完整样本）

```json
{
  "id": "ZK-NAR-0001",
  "grade": "J9",
  "exam": "zhongkao",
  "genre": "narrative",
  "topic": "成长·克服当众讲话的恐惧",
  "wordCount": 218,
  "difficulty": 3,
  "audioUrl": null,
  "source": { "type": "original", "ref": "MVP 原型样题 A" },

  "structureMap": [
    { "label": "人物", "value": "我，初二，害怕当众说话" },
    { "label": "事件", "value": "加入演讲社，第一次上台彻底失败" },
    { "label": "转折", "value": "Ms. Li 没有嘲笑，指出害怕会因逃避而变大" },
    { "label": "升华", "value": "半年后获奖，转而帮助别人" }
  ],

  "targetWords": [
    { "word": "run away from", "kind": "phrase", "zh": "逃避" },
    { "word": "believe one's ears", "kind": "phrase", "zh": "不敢相信自己的耳朵" },
    { "word": "not a shame", "kind": "rare-sense", "zh": "不是丢人的事" }
  ],

  "sentences": [
    { "no": 1,  "text": "When I was in Grade 8, I was afraid of speaking in public." },
    { "no": 2,  "text": "Every time the teacher asked me a question, my face turned red and my voice {{1}}." },
    { "no": 3,  "text": "I wanted to change, so I joined the school speech club." },
    { "no": 4,  "text": "The first meeting was a disaster." },
    { "no": 5,  "text": "I stood in front of ten students and forgot every word." },
    { "no": 6,  "text": "I felt so {{2}} that I almost gave up." },
    { "no": 7,  "text": "But our club teacher, Ms. Li, didn't laugh at me." },
    { "no": 8,  "text": "She said, \"Nobody is born {{3}}." },
    { "no": 9,  "text": "Fear only grows when you run away from it.\"" },
    { "no": 10, "text": "From then on, I practised for thirty minutes every day, {{4}} in front of a mirror." },
    { "no": 11, "text": "I recorded my voice and listened to it again and again." },
    { "no": 12, "text": "Slowly, I learned to control my {{5}} and to look at my listeners." },
    { "no": 13, "text": "Half a year later, I {{6}} the school speech competition." },
    { "no": 14, "text": "When my name was announced as the winner, I could hardly believe my {{7}}." },
    { "no": 15, "text": "Ms. Li smiled and said, \"See? You didn't lose to the audience." },
    { "no": 16, "text": "You only had to {{8}} your own fear.\"" },
    { "no": 17, "text": "Now I often {{9}} others with their speeches." },
    { "no": 18, "text": "I always tell them the same thing: being nervous is not a shame; it is simply a {{10}} that you care." }
  ],

  "blanks": [
    {
      "no": 1, "sentenceNo": 2,
      "options": ["rose", "shook", "dropped", "disappeared"],
      "correctIndex": 1,
      "knowledge": ["K1.1"], "ability": ["A2"],
      "clueType": "C7", "knowledgePoint": null,
      "evidenceSentence": 2, "evidenceScope": "same",
      "distractors": ["D1", null, "D1", "D1"],
      "difficulty": 2,
      "explain": {
        "clue": "and 连接两个并列谓语：face turned red 与 voice ____ 是同一次紧张的两个表现。",
        "whyCorrect": "脸红是紧张，声音对应的生理反应是发抖，shook 与之并列最贴切。",
        "whyWrong": {
          "rose": "声音抬高是情绪激动，与「脸红、害怕」不同向。",
          "dropped": "声音变低不等于紧张，与「脸红」也无并列关系。",
          "disappeared": "声音消失是结果不是状态，程度过重。"
        },
        "transfer": "看到 A and B 并列，B 的词义方向要能被 A 锁定。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 2, "sentenceNo": 6,
      "options": ["proud", "bored", "embarrassed", "relaxed"],
      "correctIndex": 2,
      "knowledge": ["K1.3"], "ability": ["A2"],
      "clueType": "C4", "knowledgePoint": null,
      "evidenceSentence": 5, "evidenceScope": "prev",
      "distractors": ["D3", "D6", null, "D3"],
      "difficulty": 3,
      "explain": {
        "clue": "上一句是原因：站在十个同学面前把每个词都忘光了。本句是它造成的结果。",
        "whyCorrect": "当众忘词引发的是难堪，embarrassed 与因果链一致。",
        "whyWrong": {
          "proud": "方向相反，忘词不会让人自豪。",
          "bored": "文中无无聊线索，属过度推断。",
          "relaxed": "与「几乎放弃」矛盾。"
        },
        "transfer": "so ... that ... 结构前一定有原因句，情绪词必须由原因定方向。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 3, "sentenceNo": 8,
      "options": ["brave", "clever", "polite", "honest"],
      "correctIndex": 0,
      "knowledge": ["K1.3"], "ability": ["A2"],
      "clueType": "C3", "knowledgePoint": null,
      "evidenceSentence": 9, "evidenceScope": "next",
      "distractors": ["D1", "D1", "D1"],
      "difficulty": 3,
      "explain": {
        "clue": "下一句说「害怕只会因为你逃避而变大」，与本空构成正反对照。",
        "whyCorrect": "与 fear 方向相反、且属「品质」范畴的只有 brave。",
        "whyWrong": {
          "clever": "智力与「害怕演讲」无关，全文无智力线索。",
          "polite": "礼貌与恐惧不对立。",
          "honest": "诚实是品质词，但后句不谈真假，方向没对上。"
        },
        "transfer": "Nobody is born ... 这类绝对化开头后常接品质词，方向由下一句定。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 4, "sentenceNo": 10,
      "options": ["usually", "simply", "even", "hardly"],
      "correctIndex": 2,
      "knowledge": ["K1.4"], "ability": ["A2"],
      "clueType": "C7", "knowledgePoint": null,
      "evidenceSentence": 10, "evidenceScope": "same",
      "distractors": ["D1", "D1", null, "D3"],
      "difficulty": 4,
      "explain": {
        "clue": "前半句「每天练三十分钟」已是常规付出，后半句「对着镜子」是更进一步的强调。",
        "whyCorrect": "even 表递进强调，把「对着镜子」推到「连这个都做」的程度。",
        "whyWrong": {
          "usually": "与 every day 重复，且不表递进。",
          "simply": "弱化语气，与后文苦练不符。",
          "hardly": "否定，逻辑相反。"
        },
        "transfer": "逗号后接一个更极端的具体做法，优先考虑 even。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 5, "sentenceNo": 12,
      "options": ["sadness", "nervousness", "curiosity", "kindness"],
      "correctIndex": 1,
      "knowledge": ["K1.2"], "ability": ["A2"],
      "clueType": "C1", "knowledgePoint": null,
      "evidenceSentence": 18, "evidenceScope": "far",
      "distractors": ["D1", "D1", "D1"],
      "difficulty": 4,
      "explain": {
        "clue": "末段出现原词 nervous（being nervous is not a shame），与本空 nervousness 同源复现。",
        "whyCorrect": "全文情绪主线是「紧张」，这里要控制的正是紧张。",
        "whyWrong": {
          "sadness": "悲伤不是本文主线，全文无悲伤描写。",
          "curiosity": "与练习、上台的情境无关。",
          "kindness": "是他人品质，不是自己要控制的东西。"
        },
        "transfer": "首段与末段常埋同一个词的复现，做完一篇要回看首末段。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 6, "sentenceNo": 13,
      "options": ["missed", "watched", "entered", "judged"],
      "correctIndex": 2,
      "knowledge": ["K1.1"], "ability": ["A2"],
      "clueType": "C4", "knowledgePoint": null,
      "evidenceSentence": 14, "evidenceScope": "next",
      "distractors": ["D3", "D3", null, "D6"],
      "difficulty": 3,
      "explain": {
        "clue": "下一句「我的名字被宣布为冠军」是结果，说明这场比赛的参与者就是我。",
        "whyCorrect": "只有 entered（报名参加）能引出「我成了冠军」这个结果。",
        "whyWrong": {
          "missed": "错过比赛就不可能获奖，因果断裂。",
          "watched": "旁观者不会成为被宣布的冠军。",
          "judged": "当评委不会有获奖一说。"
        },
        "transfer": "用结果句反推动作：能导致这个结果的只能是哪个动作。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 7, "sentenceNo": 14,
      "options": ["ears", "eyes", "hands", "legs"],
      "correctIndex": 0,
      "knowledge": ["K2.3"], "ability": ["A4"],
      "clueType": "L",
      "knowledgePoint": "believe one's ears 不敢相信自己的耳朵（听到好消息时用）",
      "evidenceSentence": null, "evidenceScope": null,
      "distractors": [null, "D1", "D1", "D1"],
      "difficulty": 3,
      "explain": {
        "clue": "这是固定搭配，不靠上下文推断：could hardly believe my ears。",
        "whyCorrect": "听到名字被念出来是听觉信息，搭配固定用 ears。",
        "whyWrong": {
          "eyes": "believe one's eyes 用于看到的事物，这里是听到。",
          "hands": "无此搭配。",
          "legs": "无此搭配。"
        },
        "transfer": "believe one's ears / eyes 按「听到」还是「看到」区分。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 8, "sentenceNo": 16,
      "options": ["beat", "blame", "believe", "hide"],
      "correctIndex": 0,
      "knowledge": ["K1.1"], "ability": ["A2"],
      "clueType": "C3", "knowledgePoint": null,
      "evidenceSentence": 15, "evidenceScope": "prev",
      "distractors": [null, "D3", "D1", "D3"],
      "difficulty": 4,
      "explain": {
        "clue": "上一句「你没有输给听众」是反向铺垫：真正要对付的不是别人，是自己心里的恐惧。",
        "whyCorrect": "beat your fear 与「不是输给听众」构成对立，方向一致。",
        "whyWrong": {
          "blame": "责怪恐惧不成立，与「克服」方向相反。",
          "believe": "搭配成立但语义空转，与上句无对照关系。",
          "hide": "隐藏恐惧与「战胜自己」相反。"
        },
        "transfer": "You didn't A. You only had to B. 结构中，B 与 A 反向。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 9, "sentenceNo": 17,
      "options": ["compare", "help", "trouble", "replace"],
      "correctIndex": 1,
      "knowledge": ["K1.1"], "ability": ["A2"],
      "clueType": "C7", "knowledgePoint": null,
      "evidenceSentence": 7, "evidenceScope": "far",
      "distractors": ["D1", null, "D3", "D1"],
      "difficulty": 2,
      "explain": {
        "clue": "结构对照：过去 Ms. Li 帮我（didn't laugh at me），现在轮到我帮别人。",
        "whyCorrect": "help 完成「受助→助人」的闭环。",
        "whyWrong": {
          "compare": "与他人比较，与自己成长的主线无关。",
          "trouble": "方向相反。",
          "replace": "替换他人与「传递帮助」不是一回事。"
        },
        "transfer": "末段出现 Now I often ...，多半是前文某件事的镜像动作。"
      },
      "qaFlag": "ok"
    },
    {
      "no": 10, "sentenceNo": 18,
      "options": ["sign", "rule", "gift", "mistake"],
      "correctIndex": 0,
      "knowledge": ["K1.2"], "ability": ["A2"],
      "clueType": "C3", "knowledgePoint": null,
      "evidenceSentence": 18, "evidenceScope": "same",
      "distractors": [null, "D1", "D1", "D3"],
      "difficulty": 3,
      "explain": {
        "clue": "同句内 not a shame 与 it is simply a ____ 构成「否定—肯定」对照。",
        "whyCorrect": "不是丢人，而是「你在乎」的一个迹象，sign 承接这层对照。",
        "whyWrong": {
          "rule": "紧张不是规则。",
          "gift": "褒义过强，与「不是丢人」的轻描淡写不匹配。",
          "mistake": "与「不是丢人」同向，重复否定，句意断裂。"
        },
        "transfer": "not A; it is simply B 结构中，B 必须与 A 在同一语义轴上反向。"
      },
      "qaFlag": "ok"
    }
  ]
}
```

---

## 三、这份样本覆盖了什么

用它当唯一的 mock，是为了让原型把所有分支都能跑一遍。

| 覆盖点 | 体现 |
|---|---|
| 线索类型 | C1（空5）/ C3（空3、8、10）/ C4（空2、6）/ C7（空1、4、9）/ L（空7），五类齐 |
| 证据跨度 | same（1、4、10）/ prev（2、8）/ next（3、6）/ far（5、9），四种齐 |
| 远证据 | 空 5 要回到末段找 nervous，空 9 要回到第 7 句 |
| L 型对照 | 空 7 是纯搭配，用来验证「不找线索、直接给知识点」的另一条分支 |
| 难度分布 | 2/3/3/4/4/3/3/4/2/3，覆盖中考主流区间 |
| 四分支 | 空 2 的 proud 属 D3（方向反）→ 走近错；空 5 的 D1 群 → 走近错 |

如果是两篇的完整题库，第二篇（说明文）按同一结构补一份即可，字段完全一致。

---

## 四、写这份数据时的两条约定

**一、`evidenceSentence` 填不出来，这题就不合格。** 不许用「上文提到过」这种模糊说法代替，必须是一个具体编号。L 型除外，但 L 型必须填 `knowledgePoint`。

**二、`clueNote` 不写解析。** 控制在 15–40 字，只写「谁和谁、什么关系、因此填什么方向」。写得比解析还长，说明在写解析，不是在写线索。
