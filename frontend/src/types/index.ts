export interface SystemStatus {
  app_name: string
  environment: string
  database_engine: string
  database_connected: boolean
  redis_connected: boolean
  celery_enabled: boolean
  ffmpeg_available: boolean
  ffmpeg_version?: string | null
  whisper_available: boolean
  whisper_model: string
  whisper_device: string
  opencv_available: boolean
  active_llm_provider?: string | null
  configured_providers: Record<string, boolean>
  youtube_api_configured: boolean
  setup_notes: string[]
}

export interface VideoMeta {
  id: string
  project_id: string
  original_filename: string
  mime_type: string
  file_size_bytes: number
  duration_seconds: number
  width: number
  height: number
  fps: number
  video_codec?: string | null
  audio_codec?: string | null
  has_audio: boolean
  thumbnail_url?: string | null
  stream_url?: string | null
  scenes_json?: Array<{ timestamp: number; score: number }>
  created_at: string
}

export interface YouTubeInspectResult {
  valid: boolean
  video_id?: string | null
  title?: string | null
  author_name?: string | null
  thumbnail_url?: string | null
  duration_seconds?: number | null
  caption_tracks: Array<{ id: string; language: string; name: string; track_kind?: string }>
  source_api: string
  can_direct_download: boolean
  can_ai_analyze?: boolean
  compliance_notice: string
}

export interface Speaker {
  id: string
  label: string
  display_name: string
  color_hex: string
  total_speaking_seconds: number
  segment_count: number
  face_position?: string | null
  face_bbox_json?: Record<string, unknown> | null
}

export interface WordTiming {
  word: string
  start: number
  end: number
  probability?: number | null
}

export interface TranscriptSegment {
  id: string
  segment_index: number
  start_time: number
  end_time: number
  text: string
  speaker_label: string
  words_json?: WordTiming[] | null
}

export interface Transcript {
  id: string
  project_id: string
  language: string
  provider: string
  model_name: string
  full_text: string
  word_count: number
  duration_seconds: number
  segments: TranscriptSegment[]
}

export interface CaptionConfig {
  font_family?: string
  font_size?: number
  text_color?: string
  highlight_color?: string
  outline_color?: string
  background_color?: string
  background_opacity?: number
  show_background?: boolean
  outline_width?: number
  shadow?: number
  position?: 'top' | 'center' | 'bottom'
  uppercase?: boolean
  max_words_per_line?: number
  name?: string
}

export interface FaceDetectionInfo {
  available?: boolean
  dominant_x?: number
  dominant_y?: number
  face_count_max?: number
  layout?: string
  samples?: Array<{
    timestamp: number
    focus_x: number
    faces: Array<{ x: number; y: number; w: number; h: number }>
  }>
}

export interface Clip {
  id: string
  project_id: string
  title: string
  description: string
  category: string
  start_time: number
  end_time: number
  duration: number
  transcript_text: string
  engagement_score: number
  hook_strength: number
  selection_reason: string
  source_engine: 'llm' | 'local_rules' | string
  aspect_ratio: '9:16' | '16:9' | '1:1'
  crop_mode: 'auto_face' | 'center' | 'split' | 'manual'
  crop_x_offset: number
  crop_y_offset: number
  crop_zoom: number
  caption_style: string
  caption_config_json?: CaptionConfig | null
  active_speaker_json?: FaceDetectionInfo | null
  words_override_json?: WordTiming[] | null
  thumbnail_url?: string | null
  preview_url?: string | null
  is_selected: boolean
  is_exported: boolean
  created_at: string
  updated_at: string
}

export interface ProcessingJob {
  id: string
  project_id: string
  job_type: string
  status: 'queued' | 'running' | 'completed' | 'failed'
  stage: string
  progress_percent: number
  message: string
  error_detail?: string | null
  metadata_json?: Record<string, unknown> | null
  created_at: string
  started_at?: string | null
  completed_at?: string | null
}

export interface ExportJob {
  id: string
  project_id: string
  clip_id?: string | null
  job_kind: 'single' | 'bundle'
  clip_ids_json?: string[] | null
  aspect_ratio: string
  resolution: string
  caption_style: string
  burn_captions: boolean
  status: 'queued' | 'running' | 'completed' | 'failed'
  progress_percent: number
  message: string
  output_filename?: string | null
  download_url?: string | null
  file_size_bytes: number
  error_message?: string | null
  created_at: string
  completed_at?: string | null
}

export interface Project {
  id: string
  title: string
  description?: string | null
  source_type: 'upload' | 'youtube'
  source_url?: string | null
  youtube_video_id?: string | null
  youtube_metadata_json?: Record<string, unknown> | null
  status: 'draft' | 'uploaded' | 'awaiting_upload' | 'analyzing' | 'completed' | 'failed'
  status_message?: string | null
  error_message?: string | null
  analysis_engine?: string | null
  llm_provider_used?: string | null
  clip_count: number
  exported_count: number
  video?: VideoMeta | null
  latest_job?: ProcessingJob | null
  created_at: string
  updated_at: string
}

export interface ProjectDetail extends Project {
  speakers: Speaker[]
  clips: Clip[]
  exports: ExportJob[]
  transcript_summary?: {
    id: string
    language: string
    provider: string
    model_name: string
    word_count: number
    duration_seconds: number
  } | null
}

export interface DashboardStats {
  total_projects: number
  total_videos_analyzed: number
  total_clips_generated: number
  total_exports: number
  avg_engagement_score: number
  recent_projects: Project[]
  recent_jobs: ProcessingJob[]
}

export const CLIP_CATEGORIES = [
  'All Clips',
  'Viral Moments',
  'Funny',
  'Educational',
  'Motivational',
  'Emotional',
  'Interesting Discussions',
] as const
