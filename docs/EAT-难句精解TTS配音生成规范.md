# EAT 难句精解 TTS 配音与 `.m4a` 音频生成规范

> **适用范围**：English Alive Tutor（EAT）难句精解模块（`difficult_sentences.json` -> `threeLayerAnalysis`）  
> **使用方式**：将**本文档**与**难句配音脚本（`*_tts_script.md` 或 `difficult_sentences.json`）**一并交给大模型或音频合成脚本，即可生成与前端「三层阅读法动画播放器」逐帧同步、带 1.5 倍慢速节奏与中英意群停顿的 `.m4a` 讲解音频，并输出标准回填 JSON 供上传 OSS 桶。  
> **标准示范基准**：《Sunset Awe》难句资源（`src/data/mock/Sunset_Awe/difficult_sentences.json`）。

---

## 一、交付物与音频技术指标

每一条难句（`diff_01`、`diff_02`、`diff_03`）单独生成 1 条讲解音频文件，并通过 `threeLayerAnalysis.narrationAudio` 回填绑定：

| 项目 | 规范要求 |
| :--- | :--- |
| **文件命名** | `diff_01_explain.m4a`、`diff_02_explain.m4a`、`diff_03_explain.m4a`（或 `${sentenceId}_explain.m4a`） |
| **封装与编码** | MPEG-4 Audio（`.m4a` 容器），AAC-LC 编码，开启 `-movflags +faststart`（支持边下边播与快速 Seek） |
| **采样率与声道** | `44100 Hz`（或 `48000 Hz`），**单声道（Mono, `-ac 1`）** |
| **比特率** | `64 kbps – 96 kbps`（兼顾人声清晰度与移动端/OSS 加载体积，单条 45 秒约 350–500 KB） |
| **响度标准** | 建议统一归一化至 `-16 LUFS`（峰值不超过 `-1.5 dBTP`），避免与课文原声 `audio.m4a` 音量落差过大 |
| **OSS 与 JSON 绑定** | 音频上传教学资源 OSS 桶后，必须将 URL、`durationMs` 与每步真实起止毫秒 `cues[]` 回填到 `difficult_sentences.json`；有真实 `narrationAudio.url` 后，**包括 iPad/iOS 原生端在内的全端均可直接发声，不再依赖浏览器本地语音合成** |

---

## 二、配音脚本与 1.5 倍慢速节奏规范

难句精解面向 K-12 及高校英语学习者，要求**听感沉稳、中英切换边界分明、留足视觉聚焦反应时间**。

### 2.1 语速基准（较常规播报放慢 1.5 倍）

* **整体速率**：相当于常规快速讲解（`1.08x`）放慢 1.5 倍后的 **`0.72x` 精讲语速**。
* **中文语速参考**：约 `2.8 – 3.3 字/秒`（每字约 `295 – 330 ms`）。
* **英文意群语速参考**：约 `1.9 – 2.1 词/秒`（每词约 `480 – 520 ms`），重读清楚、不吞音。
* **单步合理时长**：每一步分镜通常在 **`6.4 秒 – 9.6 秒`** 之间（旧版 3.5–4.5 秒节奏过赶，不得再沿用）。

### 2.2 中英意群切分与停顿时长规范

严禁把中文解析和英文词块直接粘连成一句读出。脚本撰写与 TTS 分段合成必须遵守以下 **5 级停顿规则**：

| 停顿场景 | 脚本标记建议 | 静音空隙时长 | 示例 |
| :--- | :---: | :---: | :--- |
| **1. 中英直接切换边界** | 空格 / 逗号隔开 | **`340 – 380 ms`** | `we get` `[360ms]` `修饰` `[360ms]` `feeling` |
| **2. 短语逗号 / 顿号分界** | `，` / `,` / `、` | **`400 – 450 ms`** | `意思是，` `[420ms]` `敬畏感就是那种感受` |
| **3. 引导词冒号 / 分号停顿** | `：` / `；` | **`520 – 580 ms`** | `抓主干：` `[540ms]` |
| **4. 句号 / 长破折号大意群切换** | `。` / `——` | **`720 – 780 ms`** | `Awe is the feeling。—— ` `[760ms]` |
| **5. 当前步骤结尾（Step 衔接）** | 每步结束处 | **`900 – 950 ms`** | 留足约 0.9 秒呼吸空隙，再切换下一步动画 |

