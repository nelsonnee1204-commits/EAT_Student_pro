# English Alive Tutor — 音频文字提取与句子级对齐落地方案 V1.1

- 日期：2026-11-01
- **定位**：教案发布前的独立预处理流程；不是学生端或教案 PoC 的运行时功能。
- 示例音频：`MethodoverEffort.mp3`，经 ffprobe 检查时长 218.070204 秒。
- 示例文本：`01_音频修订工作底稿_V1.1.md` 与 `02_音频朗读稿_待复核.txt`，目前是待独立 ASR 核验的临时校对稿。

## 1. 核心结论

**V1.0 首选 faster-whisper 转写 + 时间戳，随后合并/复核成句子级；仅当边界不准、漏句或对齐反复漂移时，再升级为 WhisperX；MFA 用于已有准确稿且有更严格强制对齐要求的场景。**

输入不需要同时提供截图与音频：截图/OCR 是内容比对参考，声音本身属于 ASR 输入，MFA 的正式输入为音频和经核验文字稿。

学生端只需要每句 `segmentKey/startMs/endMs`。不要求词级同步、不截取单词发音、不让实时播放触发任何音频算法。

## 2. 支持哪些音频格式？何时转换？

| 用户提供 | 推荐处理 | 是否强制提前 FFmpeg 单声道 PCM WAV |
|---|---|---|
| MP3 | 直接传给 faster-whisper 或 WhisperX，程序内部解码 | **否** |
| AAC / M4A | 先确认实际编码和容器、工具是否解码，再直接处理 | **否；兼容性失败时自动转码** |
| WAV（PCM） | 可作为最高质量母版直接处理；支持声道自动处理 | **否** |

**音频规范**：优先保留来源原文件，做 SHA-256 和 ffprobe 元数据记录（采样率、时长、声道、codec）。未经必要性验证，不要求教师自行转换，也不要求任何新音轨必须单声道。

更精确地说：用户可以省去“手工运行 FFmpeg”的步骤，但 **不能保证运行时完全不需要解码器或音频格式转换**。例如 MFA 依赖的 Kaldi 常以 WAV 为默认形式，可能调用 SoX/FFmpeg 转换；WhisperX 安装环境可能要求 FFmpeg；faster-whisper 使用 PyAV，能直接读取 MP3 并内部完成解码。以上为工具实现细节，与用户提交文件格式是两个不同问题。

只有当某一路径的音频格式不被支持、采样率不兼容、数据损坏或需要静音切分时，转换器才会自动生成**临时**中间 WAV；时间戳始终返回相对于完整原音频的时间，不能把分块时间误当作全局时间。

## 3. 三条可选技术路线

| 流程 | 输入 | 输出 | 优点 | 不足 | 使用建议 |
|---|---|---|---|---|---|
| A. faster-whisper | 音频 | 识别文字及 segment（可选 word timestamps） | 最少步骤，适合句级要求 | ASR 分段不一定等于文章句子；会错词/并句 | **先做** |
| B. WhisperX | 音频，生成稿经核验后可再次对齐 | ASR、词级强制对齐结果 | 边界更精细；易聚合句级 | 安装/模型成本与复杂度较高 | A 不合格时升级 |
| C. MFA align | 音频 + 准确逐字稿 + 发音字典/声学模型 | 词级/音素级对齐 | 正式稿确定后可精对齐 | 不能直接把音频转成文字；配置最复杂 | 长期批处理/较严格场景 |

**注意**：faster-whisper 的识别 segment 并不天然对应教案 Sentence。即使只要求句子级，也必须完成文本匹配、句子聚合和边界抽检。如果段落/句子不能可靠对应，不允许用 ASR 片段序号直接代替 Sentence ID。

## 4. 推荐流水线（音频预处理，与原型隔离）

```text
输入音频 MP3/AAC/WAV
    ↓  文件检测、SHA-256、记录时长
ASR（faster-whisper）
    ↓  识别逐字稿 + 初始时间信息
文字核对（对照工作底稿/OCR，不是直接覆盖原文）
    ↓  核验后的 Spoken Transcript（句子切分）
句子匹配/时间戳聚合
    ↓  失败/漂移时可换用 WhisperX 或 MFA
时间轴自动检查 + 试听校准
    ↓  APPROVED
alignment.json + alignment.vtt
    ↓
交给 English Alive Tutor 原型或正式课程包
```

### 4.1 faster-whisper 的最小 Python 试验

首先准备 Python 虚拟环境并安装 `faster-whisper`。模型初次运行可能下载较大权重，且计算资源需求随模型和设备变化。

```python
from faster_whisper import WhisperModel

model = WhisperModel("small.en", device="cpu", compute_type="int8")
segments, info = model.transcribe(
    "MethodoverEffort.mp3",
    language="en",
    beam_size=5,
    word_timestamps=True,
    vad_filter=True,
)
for seg in segments:
    print(seg.start, seg.end, seg.text)
    for word in seg.words or []:
        print("  ", word.start, word.end, word.word)
```

**这段程序只能生成初步转写与时间信息，不能直接作为最终 `alignment.json`。** 需要与 22 个 sentenceId 匹配、校对文本，再生成时间轴。22 是当前示例草稿的句子数量，并非系统固定限制。

