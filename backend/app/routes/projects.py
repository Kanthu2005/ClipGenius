from __future__ import annotations

import logging
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Clip, ExportJob, ProcessingJob, Project, Video
from app.routes.serializers import serialize_project, serialize_project_detail
from app.schemas.api import (
    DashboardStatsResponse,
    ProcessingJobOut,
    ProjectCreateRequest,
    ProjectDetailOut,
    ProjectOut,
)
from app.utils.security import extract_youtube_video_id

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["Projects"])


@router.get("/dashboard/stats", response_model=DashboardStatsResponse)
def get_dashboard_stats(db: Session = Depends(get_db)) -> DashboardStatsResponse:
    total_projects = db.query(Project).count()
    total_videos_analyzed = db.query(Project).filter(Project.status == "completed").count()
    total_clips_generated = db.query(Clip).count()
    total_exports = db.query(ExportJob).filter(ExportJob.status == "completed").count()
    avg_score = db.query(func.avg(Clip.engagement_score)).scalar() or 0.0

    recent_projects = db.query(Project).order_by(Project.updated_at.desc()).limit(6).all()
    recent_jobs = db.query(ProcessingJob).order_by(ProcessingJob.created_at.desc()).limit(8).all()

    return DashboardStatsResponse(
        total_projects=total_projects,
        total_videos_analyzed=total_videos_analyzed,
        total_clips_generated=total_clips_generated,
        total_exports=total_exports,
        avg_engagement_score=round(float(avg_score), 1),
        recent_projects=[serialize_project(db, p) for p in recent_projects],
        recent_jobs=[ProcessingJobOut.model_validate(j) for j in recent_jobs],
    )


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(q: str | None = None, status: str | None = None, db: Session = Depends(get_db)) -> list[ProjectOut]:
    query = db.query(Project)
    if status and status != "all":
        query = query.filter(Project.status == status)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(Project.title.ilike(like))
    rows = query.order_by(Project.updated_at.desc()).all()
    return [serialize_project(db, p) for p in rows]


@router.post("/projects", response_model=ProjectOut, status_code=201)
def create_project(payload: ProjectCreateRequest, db: Session = Depends(get_db)) -> ProjectOut:
    yt_id = None
    initial_status = "draft"
    if payload.source_type == "youtube" and payload.source_url:
        yt_id = extract_youtube_video_id(payload.source_url)
        if not yt_id:
            raise HTTPException(status_code=400, detail="Invalid YouTube URL format.")
        initial_status = "awaiting_upload"

    project = Project(
        title=payload.title.strip(),
        description=(payload.description or "").strip() or None,
        source_type=payload.source_type,
        source_url=(payload.source_url or "").strip() or None,
        youtube_video_id=yt_id,
        status=initial_status,
        status_message="Ready for video upload" if initial_status != "awaiting_upload" else "Upload authorized video file to process",
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return serialize_project(db, project)


@router.get("/projects/{project_id}", response_model=ProjectDetailOut)
def get_project(project_id: str, db: Session = Depends(get_db)) -> ProjectDetailOut:
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return serialize_project_detail(db, project)


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, db: Session = Depends(get_db)) -> dict:
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    # Best-effort cleanup of local media files
    paths_to_remove: list[str | None] = []
    if project.video:
        paths_to_remove.extend([project.video.file_path, project.video.thumbnail_path, project.video.audio_path])
    for c in project.clips:
        paths_to_remove.extend([c.thumbnail_path, c.preview_clip_path])
    for e in project.exports:
        paths_to_remove.append(e.output_path)

    db.delete(project)
    db.commit()

    for raw_p in paths_to_remove:
        if raw_p:
            try:
                p = Path(raw_p)
                if p.exists() and p.is_file():
                    p.unlink()
            except OSError as exc:
                logger.debug("Cleanup skipped for %s: %s", raw_p, exc)

    return {"deleted": True, "project_id": project_id}
