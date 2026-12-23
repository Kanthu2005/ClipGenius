from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import init_db
from app.routes import analysis, clips, export, projects, system, videos
from app.services.job_events import event_manager
from app.utils.logging_config import setup_logging

settings = get_settings()
setup_logging(settings.DEBUG)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.ensure_dirs()
    init_db()
    event_manager.set_loop(asyncio.get_running_loop())
    logger.info(
        "ClipGenius AI API ready | db=%s | llm=%s | whisper=%s",
        settings.db_engine_kind,
        settings.active_llm_provider() or "local_rules (no API key)",
        settings.WHISPER_MODEL,
    )
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="AI-Powered YouTube Podcast & Long-Form Video Clip Generator API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system.router)
app.include_router(projects.router)
app.include_router(videos.router)
app.include_router(analysis.router)
app.include_router(clips.router)
app.include_router(export.router)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "service": settings.APP_NAME}
