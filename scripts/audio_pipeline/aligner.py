"""
句级强制对齐与 5ms 声学静音边界吸附核心模块：
1. 支持从 AST 提取权威教学句子列表
2. 支持 faster-whisper (word_timestamps=True) 逐词粗定位 + 既有锚点精修
3. 基于 16kHz PCM 5ms RMS dB 包络向 -48dB 静音谷底吸附并加安全缓冲
4. 内置语速 (sec/word) 与句间停顿门禁校验，自动拦截句中停顿误切（如 s017/s018）
5. 输出标准 audio_timeline JSON 与 WebVTT 字幕
"""

from dataclasses import dataclass, asdict
import json
import math
import struct
import subprocess
from typing import Any, Dict, List, Optional, Tuple


@dataclass
class SentenceCheckItem:
    sentenceId: str
    wordCount: int
    startMs: int
    endMs: int
    durationSec: float
    secPerWord: float
    gapFromPrevMs: int
    warning: Optional[str] = None


@dataclass
class AlignmentReport:
    method: str
    totalSentences: int
    warnings: List[str]
    items: List[SentenceCheckItem]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "method": self.method,
            "totalSentences": self.totalSentences,
            "warnings": self.warnings,
            "items": [asdict(i) for i in self.items],
        }


def extract_sentences_from_ast(ast_source: Any) -> List[Dict[str, str]]:
    """从文章 AST 文件路径或已解析字典中提取句段元数据。"""
    if isinstance(ast_source, str):
        with open(ast_source, "r", encoding="utf-8") as f:
            ast_data = json.load(f)
    else:
        ast_data = ast_source

    sentences: List[Dict[str, str]] = []
    for para in ast_data.get("content", []):
        for sent in para.get("content", []):
            if sent.get("type") == "sentence":
                plain = "".join(node.get("text", "") for node in sent.get("content", [])).strip()
                sentences.append(
                    {
                        "sentenceId": sent["id"],
                        "segmentKey": sent.get("audioSegmentKey", f"seg{sent['id'][1:]}"),
                        "text": plain,
                    }
                )
    return sentences


def compute_rms_db(audio_path: str, hop_ms: int = 5, sr: int = 16000) -> List[float]:
    proc = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            audio_path,
            "-ac",
            "1",
            "-ar",
            str(sr),
            "-f",
            "s16le",
            "-",
        ],
        capture_output=True,
        check=True,
    )
    samples = struct.unpack(f"<{len(proc.stdout) // 2}h", proc.stdout)
    hop = int(sr * hop_ms / 1000)
    rms_db: List[float] = []
    for i in range(0, len(samples) - hop, hop):
        frame = samples[i : i + hop]
        rms = math.sqrt(sum(s * s for s in frame) / hop) / 32768.0
        rms_db.append(20.0 * math.log10(max(rms, 1e-7)))
    return rms_db


def detect_pauses(
    rms_db: List[float],
    hop_ms: int = 5,
    sil_db: float = -42.0,
    min_pause_ms: int = 200,
) -> List[Tuple[int, int]]:
    pauses: List[Tuple[int, int]] = []
    in_sil = False
    start_idx = 0
    for i, db in enumerate(rms_db):
        if db < sil_db:
            if not in_sil:
                in_sil = True
                start_idx = i
        else:
            if in_sil:
                dur = (i - start_idx) * hop_ms
                if dur >= min_pause_ms:
                    pauses.append((start_idx * hop_ms, i * hop_ms))
                in_sil = False
    if in_sil:
        dur = (len(rms_db) - start_idx) * hop_ms
        if dur >= min_pause_ms:
            pauses.append((start_idx * hop_ms, len(rms_db) * hop_ms))
    return pauses