### 2.3 发音清洗与双语声线分离规则

1. **声线分轨**：英文单词与英文意群必须使用标准英文语音库（`en-US` / `en-GB`）朗读；中文解说使用标准普通话语音库（`zh-CN`）朗读，禁止用纯中文声线硬拼英文长短语。
2. **去除不发音符号**：送入 TTS 前需剔除 `“”`、`"`、`「」`、`（）`、`【】` 等装饰标点，避免 TTS 读出“引号/括号”；保留英文缩写撇号（如 `can't`）与连字符。
3. **重复标志合并**：若脚本中出现 `：——` 或 `；——` 等组合标记，只取其中更大的停顿时长（如 `760 ms`），不叠加双倍空白。

---

## 三、`.m4a` 分段合成与时间轴对齐工作流（SOP）

为避免整篇一次性 TTS 造成中英混读抢拍或时间戳漂移，推荐大模型/自动化脚本严格按以下 5 步执行：

1. **解析分句与中英意群（Chunking）**：
   遍历 `walkthroughSteps[]` 的每一条 `narrationText`，先按 `—— | 。 | ！ | ？ | ； | ： | ，` 拆为子句，再在子句内部按连续英文词块 `[A-Za-z][A-Za-z0-9'’-]*(?:\s+[A-Za-z]...)*` 拆成纯中文（`zh-CN`）与纯英文（`en-US`）片段，并标注每个片段后的 `pauseAfterMs`。
2. **按意群合成单段 WAV**：
   将每个片段送入 TTS（`rate ≈ 0.72` 或语速提示为“沉稳偏慢、逐词清晰的教学讲解”），生成独立 WAV 片段。
3. **裁剪默认前后空白 + 注入精确停顿**：
   使用 `ffmpeg` 裁剪 TTS 自带的多余首尾静音（保留自然起音与收尾），再按 `pauseAfterMs` 拼接对应长度的无声垫片（`anullsrc=r=44100:cl=mono`）。
4. **先合步、再量时长、再拼全轨**：
   * 把同一个 `stepId` 下的所有 Chunk 拼为 `step_i.wav`，调用 `ffprobe` 读取该步**真实物理时长 `realDurMs`**。
   * 顺序拼接全部 `step_1..step_N` 为完整音轨并转码为 `.m4a`：
     ```bash
     ffmpeg -y -i merged.wav -af "loudnorm=I=-16:TP=-1.5:LRA=11" \
       -c:a aac -b:a 96k -ar 44100 -ac 1 -movflags +faststart diff_01_explain.m4a
     ```
   * 以每步真实的 `realDurMs` 累加出严格连续的 `[startMs, endMs]`。
5. **回填 `difficult_sentences.json`**：
   将同一套实测 `startMs / endMs` 同步写入 `walkthroughSteps[]` 和 `narrationAudio.cues[]`，并填入 OSS 上的 `narrationAudio.url` 与总时长 `durationMs`。

---

## 四、标准示范：《Sunset Awe》难句资源配音全案

以下以《Sunset Awe》已校对的 3 条难句为官方标准示范。其中**难句 01（`diff_01`）**附带完整的 Chunk 停顿拆解及回填 JSON 模板。

### 4.1 难句 01 完整示范（`diff_01` · `s007` · 音轨 `diff_01_explain.m4a` · 总长 46.8 秒）

> **原句**：`Awe is the feeling we get when we witness something immense and profound that we can't quite comprehend.`  
> **参考意译**：敬畏感，正是当我们目睹某种宏大、深邃且一时难以完全理解的事物时内心涌起的感觉。

#### （1）分镜台词与预设时间表

