#!/usr/bin/env python3
"""
English Alive Tutor — 音频句级强制对齐 CLI（封装调用 audio_pipeline 模块）
"""

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from audio_pipeline import (
    align_audio_to_sentences,
    compute_sha256,
    export_webvtt,
    probe_audio_info,
)


def main() -> None:
    parser = argparse.ArgumentParser(description="Align lesson audio cues to acoustic boundaries")
    parser.add_argument("--audio", required=True, help="Path to final .m4a/.wav audio")
    parser.add_argument("--timeline", required=True, help="Path to audio_timeline_mock.json")
    parser.add_argument("--vtt", default=None, help="Optional output WebVTT path")
    parser.add_argument("--version", default="draft-audio-revision-v1.3-m4a", help="articleVersionId")
    args = parser.parse_args()

    with open(args.timeline, "r", encoding="utf-8") as f:
        timeline = json.load(f)

    meta = probe_audio_info(args.audio)
    audio_sha = compute_sha256(args.audio)
    old_cues = timeline["cues"]
    sentences = [
        {"sentenceId": c["sentenceId"], "segmentKey": c["segmentKey"], "text": c["text"]}
        for c in old_cues
    ]

    cues, report = align_audio_to_sentences(
        audio_path=args.audio,
        sentences=sentences,
        seed_cues=old_cues,
    )

    timeline["articleVersionId"] = args.version
    timeline["audioSha256"] = audio_sha
    timeline["sourceFile"] = os.path.basename(args.audio)
    timeline["durationMs"] = meta["duration_ms"]
    timeline["status"] = "APPROVED" if not report.warnings else "ALIGNED_NEEDS_REVIEW"
    timeline["method"] = report.method
    timeline["cues"] = cues

    with open(args.timeline, "w", encoding="utf-8") as f:
        json.dump(timeline, f, indent=2, ensure_ascii=False)
        f.write("\n")

    if args.vtt:
        export_webvtt(cues, args.vtt)

    print(
        f"Aligned {len(cues)} cues against {args.audio} "
        f"(sha256={audio_sha[:12]}..., dur={meta['duration_ms']}ms, warnings={len(report.warnings)})"
    )
    for w in report.warnings:
        print(f"[WARN] {w}")


if __name__ == "__main__":
    main()
