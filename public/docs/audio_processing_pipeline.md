# English Alive Tutor — 教案音频制作、标准化转码与句级时间标定技术文档

> **适用范围**：英语精读 / 听力留白 / 难句精解 / 阅读测验联动音频生产流水线  
> **配套封装模块**：`scripts/audio_pipeline/`（支持 Python 直接导入及 CLI / NestJS 子进程 `--json-stdout` 调用）  
> **前端播放内核**：`src/services/audioEngine.ts`（Web Audio API 采样级切片 + `<audio>` 降级防护）

---

## 一、 音频制作的原始要求（母带、编码与容器规范）

在前期排障中已验证：**浏览器端点击“播放原声”出现吞词、起点漂移、前后错位，本质上是音频容器/编码选型与寻址机制导致的**。后续所有新增课文音频必须满足以下原始制作要求：

### 1. 录音与母带要求
* **原始录音母带**：推荐使用 **无压缩 `.wav`（PCM, 48kHz 或 44.1kHz, 16/24-bit）** 作为处理源头。
* **朗读断句规范**：
  * **句间停顿**：相邻两句之间应保留 **`300ms ~ 650ms`** 清晰静音（底噪低于 `-45dB`）；
  * **句内逗号/从句停顿**：句内气口尽量控制在 **`250ms` 以内**，避免句中换气长于句间停顿（防止自动切分算法在句中误切，如原 `s017/s018` 的误切案例）。
* **文案一字不差校对**：录音稿与正文 `article_ast` 必须严格一致（例如 `s008` 的 `continuous improvement practices`、`s016` 的 `iterative feedback loops`），严禁后期增删单词后不更新 AST。

### 2. 分发格式与容器强制规范（禁止使用 VBR MP3 / 裸 ADTS AAC）
* **禁止直接使用 VBR MP3**：例如部分剪辑软件导出的动态比特率 MP3，仅包含 100 格粗粒度 `Xing` 寻址表（218 秒音频每格跨度高达 `2.18` 秒），在浏览器中后段按秒 `seek` 时极易漂移 `0.5~2s`。
* **禁止使用裸 `.aac`（ADTS 流）**：裸流缺少全局时间索引表，WebView 下随机跳转不准。
* **标准分发格式（唯一推荐）**：**MP4 容器封装的 AAC-LC（`.m4a`）**，且必须开启 `-movflags +faststart`：
  * 音频编码：`aac` (`AAC-LC`)
  * 码率：`192kbps`
  * 采样率：`48000 Hz`
  * 容器标记：`-movflags +faststart`（将 `moov` 帧索引表置于文件头部，实现边下边播与 ~21ms 帧级精确 `seek`）。

```bash
ffmpeg -y -i input.wav -vn -c:a aac -b:a 192k -ar 48000 -movflags +faststart output.m4a
```

---

## 二、 音频标准化与句级时间标定处理步骤（6 步 SOP）

> **核心原则**：**先定稿转码 `.m4a`，再以定稿 `.m4a` 为唯一基准跑时间轴**（避免 `.wav` 转 `.m4a` 带来的 `20~40ms` AAC 编码器 priming delay 偏差）。

### Step 1：音频转码标准化与指纹计算（`transcoder.py`）
* 将上传的 `.wav` / `.mp3` 转码为 `48kHz / 192kbps / +faststart` 的 `.m4a`。
* 通过 `ffprobe` 读取权威时长 `durationMs` 并计算文件 `SHA256`（写入 `audioSha256` 字段，作为前端缓存版本校验凭证）。

### Step 2：从文章 AST 提取权威句序列（`extract_sentences_from_ast`）
* 从 `article_ast_mock.json` 顺序抽取所有 `type === "sentence"` 节点，得到 `sentenceId`、`segmentKey` 与纯文本 `text`，确保 `cues` 数量与 AST 100% 对齐。

### Step 3：ASR 词级粗定位（`try_whisper_word_alignment`）
* 当运行环境安装有 `faster-whisper` 时，使用 `WhisperModel("small.en")` 开启 **`word_timestamps=True` + `vad_filter=True`**，获取全文逐词 `[startMs, endMs]`，并按每句词数游标映射到句级粗略区间；
* 若离线或精修模式未安装 `faster-whisper`，则读取既有粗时间轴/`.vtt` 锚点或基于长停顿拓扑生成初始区间。

