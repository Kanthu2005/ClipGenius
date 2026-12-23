from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, PlainTextResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import Clip, Transcript, TranscriptSegment, Video
from app.routes.serializers import serialize_clip
from app.schemas.api import ClipOut, ClipUpdateRequest
from app.services.caption_generation import collect_clip_words, generate_srt
from app.services.speaker_detection import detect_faces_in_video
from app.services.video_processing import extract_thumbnail

router = APIRouter(prefix="/api/clips", tags=["Clips"])


@router.get("/{project_id}", response_model=list[ClipOut])
def list_clips(project_id: str, category: str | None = None, db: Session = Depends(get_db)) -> list[ClipOut]:
    query = db.query(Clip).filter(Clip.project_id == project_id)
    if category and category != "All Clips":
        query = query.filter(Clip.category == category)
    rows = query.order_by(Clip.engagement_score.desc(), Clip.start_time.asc()).all()
    return [serialize_clip(c) for c in rows]


@router.get("/detail/{clip_id}", response_model=ClipOut)
def get_clip_detail(clip_id: str, db: Session = Depends(get_db)) -> ClipOut:
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")
    return serialize_clip(clip)


@router.patch("/{clip_id}", response_model=ClipOut)
def update_clip(clip_id: str, payload: ClipUpdateRequest, db: Session = Depends(get_db)) -> ClipOut:
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")

    video = db.query(Video).filter(Video.project_id == clip.project_id).first()
    data = payload.model_dump(exclude_unset=True)

    new_start = data.get("start_time", clip.start_time)
    new_end = data.get("end_time", clip.end_time)
    if video and video.duration_seconds > 0:
        new_end = min(float(new_end), float(video.duration_seconds))
    if new_end <= new_start + 1.0:
        raise HTTPException(status_code=400, detail="End timestamp must be at least 1 second after start timestamp.")

    timestamps_changed = ("start_time" in data) or ("end_time" in data)
    for key, value in data.items():
        setattr(clip, key, value)
    clip.start_time = round(float(new_start), 2)
    clip.end_time = round(float(new_end), 2)
    clip.duration = round(clip.end_time - clip.start_time, 2)

    if timestamps_changed and video and Path(video.file_path).exists():
        # Refresh clip thumbnail when trimmed
        settings = get_settings()
        thumb_file = settings.thumbnail_path / f"clip_{clip.id}.jpg"
        try:
            extract_thumbnail(Path(video.file_path), thumb_file, timestamp=clip.start_time + min(1.5, clip.duration * 0.2), width=540)
            clip.thumbnail_path = str(thumb_file)
        except Exception:
            pass

    db.commit()
    db.refresh(clip)
    return serialize_clip(clip)


@router.delete("/{clip_id}")
def delete_clip(clip_id: str, db: Session = Depends(get_db)) -> dict:
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")
    if clip.thumbnail_path:
        try:
            Path(clip.thumbnail_path).unlink(missing_ok=True)
        except OSError:
            pass
    db.delete(clip)
    db.commit()
    return {"deleted": True, "clip_id": clip_id}


@router.get("/{clip_id}/thumbnail")
def get_clip_thumbnail(clip_id: str, db: Session = Depends(get_db)):
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip or not clip.thumbnail_path or not Path(clip.thumbnail_path).exists():
        raise HTTPException(status_code=404, detail="Clip thumbnail not found")
    return FileResponse(clip.thumbnail_path, media_type="image/jpeg")


@router.get("/{clip_id}/words")
def get_clip_words(clip_id: str, db: Session = Depends(get_db)) -> dict:
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")
    if clip.words_override_json:
        return {"clip_id": clip.id, "words": clip.words_override_json, "is_override": True}

    tx = db.query(Transcript).filter(Transcript.project_id == clip.project_id).first()
    if not tx:
        return {"clip_id": clip.id, "words": [], "is_override": False}
    seg_rows = (
        db.query(TranscriptSegment)
        .filter(TranscriptSegment.transcript_id == tx.id)
        .order_by(TranscriptSegment.segment_index.asc())
        .all()
    )
    seg_dicts = [
        {"start_time": s.start_time, "end_time": s.end_time, "text": s.text, "words_json": s.words_json or []}
        for s in seg_rows
    ]
    words = collect_clip_words(seg_dicts, clip.start_time, clip.end_time)
    return {"clip_id": clip.id, "words": words, "is_override": False}


@router.get("/{clip_id}/srt", response_class=PlainTextResponse)
def download_clip_srt(clip_id: str, db: Session = Depends(get_db)):
    payload = get_clip_words(clip_id, db)
    srt = generate_srt(payload["words"])
    return PlainTextResponse(
        content=srt,
        media_type="application/x-subrip",
        headers={"Content-Disposition": f'attachment; filename="clip_{clip_id[:8]}.srt"'},
    )


@router.post("/{clip_id}/redetect-face", response_model=ClipOut)
def redetect_face(clip_id: str, db: Session = Depends(get_db)) -> ClipOut:
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")
    video = db.query(Video).filter(Video.project_id == clip.project_id).first()
    if not video or not Path(video.file_path).exists():
        raise HTTPException(status_code=404, detail="Source video missing")

    face_info = detect_faces_in_video(
        Path(video.file_path),
        sample_count=8,
        start_time=clip.start_time,
        end_time=clip.end_time,
    )
    clip.active_speaker_json = face_info
    clip.crop_x_offset = float(face_info.get("dominant_x", 0.5))
    clip.crop_y_offset = float(face_info.get("dominant_y", 0.42))
    clip.crop_mode = "auto_face" if face_info.get("face_count_max", 0) > 0 else "center"
    db.commit()
    db.refresh(clip)
    return serialize_clip(clip)
