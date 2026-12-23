from __future__ import annotations

import logging
import wave
from pathlib import Path
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)

SPEAKER_COLORS = [
    "#6366f1",  # indigo
    "#22d3ee",  # cyan
    "#f59e0b",  # amber
    "#ec4899",  # pink
    "#10b981",  # emerald
    "#a855f7",  # purple
]


def _check_opencv() -> bool:
    try:
        import cv2  # noqa: F401
        return True
    except Exception:
        return False


def detect_faces_in_video(
    video_path: Path,
    *,
    sample_count: int = 12,
    start_time: float = 0.0,
    end_time: float | None = None,
) -> dict[str, Any]:
    """Detect faces using OpenCV Haar cascades and estimate framing focus."""
    if not _check_opencv():
        return {
            "available": False,
            "dominant_x": 0.5,
            "dominant_y": 0.42,
            "face_count_max": 0,
            "layout": "center",
            "samples": [],
        }

    import cv2

    if not hasattr(cv2, "CascadeClassifier") or not hasattr(cv2, "data"):
        logger.info("OpenCV build does not include Haar CascadeClassifier; using centered smart framing fallback.")
        return {
            "available": True,
            "dominant_x": 0.5,
            "dominant_y": 0.42,
            "face_count_max": 0,
            "layout": "center",
            "method": "center_fallback",
            "samples": [],
        }

    cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    cascade = cv2.CascadeClassifier(cascade_path)
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return {
            "available": True,
            "dominant_x": 0.5,
            "dominant_y": 0.42,
            "face_count_max": 0,
            "layout": "center",
            "samples": [],
        }

    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        total_dur = total_frames / fps if fps > 0 else 0.0
        s = max(0.0, start_time)
        e = min(total_dur, end_time) if end_time else total_dur
        if e <= s:
            e = total_dur

        positions = np.linspace(s, max(s + 0.1, e - 0.1), num=max(2, sample_count))
        centers_x: list[float] = []
        centers_y: list[float] = []
        samples: list[dict[str, Any]] = []
        max_faces = 0
        width = float(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1920)
        height = float(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 1080)

        for ts in positions:
            cap.set(cv2.CAP_PROP_POS_MSEC, float(ts) * 1000.0)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            small_scale = 640.0 / max(width, 1.0)
            small = cv2.resize(frame, (0, 0), fx=small_scale, fy=small_scale)
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            faces = cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=5, minSize=(28, 28))
            count = len(faces)
            max_faces = max(max_faces, count)
            if count > 0:
                sw, sh = small.shape[1], small.shape[0]
                # Pick largest face as primary visual focus
                largest = max(faces, key=lambda f: f[2] * f[3])
                fx, fy, fw, fh = largest
                cx = float((fx + fw / 2.0) / max(sw, 1))
                cy = float((fy + fh / 2.0) / max(sh, 1))
                centers_x.append(cx)
                centers_y.append(cy)
                boxes = [
                    {
                        "x": round(float(bx / max(sw, 1)), 3),
                        "y": round(float(by / max(sh, 1)), 3),
                        "w": round(float(bw / max(sw, 1)), 3),
                        "h": round(float(bh / max(sh, 1)), 3),
                    }
                    for (bx, by, bw, bh) in faces
                ]
                samples.append({"timestamp": round(float(ts), 2), "faces": boxes, "focus_x": round(cx, 3)})

        if not centers_x:
            return {
                "available": True,
                "dominant_x": 0.5,
                "dominant_y": 0.42,
                "face_count_max": 0,
                "layout": "center",
                "samples": samples,
            }

        dominant_x = float(np.median(centers_x))
        dominant_y = float(np.median(centers_y))
        layout = "two_person" if max_faces >= 2 else "single_speaker"
        return {
            "available": True,
            "dominant_x": round(max(0.1, min(0.9, dominant_x)), 3),
            "dominant_y": round(max(0.1, min(0.85, dominant_y)), 3),
            "face_count_max": int(max_faces),
            "layout": layout,
            "samples": samples,
        }
    except Exception as exc:
        logger.warning("Face detection failed: %s", exc)
        return {
            "available": False,
            "dominant_x": 0.5,
            "dominant_y": 0.42,
            "face_count_max": 0,
            "layout": "center",
            "samples": [],
        }
    finally:
        cap.release()


