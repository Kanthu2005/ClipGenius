from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket
from sqlalchemy.orm import Session

from app.models import ProcessingJob

logger = logging.getLogger(__name__)


class JobEventManager:
    """Broadcasts real-time job progress updates over WebSockets."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = {}
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect(self, project_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections.setdefault(project_id, set()).add(websocket)
        logger.debug("WS connected for project %s (total=%d)", project_id, len(self._connections[project_id]))

    def disconnect(self, project_id: str, websocket: WebSocket) -> None:
        conns = self._connections.get(project_id)
        if conns and websocket in conns:
            conns.remove(websocket)
            if not conns:
                del self._connections[project_id]

    async def broadcast(self, project_id: str, payload: dict[str, Any]) -> None:
        conns = list(self._connections.get(project_id, set()))
        if not conns:
            return
        dead: list[WebSocket] = []
        for ws in conns:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(project_id, ws)

    def publish_sync(self, project_id: str, payload: dict[str, Any]) -> None:
        """Thread-safe publish from background worker threads."""
        loop = self._loop
        if loop and loop.is_running():
            asyncio.run_coroutine_threadsafe(self.broadcast(project_id, payload), loop)


event_manager = JobEventManager()


def update_job_progress(
    db: Session,
    job: ProcessingJob,
    *,
    status: str | None = None,
    stage: str | None = None,
    progress: int | None = None,
    message: str | None = None,
    error_detail: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> ProcessingJob:
    now = datetime.now(timezone.utc)
    if status:
        job.status = status
        if status == "running" and job.started_at is None:
            job.started_at = now
        elif status in ("completed", "failed"):
            job.completed_at = now
    if stage is not None:
        job.stage = stage
    if progress is not None:
        job.progress_percent = max(0, min(100, int(progress)))
    if message is not None:
        job.message = message
    if error_detail is not None:
        job.error_detail = error_detail
    if metadata is not None:
        merged = dict(job.metadata_json or {})
        merged.update(metadata)
        job.metadata_json = merged

    db.add(job)
    db.commit()
    db.refresh(job)

    event_manager.publish_sync(
        job.project_id,
        {
            "type": "job_progress",
            "job_id": job.id,
            "project_id": job.project_id,
            "job_type": job.job_type,
            "status": job.status,
            "stage": job.stage,
            "progress_percent": job.progress_percent,
            "message": job.message,
            "error_detail": job.error_detail,
            "metadata_json": job.metadata_json,
        },
    )
    return job
