# English Alive Tutor — 教案原型系统需求与实现设计 V2.0

> **文档状态**：正式定稿（严格对齐当前已验收原型代码实现）  
> **版本基线**：`V2.0`（取代并升级原 `dataset/docs/01_English_Alive_Tutor_教案原型系统设计_V1.1.md`；原 V1.1 历史文档予以保留归档）  
> **示例课时**：`methods-over-effort`（《Methods over Effort》，217,985ms / 7 自然段 / 22 句 / 38 核心生词）  
> **配套专项文档（V2.0 工程三件套）**：
> 1. **本文件**：系统总体需求、真实目录架构、全模块功能实现与三端演进边界（`eat_prototype_system_design_v2.0.md`）
> 2. **数据库设计**：PostgreSQL + Drizzle ORM 核心表结构与 `article_contents` 聚合契约（`postgresql_drizzle_schema_design.md`）
> 3. **音频流水线**：母带标准、`+faststart .m4a` 转码、5ms VAD 对齐与 `scripts/audio_pipeline/` 模块 API（`audio_processing_pipeline.md`）

---

## 一、 版本演进综述：从 V1.1 到 V2.0 的核心跃迁

原 V1.1 仅定义了以“文档视图”为核心的早期 PoC 设想；在后续多轮迭代与真实素材打磨中，当前原型已演进为一套**数据契约完备、双音频引擎精确同步、教学交互闭环完整**的准产品级原型系统。相对 V1.1 的主要实质性升级如下：

1. **词汇训练独立成体系**：将「生词短语」提升为全局一级主菜单，完整实现 **学习（切词自动朗读）/ 自动闪 / 复习闪（Leitner 4 盒）/ 双模测试 / 4 维词族扩展** 五大子视图，并校对确保 **38 个核心生词在正文 AST 中 100% 标注闭环**。
2. **阅读精读与测验闭环**：在「阅读精读」下扩充 **阅读测验（Reading Quiz）** 子菜单（4 道理解/词义/推理/主旨题 + 原文段落句号溯源跳转），新增 **划词即查语境词典（`ContextPopupDictionary`）** 与 **难句 SVG/HTML 三层解剖图（`detailHtmlView`）**。
3. **8 大强制 JSON 数据契约落地**：将原硬编码在脚本中的听力留白抽离为独立 `cloze_mock.json`，叠加新增的 `reading_quiz_mock.json` 与 `vocab_mock.json`，形成后端 `article_contents` 1:1 映射的 8 份核心教案 JSON。
4. **音频容器与播放引擎彻底重构**：
   - 废弃容易出现 2 秒级寻址漂移的 VBR MP3，改用从无压缩母带 `.wav` 转码定稿的 **`MethodoverEffort.m4a`（48kHz / 192kbps AAC-LC `-movflags +faststart`）**；
   - 同步完成正文 AST 与音频内容两处勘误（`s008`: `continuous improvement practices`；`s016`: `iterative feedback loops`）；
   - 前端引入 **Web Audio API 1ms 采样级精确切片 + `<audio>` 冷启动降级保护 + 切句/切难句/切仿写/切生词全链路播放缓存清理机制 + 2.5px 精细进度轴线**。
5. **外部可调用音频模块与设计文档化**：沉淀可脱离前端独立运行的 `scripts/audio_pipeline/` Python 模块与 CLI，并在「教案编辑」工作台提供文档与标定包一键下载导出。

---

## 二、 技术栈与真实工程目录

### 2.1 技术栈
- **前端框架**：React 19 + TypeScript + Vite 8
- **样式体系**：Tailwind CSS v4（支持 `.dark` 深色切换） + Lucide React 图标 + Canvas Confetti 激励动效
- **音频架构**：
  - 课文句子精密播放内核：`AudioEngine`（Web Audio `AudioContext` + `AudioBufferSourceNode` 1ms 切片，降级 `HTMLAudioElement` + `seeked` 防抖）
  - 单词/例句独立发音引擎：`AudioPronounceEngine`（本地静态音频 → 在线词典语音 → 浏览器 `SpeechSynthesis` 三级降级 + `activeGeneration` 防重音代次锁）