| 顺序 | `stepId` | 时间标定 | 时长 | 视觉聚焦 | 规范化配音台词（含停顿标记） |
| :---: | :--- | :--- | :---: | :--- | :--- |
| 1 | `sa07_step1` | `00:00.000 --> 00:07.400` | 7.4s | `seg1, seg2, seg3`（主干） | `抓主干：—— Awe is the feeling。—— 意思是，敬畏感就是那种感受。` |
| 2 | `sa07_step2` | `00:07.400 --> 00:17.000` | 9.6s | 全句连线 | `看连线：—— we get，修饰 feeling；—— when 从句，说明何时产生；—— 句尾 that 从句，回指 something。` |
| 3 | `sa07_step3a` | `00:17.000 --> 00:23.800` | 6.8s | `seg4`（定从 we get） | `看片段四：—— we get，紧跟在 the feeling 后面，省去了 that；—— 表示我们感受到的那种情绪。` |
| 4 | `sa07_step3b` | `00:23.800 --> 00:31.800` | 8.0s | `seg5`（时间从句） | `看片段五：—— when 引出见证场景；—— immense and profound，后置修饰 something。` |
| 5 | `sa07_step3c` | `00:31.800 --> 00:38.800` | 7.0s | `seg6`（that 定从） | `看片段六：—— that 用来指代 something；—— 表示我们一时无法完全参透。` |
| 6 | `sa07_step4` | `00:38.800 --> 00:46.800` | 8.0s | 全句顺译 | `整句顺译：—— 敬畏感，正是当我们目睹某种宏大、深邃，且难以完全理解的事物时，内心涌起的感觉。` |

#### （2）Chunk 级合成拆解示范（以 Step 1 与 Step 2 为例）

* **`sa07_step1`** 拆解结果：
  1. `[zh-CN]` `"抓主干"` -> 停顿 **`760 ms`**（`：——`）
  2. `[en-US]` `"Awe is the feeling"` -> 停顿 **`760 ms`**（`。——`）
  3. `[zh-CN]` `"意思是"` -> 停顿 **`420 ms`**（`，`）
  4. `[zh-CN]` `"敬畏感就是那种感受"` -> 步尾停顿 **`920 ms`**
* **`sa07_step2`** 拆解结果：
  1. `[zh-CN]` `"看连线"` -> 停顿 **`760 ms`**
  2. `[en-US]` `"we get"` -> 停顿 **`420 ms`**
  3. `[zh-CN]` `"修饰"` -> 停顿 **`360 ms`**（中英切分空隙）
  4. `[en-US]` `"feeling"` -> 停顿 **`760 ms`**（`；——`）
  5. `[en-US]` `"when"` -> 停顿 **`360 ms`**
  6. `[zh-CN]` `"从句"` -> 停顿 **`420 ms`**
  7. `[zh-CN]` `"说明何时产生"` -> 停顿 **`760 ms`**
  8. `[zh-CN]` `"句尾"` -> 停顿 **`360 ms`**
  9. `[en-US]` `"that"` -> 停顿 **`360 ms`**
  10. `[zh-CN]` `"从句"` -> 停顿 **`420 ms`**
  11. `[zh-CN]` `"回指"` -> 停顿 **`360 ms`**
  12. `[en-US]` `"something"` -> 步尾停顿 **`920 ms`**

#### （3）音频生成并上传 OSS 后的回填 JSON 结构示范

> 注：实际接入时，请将 `url` 替换为上传教学资源 OSS 桶后的真实访问地址，`durationMs` 与 `cues[]` 替换为 `ffprobe` 实测得到的物理毫秒数。

```json
{
  "url": "https://<oss-bucket-domain>/articles/sunset-awe/audio/diff_01_explain.m4a",
  "durationMs": 46800,
  "cues": [
    { "stepId": "sa07_step1", "startMs": 0, "endMs": 7400 },
    { "stepId": "sa07_step2", "startMs": 7400, "endMs": 17000 },
    { "stepId": "sa07_step3a", "startMs": 17000, "endMs": 23800 },
    { "stepId": "sa07_step3b", "startMs": 23800, "endMs": 31800 },
    { "stepId": "sa07_step3c", "startMs": 31800, "endMs": 38800 },
    { "stepId": "sa07_step4", "startMs": 38800, "endMs": 46800 }
  ]
}
```

---

### 4.2 难句 02 标准示范（`diff_02` · `s013` · 音轨 `diff_02_explain.m4a` · 总长 45.6 秒）

> **原句**：`"This is great for mental health because we realise that maybe some of the things causing us so much distress are not really that important after all."`

