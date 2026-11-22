#!/usr/bin/env python3
"""
English Alive Tutor — 教案音频与时间轴一键生成脚本 (V1.3)
封装调用 scripts/audio_pipeline 模块。
"""

import os
import sys

# Ensure scripts/ is importable when invoked directly
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from audio_pipeline import process_lesson_audio


def main() -> None:
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    wav_path = os.path.join(base_dir, "public", "assets", "aistudio", "MethodoverEffort_9bb2892a.wav")
    m4a_path = os.path.join(base_dir, "public", "audio", "MethodoverEffort.m4a")
    input_audio = wav_path if os.path.exists(wav_path) else m4a_path

    ast_path = os.path.join(base_dir, "src", "data", "mock", "article_ast_mock.json")
    timeline_path = os.path.join(base_dir, "src", "data", "mock", "audio_timeline_mock.json")
    vtt_path = os.path.join(base_dir, "public", "audio", "alignment.vtt")

    res = process_lesson_audio(
        raw_audio_path=input_audio,
        ast_path=ast_path,
        output_m4a_path=m4a_path,
        output_timeline_json_path=timeline_path,
        output_vtt_path=vtt_path,
        article_version_id="draft-audio-revision-v1.3-m4a",
    )

    print(f"[OK] M4A: {res.transcode.output_path} ({res.transcode.duration_ms}ms, sha256={res.transcode.sha256[:12]}...)")
    print(f"[OK] Timeline: {res.timeline_json_path} (status={res.timeline['status']}, method={res.report.method})")
    print(f"[OK] WebVTT: {res.vtt_path}")
    if res.report.warnings:
        for w in res.report.warnings:
            print(f"[WARN] {w}")


if __name__ == "__main__":
    main()