- **音频离线工具链**：Python 3 + FFmpeg / FFprobe + 可选 `faster-whisper` (`word_timestamps=True`) + 5ms RMS `-48dB` VAD 边界吸附（封装为 `scripts/audio_pipeline/`）

### 2.2 真实代码目录结构

```text
├── index.html                                # 入口 HTML（字体与视口配置）
├── metadata.json                             # 应用元信息
├── package.json                              # 前端依赖与 build / lint 脚本
├── public/
│   ├── audio/
│   │   ├── MethodoverEffort.m4a              # 标准 48kHz 192kbps +faststart 正式分发音频 (217.985s)
│   │   └── alignment.vtt                     # 基于 v1.3 cues 导出的 WebVTT 字幕文件
│   ├── assets/aistudio/                      # 原始母带素材 (.wav)
│   └── docs/                                 # 可直接在“教案编辑”工作台下载的技术文档
│       ├── eat_prototype_system_design_v2.0.md
│       ├── postgresql_drizzle_schema_design.md
│       └── audio_processing_pipeline.md
├── scripts/
│   ├── audio_pipeline/                       # 外部可调用音频转码与句级对齐 Python 包
│   │   ├── __init__.py                       # 公共 API 导出
│   │   ├── __main__.py                       # CLI 入口 (python3 -m scripts.audio_pipeline)
│   │   ├── transcoder.py                     # FFmpeg/FFprobe 转码 M4A 与 SHA256 校验
│   │   ├── aligner.py                        # AST 抽句、Whisper 粗对齐、5ms VAD 吸附、语速质检与 VTT
│   │   └── pipeline.py                       # 一站式编排 process_lesson_audio() 与 --json-stdout
│   ├── generate_audio_timeline.py            # 本课一键生成封装脚本
│   └── align_audio_vad.py                    # 单文件 VAD 精修 CLI
└── src/
    ├── App.tsx                               # 顶层布局、主副菜单状态、跨页音频缓存清理控制器
    ├── types/
    │   ├── article.ts                        # 全局领域实体类型（AST/Cue/Vocab/Quiz/Cloze/Pattern/UI 状态）
    │   └── dictionary.ts                     # 划词词典类型定义
    ├── utils/
    │   └── themeConfig.ts                    # 4 套高保真视觉风格主题映射配置
    ├── data/
    │   ├── articleData.ts                    # 数据门面 (Data Facade)，1:1 对接 MockRepository
    │   └── mock/                             # 8 大核心教案 JSON + 1 份未对齐演示 JSON
    │       ├── article_ast_mock.json
    │       ├── audio_timeline_mock.json
    │       ├── audio_timeline_unaligned_mock.json
    │       ├── cloze_mock.json
    │       ├── difficult_sentences_mock.json
    │       ├── pattern_mock.json
    │       ├── reading_quiz_mock.json
    │       ├── structure_mock.json
    │       └── vocab_mock.json
    ├── services/
    │   ├── mockRepository.ts                 # Mock 仓库层（未来直接替换为 REST/API Repository）
    │   ├── audioEngine.ts                    # Web Audio 采样级主播放器引擎
    │   ├── vocabService.ts                   # 词库扩展数据、Leitner 记忆盒存储与 speechEngine 发音引擎
    │   └── dictionaryService.ts              # 划词清洗、本地匹配与语境词典服务
    └── components/
        ├── audio/AudioPlayerBar.tsx          # 底部持久化精细轴线播放器 + 教师单句微调工具栏
        ├── common/
        │   ├── DeviceFrame.tsx               # iPad 横屏 / 手机竖屏 / 满屏响应式外壳
        │   ├── HeaderNav.tsx                 # 一级菜单、二级分段子菜单与风格/权限选项栏
        │   └── DesignComparisonModal.tsx     # 四套风格对比弹窗
        ├── dictionary/ContextPopupDictionary.tsx # 划词悬浮双解词典弹窗
        ├── vocab/VocabCard.tsx               # 精读右侧生词卡片组件
        └── views/
            ├── ReadingView.tsx               # 文章听读 & 结构导读视图
            ├── DifficultSentencesView.tsx    # 难句精解（原文 + detailHtmlView 三层结构图）
            ├── ReadingQuizView.tsx           # 阅读测验（4 题自测 + 原文回溯）
            ├── VocabularyMasterView.tsx      # 生词短语主控容器
            ├── vocab/                        # 词汇 5 大子视图
            │   ├── VocabLearnTab.tsx
            │   ├── VocabAutoFlashTab.tsx
            │   ├── VocabSpacedRepetitionTab.tsx
            │   ├── VocabQuizTab.tsx
            │   └── VocabExpansionTab.tsx
            ├── ListeningClozeView.tsx        # 听力练习（填空 + 拼写）
            ├── PatternWritingView.tsx        # 句型仿写（A 类 3 句实战）
            ├── WritingDraftView.tsx          # 结构仿写（四段议论文脚手架）
            └── TeacherReviewView.tsx         # 教案编辑、AST/Cue 审计与文档导出工作台
```

