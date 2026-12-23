from __future__ import annotations

import logging
import threading

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import ProcessingJob, Project, Speaker, Transcript, TranscriptSegment, Video
from app.schemas.api import (
    ProcessingJobOut,
    SpeakerOut,
    StartAnalysisRequest,
    TranscriptOut,
    TranscriptSegmentOut,
)
from app.services.job_events import event_manager
from app.workers.tasks import (
    analyze_project_task,
    run_analysis_pipeline,
    run_reanalyze_clips_pipeline,
    run_youtube_analysis_pipeline,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Analysis"])


@router.post("/api/analysis/{project_id}/start", response_model=ProcessingJobOut)
def start_analysis(
    project_id: str,
    payload: StartAnalysisRequest,
    db: Session = Depends(get_db),
) -> ProcessingJobOut:
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    video = db.query(Video).filter(Video.project_id == project_id).first()
    settings = get_settings()

    # Branch 1: YouTube URL project with no local video file -> direct Gemini AI YouTube analysis!
    if not video and project.source_type == "youtube" and project.source_url:
        if not settings.GEMINI_API_KEY:
            raise HTTPException(
                status_code=400,
                detail="Direct YouTube link analysis requires GEMINI_API_KEY in backend/.env. Alternatively, upload an authorized video file.",
            )
        job = ProcessingJob(
            project_id=project_id,
            job_type="analysis",
            status="queued",
            stage="queued",
            progress_percent=0,
            message="Queued for Gemini AI YouTube video analysis...",
            metadata_json={"mode": "youtube_gemini"},
        )
        db.add(job)
        project.status = "analyzing"
        project.status_message = "Analyzing YouTube link with Gemini AI..."
        project.error_message = None
        db.commit()
        db.refresh(job)

        t = threading.Thread(
            target=run_youtube_analysis_pipeline,
            kwargs={
                "project_id": project_id,
                "job_id": job.id,
                "min_clips": payload.min_clips,
                "max_clips": payload.max_clips,
                "min_duration": payload.min_duration,
                "max_duration": payload.max_duration,
            },
            daemon=True,
        )
        t.start()
        return ProcessingJobOut.model_validate(job)

    if not video:
        raise HTTPException(status_code=400, detail="Please upload a video file, import a direct video URL, or provide a valid YouTube link before running analysis.")

    if payload.engine == "llm" and not settings.active_llm_provider():
        raise HTTPException(
            status_code=400,
            detail=(
                "No LLM API key is configured. Set GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY "
                "in backend/.env, or run with 'auto' / 'local_rules' engine."
            ),
        )

    job = ProcessingJob(
        project_id=project_id,
        job_type="analysis",
        status="queued",
        stage="queued",
        progress_percent=0,
        message="Queued for AI analysis...",
        metadata_json={"requested_engine": payload.engine, "whisper_model": payload.whisper_model or settings.WHISPER_MODEL},
    )
    db.add(job)
    project.status = "analyzing"
    project.status_message = "Analysis queued..."
    project.error_message = None
    db.commit()
    db.refresh(job)

    options = payload.model_dump()
    dispatched_celery = False
    if settings.USE_CELERY:
        try:
            async_res = analyze_project_task.delay(project_id, job.id, options)
            job.celery_task_id = async_res.id
            db.commit()
            dispatched_celery = True
        except Exception as exc:
            logger.warning("Celery dispatch failed, running in background thread: %s", exc)

    if not dispatched_celery:
        t = threading.Thread(
            target=run_analysis_pipeline,
            kwargs={
                "project_id": project_id,
                "job_id": job.id,
                "engine": payload.engine,
                "whisper_model": payload.whisper_model,
                "language": payload.language,
                "min_clips": payload.min_clips,
                "max_clips": payload.max_clips,
                "min_duration": payload.min_duration,
                "max_duration": payload.max_duration,
            },
            daemon=True,
        )
        t.start()

    return ProcessingJobOut.model_validate(job)


@router.post("/api/analysis/{project_id}/reanalyze-clips", response_model=ProcessingJobOut)
def reanalyze_clips(
    project_id: str,
    payload: StartAnalysisRequest,
    db: Session = Depends(get_db),
) -> ProcessingJobOut:
    """Fast upgrade: re-run Gemini AI clip selection on the saved transcript without re-transcribing."""
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    tx = db.query(Transcript).filter(Transcript.project_id == project_id).first()
    if not tx:
        raise HTTPException(status_code=400, detail="No saved transcript found. Run full analysis first.")
    settings = get_settings()
    if not settings.active_llm_provider():
        raise HTTPException(status_code=400, detail="No LLM API key configured in backend/.env.")

    job = ProcessingJob(
        project_id=project_id,
        job_type="analysis",
        status="queued",
        stage="ai_analysis",
        progress_percent=10,
        message="Queued for AI best-clip re-ranking...",
        metadata_json={"mode": "reanalyze_clips"},
    )
    db.add(job)
    project.status = "analyzing"
    project.status_message = "Re-ranking clips with AI..."
    db.commit()
    db.refresh(job)

    t = threading.Thread(
        target=run_reanalyze_clips_pipeline,
        kwargs={
            "project_id": project_id,
            "job_id": job.id,
            "min_clips": payload.min_clips,
            "max_clips": payload.max_clips,
            "min_duration": payload.min_duration,
            "max_duration": payload.max_duration,
        },
        daemon=True,
    )
    t.start()
    return ProcessingJobOut.model_validate(job)


@router.get("/api/analysis/{project_id}/status", response_model=ProcessingJobOut | None)
def get_analysis_status(project_id: str, db: Session = Depends(get_db)) -> ProcessingJobOut | None:
    job = (
        db.query(ProcessingJob)
        .filter(ProcessingJob.project_id == project_id, ProcessingJob.job_type == "analysis")
        .order_by(ProcessingJob.created_at.desc())
        .first()
    )
    if not job:
        return None
    return ProcessingJobOut.model_validate(job)


@router.get("/api/analysis/{project_id}/transcript", response_model=TranscriptOut | None)
def get_transcript(project_id: str, db: Session = Depends(get_db)) -> TranscriptOut | None:
    tx = db.query(Transcript).filter(Transcript.project_id == project_id).first()
    if not tx:
        return None
    segments = (
        db.query(TranscriptSegment)
        .filter(TranscriptSegment.transcript_id == tx.id)
        .order_by(TranscriptSegment.segment_index.asc())
        .all()
    )
    return TranscriptOut(
        id=tx.id,
        project_id=tx.project_id,
        language=tx.language,
        provider=tx.provider,
        model_name=tx.model_name,
        full_text=tx.full_text,
        word_count=tx.word_count,
        duration_seconds=tx.duration_seconds,
        segments=[TranscriptSegmentOut.model_validate(s) for s in segments],
    )


@router.get("/api/analysis/{project_id}/speakers", response_model=list[SpeakerOut])
def get_speakers(project_id: str, db: Session = Depends(get_db)) -> list[SpeakerOut]:
    rows = db.query(Speaker).filter(Speaker.project_id == project_id).all()
    return [SpeakerOut.model_validate(s) for s in rows]


@router.websocket("/ws/projects/{project_id}")
async def project_ws(websocket: WebSocket, project_id: str):
    await event_manager.connect(project_id, websocket)
    try:
        while True:
            # Keep socket alive; client may send ping
            await websocket.receive_text()
    except WebSocketDisconnect:
        event_manager.disconnect(project_id, websocket)
    except Exception:
        event_manager.disconnect(project_id, websocket)
