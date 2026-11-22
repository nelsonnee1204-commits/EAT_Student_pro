"""
一站式教案音频处理编排模块：
封装了「转码 M4A -> 提取 AST 句子 -> 声学边界对齐 -> 语速门禁校验 -> 写入 JSON & VTT」完整闭环。
支持 Python 模块导入调用与命令行 (--json-stdout) 供 NestJS / Node 后台服务调用。
"""

import argparse
from dataclasses import dataclass, asdict
import json
import os
from typing import Any, Dict, Optional

from .transcoder import TranscodeResult, transcode_to_m4a
from .aligner import (
    AlignmentReport,
    align_audio_to_sentences,
    export_webvtt,
    extract_sentences_from_ast,
)


@dataclass
class PipelineResult:
    timeline_json_path: str
    vtt_path: Optional[str]
    transcode: TranscodeResult
    report: AlignmentReport
    timeline: Dict[str, Any]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "timeline_json_path": self.timeline_json_path,
            "vtt_path": self.vtt_path,
            "transcode": self.transcode.to_dict(),
            "report": self.report.to_dict(),
            "timeline": self.timeline,
        }


def process_lesson_audio(
    raw_audio_path: str,
    ast_path: str,
    output_m4a_path: str,
    output_timeline_json_path: str,
    output_vtt_path: Optional[str] = None,
    seed_timeline_path: Optional[str] = None,
    article_version_id: str = "draft-audio-revision-v1.3-m4a",
    audio_asset_id: str = "audio-methods-over-effort-v1",
    use_whisper: bool = True,
) -> PipelineResult:
    """
    外部标准调用入口：
    1. 将 raw_audio_path (WAV/MP3/M4A) 转码为标准 48kHz 192kbps +faststart M4A
    2. 从 ast_path 提取教学句子序列
    3. 基于最终 M4A 执行 Whisper 词级对齐 + 5ms 声学静音边界吸附
    4. 生成标准 audio_timeline JSON 及可选 WebVTT 字幕并返回质量报告
    """
    transcode_res = transcode_to_m4a(raw_audio_path, output_m4a_path)

    with open(ast_path, "r", encoding="utf-8") as f:
        ast_data = json.load(f)
    sentences = extract_sentences_from_ast(ast_data)

    seed_cues = None
    seed_source = seed_timeline_path or (
        output_timeline_json_path if os.path.exists(output_timeline_json_path) else None
    )
    if seed_source and os.path.exists(seed_source):
        with open(seed_source, "r", encoding="utf-8") as f:
            seed_json = json.load(f)
            seed_cues = seed_json.get("cues")

    cues, report = align_audio_to_sentences(
        audio_path=transcode_res.output_path,
        sentences=sentences,
        seed_cues=seed_cues,
        use_whisper=use_whisper,
    )

    timeline_payload: Dict[str, Any] = {
        "schemaVersion": "1.0",
        "articleId": ast_data.get("articleId", "methods-over-effort"),
        "articleVersionId": article_version_id,
        "audioAssetId": audio_asset_id,
        "audioSha256": transcode_res.sha256,
        "sourceFile": transcode_res.source_file,
        "durationMs": transcode_res.duration_ms,
        "status": "APPROVED" if not report.warnings else "ALIGNED_NEEDS_REVIEW",
        "method": report.method,
        "cues": cues,
    }

    os.makedirs(os.path.dirname(os.path.abspath(output_timeline_json_path)), exist_ok=True)
    with open(output_timeline_json_path, "w", encoding="utf-8") as f:
        json.dump(timeline_payload, f, indent=2, ensure_ascii=False)
        f.write("\n")

    written_vtt = None
    if output_vtt_path:
        os.makedirs(os.path.dirname(os.path.abspath(output_vtt_path)), exist_ok=True)
        written_vtt = export_webvtt(cues, output_vtt_path)

    return PipelineResult(
        timeline_json_path=output_timeline_json_path,
        vtt_path=written_vtt,
        transcode=transcode_res,
        report=report,
        timeline=timeline_payload,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="English Alive Tutor — 教案音频标准流水线 CLI")
    parser.add_argument("--input-audio", required=True, help="原始母带音频路径 (.wav / .mp3 / .m4a)")
    parser.add_argument("--ast", required=True, help="文章 AST JSON 路径")
    parser.add_argument("--output-m4a", required=True, help="输出标准化 M4A 路径")
    parser.add_argument("--output-timeline", required=True, help="输出 audio_timeline JSON 路径")
    parser.add_argument("--output-vtt", default=None, help="可选：输出 WebVTT 字幕路径")
    parser.add_argument("--seed-timeline", default=None, help="可选：既有粗时间轴路径用于精修")
    parser.add_argument("--version", default="draft-audio-revision-v1.3-m4a", help="articleVersionId")
    parser.add_argument("--no-whisper", action="store_true", help="跳过 faster-whisper，仅使用声学边界精修")
    parser.add_argument("--json-stdout", action="store_true", help="将结构化执行报告以 JSON 输出至 stdout（供后台调用）")
    args = parser.parse_args()

    result = process_lesson_audio(
        raw_audio_path=args.input_audio,
        ast_path=args.ast,
        output_m4a_path=args.output_m4a,
        output_timeline_json_path=args.output_timeline,
        output_vtt_path=args.output_vtt,
        seed_timeline_path=args.seed_timeline,
        article_version_id=args.version,
        use_whisper=not args.no_whisper,
    )

    if args.json_stdout:
        print(json.dumps(result.to_dict(), ensure_ascii=False))
    else:
        print(f"[OK] M4A: {result.transcode.output_path} ({result.transcode.duration_ms}ms, sha256={result.transcode.sha256[:12]}...)")
        print(f"[OK] Timeline: {result.timeline_json_path} (status={result.timeline['status']}, method={result.report.method})")
        if result.report.warnings:
            for w in result.report.warnings:
                print(f"[WARN] {w}")


if __name__ == "__main__":
    main()
