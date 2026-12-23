from __future__ import annotations

import logging
import threading
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import Clip, ExportJob, Project
from app.routes.serializers import serialize_export
from app.schemas.api import ExportJobOut, ExportRequest
from app.workers.tasks import export_clips_task, run_export_pipeline

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/export", tags=["Export"])


@router.post("/{project_id}", response_model=ExportJobOut, status_code=201)
def create_export(project_id: str, payload: ExportRequest, db: Session = Depends(get_db)) -> ExportJobOut:
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if payload.clip_ids:
        clips = db.query(Clip).filter(Clip.project_id == project_id, Clip.id.in_(payload.clip_ids)).all()
    else:
        clips = db.query(Clip).filter(Clip.project_id == project_id, Clip.is_selected.is_(True)).all()

    if not clips:
        raise HTTPException(status_code=400, detail="No clips selected for export.")

    clip_ids = [c.id for c in clips]
    is_bundle = payload.bundle_zip or len(clip_ids) > 1

    ej = ExportJob(
        project_id=project_id,
        clip_id=clip_ids[0] if len(clip_ids) == 1 else None,
        job_kind="bundle" if is_bundle else "single",
        clip_ids_json=clip_ids,
        aspect_ratio=payload.aspect_ratio,
        resolution=payload.resolution,
        caption_style=payload.caption_style,
        burn_captions=payload.burn_captions,
        status="queued",
        progress_percent=0,
        message=f"Queued {len(clip_ids)} clip(s) for rendering...",
    )
    db.add(ej)
    db.commit()
    db.refresh(ej)

    settings = get_settings()
    dispatched_celery = False
    if settings.USE_CELERY:
        try:
            export_clips_task.delay(ej.id)
            dispatched_celery = True
        except Exception as exc:
            logger.warning("Celery export dispatch failed, running in background thread: %s", exc)

    if not dispatched_celery:
        t = threading.Thread(target=run_export_pipeline, args=(ej.id,), daemon=True)
        t.start()

    return serialize_export(ej)


@router.get("/{project_id}/jobs", response_model=list[ExportJobOut])
def list_exports(project_id: str, db: Session = Depends(get_db)) -> list[ExportJobOut]:
    rows = (
        db.query(ExportJob)
        .filter(ExportJob.project_id == project_id)
        .order_by(ExportJob.created_at.desc())
        .all()
    )
    return [serialize_export(r) for r in rows]


@router.get("/job/{export_id}", response_model=ExportJobOut)
def get_export_job(export_id: str, db: Session = Depends(get_db)) -> ExportJobOut:
    ej = db.query(ExportJob).filter(ExportJob.id == export_id).first()
    if not ej:
        raise HTTPException(status_code=404, detail="Export job not found")
    return serialize_export(ej)


@router.get("/download/{export_id}")
def download_export(export_id: str, db: Session = Depends(get_db)):
    ej = db.query(ExportJob).filter(ExportJob.id == export_id).first()
    if not ej or ej.status != "completed" or not ej.output_path:
        raise HTTPException(status_code=404, detail="Export file not ready")
    path = Path(ej.output_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Export file missing from disk")
    media_type = "application/zip" if path.suffix.lower() == ".zip" else "video/mp4"
    return FileResponse(
        path,
        media_type=media_type,
        filename=ej.output_filename or path.name,
    )
