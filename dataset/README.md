# EAT 文档原型与音频预处理 — 双文档交付包

**文件一** `docs/01_English_Alive_Tutor_教案原型系统设计_V1.1.md`：给 Codex / Google AI Studio。仅消费 Mock 和已存在的音频时间轴。

**文件二** `docs/02_English_Alive_Tutor_音频对齐落地方案_V1.1.md`：预处理专用。提出 faster-whisper 优先、WhisperX / MFA 备选的流水线。

`mock/article_ast_mock.json` 已基于音频修订文字稿重建，不能沿用之前存在 OCR 偏差的旧 AST；包含 7 段、22 个句子。`mock/audio_timeline_mock.json` 全部时间为空，标记 NOT_ALIGNED。

`assets/Methods_over_Effort_音频修订工作底稿_V1.1.md` 是教学工作底稿（仅三章、A 类仅三句），`assets/spoken_transcript_provisional.txt` 是未独立 ASR 核验的朗读文字。

`assets/MethodoverEffort.mp3` 是用户上传的源音频，用于原型全文播放和预处理试验。不得将当前 Mock 时间轴当成真实对齐结果。

## 交付接口

预处理生成并批准 `alignment.json`、`alignment.vtt` 后替换 Mock；保持 `articleId`, `articleVersionId`, `segmentKey`, `sentenceId` 匹配。学生端不依赖 ASR/MFA 工具。