---

## 三、 核心数据契约体系（8 大教案 JSON + 降级配置）

所有学习视图均严禁私自篡改或保存孤立文章副本，全部通过 `src/data/articleData.ts` 从 `MockRepository` 统一投影消费以下数据契约：

| 序号 | 文件 (`src/data/mock/`) | 核心结构与当前规模 | 契约硬性校验要求 |
| :---: | :--- | :--- | :--- |
| 1 | `article_ast_mock.json` | 7 个自然段（`p001~p007`）、22 句（`s001~s022`） | `paragraph.structureRole` 完整；所有 `sentence.id` 全局唯一；38 个核心生词全部通过 `marks: [{ type, instanceId, ref }]` 覆盖标注；文本与录音 100% 一致 |
| 2 | `audio_timeline_mock.json` | 22 条 `cues`（`v1.3`，`durationMs: 217985`） | 含 `audioSha256`、`sourceFile`、`articleVersionId` 与 `status: "APPROVED"`；严格单调 `[startMs, endMs)` 整数毫秒边界 |
| 3 | `structure_mock.json` | 4 阶段（`Stage 1~4`）树形论证节点 | 通过 `paragraphRefs` 关联 `p001~p007`（立论 → 四大领域例证 → 可持续性升华 → 总结） |
| 4 | `difficult_sentences_mock.json` | 3 条 B 类难句（`s008 / s011 / s020`） | 含译文、语法亮点及内嵌三层阅读法 SVG/HTML 解析源码 `detailHtmlView`；仅作深度剖析，不混入 A 类仿写 |
| 5 | `pattern_mock.json` | 严格 3 条 A 类典型句型（`s002 / s022 / s013`） | 含 `sourceSentenceId`、`template` 万能公式、`example` 示范句与 `practicePrompt` 任务提示 |
| 6 | `vocab_mock.json` | 38 个核心生词与短语词典（`voc_*`） | 主键与正文 AST `mark.ref` 100% 一一对应，含音标、词性、中英双解、搭配、原文例句与难度等级 |
| 7 | `cloze_mock.json` | 8 处高频词听力留白配置 | 含 `sentenceId`、`word`、`blankIndex`、`hint` 音标提示及乱序 `options` 干扰项数组 |
| 8 | `reading_quiz_mock.json` | 4 道阅读理解测验题 | 涵盖细节题、词义猜测、例证意图与最佳标题，含 `relatedParagraphId` / `relatedSentenceId` 与中文解析 |
| 辅助 | `audio_timeline_unaligned_mock.json` | `status: "NOT_ALIGNED"` 全 `null` 草稿 | 专门用于在「教案编辑」页验证无时间戳时的安全降级播放提示 |