### Step 4：5ms PCM 声学边界吸附（`compute_rms_db` + `refine_edge`）
* 调用 `ffmpeg` 将定稿 `.m4a` 解码为 `16kHz` 单声道 `s16le` PCM 原始波形，计算 **5ms 步长 RMS 能量（dB）包络**：
  1. **静音区识别**：`RMS < -42dB` 且持续 `>= 200ms` 的区段记为候选停顿；
  2. **句间停顿匹配**：优先匹配位于上一句结束之后、下一句开始之前、持续 `>= 260ms` 的句间主停顿；
  3. **软辅音/尾音回溯（`-48dB`）**：从粗起点向左回溯至能量跌破 `-48dB`，再向左预留 **`20ms` 起音安全缓冲**（完整保住 `/k/`、`/æ/`、`/ɪ/` 等起音音素）；从粗终点向右延伸至能量跌破 `-48dB`，再向右预留 **`30ms` 尾音安全缓冲**；
  4. **单调性强制保护**：保证每句严格满足 `prev.endMs < curr.startMs < curr.endMs <= durationMs`。

### Step 5：语速与间距质量门禁校验（`AlignmentReport`）
* 自动计算全篇每一句的两项硬指标：
  * **单句平均词耗时**：`secPerWord = durationSec / wordCount`，正常英文精读范围应落在 **`0.40 ~ 0.85 秒/词`**；
  * **句间停顿间隔**：`gapFromPrevMs >= 150ms`。
* 一旦某句出现 `secPerWord` 异常（例如某句过短 `< 0.40` 且紧邻句过长 `> 0.85`），系统自动标记 `ALIGNED_NEEDS_REVIEW` 并输出告警，彻底拦截“句中逗号短停顿误切”（如此前 `s017/s018/s019` 错位及 `s012` 漏读 `Proper form` 的问题）。

### Step 6：版本化输出交付物与同步字幕
* 写入 `audio_timeline_mock.json`（含升级后的 `articleVersionId`、`audioSha256`、`sourceFile`、`durationMs`、`status`、`method` 与 22 句 `cues`）；
* 同步导出标准 WebVTT 字幕文件 `public/audio/alignment.vtt` 供外部工具核对。

---

## 三、 前端播放引擎配套规范（`src/services/audioEngine.ts`）

1. **Web Audio API 1ms 采样级精确切片**：
   * 应用初始化时异步拉取 `MethodoverEffort.m4a` 并通过 `AudioContext.decodeAudioData()` 预解码为内存 `AudioBuffer`；
   * 点击“播放原声” / “精准试听”时，在点击手势内同步调用 `audioCtx.resume()`（满足 iOS Safari / WKWebView 手势激活要求），再以 `AudioBufferSourceNode.start(0, offsetSec, durationSec)` 从 **1ms 精度 PCM 样本直接起止**，完全绕开 `<audio>` 的寻址延迟与 `timeupdate` 250ms 轮询拖尾。
2. **冷启动 `<audio>` 降级防护**：
   * 在 `AudioBuffer` 尚在解码的最初数百毫秒内，由 `<audio>` 兜底播放，并通过 `isSeeking` + `seeked` 事件屏蔽跳转未完成期间的 `timeupdate` 状态误跳。
3. **缓存版本自动失效**：
   * `localStorage` 读取时间轴前严格比对 `audioSha256`、`articleVersionId` 与 `sourceFile`，任一变化即自动废弃旧缓存（启动时同步清理历史 `v1` 缓存）。

---

## 四、 外部可调用模块 API 与使用说明

所有核心能力均已封装至 **`scripts/audio_pipeline/`** 标准 Python 包中，支持 **Python 代码导入** 与 **CLI / NestJS 后台子进程调用** 两种集成方式。

### 1. 模块目录结构

```text
scripts/
├── audio_pipeline/
│   ├── __init__.py      # 对外暴露全部公共函数与数据类
│   ├── __main__.py      # 支持 python3 -m scripts.audio_pipeline 调用
│   ├── transcoder.py    # WAV/MP3 -> faststart M4A 转码、ffprobe 元信息与 SHA256
│   ├── aligner.py       # AST 抽句、faster-whisper 词级对齐、5ms RMS -48dB 吸附、语速校验与 VTT 导出
│   └── pipeline.py      # 一站式编排入口 process_lesson_audio() 及 CLI 入口
├── generate_audio_timeline.py  # 本项目一键重建 CLI（调用 audio_pipeline）
└── align_audio_vad.py          # 单文件重对齐 CLI（调用 audio_pipeline）
```

### 2. Python 外部导入调用示例