| 顺序 | `stepId` | 时间标定 | 时长 | 视觉聚焦 | 规范化配音台词 |
| :---: | :--- | :--- | :---: | :--- | :--- |
| 1 | `sa13_step1` | `00:00.000 --> 00:07.600` | 7.6s | `seg1`（主干） | `抓主干：—— This is great for mental health。—— 意思是，这对心理健康非常有益。` |
| 2 | `sa13_step2` | `00:07.600 --> 00:16.800` | 9.2s | 全句连线 | `看连线：—— because 说明原因；—— realise 后接宾语从句；—— 中间分词短语，修饰 things。` |
| 3 | `sa13_step3a` | `00:16.800 --> 00:23.200` | 6.4s | `seg2`（原因从句） | `看片段二：—— because 引导原因状语从句；—— 表示我们意识到了后面的内容。` |
| 4 | `sa13_step3b` | `00:23.200 --> 00:30.400` | 7.2s | `seg4`（分词定语） | `看片段四：—— causing 短语，作后置定语；—— 用来说明，给我们带来苦恼的那些事。` |
| 5 | `sa13_step3c` | `00:30.400 --> 00:37.800` | 7.4s | `seg3, seg5`（宾从主干） | `看片段三和五：—— 跨过定语，接上系表结构；—— 意思是，那些事归根结底并没有那么重要。` |
| 6 | `sa13_step4` | `00:37.800 --> 00:45.600` | 7.8s | 全句顺译 | `整句顺译：—— 这对心理健康非常有益，因为我们会意识到，那些曾带来苦恼的事情，归根结底并没有那么重要。` |

---

### 4.3 难句 03 标准示范（`diff_03` · `s023` · 音轨 `diff_03_explain.m4a` · 总长 39.2 秒）

> **原句**：`Awe may even make you a kinder person, since feeling small amid something so magnificent has been shown to inspire altruistic behaviour.`

| 顺序 | `stepId` | 时间标定 | 时长 | 视觉聚焦 | 规范化配音台词 |
| :---: | :--- | :--- | :---: | :--- | :--- |
| 1 | `sa23_step1` | `00:00.000 --> 00:07.800` | 7.8s | `seg1, seg2`（主干） | `抓主干：—— Awe may even make you a kinder person。—— 敬畏感，甚至能让你成为更善良的人。` |
| 2 | `sa23_step2` | `00:07.800 --> 00:15.400` | 7.6s | 全句连线 | `看连线：—— since 引导原因从句；—— 用心理学研究发现，来支撑主句的判断。` |
| 3 | `sa23_step3a` | `00:15.400 --> 00:23.400` | 8.0s | `seg4`（动名词主语） | `看片段四：—— feeling small，整段作主语；—— so magnificent，后置修饰 something。` |
| 4 | `sa23_step3b` | `00:23.400 --> 00:31.000` | 7.6s | `seg5, seg6`（被动补语） | `看句尾片段：—— 动名词长主语，搭配单数谓语 has been shown；—— 意思是，已被证明能够激发利他行为。` |
| 5 | `sa23_step4` | `00:31.000 --> 00:39.200` | 8.2s | 全句顺译 | `整句顺译：—— 敬畏感甚至可能让你更善良，因为置身壮丽之中感到自身渺小，已被证实能够激发利他行为。` |

---

## 五、直接发给大模型的配音制作指令模板

将**本规范文档** + **目标文章的 `difficult_sentences.json`（或导出的 `*_tts_script.md`）** 发给大模型或音频工具时，可直接附带以下指令：

```text
请严格遵守《EAT 难句精解 TTS 配音与 .m4a 音频生成规范》：
1. 若原脚本缺少中英切分停顿（如未用“——”和逗号隔开英文意群），先按第 2.2 节规则改写润色 narrationText，但不改变 stepId 与句法讲解原意。
2. 按“第 3 节 SOP”逐 stepId、逐中英意群 Chunk 调用 TTS（0.72x 慢速精讲、中文用 zh-CN 声线、英文用 en-US 声线），在英文与中文边界插入 360ms 空隙、分句插入 420–760ms 空隙、每步末尾保留 920ms 空隙。
3. 使用 ffmpeg 合并并响度归一化（-16 LUFS），产出单声道 AAC-LC 格式的 diff_01_explain.m4a、diff_02_explain.m4a、diff_03_explain.m4a（44.1kHz, 96kbps, +faststart）。
4. 用 ffprobe 读取每一步拼接后的实际物理时长，反算并回填 threeLayerAnalysis.narrationAudio（含 url、durationMs、cues[]）及 walkthroughSteps[].startMs/endMs，确保音轨与前端动画 100% 毫秒级同步。
```