### 4.2 MFA 与 WhisperX 适用差异

MFA：使用已核验的 Transcript，按其命令行与模型要求准备文件（例如同名 WAV 与 `.lab` 或 TextGrid）。它支持音频解码的程度视安装依赖而定；若直接 MP3/AAC 失败，使用自动临时转码。

WhisperX：在 ASR 基础上加入 forced alignment，用于修正片段边界，内部可给出词级时间戳并聚合句子。工具可能需要 FFmpeg 与模型依赖。采用当前稳定版本，不硬编码未经核对的命令参数。

## 5. 审核和异常规则

- 文本不一致：例如曾出现 `importance of effort` 与音频 `importance of hard work`，必须报告替换、增删、合并及漏句。
- 含糊句界：标点由语义决定，但时间边界应根据声学证据；不能靠平均分配时间。
- 长停顿：可以归属相邻句之间的空白，不必把整个停顿强行归到一句。
- 纯 ASR 时间戳是初稿；对重复单词、跨段漂移、低置信度与长句进行人工试听。
- 若音频与文本属于不同版本：默认阻断发布；允许明确选择“修改教学原文”或“更换音频”，并提升文章/音频版本。
- AI（包括 ChatGPT、豆包）适合**比对转写和 OCR**、发现潜在错字；其自由生成的毫秒时间戳不能视为已声学对齐。
- 音频版权或再分发许可按正式教案发布流程检查。

## 6. 预处理成果的数据契约

```json
{
  "schemaVersion": "1.0",
  "articleId": "methods-over-effort",
  "articleVersionId": "draft-001",
  "audioAssetId": "audio-methods-over-effort-v1",
  "audioSha256": "<真实音频 SHA-256>",
  "durationMs": 218070,
  "status": "ALIGNED_NEEDS_REVIEW",
  "method": "faster-whisper",
  "cues": [
    { "sentenceId": "s001", "segmentKey": "seg001", "startMs": 0, "endMs": 3500, "text": "示例；并非本音频测得" }
  ]
}
```

以上 `startMs`、`endMs` 仅为**格式示例**；真实时间轴必须取自算法结果，绝不沿用这些数字。

正式格式：每条 Cue 必须与当前 Article AST 的 Sentence ID / Segment Key 对应；时间为毫秒整数；区间 `[startMs,endMs)`；所有 Cue 有序、合法且落在音频时长内。提供 `sourceTranscriptHash` 或对应 Transcript 版本、音频 SHA-256，防止错用旧版时间轴。

WebVTT 示例格式（仅演示结构）：

```vtt
WEBVTT

seg001
00:00:00.000 --> 00:00:03.500
In the pursuit of success, people often emphasize the importance of hard work.
```

导出的两个文件为 `alignment.json` 与 `alignment.vtt`。对外发布时 JSON 为课程资源索引，VTT 可作为兼容标准字幕；二者从同一份经过审核的时间轴生成，不允许分别手工维护。

## 7. 质量门槛与推荐实施顺序

1. **转写**：选用 faster-whisper，确认其能直接打开示例 MP3；输出识别文字与初始词/段落时间信息。
2. **文本一致性**：将 ASR 文本对照修订工作底稿，教师确认真正的朗读稿及对应句子顺序。
3. **匹配**：把候选词时间归并到 Article AST 的 sentence ID；遇到不确定匹配，列出待人工审核项。
4. **试听**：抽查至少开头、中部、结尾、所有低置信度或边界异常句子。验收重点是点击句子时不会明显错到上一句或下一句；若可行可设定 PoC 目标边界偏差约 200–300ms，但必须用人工抽检记录实际结果，不将目标当成保证。
5. **回退**：如果 faster-whisper 不满足，采用 WhisperX 重做 forced alignment；若已经拥有精确稿而批量需求很高，再研究 MFA。
6. **批准**：审核通过后将状态标为 `APPROVED`，生成 JSON/VTT，连同音频文件一起发布给原型系统。

## 8. 与原型系统的责任边界

| 责任 | 预处理程序 | English Alive Tutor 客户端 |
|---|---|---|
| 音频转写 | 是 | 否 |
| 与 OCR 稿比较 | 是 | 否 |
| 文本/句子匹配 | 是 | 否 |
| Forced Alignment | 按需 | 否 |
| 试听调整、批准 | 预处理/教师审核工具 | 客户端仅读状态 |
| 解析 alignment.json | 输出 | **读取** |
| 精准点击播放与高亮 | 否 | **是** |
| 离线缓存音频与时间轴 | 打包 | **使用** |

**验收定义**：在客户端工程目录中搜索，不应该出现 `whisper`, `mfa`, `faster-whisper` 等模型依赖或运行时请求；学生端只通过音频、JSON 时间轴和 segmentKey 工作。

## 9. 官方资料

- faster-whisper：https://github.com/SYSTRAN/faster-whisper
- WhisperX：https://github.com/m-bain/whisperX
- MFA 3.x corpus and formats：https://montreal-forced-aligner.readthedocs.io/en/latest/user_guide/corpus_structure.html