---

## 四、 全功能模块真实实现详述

### 4.1 视觉主题、设备仿真与全局壳层
- **4 套年龄段与审美体系**（`src/utils/themeConfig.ts`）：`Minimal (简洁 12–16岁)`、`Playful (卡通 8–12岁)`、`Adventure (探索 10–15岁，深色沉浸)`、`Modern (现代 12–16岁)`。
- **3 种设备演示容器**（`DeviceFrame.tsx`）：支持 `iPad 横屏 (默认)`、`手机竖屏` 与 `全屏响应式` 一键切换，并支持 `sm / md / lg` 三级正文阅读字号及 `motion-reduce` 减弱动画无障碍开关。
- **5 大一级主导航**（`HeaderNav.tsx`）：`[阅读精读]` · `[生词短语]` · `[听力练习]` · `[写练习]` · `[教案编辑]`。

### 4.2 阅读精读（Reading）— 4 个二级子视图
1. **文章听读（`ReadingView` 默认态）**：
   - 左侧展示 7 段全文 AST，标注 38 处高亮生词下划线与 3 处绿色底色 A 类典型句型；点击任意句子先清理旧播放缓存再即时定位播放原声并高亮当前句；
   - **划词即查语境词典（`ContextPopupDictionary`）**：鼠标选中或移动端长按划词自动定位并呼出悬浮双解弹窗，支持结合当前所在句子语境解析并直达右侧单词卡；
   - 右侧提供 **生词详情卡（`VocabCard`）**、A 类句型捷径与 38 个高频词快速导航栏。
2. **难句精解（`DifficultSentencesView`）**：
   - 顶部支持 `难句1 (S008) / 难句2 (S011) / 难句3 (S020)` 分页切换（切换时自动清空在播音频）；
   - 上半区展示原句、中文意译、语法亮点与单句切片 **「播放原声」** 按钮；
   - 下半区通过隔离 `iframe` 渲染 `detailHtmlView` **三层结构阅读法与定语从句剖析图解**，支持横滑浏览。
3. **结构导读（`ReadingView` `subView='structure'`）**：
   - 右侧呈现 Stage 01~04 彩色逻辑卡片与 Stage 02 四大领域（学习/商业/体育/创意）子卡片；点击节点平滑滚动至左侧对应段落，并同步在音画播放时自动跟随句段高亮对应 Stage。
4. **阅读测验（`ReadingQuizView`）**：
   - 呈现 `reading_quiz_mock.json` 中 4 道题目，支持选项点选、交卷即时批改与得分统计、错题/全部解析展开，以及一键打开右侧对照原文并定位跳转至 `relatedParagraphId`。

### 4.3 生词短语（Vocabulary）— 5 个二级子视图
由 `VocabularyMasterView.tsx` 统一承载，**切换任一子分页时自动清空语音与主音频缓存**：
1. **学习（`VocabLearnTab`）**：左侧支持中英文搜索与难度分级筛选（全部/初中/高中/四级/雅思）；**切换选词时自动清空上一词音频并标准语速朗读新词**；右侧提供 `1.0x 朗读`、`0.75x 慢速`、中英双解、固定搭配及课内例句朗读。
2. **自动闪（`VocabAutoFlashTab`）**：支持 3 档节奏（极速 0.7s / 标准 1.0s / 慢速 1.5s）自动倒计时揭示释义与滚播；点击卡片或按空格键暂停/重放继续；`← / →` 方向键与按钮自带 **300ms 防重音防抖与全定时器清理**。
3. **复习闪（`VocabSpacedRepetitionTab`）**：正面主动回忆（自动发音）、点击翻转背面解析；底部 4 档 Leitner 记忆盒评级（`忘记→盒1 / 模糊→盒2 / 认识→盒3 / 熟知→盒4`），实时按“每个单词最后所选状态”统计 4 盒数量并持久化于 `localStorage (ea_vocab_review_progress_v1)`，切词立即清理前音。
4. **测试（`VocabQuizTab`）**：双模式切换——① **英选中（4 选 1）** 即时判卷连对计数；② **听音写字** 纯听语音输入拼写、支持慢速、字母数与首字母提示。
5. **扩展（`VocabExpansionTab`）**：围绕选中词汇展示 **① 词形相似辨析、② 近义词族对比、③ 词族与词根网络、④ 组词搭配记忆** 四维词网。

