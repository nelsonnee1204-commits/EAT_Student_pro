"""
English Alive Tutor — 音频标准化转码与句级声学对齐公共模块
供外部 Python 程序、NestJS/Node 后台子进程及教案流水线直接导入调用。
"""

from .transcoder import (
    TranscodeResult,
    compute_sha256,
    probe_audio_info,
    transcode_to_m4a,
)
from .aligner import (
    AlignmentReport,
    SentenceCheckItem,
    align_audio_to_sentences,
    compute_rms_db,
    detect_pauses,
    export_webvtt,
    extract_sentences_from_ast,
    format_vtt_timestamp,
    try_whisper_word_alignment,
)
from .pipeline import (
    PipelineResult,
    process_lesson_audio,
)

__all__ = [
    "TranscodeResult",
    "AlignmentReport",
    "SentenceCheckItem",
    "PipelineResult",
    "compute_sha256",
    "probe_audio_info",
    "transcode_to_m4a",
    "compute_rms_db",
    "detect_pauses",
    "extract_sentences_from_ast",
    "try_whisper_word_alignment",
    "align_audio_to_sentences",
    "format_vtt_timestamp",
    "export_webvtt",
    "process_lesson_audio",
]
