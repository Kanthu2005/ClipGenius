from __future__ import annotations

import logging
import re
import traceback
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.config import get_settings
from app.database import SessionLocal
from app.models import (
    Clip,
    ExportJob,
    ProcessingJob,
    Project,
    Speaker,
    Transcript,
    TranscriptSegment,
    Video,
)
from app.services.ai_analysis import analyze_with_llm
from app.services.caption_generation import collect_clip_words, generate_ass_subtitles
from app.services.clip_detection import detect_clips_local_rules, normalize_llm_clips
from app.services.job_events import event_manager, update_job_progress
from app.services.speaker_detection import assign_speakers_acoustic, detect_faces_in_video
from app.services.transcription import transcribe_audio
from app.services.video_processing import (
    bundle_files_zip,
    detect_scenes,
    extract_audio_wav,
    extract_thumbnail,
    render_clip,
    resolution_dimensions,
)
from app.workers.celery_app import celery_app

logger = logging.getLogger(__name__)


def _safe_slug(text: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", (text or "clip").lower()).strip("_")
    return slug[:40] or "clip"


def run_analysis_pipeline(
    project_id: str,
    job_id: str,
    *,
    engine: str = "auto",
    whisper_model: str | None = None,
    language: str | None = None,
    min_clips: int = 5,
    max_clips: int = 12,
    min_duration: float = 15.0,
    max_duration: float = 75.0,
) -> None:
    """Execute the full real AI video analysis & clip generation pipeline."""
    settings = get_settings()
    db = SessionLocal()
    try:
        project = db.query(Project).filter(Project.id == project_id).first()
        job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
        if not project or not job:
            return
        video = db.query(Video).filter(Video.project_id == project_id).first()
        if not video or not Path(video.file_path).exists():
            project.status = "failed"
            project.error_message = "Source video file not found. Please upload the video again."
            db.commit()
            update_job_progress(db, job, status="failed", stage="validation", progress=0, message=project.error_message)
            return

        video_path = Path(video.file_path)
        project.status = "analyzing"
        project.error_message = None
        project.status_message = "Extracting audio track for transcription..."
        db.commit()

        update_job_progress(db, job, status="running", stage="audio_extraction", progress=8, message="Extracting 16kHz audio stream with FFmpeg...")

        if not video.has_audio:
            raise RuntimeError("This video has no audio track. Speech transcription requires an audio stream.")

        audio_path = settings.upload_path / f"{project_id}_audio.wav"
        extract_audio_wav(video_path, audio_path)
        video.audio_path = str(audio_path)
        db.commit()

        # Scene detection (fast, real visual cuts)
        update_job_progress(db, job, status="running", stage="scene_detection", progress=16, message="Detecting visual scene transitions...")
        scenes = detect_scenes(video_path)
        video.scenes_json = scenes
        db.commit()

        # Speech transcription (real Whisper)
        update_job_progress(db, job, status="running", stage="transcription", progress=22, message="Starting Whisper speech transcription...")

        def _on_transcribe_progress(ratio: float, msg: str) -> None:
            pct = 22 + int(ratio * 38)  # 22% -> 60%
            update_job_progress(db, job, status="running", stage="transcription", progress=pct, message=msg)

        tx_data = transcribe_audio(
            audio_path,
            model_name=whisper_model or settings.WHISPER_MODEL,
            language=language,
            total_duration=video.duration_seconds,
            on_progress=_on_transcribe_progress,
        )

        segments = tx_data.get("segments") or []
        if not segments:
            raise RuntimeError("No spoken dialogue was detected in this video's audio track.")

        # Acoustic speaker diarization
        update_job_progress(db, job, status="running", stage="speaker_diarization", progress=64, message="Analyzing speaker turns and voice profiles...")
        segments, speakers_data = assign_speakers_acoustic(audio_path, segments)

        # Persist transcript & speakers (replace any previous run)
        old_tx = db.query(Transcript).filter(Transcript.project_id == project_id).first()
        if old_tx:
            db.delete(old_tx)
        db.query(Speaker).filter(Speaker.project_id == project_id).delete()
        db.query(Clip).filter(Clip.project_id == project_id).delete()
        db.commit()

        tx = Transcript(
            project_id=project_id,
            language=tx_data["language"],
            provider=tx_data["provider"],
            model_name=tx_data["model_name"],
            full_text=tx_data["full_text"],
            word_count=tx_data["word_count"],
            duration_seconds=tx_data["duration_seconds"] or video.duration_seconds,
        )
        db.add(tx)
        db.flush()

        for seg in segments:
            db.add(
                TranscriptSegment(
                    transcript_id=tx.id,
                    segment_index=seg["segment_index"],
                    start_time=seg["start_time"],
                    end_time=seg["end_time"],
                    text=seg["text"],
                    speaker_label=seg.get("speaker_label", "Speaker 1"),
                    words_json=seg.get("words_json") or [],
                )
            )
        for sp in speakers_data:
            db.add(Speaker(project_id=project_id, **sp))
        db.commit()

        # AI Moment Detection
        active_llm = settings.active_llm_provider()
        use_llm = (engine == "llm") or (engine == "auto" and active_llm is not None)
        llm_provider_used: str | None = None
        source_engine = "local_rules"
        clip_candidates: list[dict[str, Any]] = []

        if use_llm:
            update_job_progress(
                db,
                job,
                status="running",
                stage="ai_analysis",
                progress=72,
                message=f"Analyzing conversation context with {active_llm or 'LLM'}...",
            )
            try:
                raw_clips, llm_provider_used = analyze_with_llm(
                    segments,
                    total_duration=video.duration_seconds or tx.duration_seconds,
                    min_clips=min_clips,
                    max_clips=max_clips,
                    min_duration=min_duration,
                    max_duration=max_duration,
                )
                clip_candidates = normalize_llm_clips(
                    raw_clips,
                    segments,
                    total_duration=video.duration_seconds or tx.duration_seconds,
                    max_clips=max_clips,
                    source_engine="llm",
                )
                source_engine = "llm"
            except Exception as llm_exc:
                if engine == "llm":
                    raise RuntimeError(f"LLM analysis failed: {llm_exc}") from llm_exc
                logger.warning("LLM failed in auto mode, falling back to local transcript rule scoring: %s", llm_exc)
                update_job_progress(
                    db,
                    job,
                    status="running",
                    stage="ai_analysis",
                    progress=74,
                    message="LLM unavailable; using local transcript-based rule scoring...",
                    metadata={"llm_fallback_reason": str(llm_exc)},
                )

        if not clip_candidates:
            update_job_progress(
                db,
                job,
                status="running",
                stage="ai_analysis",
                progress=76,
                message="Scoring real transcript moments with local rule engine (no LLM key configured)...",
            )
            clip_candidates = detect_clips_local_rules(
                segments,
                total_duration=video.duration_seconds or tx.duration_seconds,
                min_clips=min_clips,
                max_clips=max_clips,
                min_duration=min_duration,
                max_duration=max_duration,
            )
            source_engine = "local_rules"
            llm_provider_used = "local-rule-engine"

        # Generate real face tracking hints & clip thumbnails
        update_job_progress(
            db,
            job,
            status="running",
            stage="clip_generation",
            progress=82,
            message=f"Detecting faces & creating thumbnails for {len(clip_candidates)} recommended clips...",
        )

        total_c = max(1, len(clip_candidates))
        for idx, cand in enumerate(clip_candidates):
            face_info = detect_faces_in_video(
                video_path,
                sample_count=5,
                start_time=cand["start_time"],
                end_time=cand["end_time"],
            )
            clip = Clip(
                project_id=project_id,
                title=cand["title"],
                description=cand["description"],
                category=cand["category"],
                start_time=cand["start_time"],
                end_time=cand["end_time"],
                duration=cand["duration"],
                transcript_text=cand["transcript_text"],
                engagement_score=cand["engagement_score"],
                hook_strength=cand["hook_strength"],
                selection_reason=cand["selection_reason"],
                source_engine=source_engine,
                aspect_ratio="9:16",
                crop_mode="auto_face" if face_info.get("face_count_max", 0) > 0 else "center",
                crop_x_offset=float(face_info.get("dominant_x", 0.5)),
                crop_y_offset=float(face_info.get("dominant_y", 0.42)),
                crop_zoom=1.0,
                caption_style="bold_pop",
                active_speaker_json=face_info,
                is_selected=True,
            )
            db.add(clip)
            db.flush()

            thumb_file = settings.thumbnail_path / f"clip_{clip.id}.jpg"
            try:
                extract_thumbnail(
                    video_path,
                    thumb_file,
                    timestamp=cand["start_time"] + min(2.0, cand["duration"] * 0.25),
                    width=540,
                )
                clip.thumbnail_path = str(thumb_file)
            except Exception as tex:
                logger.warning("Clip thumbnail skipped for %s: %s", clip.id, tex)

            db.commit()
            pct = 82 + int(((idx + 1) / total_c) * 16)
            update_job_progress(
                db,
                job,
                status="running",
                stage="clip_generation",
                progress=pct,
                message=f"Prepared clip {idx + 1}/{total_c}: {clip.title}",
            )

        project.status = "completed"
        project.analysis_engine = source_engine
        project.llm_provider_used = llm_provider_used
        project.status_message = f"Generated {len(clip_candidates)} clips from {tx.word_count} transcribed words."
        project.error_message = None
        db.commit()

        update_job_progress(
            db,
            job,
            status="completed",
            stage="completed",
            progress=100,
            message=project.status_message,
            metadata={
                "clip_count": len(clip_candidates),
                "speaker_count": len(speakers_data),
                "word_count": tx.word_count,
                "source_engine": source_engine,
                "llm_provider_used": llm_provider_used,
            },
        )
    except Exception as exc:
        logger.error("Analysis pipeline failed for project %s: %s\n%s", project_id, exc, traceback.format_exc())
        project = db.query(Project).filter(Project.id == project_id).first()
        job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
        if project:
            project.status = "failed"
            project.error_message = str(exc)
            project.status_message = "Analysis failed"
            db.commit()
        if job:
            update_job_progress(
                db,
                job,
                status="failed",
                stage="failed",
                progress=job.progress_percent,
                message=str(exc),
                error_detail=str(exc),
            )
    finally:
        db.close()


def run_export_pipeline(export_job_id: str) -> None:
    """Render real MP4 clip(s) via FFmpeg with crop, aspect ratio, and ASS subtitles."""
    settings = get_settings()
    db = SessionLocal()
    try:
        ej = db.query(ExportJob).filter(ExportJob.id == export_job_id).first()
        if not ej:
            return
        project = db.query(Project).filter(Project.id == ej.project_id).first()
        video = db.query(Video).filter(Video.project_id == ej.project_id).first()
        if not project or not video or not Path(video.file_path).exists():
            ej.status = "failed"
            ej.error_message = "Source video not found."
            db.commit()
            return

        clip_ids = ej.clip_ids_json or ([ej.clip_id] if ej.clip_id else [])
        clips = db.query(Clip).filter(Clip.project_id == ej.project_id, Clip.id.in_(clip_ids)).all()
        if not clips:
            ej.status = "failed"
            ej.error_message = "No matching clips found to export."
            db.commit()
            return

        tx = db.query(Transcript).filter(Transcript.project_id == ej.project_id).first()
        seg_dicts: list[dict[str, Any]] = []
        if tx:
            seg_rows = (
                db.query(TranscriptSegment)
                .filter(TranscriptSegment.transcript_id == tx.id)
                .order_by(TranscriptSegment.segment_index.asc())
                .all()
            )
            seg_dicts = [
                {
                    "start_time": s.start_time,
                    "end_time": s.end_time,
                    "text": s.text,
                    "words_json": s.words_json or [],
                }
                for s in seg_rows
            ]

        ej.status = "running"
        ej.progress_percent = 5
        ej.message = f"Preparing {len(clips)} clip(s) for export..."
        db.commit()
        event_manager.publish_sync(
            ej.project_id,
            {"type": "export_progress", "export_id": ej.id, "status": "running", "progress_percent": 5, "message": ej.message},
        )

        rendered_files: list[tuple[Path, str]] = []
        src_path = Path(video.file_path)

        for idx, clip in enumerate(clips):
            ar = ej.aspect_ratio or clip.aspect_ratio or "9:16"
            res_name = ej.resolution or "1080p"
            style_name = ej.caption_style or clip.caption_style or "bold_pop"
            tw, th = resolution_dimensions(ar, res_name)

            ass_path: Path | None = None
            if ej.burn_captions:
                words = clip.words_override_json or collect_clip_words(seg_dicts, clip.start_time, clip.end_time)
                if words:
                    ass_path = settings.export_path / f"subs_{ej.id}_{clip.id}.ass"
                    generate_ass_subtitles(
                        words,
                        ass_path,
                        style_name=style_name,
                        custom_config=clip.caption_config_json,
                        video_width=tw,
                        video_height=th,
                    )

            out_name = f"{_safe_slug(clip.title)}_{ar.replace(':', 'x')}_{res_name}_{clip.id[:6]}.mp4"
            out_path = settings.export_path / out_name

            ej.message = f"Rendering clip {idx + 1}/{len(clips)}: {clip.title}"
            ej.progress_percent = 10 + int((idx / len(clips)) * 80)
            db.commit()
            event_manager.publish_sync(
                ej.project_id,
                {"type": "export_progress", "export_id": ej.id, "status": "running", "progress_percent": ej.progress_percent, "message": ej.message},
            )

            render_clip(
                src_path,
                out_path,
                start_time=clip.start_time,
                end_time=clip.end_time,
                src_w=video.width,
                src_h=video.height,
                aspect_ratio=ar,
                resolution=res_name,
                crop_x_offset=clip.crop_x_offset,
                crop_y_offset=clip.crop_y_offset,
                crop_zoom=clip.crop_zoom,
                subtitle_ass_path=ass_path,
                has_audio=video.has_audio,
            )
            clip.is_exported = True
            rendered_files.append((out_path, out_name))
            db.commit()

            # Cleanup temp ASS file
            if ass_path and ass_path.exists():
                try:
                    ass_path.unlink()
                except OSError:
                    pass

        if ej.job_kind == "bundle" or len(rendered_files) > 1:
            zip_name = f"{_safe_slug(project.title)}_clips_{ej.id[:6]}.zip"
            zip_path = settings.export_path / zip_name
            bundle_files_zip(rendered_files, zip_path)
            ej.output_filename = zip_name
            ej.output_path = str(zip_path)
            ej.file_size_bytes = zip_path.stat().st_size if zip_path.exists() else 0
        else:
            out_path, out_name = rendered_files[0]
            ej.output_filename = out_name
            ej.output_path = str(out_path)
            ej.file_size_bytes = out_path.stat().st_size if out_path.exists() else 0

        ej.status = "completed"
        ej.progress_percent = 100
        ej.message = f"Export ready ({ej.output_filename})"
        ej.completed_at = datetime.now(timezone.utc)
        db.commit()
        event_manager.publish_sync(
            ej.project_id,
            {
                "type": "export_progress",
                "export_id": ej.id,
                "status": "completed",
                "progress_percent": 100,
                "message": ej.message,
                "output_filename": ej.output_filename,
            },
        )
    except Exception as exc:
        logger.error("Export failed for job %s: %s\n%s", export_job_id, exc, traceback.format_exc())
        ej = db.query(ExportJob).filter(ExportJob.id == export_job_id).first()
        if ej:
            ej.status = "failed"
            ej.error_message = str(exc)
            ej.message = f"Export failed: {exc}"
            ej.completed_at = datetime.now(timezone.utc)
            db.commit()
            event_manager.publish_sync(
                ej.project_id,
                {"type": "export_progress", "export_id": ej.id, "status": "failed", "progress_percent": ej.progress_percent, "message": ej.message},
            )
    finally:
        db.close()


@celery_app.task(name="clipgenius.analyze_project")
def analyze_project_task(
    project_id: str,
    job_id: str,
    options: dict[str, Any] | None = None,
) -> None:
    opts = options or {}
    run_analysis_pipeline(
        project_id,
        job_id,
        engine=opts.get("engine", "auto"),
        whisper_model=opts.get("whisper_model"),
        language=opts.get("language"),
        min_clips=opts.get("min_clips", 5),
        max_clips=opts.get("max_clips", 12),
        min_duration=opts.get("min_duration", 15.0),
        max_duration=opts.get("max_duration", 75.0),
    )


@celery_app.task(name="clipgenius.export_clips")
def export_clips_task(export_job_id: str) -> None:
    run_export_pipeline(export_job_id)