### 4.4 听力练习（Listening）— 2 个二级子视图
由 `ListeningClozeView.tsx` 基于 `cloze_mock.json` 驱动：
1. **填空（`fill`）**：左侧带 8 处可交互序号留白的完整正文（每空均可单独试听所在原句切片）；右侧展示当前聚焦留白的**乱序干扰词选项栏**，选词即发声并自动顺滑跳至下一未填留白；支持判卷、重做与揭示答案。
2. **拼写（`spell`）**：隐藏备选池的盲听默写模式，在原文对应空格处直接键入英文拼写，提供音标/长度提示并核对对错。

### 4.5 写练习（Writing）— 2 个二级子视图
1. **句型仿写（`PatternWritingView`）**：严格展示 3 条 A 类典型句型，左侧解析公式骨架、名师范例（可复制）与 **「听原声」**（播放状态高亮、切句自动清缓存）；右侧提供灵感关键词快捷插入与仿写保存激励。
2. **结构仿写（`WritingDraftView`）**：以四段“总—分—深—总”为模板提供分栏构思支架、词汇数提示与草稿编写，同时严格保持 `articleAST` 原文只读不被污染。

### 4.6 教案编辑与治理工作台（`TeacherReviewView`）
- **AST 与契约实时校验矩阵**：自动统计自然段数（7）、句节点数与 ID 唯一性（22 句无重复）、生词 Ref 覆盖匹配率（38 词 100% 匹配）及 A 类句型数量（严格 3 条）。
- **时间轴生命周期验证**：一键在 `APPROVED` 与 `NOT_ALIGNED` 间切换，用于真实演示与验收无时间戳时的安全降级能力；实时列出全部 22 句内存标定时间戳与动态总时长。
- **标定产物与设计文档下载中心**：支持一键导出当前最新微调后的 **`audio_timeline_mock.json`**、**`article_ast_reviewed.json`**，以及直接下载 **`设计文档 V2.0 (.md)`**、**`数据库设计 (.md)`** 与 **`音频处理文档 (.md)`**。

---

## 五、 双音频引擎架构与播放缓存清理机制

### 5.1 主音频精读与切片引擎（`src/services/audioEngine.ts`）
1. **1ms 采样级精确切片**：后台预拉取 `MethodoverEffort.m4a` 并解码为内存 `AudioBuffer`；点句播放或切片试听（`playSentence` / `playSentenceSlice`）时创建一次性 `AudioBufferSourceNode.start(0, offsetSec, durationSec)`，起止精度达 **1ms**。
2. **移动端手势激活与冷启动降级**：所有交互入口同步调用 `audioCtx.resume()` 满足 iOS Safari/WKWebView 限制；在 `AudioBuffer` 解码完成前的瞬间由 `HTMLAudioElement` 兜底，并通过 `isSeeking` + `seeked` 事件防止状态抖动。
3. **版本锁防脏缓存**：读取 `localStorage (english_alive_audio_timeline_approved_v2)` 时严格校验 `audioSha256`、`articleVersionId` 与 `sourceFile`，不匹配立即失效，同时启动即清除历史 `v1` MP3 时代的残留缓存。
4. **精细播放器与在线微调（`AudioPlayerBar.tsx`）**：
   - 采用 **2.5px 极细视觉进度条**（悬停加宽至 3.5px）与 `1.5px / 2px` 精细句段刻度点，兼顾审美与触控拖拽灵敏度；
   - 支持全文/单句循环、0.75x/1.0x/1.25x 变速、教案编辑权限下的 **±100ms 起点/终点微调**、`精准试听（0ms 切片） / 顺滑试听（100ms 前导缓冲）` 与 JSON 导出。