def refine_edge(
    rms_db: List[float],
    coarse_start: int,
    coarse_end: int,
    hop_ms: int = 5,
    onset_db: float = -48.0,
    pre_pad_ms: int = 20,
    post_pad_ms: int = 30,
) -> Tuple[int, int]:
    total_ms = len(rms_db) * hop_ms

    si = max(0, min(len(rms_db) - 1, coarse_start // hop_ms))
    while si > 0 and rms_db[si - 1] > onset_db:
        si -= 1
    refined_start = max(0, si * hop_ms - pre_pad_ms)

    ei = max(0, min(len(rms_db) - 1, coarse_end // hop_ms))
    while ei < len(rms_db) - 1 and rms_db[ei + 1] > onset_db:
        ei += 1
    refined_end = min(total_ms, ei * hop_ms + post_pad_ms)

    return refined_start, max(refined_start + 150, refined_end)


def try_whisper_word_alignment(
    audio_path: str,
    sentences: List[str],
    model_size: str = "small.en",
) -> Optional[List[Tuple[int, int]]]:
    """
    若环境安装了 faster-whisper，则执行词级强制对齐 (word_timestamps=True) 并按词序列游标切句；
    未安装时安全返回 None，由调用方切换为声学停顿对齐。
    """
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError:
        return None

    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(audio_path, word_timestamps=True, vad_filter=True)
    words: List[Tuple[str, int, int]] = []
    for seg in segments:
        if seg.words:
            for w in seg.words:
                words.append((w.word.strip(), int(w.start * 1000), int(w.end * 1000)))

    if not words:
        return None

    results: List[Tuple[int, int]] = []
    cursor = 0
    for sent in sentences:
        n_words = max(1, len(sent.split()))
        end_idx = min(len(words) - 1, cursor + n_words - 1)
        results.append((words[cursor][1], words[end_idx][2]))
        cursor = min(len(words) - 1, end_idx + 1)
    return results


def _snap_bounds(
    rms_db: List[float],
    pauses: List[Tuple[int, int]],
    approx_start_ms: int,
    approx_end_ms: int,
    prev_end_ms: Optional[int],
    next_start_ms: Optional[int],
    hop_ms: int = 5,
) -> Tuple[int, int]:
    strong_pauses = [p for p in pauses if (p[1] - p[0]) >= 260] or pauses

    start_candidates = [
        p
        for p in strong_pauses
        if abs(p[1] - approx_start_ms) <= 1800
        and (prev_end_ms is None or p[1] >= prev_end_ms + 80)
    ]
    if start_candidates:
        best_start = min(
            start_candidates,
            key=lambda p: abs(p[1] - approx_start_ms) if prev_end_ms is None else p[1],
        )
        coarse_start = best_start[1]
    else:
        coarse_start = approx_start_ms

    end_candidates = [
        p
        for p in strong_pauses
        if abs(p[0] - approx_end_ms) <= 2500
        and p[0] > coarse_start + 300
        and (next_start_ms is None or p[0] <= next_start_ms - 80)
    ]
    if end_candidates:
        best_end = min(end_candidates, key=lambda p: abs(p[0] - approx_end_ms))
        coarse_end = best_end[0]
    else:
        coarse_end = approx_end_ms

    return refine_edge(rms_db, coarse_start, coarse_end, hop_ms=hop_ms)


def align_audio_to_sentences(
    audio_path: str,
    sentences: List[Dict[str, str]],
    seed_cues: Optional[List[Dict[str, Any]]] = None,
    use_whisper: bool = True,
    whisper_model: str = "small.en",
    min_sec_per_word: float = 0.40,
    max_sec_per_word: float = 0.85,
) -> Tuple[List[Dict[str, Any]], AlignmentReport]:
    """
    核心对齐 API：
    - 输入最终定稿音频 (.m4a/.wav) 与教学句段列表
    - 返回 (cues_list, AlignmentReport)
    """
    rms_db = compute_rms_db(audio_path, hop_ms=5)
    pauses = detect_pauses(rms_db, hop_ms=5, sil_db=-42.0, min_pause_ms=200)
    total_ms = len(rms_db) * 5

    texts = [s["text"] for s in sentences]
    whisper_bounds = try_whisper_word_alignment(audio_path, texts, whisper_model) if use_whisper else None

    if whisper_bounds:
        method = "faster-whisper-words+m4a-acoustic-vad-aligned"
        raw_starts = [b[0] for b in whisper_bounds]
        raw_ends = [b[1] for b in whisper_bounds]
    elif seed_cues and len(seed_cues) == len(sentences):
        method = "m4a-acoustic-5ms-vad-aligned-verified"
        raw_starts = [int(c.get("startMs") or 0) for c in seed_cues]
        raw_ends = [int(c.get("endMs") or (raw_starts[i] + 2000)) for i, c in enumerate(seed_cues)]
    else:
        # Pure pause-top-N + proportional fallback if no seed cues & no whisper installed
        method = "m4a-acoustic-pause-proportional-aligned"
        non_edge_pauses = [p for p in pauses if 500 < p[0] < total_ms - 1000]
        top_pauses = sorted(
            sorted(non_edge_pauses, key=lambda p: p[1] - p[0], reverse=True)[: max(0, len(sentences) - 1)],
            key=lambda p: p[0],
        )
        speech_start = pauses[0][1] if pauses and pauses[0][0] == 0 else 0
        speech_end = pauses[-1][0] if pauses and pauses[-1][1] >= total_ms - 200 else total_ms
        if len(top_pauses) == len(sentences) - 1:
            raw_starts = [speech_start] + [p[1] for p in top_pauses]
            raw_ends = [p[0] for p in top_pauses] + [speech_end]
        else:
            total_words = sum(max(1, len(t.split())) for t in texts)
            span = max(1000, speech_end - speech_start)
            cur = speech_start
            raw_starts, raw_ends = [], []
            for t in texts:
                w = max(1, len(t.split()))
                seg = int(span * w / total_words)
                raw_starts.append(cur)
                raw_ends.append(cur + seg)
                cur += seg

    cues: List[Dict[str, Any]] = []
    check_items: List[SentenceCheckItem] = []
    warnings: List[str] = []

    for i, meta in enumerate(sentences):
        prev_end = cues[i - 1]["endMs"] if i > 0 else None
        next_start = raw_starts[i + 1] if i + 1 < len(sentences) else None
        rs, re = _snap_bounds(
            rms_db,
            pauses,
            raw_starts[i],
            raw_ends[i],
            prev_end_ms=prev_end,
            next_start_ms=next_start,
        )
        if i > 0 and rs <= cues[i - 1]["endMs"]:
            rs = cues[i - 1]["endMs"] + 20

        cues.append(
            {
                "sentenceId": meta["sentenceId"],
                "segmentKey": meta["segmentKey"],
                "text": meta["text"],
                "startMs": rs,
                "endMs": re,
            }
        )

        words = max(1, len(meta["text"].split()))
        dur_sec = round((re - rs) / 1000.0, 3)
        spw = round(dur_sec / words, 3)
        gap_ms = rs - (cues[i - 1]["endMs"] if i > 0 else 0)
        warn = None
        if spw < min_sec_per_word or spw > max_sec_per_word:
            warn = f"{meta['sentenceId']} 语速异常 ({spw:.2f}s/词)，可能存在句中停顿误切，请复听核对"
            warnings.append(warn)
        elif i > 0 and gap_ms < 150:
            warn = f"{meta['sentenceId']} 与前句间距过小 ({gap_ms}ms)"
            warnings.append(warn)

        check_items.append(
            SentenceCheckItem(
                sentenceId=meta["sentenceId"],
                wordCount=words,
                startMs=rs,
                endMs=re,
                durationSec=dur_sec,
                secPerWord=spw,
                gapFromPrevMs=gap_ms,
                warning=warn,
            )
        )

    return cues, AlignmentReport(
        method=method,
        totalSentences=len(cues),
        warnings=warnings,
        items=check_items,
    )


def format_vtt_timestamp(ms: int) -> str:
    hours = ms // 3600000
    minutes = (ms % 3600000) // 60000
    seconds = (ms % 60000) // 1000
    millis = ms % 1000
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}.{millis:03d}"


def export_webvtt(cues: List[Dict[str, Any]], output_vtt_path: str) -> str:
    lines = ["WEBVTT", ""]
    for c in cues:
        lines.append(str(c["segmentKey"]))
        lines.append(f"{format_vtt_timestamp(int(c['startMs']))} --> {format_vtt_timestamp(int(c['endMs']))}")
        lines.append(f"{c['text']}")
        lines.append("")
    with open(output_vtt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    return output_vtt_path
