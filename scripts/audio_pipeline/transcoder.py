"""
音频转码与媒体指纹工具模块：
将 WAV / MP3 等原始母带统一转为 48kHz AAC-LC (.m4a, +faststart)，
确保浏览器与移动端 WebView 可按帧精确寻址。
"""

from dataclasses import dataclass, asdict
import hashlib
import json
import os
import subprocess
from typing import Any, Dict, Optional


@dataclass
class TranscodeResult:
    source_path: str
    output_path: str
    source_file: str
    duration_ms: int
    sha256: str
    sample_rate: int
    bitrate: str
    codec: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def compute_sha256(filepath: str) -> str:
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def probe_audio_info(filepath: str) -> Dict[str, Any]:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
            filepath,
        ],
        text=True,
    )
    info = json.loads(out)
    fmt = info.get("format", {})
    streams = info.get("streams", [])
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), {})
    duration_sec = float(fmt.get("duration", 0.0))
    return {
        "duration_ms": int(round(duration_sec * 1000)),
        "codec": audio_stream.get("codec_name", ""),
        "sample_rate": int(audio_stream.get("sample_rate", 0) or 0),
        "channels": int(audio_stream.get("channels", 0) or 0),
        "bit_rate": int(fmt.get("bit_rate", 0) or 0),
        "size_bytes": int(fmt.get("size", 0) or 0),
    }


def transcode_to_m4a(
    input_path: str,
    output_path: Optional[str] = None,
    bitrate: str = "192k",
    sample_rate: int = 48000,
    overwrite: bool = True,
) -> TranscodeResult:
    """
    将任意音频输入 (WAV/MP3/FLAC/M4A) 转码为标准 AAC-LC M4A (+faststart)。
    若 input_path 已经是符合目标格式的 .m4a 且未指定不同 output_path，则直接校验返回。
    """
    if not os.path.isfile(input_path):
        raise FileNotFoundError(f"Input audio file not found: {input_path}")

    if output_path is None:
        stem, _ = os.path.splitext(input_path)
        output_path = f"{stem}.m4a"

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)

    same_file = os.path.abspath(input_path) == os.path.abspath(output_path)
    if same_file:
        meta = probe_audio_info(output_path)
        return TranscodeResult(
            source_path=input_path,
            output_path=output_path,
            source_file=os.path.basename(output_path),
            duration_ms=meta["duration_ms"],
            sha256=compute_sha256(output_path),
            sample_rate=meta["sample_rate"],
            bitrate=bitrate,
            codec=meta["codec"],
        )

    if overwrite or not os.path.exists(output_path):
        cmd = [
            "ffmpeg",
            "-y" if overwrite else "-n",
            "-v",
            "error",
            "-i",
            input_path,
            "-vn",
            "-c:a",
            "aac",
            "-b:a",
            bitrate,
            "-ar",
            str(sample_rate),
            "-movflags",
            "+faststart",
            output_path,
        ]
        subprocess.run(cmd, check=True)

    meta = probe_audio_info(output_path)
    return TranscodeResult(
        source_path=input_path,
        output_path=output_path,
        source_file=os.path.basename(output_path),
        duration_ms=meta["duration_ms"],
        sha256=compute_sha256(output_path),
        sample_rate=meta["sample_rate"],
        bitrate=bitrate,
        codec=meta["codec"],
    )