### 5.2 全链路播放缓存清理防重音规范（2026-11 最新加固）
为彻底解决快速切词、跨页签切换或切句听原声时出现“上一条残留声音继续播、延迟弹出或双音重叠”的问题，两套引擎建立了强协同清理机制：
- **`AudioEngine.clearPlaybackCache()` / `resetActivePlaybackState()`**：每次切句（`ReadingView`）、切换 `难句1/2/3` 或 `播放原声`（`DifficultSentencesView`）、切换 `PATTERN 01~03` 或 `听原声`（`PatternWritingView`）、切换试听（`ListeningClozeView`）及跨菜单切换（`App.tsx`）前，强制递增 `playGeneration`、停止并断开 `AudioBufferSourceNode`、清理 `tickerTimer` / `sliceTargetEndMs` / `isSeeking`、并暂停 `HTMLAudioElement`。
- **`AudioPronounceEngine.stop()`（`vocabService.ts`）**：维护 `activeGeneration` 代次号、`pendingTimers` 集合与 `abortActiveUrlPlayback` 中断钩子；一旦发生“学习切词 / 自动闪切词 / 复习闪评级切词 / 测试切题 / 离开词汇或切换子分页”，立即递增代次、取消全部未触发延时器、调用 `removeAttribute('src') + load()` 彻底释放 `<audio>` 媒体缓冲，并执行 `speechSynthesis.cancel()`，保证异步音频下载队列中滞后的旧词永远无法在切走后回放。

---

## 六、 功能边界说明与三端生产演进路线

### 6.1 当前原型边界（明确区分“已实现”与“生产态下阶段演进”）
- **已完全闭环的原型能力**：前台所有学生学习路径（精读、难句、结构、测验、词汇 5 模、听力 2 模、仿写 2 模）、本地时间轴在线微调与审计、双引擎精准音频播放、离线打包级 Python 音频预处理模块。
- **原型暂不内置（交由独立三端项目承担）**：
  1. **AST 文本与 Mark 标签可视化划选增删编辑器**（当前工作台侧重检验与导出，划选打标与私有 `difficult_sentences` 备课在独立 `Teacher Studio` 实装）；
  2. **多用户账号登录鉴权与数据库真实持久化**（当前学生复习进度存浏览器 `localStorage`，后端接管后迁移至 PostgreSQL `user_vocab_progress` / `user_practice_submissions`）；
  3. **真实在线 AI 批改作文 / AI 口语评分**（原型保持零第三方 AI 运行时依赖，保障稳定演示）。

### 6.2 下一阶段标准工程演进路线
1. **三子项目 Monorepo 架构拆分（`pnpm workspaces + Turborepo`）**：
   - `packages/contracts`（**三端唯一真理源**）：从 `src/types/article.ts` 与 Zod Schema 剥离 8 大 JSONB 实体与 API DTO；
   - `packages/media-core`（**两前端共享**）：抽离 `AudioEngine` 与音频交互内核；
   - `apps/backend`：NestJS + PostgreSQL/Drizzle ORM（参见 `postgresql_drizzle_schema_design.md`）+ 内嵌 `scripts/audio_pipeline/` 异步对齐任务；
   - `apps/teacher-studio`：桌面 Web 教案治理、AST 标注台与音频时间轴精修台；
   - `apps/student-app`：基于 **Capacitor iPadOS / Android** 打包的学生端 App（集成真机 `isNativePlatform()` 自适应全屏去仿真壳、`viewport-fit=cover` 安全区、`AudioContext.state === 'interrupted'` 恢复与 Mac/Xcode Cloud TestFlight 分发）。
