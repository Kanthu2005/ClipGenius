from __future__ import annotations

from typing import Any
from sqlalchemy.orm import Session

from app.models import Clip, ExportJob, ProcessingJob, Project, Speaker, Transcript, Video
from app.schemas.api import (
    ClipOut,
    ExportJobOut,
    ProcessingJobOut,
    ProjectDetailOut,
    ProjectOut,
    SpeakerOut,
    VideoOut,
)


def serialize_video(video: Video | None) -> VideoOut | None:
    if not video:
        return None
    return VideoOut(
        id=video.id,
        project_id=video.project_id,
        original_filename=video.original_filename,
        mime_type=video.mime_type,
        file_size_bytes=video.file_size_bytes,
        duration_seconds=video.duration_seconds,
        width=video.width,
        height=video.height,
        fps=video.fps,
        video_codec=video.video_codec,
        audio_codec=video.audio_codec,
        has_audio=video.has_audio,
        thumbnail_url=f"/api/videos/{video.project_id}/thumbnail" if video.thumbnail_path else None,
        stream_url=f"/api/videos/{video.project_id}/stream",
        scenes_json=video.scenes_json or [],
        created_at=video.created_at,
    )


def serialize_clip(clip: Clip) -> ClipOut:
    project = clip.project
    has_video = bool(project and project.video)
    yt_thumb = None
    if project and project.youtube_video_id:
        yt_thumb = f"https://i.ytimg.com/vi/{project.youtube_video_id}/hqdefault.jpg"
    thumb_url = f"/api/clips/{clip.id}/thumbnail" if clip.thumbnail_path else yt_thumb
    preview_url = f"/api/videos/{clip.project_id}/stream" if has_video else None

    return ClipOut(
        id=clip.id,
        project_id=clip.project_id,
        title=clip.title,
        description=clip.description,
        category=clip.category,
        start_time=clip.start_time,
        end_time=clip.end_time,
        duration=clip.duration,
        transcript_text=clip.transcript_text,
        engagement_score=clip.engagement_score,
        hook_strength=clip.hook_strength,
        selection_reason=clip.selection_reason,
        source_engine=clip.source_engine,
        aspect_ratio=clip.aspect_ratio,
        crop_mode=clip.crop_mode,
        crop_x_offset=clip.crop_x_offset,
        crop_y_offset=clip.crop_y_offset,
        crop_zoom=clip.crop_zoom,
        caption_style=clip.caption_style,
        caption_config_json=clip.caption_config_json,
        active_speaker_json=clip.active_speaker_json,
        words_override_json=clip.words_override_json,
        thumbnail_url=thumb_url,
        preview_url=preview_url,
        is_selected=clip.is_selected,
        is_exported=clip.is_exported,
        created_at=clip.created_at,
        updated_at=clip.updated_at,
    )


def serialize_export(ej: ExportJob) -> ExportJobOut:
    return ExportJobOut(
        id=ej.id,
        project_id=ej.project_id,
        clip_id=ej.clip_id,
        job_kind=ej.job_kind,
        clip_ids_json=ej.clip_ids_json,
        aspect_ratio=ej.aspect_ratio,
        resolution=ej.resolution,
        caption_style=ej.caption_style,
        burn_captions=ej.burn_captions,
        status=ej.status,
        progress_percent=ej.progress_percent,
        message=ej.message,
        output_filename=ej.output_filename,
        download_url=f"/api/export/download/{ej.id}" if ej.status == "completed" and ej.output_path else None,
        file_size_bytes=ej.file_size_bytes,
        error_message=ej.error_message,
        created_at=ej.created_at,
        completed_at=ej.completed_at,
    )


def serialize_project(db: Session, project: Project) -> ProjectOut:
    clip_count = db.query(Clip).filter(Clip.project_id == project.id).count()
    exported_count = db.query(Clip).filter(Clip.project_id == project.id, Clip.is_exported.is_(True)).count()
    latest_job = (
        db.query(ProcessingJob)
        .filter(ProcessingJob.project_id == project.id)
        .order_by(ProcessingJob.created_at.desc())
        .first()
    )
    return ProjectOut(
        id=project.id,
        title=project.title,
        description=project.description,
        source_type=project.source_type,
        source_url=project.source_url,
        youtube_video_id=project.youtube_video_id,
        youtube_metadata_json=project.youtube_metadata_json,
        status=project.status,
        status_message=project.status_message,
        error_message=project.error_message,
        analysis_engine=project.analysis_engine,
        llm_provider_used=project.llm_provider_used,
        clip_count=clip_count,
        exported_count=exported_count,
        video=serialize_video(project.video),
        latest_job=ProcessingJobOut.model_validate(latest_job) if latest_job else None,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def serialize_project_detail(db: Session, project: Project) -> ProjectDetailOut:
    base = serialize_project(db, project)
    speakers = db.query(Speaker).filter(Speaker.project_id == project.id).all()
    clips = (
        db.query(Clip)
        .filter(Clip.project_id == project.id)
        .order_by(Clip.engagement_score.desc(), Clip.start_time.asc())
        .all()
    )
    exports = (
        db.query(ExportJob)
        .filter(ExportJob.project_id == project.id)
        .order_by(ExportJob.created_at.desc())
        .all()
    )
    tx = db.query(Transcript).filter(Transcript.project_id == project.id).first()
    tx_summary: dict[str, Any] | None = None
    if tx:
        tx_summary = {
            "id": tx.id,
            "language": tx.language,
            "provider": tx.provider,
            "model_name": tx.model_name,
            "word_count": tx.word_count,
            "duration_seconds": tx.duration_seconds,
        }
    return ProjectDetailOut(
        **base.model_dump(),
        speakers=[SpeakerOut.model_validate(s) for s in speakers],
        clips=[serialize_clip(c) for c in clips],
        exports=[serialize_export(e) for e in exports],
        transcript_summary=tx_summary,
    )
