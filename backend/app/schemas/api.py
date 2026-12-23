from __future__ import annotations

from datetime import datetime
from typing import Any
from pydantic import BaseModel, ConfigDict, Field


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ── System / Health ──────────────────────────────────────────────────────────
class SystemStatusResponse(BaseModel):
    app_name: str
    environment: str
    database_engine: str
    database_connected: bool
    redis_connected: bool
    celery_enabled: bool
    ffmpeg_available: bool
    ffmpeg_version: str | None = None
    whisper_available: bool
    whisper_model: str
    whisper_device: str
    opencv_available: bool
    active_llm_provider: str | None = None
    configured_providers: dict[str, bool]
    youtube_api_configured: bool
    setup_notes: list[str]


# ── Video ────────────────────────────────────────────────────────────────────
class VideoOut(ORMModel):
    id: str
    project_id: str
    original_filename: str
    mime_type: str
    file_size_bytes: int
    duration_seconds: float
    width: int
    height: int
    fps: float
    video_codec: str | None = None
    audio_codec: str | None = None
    has_audio: bool
    thumbnail_url: str | None = None
    stream_url: str | None = None
    scenes_json: list[dict[str, Any]] | None = None
    created_at: datetime


class YouTubeInspectRequest(BaseModel):
    url: str = Field(..., min_length=5, max_length=1024)


class YouTubeInspectResponse(BaseModel):
    valid: bool
    video_id: str | None = None
    title: str | None = None
    author_name: str | None = None
    thumbnail_url: str | None = None
    duration_seconds: float | None = None
    caption_tracks: list[dict[str, Any]] = []
    source_api: str = "none"
    can_direct_download: bool = False
    can_ai_analyze: bool = False
    compliance_notice: str
    project_id: str | None = None


class ImportVideoUrlRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048)


# ── Speakers & Transcript ────────────────────────────────────────────────────
class SpeakerOut(ORMModel):
    id: str
    label: str
    display_name: str
    color_hex: str
    total_speaking_seconds: float
    segment_count: int
    face_position: str | None = None
    face_bbox_json: dict[str, Any] | None = None


class WordTiming(BaseModel):
    word: str
    start: float
    end: float
    probability: float | None = None


class TranscriptSegmentOut(ORMModel):
    id: str
    segment_index: int
    start_time: float
    end_time: float
    text: str
    speaker_label: str
    words_json: list[dict[str, Any]] | None = None


class TranscriptOut(ORMModel):
    id: str
    project_id: str
    language: str
    provider: str
    model_name: str
    full_text: str
    word_count: int
    duration_seconds: float
    segments: list[TranscriptSegmentOut] = []


# ── Clips ────────────────────────────────────────────────────────────────────
class CaptionConfig(BaseModel):
    font_family: str = "Inter"
    font_size: int = 58
    text_color: str = "#FFFFFF"
    highlight_color: str = "#FACC15"
    background_color: str = "#000000"
    background_opacity: float = 0.45
    position: str = "bottom"  # top | center | bottom
    uppercase: bool = True
    max_words_per_line: int = 4
    show_background: bool = True


class ClipOut(ORMModel):
    id: str
    project_id: str
    title: str
    description: str
    category: str
    start_time: float
    end_time: float
    duration: float
    transcript_text: str
    engagement_score: int
    hook_strength: int
    selection_reason: str
    source_engine: str
    aspect_ratio: str
    crop_mode: str
    crop_x_offset: float
    crop_y_offset: float
    crop_zoom: float
    caption_style: str
    caption_config_json: dict[str, Any] | None = None
    active_speaker_json: dict[str, Any] | None = None
    words_override_json: list[dict[str, Any]] | None = None
    thumbnail_url: str | None = None
    preview_url: str | None = None
    is_selected: bool
    is_exported: bool
    created_at: datetime
    updated_at: datetime


class ClipUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    category: str | None = None
    start_time: float | None = Field(default=None, ge=0.0)
    end_time: float | None = Field(default=None, gt=0.0)
    transcript_text: str | None = None
    aspect_ratio: str | None = Field(default=None, pattern=r"^(9:16|16:9|1:1)$")
    crop_mode: str | None = Field(default=None, pattern=r"^(auto_face|center|split|manual)$")
    crop_x_offset: float | None = Field(default=None, ge=0.0, le=1.0)
    crop_y_offset: float | None = Field(default=None, ge=0.0, le=1.0)
    crop_zoom: float | None = Field(default=None, ge=1.0, le=2.5)
    caption_style: str | None = None
    caption_config_json: dict[str, Any] | None = None
    words_override_json: list[dict[str, Any]] | None = None
    is_selected: bool | None = None


# ── Jobs & Exports ───────────────────────────────────────────────────────────
class ProcessingJobOut(ORMModel):
    id: str
    project_id: str
    job_type: str
    status: str
    stage: str
    progress_percent: int
    message: str
    error_detail: str | None = None
    metadata_json: dict[str, Any] | None = None
    created_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None


class ExportRequest(BaseModel):
    clip_ids: list[str] | None = None
    aspect_ratio: str = Field(default="9:16", pattern=r"^(9:16|16:9|1:1)$")
    resolution: str = Field(default="1080p", pattern=r"^(720p|1080p|4k)$")
    caption_style: str = "bold_pop"
    burn_captions: bool = True
    bundle_zip: bool = False


class ExportJobOut(ORMModel):
    id: str
    project_id: str
    clip_id: str | None = None
    job_kind: str
    clip_ids_json: list[str] | None = None
    aspect_ratio: str
    resolution: str
    caption_style: str
    burn_captions: bool
    status: str
    progress_percent: int
    message: str
    output_filename: str | None = None
    download_url: str | None = None
    file_size_bytes: int
    error_message: str | None = None
    created_at: datetime
    completed_at: datetime | None = None


# ── Projects ─────────────────────────────────────────────────────────────────
class ProjectCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: str | None = None
    source_type: str = Field(default="upload", pattern=r"^(upload|youtube)$")
    source_url: str | None = None


class ProjectOut(ORMModel):
    id: str
    title: str
    description: str | None = None
    source_type: str
    source_url: str | None = None
    youtube_video_id: str | None = None
    youtube_metadata_json: dict[str, Any] | None = None
    status: str
    status_message: str | None = None
    error_message: str | None = None
    analysis_engine: str | None = None
    llm_provider_used: str | None = None
    clip_count: int = 0
    exported_count: int = 0
    video: VideoOut | None = None
    latest_job: ProcessingJobOut | None = None
    created_at: datetime
    updated_at: datetime


class ProjectDetailOut(ProjectOut):
    speakers: list[SpeakerOut] = []
    clips: list[ClipOut] = []
    exports: list[ExportJobOut] = []
    transcript_summary: dict[str, Any] | None = None


class StartAnalysisRequest(BaseModel):
    engine: str = Field(default="auto", pattern=r"^(auto|llm|local_rules)$")
    whisper_model: str | None = None
    language: str | None = None
    min_clips: int = Field(default=5, ge=1, le=20)
    max_clips: int = Field(default=12, ge=1, le=25)
    min_duration: float = Field(default=15.0, ge=5.0, le=180.0)
    max_duration: float = Field(default=75.0, ge=10.0, le=300.0)


class DashboardStatsResponse(BaseModel):
    total_projects: int
    total_videos_analyzed: int
    total_clips_generated: int
    total_exports: int
    avg_engagement_score: float
    recent_projects: list[ProjectOut]
    recent_jobs: list[ProcessingJobOut]
