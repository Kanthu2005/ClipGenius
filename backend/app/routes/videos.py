from __future__ import annotations

import ipaddress
import logging
import mimetypes
import shutil
import socket
from pathlib import Path
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import Project, Video
from app.routes.serializers import serialize_video
from app.schemas.api import (
    ImportVideoUrlRequest,
    VideoOut,
    YouTubeInspectRequest,
    YouTubeInspectResponse,
)
from app.services.video_processing import extract_thumbnail, probe_video
from app.services.youtube_service import inspect_youtube_url
from app.utils.security import ALLOWED_VIDEO_EXTENSIONS, extract_youtube_video_id, sanitize_filename

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/videos", tags=["Videos"])


def _is_safe_public_url(raw_url: str) -> tuple[bool, str]:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return False, "Only valid http:// or https:// URLs are allowed."
    host = parsed.hostname
    try:
        infos = socket.getaddrinfo(host, None)
        for info in infos:
            ip_str = info[4][0]
            ip = ipaddress.ip_address(ip_str)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
                return False, "URLs pointing to private or local network addresses are blocked."
    except Exception:
        return False, "Could not resolve the video URL hostname."
    return True, parsed.geturl()


@router.post("/youtube/inspect", response_model=YouTubeInspectResponse)
def youtube_inspect(payload: YouTubeInspectRequest, db: Session = Depends(get_db)) -> YouTubeInspectResponse:
    settings = get_settings()
    info = inspect_youtube_url(payload.url)
    info["can_ai_analyze"] = bool(info.get("valid") and settings.GEMINI_API_KEY)
    return YouTubeInspectResponse(**info)


@router.post("/import-url/{project_id}", response_model=VideoOut)
def import_direct_video_url(
    project_id: str,
    payload: ImportVideoUrlRequest,
    db: Session = Depends(get_db),
) -> VideoOut:
    """Safely download and probe an authorized direct video file URL (e.g., .mp4/.mov/.webm)."""
    settings = get_settings()
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if extract_youtube_video_id(payload.url):
        raise HTTPException(
            status_code=400,
            detail="YouTube links cannot be directly downloaded due to platform terms. Click 'Analyze Video' to analyze the YouTube link directly with Gemini AI, or upload an authorized MP4 file.",
        )

    safe, result = _is_safe_public_url(payload.url)
    if not safe:
        raise HTTPException(status_code=400, detail=result)

    parsed = urlparse(result)
    guess_name = Path(parsed.path).name or "imported_video.mp4"
    ext = Path(guess_name).suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        guess_name = f"{Path(guess_name).stem or 'imported_video'}.mp4"

    stored_name = sanitize_filename(guess_name)
    dest_path = settings.upload_path / stored_name
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    bytes_written = 0

    try:
        with httpx.Client(timeout=180.0, follow_redirects=True) as client:
            with client.stream("GET", result, headers={"User-Agent": "ClipGeniusAI/1.0"}) as resp:
                if resp.status_code >= 400:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Remote server returned HTTP {resp.status_code}. Make sure the link is a direct, publicly accessible video file URL.",
                    )
                ctype = (resp.headers.get("content-type") or "").lower()
                if "text/html" in ctype:
                    raise HTTPException(
                        status_code=400,
                        detail="This link points to a webpage, not a direct video file (.mp4/.mov/.webm). Please use a direct video URL or upload the video file.",
                    )
                with open(dest_path, "wb") as out:
                    for chunk in resp.iter_bytes(chunk_size=1024 * 512):
                        bytes_written += len(chunk)
                        if bytes_written > max_bytes:
                            out.close()
                            dest_path.unlink(missing_ok=True)
                            raise HTTPException(
                                status_code=413,
                                detail=f"Remote video exceeds maximum size limit of {settings.MAX_UPLOAD_MB} MB.",
                            )
                        out.write(chunk)
    except HTTPException:
        raise
    except Exception as exc:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Failed to download video URL: {exc}")

    if bytes_written == 0:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Downloaded file is empty.")

    try:
        meta = probe_video(dest_path)
    except Exception as exc:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"URL did not contain a readable video file: {exc}")

    thumb_path = settings.thumbnail_path / f"project_{project_id}.jpg"
    thumb_str: str | None = None
    try:
        thumb_ts = min(2.0, max(0.2, meta["duration_seconds"] * 0.15))
        extract_thumbnail(dest_path, thumb_path, timestamp=thumb_ts, width=720)
        thumb_str = str(thumb_path)
    except Exception as exc:
        logger.warning("Could not extract thumbnail for imported URL: %s", exc)

    existing = db.query(Video).filter(Video.project_id == project_id).first()
    if existing:
        try:
            Path(existing.file_path).unlink(missing_ok=True)
        except OSError:
            pass
        db.delete(existing)
        db.commit()

    guessed_mime = mimetypes.guess_type(guess_name)[0] or "video/mp4"
    video = Video(
        project_id=project_id,
        original_filename=guess_name,
        stored_filename=stored_name,
        file_path=str(dest_path),
        mime_type=guessed_mime,
        file_size_bytes=bytes_written,
        duration_seconds=meta["duration_seconds"],
        width=meta["width"],
        height=meta["height"],
        fps=meta["fps"],
        video_codec=meta["video_codec"],
        audio_codec=meta["audio_codec"],
        has_audio=meta["has_audio"],
        thumbnail_path=thumb_str,
    )
    db.add(video)
    project.source_url = result
    project.status = "uploaded"
    project.status_message = f"Imported {guess_name} ({meta['duration_seconds']:.1f}s, {meta['width']}x{meta['height']})"
    project.error_message = None
    db.commit()
    db.refresh(video)
    return serialize_video(video)  # type: ignore[return-value]


