from __future__ import annotations

import redis
from fastapi import APIRouter
from sqlalchemy import text

from app.config import get_settings
from app.database import engine
from app.schemas.api import SystemStatusResponse
from app.services.caption_generation import CAPTION_PRESETS
from app.services.speaker_detection import _check_opencv
from app.services.transcription import check_whisper_available
from app.services.video_processing import check_ffmpeg

router = APIRouter(prefix="/api/system", tags=["System"])


def _check_redis(url: str) -> bool:
    try:
        client = redis.from_url(url, socket_connect_timeout=1.5, socket_timeout=1.5, protocol=2)
        return bool(client.ping())
    except Exception:
        return False


def _check_db() -> bool:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


@router.get("/status", response_model=SystemStatusResponse)
def get_system_status() -> SystemStatusResponse:
    settings = get_settings()
    ffmpeg_ok, ffmpeg_ver = check_ffmpeg()
    whisper_ok = check_whisper_available()
    opencv_ok = _check_opencv()
    redis_ok = _check_redis(settings.REDIS_URL)
    db_ok = _check_db()
    active_llm = settings.active_llm_provider()

    configured = {
        "gemini": bool(settings.GEMINI_API_KEY),
        "openai": bool(settings.OPENAI_API_KEY),
        "anthropic": bool(settings.ANTHROPIC_API_KEY),
        "ollama": settings.LLM_PROVIDER.lower() == "ollama",
    }

    notes: list[str] = []
    if settings.db_engine_kind == "sqlite":
        notes.append(
            "Using local SQLite database for dev. Set DATABASE_URL in backend/.env to connect PostgreSQL 18."
        )
    if not active_llm:
        notes.append(
            "No LLM API key detected. Whisper transcription runs locally, and moment detection uses the "
            "clearly labeled Local Rule Engine. Add GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY in backend/.env for deep LLM clip selection."
        )
    if not settings.YOUTUBE_API_KEY:
        notes.append(
            "YOUTUBE_API_KEY not set. YouTube URL inspection uses official public oEmbed metadata."
        )
    if not ffmpeg_ok:
        notes.append("FFmpeg not found on PATH. Install FFmpeg to enable audio extraction and clip rendering.")
    if settings.USE_CELERY and not redis_ok:
        notes.append("USE_CELERY is true, but Redis is unreachable. Jobs will fall back to background threads unless Redis is running.")

    return SystemStatusResponse(
        app_name=settings.APP_NAME,
        environment=settings.ENVIRONMENT,
        database_engine=settings.db_engine_kind,
        database_connected=db_ok,
        redis_connected=redis_ok,
        celery_enabled=settings.USE_CELERY,
        ffmpeg_available=ffmpeg_ok,
        ffmpeg_version=ffmpeg_ver,
        whisper_available=whisper_ok,
        whisper_model=settings.WHISPER_MODEL,
        whisper_device=settings.WHISPER_DEVICE,
        opencv_available=opencv_ok,
        active_llm_provider=active_llm,
        configured_providers=configured,
        youtube_api_configured=bool(settings.YOUTUBE_API_KEY),
        setup_notes=notes,
    )


@router.get("/caption-presets")
def get_caption_presets() -> dict:
    return {"presets": CAPTION_PRESETS}