```python
from scripts.audio_pipeline import (
    process_lesson_audio,
    transcode_to_m4a,
    extract_sentences_from_ast,
    align_audio_to_sentences,
)

# 方式 A：一站式处理单课音频（转码 + 对齐 + 质检 + 输出 JSON 与 VTT）
result = process_lesson_audio(
    raw_audio_path="public/assets/aistudio/MethodoverEffort_9bb2892a.wav",
    ast_path="src/data/mock/article_ast_mock.json",
    output_m4a_path="public/audio/MethodoverEffort.m4a",
    output_timeline_json_path="src/data/mock/audio_timeline_mock.json",
    output_vtt_path="public/audio/alignment.vtt",
    article_version_id="draft-audio-revision-v1.3-m4a",
    use_whisper=True,
)
print("状态:", result.timeline["status"], "告警:", result.report.warnings)

# 方式 B：按步骤单独调用（适合独立微服务任务编排）
m4a_meta = transcode_to_m4a("raw.wav", "lesson.m4a")
sentences = extract_sentences_from_ast("article_ast.json")
cues, report = align_audio_to_sentences(m4a_meta.output_path, sentences)
```

### 3. CLI / NestJS 后台子进程调用示例

```bash
# 返回结构化 JSON 至 stdout，供 NestJS alignment_jobs 任务直接解析入库
python3 -m scripts.audio_pipeline \
  --input-audio public/assets/aistudio/MethodoverEffort_9bb2892a.wav \
  --ast src/data/mock/article_ast_mock.json \
  --output-m4a public/audio/MethodoverEffort.m4a \
  --output-timeline src/data/mock/audio_timeline_mock.json \
  --output-vtt public/audio/alignment.vtt \
  --version draft-audio-revision-v1.3-m4a \
  --json-stdout
```

---

## 五、 附：`MethodoverEffort.m4a` 已验收 22 句标准标定基线（`v1.3`）

* **音频资产**：`MethodoverEffort.m4a`（`217985ms`, `SHA256: cefd21f83ba632f1ac555871798a22f740289b84de70cb5782dde6138434a035`）

| 句号 | 起点 (ms) | 终点 (ms) | 时长 (s) | 平均词耗 (s/词) | 与前句间隔 (ms) | 关联备注 |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `s001` | 625 | 7410 | 6.79 | 0.52 | 625 | 开篇首句 |
| `s002` | 7920 | 15875 | 7.96 | 0.61 | 510 | 典型句型 1 |
| `s003` | 16240 | 26340 | 10.10 | 0.56 | 365 | — |
| `s004` | 26855 | 30375 | 3.52 | 0.50 | 515 | — |
| `s005` | 30700 | 44110 | 13.41 | 0.54 | 325 | — |
| `s006` | 44640 | 50640 | 6.00 | 0.55 | 530 | — |
| `s007` | 51005 | 62865 | 11.86 | 0.62 | 365 | — |
| `s008` | 63405 | 80040 | 16.64 | 0.69 | 540 | **难句 1**（含 `continuous improvement practices`） |
| `s009` | 80435 | 89940 | 9.51 | 0.68 | 395 | — |
| `s010` | 90545 | 97605 | 7.06 | 0.59 | 605 | — |
| `s011` | 98020 | 110390 | 12.37 | 0.54 | 415 | **难句 2** |
| `s012` | 110690 | 122320 | 11.63 | 0.68 | 300 | 已修复句首 `Proper form` |
| `s013` | 122635 | 130930 | 8.29 | 0.52 | 315 | 典型句型 3 |
| `s014` | 131340 | 137030 | 5.69 | 0.57 | 410 | — |
| `s015` | 137355 | 149285 | 11.93 | 0.57 | 325 | — |
| `s016` | 149615 | 161710 | 12.10 | 0.60 | 330 | 含 `iterative feedback loops` |
| `s017` | 162160 | 168200 | 6.04 | 0.67 | 450 | 已修复涵盖 `and prevent burnout.` |
| `s018` | 168820 | 178420 | 9.60 | 0.60 | 620 | 已修复涵盖 `because they see tangible progress and results.` |
| `s019` | 178685 | 184960 | 6.28 | 0.78 | 265 | 已修复起止点与句尾 `and innovation.` |
| `s020` | 185480 | 195575 | 10.10 | 0.53 | 520 | **难句 3** |
| `s021` | 195935 | 205365 | 9.43 | 0.47 | 360 | — |
| `s022` | 205645 | 215995 | 10.35 | 0.69 | 280 | 典型句型 2 / 尾句 |
