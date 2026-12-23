from __future__ import annotations

import os
from pathlib import Path
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # App
    APP_NAME: str = "ClipGenius AI"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    MAX_UPLOAD_MB: int = 2048

    # Database
    DATABASE_URL: str = ""

    # Redis & Celery
    REDIS_URL: str = "redis://127.0.0.1:6379/0"
    CELERY_BROKER_URL: str = "redis://127.0.0.1:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://127.0.0.1:6379/1"
    USE_CELERY: bool = False

    # Transcription
    WHISPER_MODEL: str = "base"
    WHISPER_DEVICE: str = "cpu"
    WHISPER_COMPUTE_TYPE: str = "int8"
    TRANSCRIPTION_PROVIDER: str = "local"  # local | openai

    # LLM Moment Detection
    LLM_PROVIDER: str = "auto"  # auto | gemini | openai | anthropic | ollama | none
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"
    ANTHROPIC_API_KEY: str = ""
    ANTHROPIC_MODEL: str = "claude-3-5-sonnet-latest"
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "llama3.1"

    # YouTube Data API v3
    YOUTUBE_API_KEY: str = ""

    # Storage paths
    UPLOAD_DIR: str = "uploads"
    EXPORT_DIR: str = "exports"
    THUMBNAIL_DIR: str = "thumbnails"

    # Security
    SECRET_KEY: str = "dev-only-change-me-in-production"

    @property
    def resolved_database_url(self) -> str:
        url = (self.DATABASE_URL or "").strip()
        if url:
            # Normalize legacy postgres:// URLs
            if url.startswith("postgres://"):
                url = url.replace("postgres://", "postgresql+psycopg://", 1)
            elif url.startswith("postgresql://"):
                url = url.replace("postgresql://", "postgresql+psycopg://", 1)
            return url
        db_path = (BACKEND_DIR / "clipgenius.db").resolve().as_posix()
        return f"sqlite:///{db_path}"

    @property
    def db_engine_kind(self) -> str:
        return "postgresql" if self.resolved_database_url.startswith("postgresql") else "sqlite"

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def upload_path(self) -> Path:
        p = Path(self.UPLOAD_DIR)
        return p if p.is_absolute() else (BACKEND_DIR / p).resolve()

    @property
    def export_path(self) -> Path:
        p = Path(self.EXPORT_DIR)
        return p if p.is_absolute() else (BACKEND_DIR / p).resolve()

    @property
    def thumbnail_path(self) -> Path:
        p = Path(self.THUMBNAIL_DIR)
        return p if p.is_absolute() else (BACKEND_DIR / p).resolve()

    def ensure_dirs(self) -> None:
        self.upload_path.mkdir(parents=True, exist_ok=True)
        self.export_path.mkdir(parents=True, exist_ok=True)
        self.thumbnail_path.mkdir(parents=True, exist_ok=True)

    def active_llm_provider(self) -> str | None:
        pref = (self.LLM_PROVIDER or "auto").lower().strip()
        if pref == "none":
            return None
        if pref == "gemini" and self.GEMINI_API_KEY:
            return "gemini"
        if pref == "openai" and self.OPENAI_API_KEY:
            return "openai"
        if pref == "anthropic" and self.ANTHROPIC_API_KEY:
            return "anthropic"
        if pref == "ollama":
            return "ollama"
        if pref == "auto":
            if self.GEMINI_API_KEY:
                return "gemini"
            if self.OPENAI_API_KEY:
                return "openai"
            if self.ANTHROPIC_API_KEY:
                return "anthropic"
        return None


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_dirs()
    return settings


def reset_settings_cache() -> Settings:
    get_settings.cache_clear()
    return get_settings()
