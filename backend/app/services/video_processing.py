from __future__ import annotations

import json
import logging
import math
import shutil
import subprocess
import zipfile
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


def check_ffmpeg() -> tuple[bool, str | None]:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return False, None
    try:
        out = subprocess.run(
            [ffmpeg_bin, "-version"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        first_line = (out.stdout or "").splitlines()[0] if out.stdout else "ffmpeg"
        return True, first_line.strip()
    except Exception:
        return True, "ffmpeg"


def probe_video(file_path: Path) -> dict[str, Any]:
    """Extract duration, resolution, fps, codecs, and audio presence using ffprobe."""
    ffprobe_bin = shutil.which("ffprobe")
    if not ffprobe_bin:
        raise RuntimeError("ffprobe not found on PATH. Install FFmpeg to process videos.")

    cmd = [
        ffprobe_bin,
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(file_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    if res.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {res.stderr.strip() or 'Unknown error'}")

    data = json.loads(res.stdout or "{}")
    streams = data.get("streams") or []
    fmt = data.get("format") or {}

    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    duration = 0.0
    try:
        duration = float(fmt.get("duration") or (v_stream or {}).get("duration") or 0.0)
    except (TypeError, ValueError):
        duration = 0.0

    width = int((v_stream or {}).get("width") or 0)
    height = int((v_stream or {}).get("height") or 0)

    fps = 30.0
    raw_fps = (v_stream or {}).get("avg_frame_rate") or (v_stream or {}).get("r_frame_rate") or "30/1"
    try:
        if "/" in raw_fps:
            num, den = raw_fps.split("/", 1)
            if float(den) > 0:
                fps = round(float(num) / float(den), 3)
        else:
            fps = round(float(raw_fps), 3)
    except (TypeError, ValueError, ZeroDivisionError):
        fps = 30.0

    return {
        "duration_seconds": round(duration, 3),
        "width": width,
        "height": height,
        "fps": fps if fps > 0 else 30.0,
        "video_codec": (v_stream or {}).get("codec_name"),
        "audio_codec": (a_stream or {}).get("codec_name"),
        "has_audio": a_stream is not None,
        "file_size_bytes": file_path.stat().st_size if file_path.exists() else 0,
    }


def extract_thumbnail(
    video_path: Path,
    output_path: Path,
    timestamp: float = 1.0,
    width: int = 640,
) -> Path:
    """Capture a crisp JPEG thumbnail at the given timestamp."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        f"{max(0.0, timestamp):.3f}",
        "-i",
        str(video_path),
        "-vframes",
        "1",
        "-vf",
        f"scale={width}:-2",
        "-q:v",
        "3",
        str(output_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    if res.returncode != 0 or not output_path.exists():
        # Retry from start if seeking past end
        cmd[3] = "0.000"
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
        if res.returncode != 0 or not output_path.exists():
            raise RuntimeError(f"Thumbnail extraction failed: {res.stderr[-300:]}")
    return output_path


def extract_audio_wav(video_path: Path, output_wav: Path, sample_rate: int = 16000) -> Path:
    """Extract mono 16kHz PCM WAV audio for Whisper transcription and speaker analysis."""
    output_wav.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-acodec",
        "pcm_s16le",
        str(output_wav),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=600, check=False)
    if res.returncode != 0 or not output_wav.exists():
        raise RuntimeError(f"Audio extraction failed: {res.stderr[-400:]}")
    return output_wav


def detect_scenes(video_path: Path, threshold: float = 0.35, max_scenes: int = 80) -> list[dict[str, Any]]:
    """Detect visual scene cuts using FFmpeg scene change filter."""
    cmd = [
        "ffmpeg",
        "-i",
        str(video_path),
        "-vf",
        f"select='gt(scene,{threshold})',showinfo",
        "-f",
        "null",
        "-",
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
        scenes: list[dict[str, Any]] = []
        for line in (res.stderr or "").splitlines():
            if "pts_time:" in line:
                parts = line.split("pts_time:")
                if len(parts) > 1:
                    val_str = parts[1].split()[0]
                    try:
                        ts = round(float(val_str), 2)
                        if not scenes or ts - scenes[-1]["timestamp"] >= 1.5:
                            scenes.append({"timestamp": ts, "score": threshold})
                    except ValueError:
                        continue
            if len(scenes) >= max_scenes:
                break
        return scenes
    except Exception as exc:
        logger.warning("Scene detection skipped: %s", exc)
        return []


def resolution_dimensions(aspect_ratio: str, resolution: str) -> tuple[int, int]:
    """Return even (width, height) dimensions for the requested format."""
    if aspect_ratio == "9:16":
        return {"720p": (720, 1280), "1080p": (1080, 1920), "4k": (2160, 3840)}.get(resolution, (1080, 1920))
    if aspect_ratio == "1:1":
        return {"720p": (720, 720), "1080p": (1080, 1080), "4k": (2160, 2160)}.get(resolution, (1080, 1080))
    # 16:9
    return {"720p": (1280, 720), "1080p": (1920, 1080), "4k": (3840, 2160)}.get(resolution, (1920, 1080))


def _escape_ffmpeg_filter_path(path: Path) -> str:
    """Escape a Windows or POSIX file path for FFmpeg subtitles/ass filter."""
    s = path.resolve().as_posix()
    s = s.replace(":", r"\:")
    s = s.replace("'", r"\'")
    return s


def build_crop_scale_filter(
    src_w: int,
    src_h: int,
    target_w: int,
    target_h: int,
    crop_x_offset: float = 0.5,
    crop_y_offset: float = 0.5,
    crop_zoom: float = 1.0,
) -> str:
    """Create a safe FFmpeg crop+scale filter centered around normalized (x, y) focus."""
    if src_w <= 0 or src_h <= 0:
        return f"scale={target_w}:{target_h}:force_original_aspect_ratio=increase,crop={target_w}:{target_h}"

    target_ar = target_w / target_h
    src_ar = src_w / src_h
    zoom = max(1.0, min(2.5, float(crop_zoom or 1.0)))

    if src_ar > target_ar:
        # Source is wider than target -> crop width
        crop_h = src_h / zoom
        crop_w = crop_h * target_ar
        if crop_w > src_w:
            crop_w = float(src_w)
            crop_h = crop_w / target_ar
    else:
        # Source is taller than target -> crop height
        crop_w = src_w / zoom
        crop_h = crop_w / target_ar
        if crop_h > src_h:
            crop_h = float(src_h)
            crop_w = crop_h * target_ar

    cw = max(2, int(math.floor(crop_w / 2.0) * 2))
    ch = max(2, int(math.floor(crop_h / 2.0) * 2))

    max_x = max(0, src_w - cw)
    max_y = max(0, src_h - ch)
    cx = int(max(0, min(max_x, round(max_x * max(0.0, min(1.0, crop_x_offset))))))
    cy = int(max(0, min(max_y, round(max_y * max(0.0, min(1.0, crop_y_offset))))))

    return f"crop={cw}:{ch}:{cx}:{cy},scale={target_w}:{target_h}:flags=lanczos"


def render_clip(
    source_video: Path,
    output_path: Path,
    *,
    start_time: float,
    end_time: float,
    src_w: int,
    src_h: int,
    aspect_ratio: str = "9:16",
    resolution: str = "1080p",
    crop_x_offset: float = 0.5,
    crop_y_offset: float = 0.5,
    crop_zoom: float = 1.0,
    subtitle_ass_path: Path | None = None,
    has_audio: bool = True,
    preset: str = "veryfast",
    crf: int = 21,
) -> Path:
    """Render a real trimmed, reframed, optionally subtitled MP4 clip via FFmpeg."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    duration = max(0.5, float(end_time) - float(start_time))
    target_w, target_h = resolution_dimensions(aspect_ratio, resolution)

    vf_parts = [
        build_crop_scale_filter(
            src_w,
            src_h,
            target_w,
            target_h,
            crop_x_offset=crop_x_offset,
            crop_y_offset=crop_y_offset,
            crop_zoom=crop_zoom,
        ),
        "setsar=1",
    ]
    if subtitle_ass_path and subtitle_ass_path.exists():
        escaped = _escape_ffmpeg_filter_path(subtitle_ass_path)
        vf_parts.append(f"ass='{escaped}'")

    vf = ",".join(vf_parts)

    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        f"{max(0.0, start_time):.3f}",
        "-i",
        str(source_video),
        "-t",
        f"{duration:.3f}",
        "-vf",
        vf,
        "-c:v",
        "libx264",
        "-preset",
        preset,
        "-crf",
        str(crf),
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
    ]
    if has_audio:
        cmd += ["-c:a", "aac", "-b:a", "192k", "-ar", "48000"]
    else:
        cmd += ["-an"]
    cmd.append(str(output_path))

    logger.info("Rendering clip %s -> %s (%s, %.1fs)", source_video.name, output_path.name, aspect_ratio, duration)
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=600, check=False)
    if res.returncode != 0 or not output_path.exists():
        raise RuntimeError(f"FFmpeg render failed: {res.stderr[-600:]}")
    return output_path


def bundle_files_zip(files: list[tuple[Path, str]], output_zip: Path) -> Path:
    """Bundle multiple exported MP4 files into a single downloadable ZIP archive."""
    output_zip.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_STORED) as zf:
        for src, arcname in files:
            if src.exists():
                zf.write(src, arcname=arcname)
    return output_zip
