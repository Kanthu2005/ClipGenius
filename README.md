# ClipGenius AI

**AI-Powered YouTube Podcast & Long-Form Video Clip Generator**

ClipGenius AI is a full-stack web application that transforms authorized long-form videos (podcasts, interviews, lectures, discussions) into short, engaging, vertical `9:16` / square `1:1` / landscape `16:9` MP4 clips with synchronized captions, speaker detection, smart face framing, and a timeline editor.

---

## Key Features

- **Real Video Upload & Probing** — Drag-and-drop MP4/MOV/MKV/WebM/AVI/M4V upload with live progress, `ffprobe` metadata extraction, scene-cut detection, thumbnail generation, and HTTP Byte-Range video streaming.
- **Compliant YouTube URL Inspection** — Fetches metadata using official **YouTube Data API v3** (when `YOUTUBE_API_KEY` is configured) or official public **oEmbed**. Never bypasses YouTube restrictions or DRM; prompts users to upload authorized source files for clipping.
- **Local Whisper Transcription** — Real speech-to-text powered by `faster-whisper` (`tiny`/`base`/`small`/`medium`) with word-level timestamps and VAD silence filtering. Works completely offline with no API key required. Optional OpenAI Whisper API mode supported.
- **AI Best Moment Detection** — Supports **Google Gemini**, **OpenAI**, **Anthropic Claude**, and local **Ollama** for deep semantic clip selection, plus a clearly labeled **Local Rule Engine** that scores real Whisper transcript segments when no LLM API key is configured.
- **Acoustic Speaker Diarization & Face Framing** — Estimates speaker turns from audio spectral features and detects speaker faces via OpenCV to focus `9:16` crops automatically.
- **Interactive Video Editor** — Preview aspect ratios (`9:16`, `16:9`, `1:1`), trim start/end timestamps on a visual timeline with scene markers, edit word-level captions, customize 5 subtitle styles live, adjust manual crop/zoom, and download `.srt`.
- **Real FFmpeg Export Engine** — Renders H.264/AAC MP4 clips up to 4K with burned-in ASS karaoke-highlighted captions. Supports single exports and bulk ZIP bundles with real-time WebSocket progress.
- **Database & Async Queue** — SQLAlchemy 2.0 + Alembic migrations supporting **PostgreSQL** (production default / Docker Compose) with automatic **SQLite** fallback for frictionless local development. Wired for **Redis + Celery** background workers (or background threads when `USE_CELERY=false`).

---

## Architecture

```
ClipGenius/
├── frontend/                  # React 19 + TypeScript + Vite + Tailwind CSS v4 + Framer Motion
│   └── src/
│       ├── pages/             # Landing, Dashboard, Create Project, AI Analysis, Clips, Editor, Library
│       ├── components/        # AppShell, SystemStatusModal, ExportModal, UI primitives (<dialog>, Toast)
│       ├── lib/               # Typed REST API client, WebSocket helper, formatters
│       └── types/             # TypeScript domain types
├── backend/                   # FastAPI + SQLAlchemy 2.0 + Alembic + Celery + Redis
│   ├── app/
│   │   ├── main.py            # FastAPI app, CORS, lifespan init
│   │   ├── config.py          # Pydantic Settings (.env)
│   │   ├── database.py        # PostgreSQL / SQLite engine & session
│   │   ├── models/            # User, Project, Video, Transcript, Segment, Speaker, Clip, Jobs
│   │   ├── schemas/           # Pydantic v2 API contracts
│   │   ├── routes/            # projects, videos, analysis (+WS), clips, export, system
│   │   ├── services/          # transcription, ai_analysis, clip_detection, video_processing,
│   │   │                      # caption_generation, speaker_detection, youtube_service, job_events
│   │   ├── workers/           # celery_app.py & real analysis/export pipelines
│   │   └── utils/             # logging & filename/URL sanitization
│   ├── alembic/               # Database migrations
│   ├── requirements.txt
│   └── .env.example
├── docker-compose.yml         # PostgreSQL 16 + Redis 7 + Backend + Celery Worker + Frontend
└── start-dev.ps1              # Windows PowerShell dev launcher
```

---

## Quick Start (Local Windows / macOS / Linux)

### Prerequisites
- **Node.js 20+**
- **Python 3.12+**
- **FFmpeg & ffprobe** on `PATH`
- Optional: **PostgreSQL 16+**, **Redis 7+**

### 1. Backend Setup
```bash
cd backend
cp .env.example .env          # Edit to add API keys / PostgreSQL URL if desired
python -m venv .venv
# Windows: .venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

*(Optional) Run Celery worker with Redis enabled (`USE_CELERY=true` in `.env`):*
```bash
# Windows requires --pool=solo
celery -A app.workers.celery_app worker --pool=solo --loglevel=info
```

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser.
API docs: **http://127.0.0.1:8000/docs**

### 3. Docker Compose (PostgreSQL + Redis + Celery)
```bash
docker compose up --build
```
Open **http://localhost**.

---

## Environment Variables (`backend/.env`)

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection URL (`postgresql+psycopg://...`). Blank uses SQLite dev DB. | `""` |
| `REDIS_URL` | Redis URL for status checks & Celery | `redis://127.0.0.1:6379/0` |
| `USE_CELERY` | Dispatch heavy jobs to Celery worker instead of threads | `false` |
| `WHISPER_MODEL` | `tiny`, `base`, `small`, `medium`, `large-v3` | `base` |
| `LLM_PROVIDER` | `auto`, `gemini`, `openai`, `anthropic`, `ollama`, `none` | `auto` |
| `GEMINI_API_KEY` | Google Gemini API key for moment detection | `""` |
| `OPENAI_API_KEY` | OpenAI API key for moment detection / Whisper API | `""` |
| `ANTHROPIC_API_KEY` | Anthropic Claude API key | `""` |
| `YOUTUBE_API_KEY` | Official YouTube Data API v3 key for duration/captions | `""` |

Never commit `.env` or hardcode API keys in source code.

---

## API Overview

- `GET /api/system/status` — Live health of DB, Redis, FFmpeg, Whisper, OpenCV, LLM keys
- `GET /api/system/caption-presets` — Available subtitle styling presets
- `GET /api/dashboard/stats` — KPIs, recent projects, processing history
- `GET/POST /api/projects` & `GET/DELETE /api/projects/{id}` — Project lifecycle
- `POST /api/videos/youtube/inspect` — Official YouTube metadata & compliance check
- `POST /api/videos/upload/{project_id}` — Multipart video upload + ffprobe + thumbnail
- `GET /api/videos/{project_id}/stream` — Byte-Range streaming for timeline preview
- `POST /api/analysis/{project_id}/start` — Kick off transcription + AI analysis
- `WS /ws/projects/{project_id}` — Real-time analysis & export progress events
- `GET/PATCH/DELETE /api/clips/...` — Clip filtering, trimming, styling, SRT export, face redetect
- `POST /api/export/{project_id}` & `GET /api/export/download/{export_id}` — FFmpeg MP4/ZIP rendering

---

## Compliance Notice

ClipGenius AI is built for processing **authorized media only** — videos you own or have explicit permission to download and edit. YouTube URL inspection uses official metadata endpoints only and does not bypass platform restrictions or DRM.
