"""Offline Korean transcription. Audio never leaves the loopback interface."""

import os
import shutil
import subprocess
from importlib.util import find_spec
from pathlib import Path
from threading import Lock

import numpy as np

MODEL = Path.home() / ".cache" / "whisper" / "base.pt"
RATE = 16_000
_lock = Lock()
_model = None


def ffmpeg():
    path = shutil.which("ffmpeg")
    if path:
        return path
    try:
        from imageio_ffmpeg import get_ffmpeg_exe

        return get_ffmpeg_exe()
    except (ImportError, RuntimeError, OSError):
        return None


def is_ready():
    return bool(
        MODEL.is_file() and ffmpeg() and find_spec("whisper") and find_spec("torch")
    )


def load():
    global _model
    with _lock:
        if _model is None:
            if not MODEL.is_file() or not ffmpeg():
                raise RuntimeError("로컬 Whisper 모델과 FFmpeg를 확인해 주세요.")
            import torch
            import whisper

            torch.set_num_threads(min(6, os.cpu_count() or 2))
            _model = whisper.load_model(str(MODEL), device="cpu")
    return _model


def decode(data: bytes) -> np.ndarray:
    binary = ffmpeg()
    if not binary:
        raise RuntimeError("FFmpeg를 찾지 못했어요.")
    try:
        proc = subprocess.run(
            [
                binary,
                "-nostdin",
                "-v",
                "error",
                "-protocol_whitelist",
                "pipe",
                "-threads",
                "1",
                "-i",
                "pipe:0",
                "-vn",
                "-ac",
                "1",
                "-ar",
                str(RATE),
                "-t",
                "305",
                "-f",
                "s16le",
                "pipe:1",
            ],
            input=data,
            capture_output=True,
            timeout=15,
            check=True,
        )
    except (subprocess.SubprocessError, OSError) as exc:
        raise ValueError(
            "음성을 읽지 못했어요. 녹화를 재생해 보거나 직접 입력해 주세요."
        ) from exc
    pcm = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768
    # Skip near-silence so that Whisper cannot turn an empty clip into an answer.
    blocks = pcm[: len(pcm) // 320 * 320].reshape(-1, 320)
    if np.count_nonzero(np.mean(blocks**2, axis=1) > 0.000009) < 10:
        raise ValueError(
            "목소리가 잘 들리지 않아요. 마이크를 확인하거나 답변을 직접 입력해 주세요."
        )
    return pcm


def transcribe(data: bytes) -> str:
    audio = decode(data)
    model = load()
    with _lock:
        result = model.transcribe(
            audio,
            language="ko",
            task="transcribe",
            fp16=False,
            temperature=0,
            condition_on_previous_text=False,
            verbose=None,
        )
    text = " ".join(
        s["text"].strip()
        for s in result["segments"]
        if s.get("no_speech_prob", 0) < 0.85
    ).strip()
    if not text or text.rstrip(".! ") in (
        "감사합니다",
        "시청해 주셔서 감사합니다",
        "시청해주셔서 감사합니다",
    ):
        raise ValueError("인식한 답변이 없어요. 소리를 확인하거나 직접 입력해 주세요.")
    return text[:4500]