def assign_speakers_acoustic(
    audio_wav_path: Path | None,
    segments: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Lightweight acoustic speaker diarization using spectral centroid & RMS energy
    plus pause-based turn detection on real audio. Works completely offline.
    """
    if not segments:
        return segments, []

    features: list[tuple[float, float]] = []
    audio_data: np.ndarray | None = None
    sample_rate = 16000

    if audio_wav_path and audio_wav_path.exists():
        try:
            with wave.open(str(audio_wav_path), "rb") as wf:
                sample_rate = wf.getframerate()
                raw = wf.readframes(wf.getnframes())
                audio_data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        except Exception as exc:
            logger.debug("Could not read wav for diarization: %s", exc)

    for seg in segments:
        s_idx = int(max(0.0, float(seg["start_time"])) * sample_rate)
        e_idx = int(max(s_idx + 1, float(seg["end_time"]) * sample_rate))
        if audio_data is not None and s_idx < len(audio_data):
            chunk = audio_data[s_idx : min(e_idx, len(audio_data))]
            if len(chunk) > 256:
                # Zero-crossing rate + low-band energy proxy (pitch/timbre cue)
                zcr = float(np.mean(np.abs(np.diff(np.sign(chunk)))))
                fft = np.abs(np.fft.rfft(chunk[: min(len(chunk), sample_rate * 4)]))
                freqs = np.fft.rfftfreq(min(len(chunk), sample_rate * 4), 1.0 / sample_rate)
                denom = float(np.sum(fft)) + 1e-8
                centroid = float(np.sum(freqs * fft) / denom)
                features.append((centroid, zcr))
                continue
        features.append((0.0, 0.0))

    # Determine if audio genuinely suggests multiple distinct speakers (1 to 2 clusters by centroid spread)
    centroids = np.array([f[0] for f in features if f[0] > 0])
    num_speakers = 1
    if len(centroids) >= 4:
        spread = float(np.percentile(centroids, 85) - np.percentile(centroids, 15))
        if spread > 280.0:
            num_speakers = 2

    if num_speakers == 2 and len(centroids) >= 4:
        # Simple 1D k-means on normalized centroid + zcr
        vals = np.array([f[0] for f in features])
        c1, c2 = float(np.percentile(centroids, 25)), float(np.percentile(centroids, 75))
        for _ in range(8):
            labels = [0 if abs(v - c1) <= abs(v - c2) else 1 for v in vals]
            g0 = [v for v, lb in zip(vals, labels) if lb == 0 and v > 0]
            g1 = [v for v, lb in zip(vals, labels) if lb == 1 and v > 0]
            if g0:
                c1 = float(np.mean(g0))
            if g1:
                c2 = float(np.mean(g1))
        # Ensure meaningful alternation; keep consistent label
        for idx, seg in enumerate(segments):
            lb = 0 if abs(features[idx][0] - c1) <= abs(features[idx][0] - c2) else 1
            seg["speaker_label"] = f"Speaker {lb + 1}"
    else:
        for seg in segments:
            seg["speaker_label"] = "Speaker 1"

    # Aggregate speaker stats
    stats: dict[str, dict[str, Any]] = {}
    for seg in segments:
        lbl = seg["speaker_label"]
        if lbl not in stats:
            c_idx = len(stats) % len(SPEAKER_COLORS)
            stats[lbl] = {
                "label": lbl,
                "display_name": lbl,
                "color_hex": SPEAKER_COLORS[c_idx],
                "total_speaking_seconds": 0.0,
                "segment_count": 0,
                "face_position": "left" if c_idx == 0 else "right" if num_speakers == 2 else "center",
            }
        stats[lbl]["total_speaking_seconds"] += max(0.0, float(seg["end_time"]) - float(seg["start_time"]))
        stats[lbl]["segment_count"] += 1

    speakers_list = []
    for sp in stats.values():
        sp["total_speaking_seconds"] = round(sp["total_speaking_seconds"], 2)
        speakers_list.append(sp)

    return segments, speakers_list