@router.post("/upload/{project_id}", response_model=VideoOut)
async def upload_video(
    project_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> VideoOut:
    settings = get_settings()
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    orig_name = file.filename or "video.mp4"
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported video format '{ext}'. Allowed: {', '.join(sorted(ALLOWED_VIDEO_EXTENSIONS))}",
        )

    stored_name = sanitize_filename(orig_name)
    dest_path = settings.upload_path / stored_name
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024

    bytes_written = 0
    try:
        with open(dest_path, "wb") as out:
            while chunk := await file.read(1024 * 1024):
                bytes_written += len(chunk)
                if bytes_written > max_bytes:
                    out.close()
                    dest_path.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds maximum size limit of {settings.MAX_UPLOAD_MB} MB.",
                    )
                out.write(chunk)
    except HTTPException:
        raise
    except Exception as exc:
        dest_path.unlink(missing_ok=True)
        logger.error("Upload failed: %s", exc)
        raise HTTPException(status_code=500, detail=f"Failed to save uploaded video: {exc}")

    if bytes_written == 0:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    try:
        meta = probe_video(dest_path)
    except Exception as exc:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Could not read video file metadata: {exc}")

    thumb_path = settings.thumbnail_path / f"project_{project_id}.jpg"
    thumb_str: str | None = None
    try:
        thumb_ts = min(2.0, max(0.2, meta["duration_seconds"] * 0.15))
        extract_thumbnail(dest_path, thumb_path, timestamp=thumb_ts, width=720)
        thumb_str = str(thumb_path)
    except Exception as exc:
        logger.warning("Could not extract project thumbnail: %s", exc)

    # Replace existing video if re-uploading
    existing = db.query(Video).filter(Video.project_id == project_id).first()
    if existing:
        try:
            Path(existing.file_path).unlink(missing_ok=True)
        except OSError:
            pass
        db.delete(existing)
        db.commit()

    guessed_mime = file.content_type or mimetypes.guess_type(orig_name)[0] or "video/mp4"
    video = Video(
        project_id=project_id,
        original_filename=orig_name,
        stored_filename=stored_name,
        file_path=str(dest_path),
        mime_type=guessed_mime,
        file_size_bytes=bytes_written,
        duration_seconds=meta["duration_seconds"],
        width=meta["width"],
        height=meta["height"],
        fps=meta["fps"],
        video_codec=meta["video_codec"],
        audio_codec=meta["audio_codec"],
        has_audio=meta["has_audio"],
        thumbnail_path=thumb_str,
    )
    db.add(video)
    project.status = "uploaded"
    project.status_message = f"Uploaded {orig_name} ({meta['duration_seconds']:.1f}s, {meta['width']}x{meta['height']})"
    project.error_message = None
    db.commit()
    db.refresh(video)

    return serialize_video(video)  # type: ignore[return-value]


@router.get("/{project_id}/thumbnail")
def get_project_thumbnail(project_id: str, db: Session = Depends(get_db)):
    video = db.query(Video).filter(Video.project_id == project_id).first()
    if not video or not video.thumbnail_path or not Path(video.thumbnail_path).exists():
        raise HTTPException(status_code=404, detail="Thumbnail not found")
    return FileResponse(video.thumbnail_path, media_type="image/jpeg")


@router.get("/{project_id}/stream")
def stream_video(project_id: str, request: Request, db: Session = Depends(get_db)):
    """Stream uploaded video with HTTP Byte-Range support for smooth timeline seeking."""
    video = db.query(Video).filter(Video.project_id == project_id).first()
    if not video or not Path(video.file_path).exists():
        raise HTTPException(status_code=404, detail="Video file not found")

    file_path = Path(video.file_path)
    file_size = file_path.stat().st_size
    media_type = video.mime_type if video.mime_type.startswith("video/") else "video/mp4"
    range_header = request.headers.get("range")

    if not range_header:
        def _iter_full():
            with open(file_path, "rb") as f:
                while chunk := f.read(1024 * 512):
                    yield chunk

        return StreamingResponse(
            _iter_full(),
            media_type=media_type,
            headers={"Accept-Ranges": "bytes", "Content-Length": str(file_size)},
        )

    try:
        range_spec = range_header.strip().replace("bytes=", "")
        start_str, end_str = range_spec.split("-", 1)
        start = int(start_str) if start_str else 0
        end = int(end_str) if end_str else min(start + 4 * 1024 * 1024 - 1, file_size - 1)
        end = min(end, file_size - 1)
        if start >= file_size or start > end:
            raise HTTPException(status_code=416, detail="Requested range not satisfiable")
    except ValueError:
        raise HTTPException(status_code=416, detail="Malformed Range header")

    content_length = end - start + 1

    def _iter_range():
        with open(file_path, "rb") as f:
            f.seek(start)
            remaining = content_length
            while remaining > 0:
                chunk = f.read(min(1024 * 512, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    return StreamingResponse(
        _iter_range(),
        status_code=206,
        media_type=media_type,
        headers={
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(content_length),
        },
    )
