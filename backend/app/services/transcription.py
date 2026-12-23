from __future__ import annotations

import logging
import threading
import wave
from pathlib import Path
from typing import Any, Callable

import httpx
import numpy as np

from app.config import get_settings

logger = logging.getLogger(__name__)

_MODEL_LOCK = threading.Lock()
_LOADED_MODELS: dict[str, Any] = {}


def check_whisper_available() -> bool:
    try:
        import faster_whisper  # noqa: F401
        return True
    except Exception:
        return False


def _get_whisper_model(model_size: str, device: str, compute_type: str):
    key = f"{model_size}:{device}:{compute_type}"
    with _MODEL_LOCK:
        if key not in _LOADED_MODELS:
            from faster_whisper import WhisperModel

            logger.info("Loading faster-whisper model '%s' (device=%s, compute=%s)...", model_size, device, compute_type)
            _LOADED_MODELS[key] = WhisperModel(model_size, device=device, compute_type=compute_type)
        return _LOADED_MODELS[key]


def transcribe_audio(
    audio_path: Path,
    *,
    model_name: str | None = None,
    language: str | None = None,
    total_duration: float = 0.0,
    on_progress: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """
    Transcribe audio with word-level timestamps using local faster-whisper
    or OpenAI Whisper API if explicitly configured.
    """
    settings = get_settings()
    provider = (settings.TRANSCRIPTION_PROVIDER or "local").lower().strip()

    if provider == "openai" and settings.OPENAI_API_KEY:
        return _transcribe_openai(audio_path, settings.OPENAI_API_KEY, language, on_progress)

    return _transcribe_local_whisper(
        audio_path,
        model_name=model_name or settings.WHISPER_MODEL,
        device=settings.WHISPER_DEVICE,
        compute_type=settings.WHISPER_COMPUTE_TYPE,
        language=language,
        total_duration=total_duration,
        on_progress=on_progress,
    )


def _load_wav_float32(audio_path: Path) -> np.ndarray:
    """Load 16kHz mono PCM WAV directly to float32 numpy array (bypasses PyAV version quirks)."""
    with wave.open(str(audio_path), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
        audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        channels = wf.getnchannels()
        if channels > 1:
            audio = audio.reshape(-1, channels).mean(axis=1)
        return audio


def _transcribe_local_whisper(
    audio_path: Path,
    *,
    model_name: str,
    device: str,
    compute_type: str,
    language: str | None,
    total_duration: float,
    on_progress: Callable[[float, str], None] | None,
) -> dict[str, Any]:
    if on_progress:
        on_progress(0.05, f"Loading Whisper '{model_name}' speech model...")

    model = _get_whisper_model(model_name, device, compute_type)

    if on_progress:
        on_progress(0.15, "Transcribing speech with word-level timestamps...")

    audio_input: Any = _load_wav_float32(audio_path) if audio_path.suffix.lower() == ".wav" else str(audio_path)

    segments_iter, info = model.transcribe(
        audio_input,
        language=language or None,
        beam_size=5,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
    )

    duration = float(getattr(info, "duration", 0.0) or total_duration or 0.0)
    detected_lang = str(getattr(info, "language", None) or language or "en")

    segments: list[dict[str, Any]] = []
    full_parts: list[str] = []
    word_count = 0

    for idx, seg in enumerate(segments_iter):
        text = (seg.text or "").strip()
        if not text:
            continue
        words = []
        if getattr(seg, "words", None):
            for w in seg.words:
                w_txt = (w.word or "").strip()
                if not w_txt:
                    continue
                words.append(
                    {
                        "word": w_txt,
                        "start": round(float(w.start), 3),
                        "end": round(float(w.end), 3),
                        "probability": round(float(getattr(w, "probability", 1.0)), 3),
                    }
                )
        word_count += len(words) if words else len(text.split())
        full_parts.append(text)
        segments.append(
            {
                "segment_index": idx,
                "start_time": round(float(seg.start), 3),
                "end_time": round(float(seg.end), 3),
                "text": text,
                "speaker_label": "Speaker 1",
                "words_json": words,
            }
        )
        if on_progress and duration > 0:
            ratio = min(0.98, float(seg.end) / duration)
            on_progress(0.15 + ratio * 0.83, f"Transcribed {seg.end:.0f}s / {duration:.0f}s ({len(segments)} segments)")

    return {
        "language": detected_lang,
        "provider": "faster-whisper",
        "model_name": model_name,
        "full_text": " ".join(full_parts),
        "word_count": word_count,
        "duration_seconds": round(duration, 3),
        "segments": segments,
    }


def _transcribe_openai(
    audio_path: Path,
    api_key: str,
    language: str | None,
    on_progress: Callable[[float, str], None] | None,
) -> dict[str, Any]:
    if on_progress:
        on_progress(0.2, "Uploading audio to OpenAI Whisper API...")

    data: dict[str, Any] = {
        "model": "whisper-1",
        "response_format": "verbose_json",
        "timestamp_granularities[]": ["segment", "word"],
    }
    if language:
        data["language"] = language

    with open(audio_path, "rb") as f:
        with httpx.Client(timeout=300.0) as client:
            resp = client.post(
                "https://api.openai.com/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {api_key}"},
                data=data,
                files={"file": (audio_path.name, f, "audio/wav")},
            )
            resp.raise_for_status()
            payload = resp.json()

    all_words = payload.get("words") or []
    raw_segments = payload.get("segments") or []
    segments: list[dict[str, Any]] = []

    for idx, seg in enumerate(raw_segments):
        s_start = float(seg.get("start", 0.0))
        s_end = float(seg.get("end", 0.0))
        seg_words = [
            {
                "word": (w.get("word") or "").strip(),
                "start": round(float(w.get("start", s_start)), 3),
                "end": round(float(w.get("end", s_end)), 3),
                "probability": 1.0,
            }
            for w in all_words
            if s_start - 0.05 <= float(w.get("start", -1)) <= s_end + 0.05
        ]
        segments.append(
            {
                "segment_index": idx,
                "start_time": round(s_start, 3),
                "end_time": round(s_end, 3),
                "text": (seg.get("text") or "").strip(),
                "speaker_label": "Speaker 1",
                "words_json": seg_words,
            }
        )

    full_text = (payload.get("text") or "").strip()
    return {
        "language": payload.get("language") or language or "en",
        "provider": "openai-whisper",
        "model_name": "whisper-1",
        "full_text": full_text,
        "word_count": len(all_words) if all_words else len(full_text.split()),
        "duration_seconds": round(float(payload.get("duration") or 0.0), 3),
        "segments": segments,
    }
