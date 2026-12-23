import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Film,
  Link2,
  Loader2,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react'
import { api } from '../lib/api'
import { cn, formatBytes, formatDuration } from '../lib/utils'
import type { Project, SystemStatus, VideoMeta, YouTubeInspectResult } from '../types'
import { useToast } from '../components/ui/Toast'

function isYouTubeUrl(url: string): boolean {
  const s = url.trim().toLowerCase()
  return s.includes('youtube.com/') || s.includes('youtu.be/')
}

function isHttpUrl(url: string): boolean {
  try {
    const u = new URL(url.trim())
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export function CreateProjectPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const existingProjectId = searchParams.get('projectId')
  const { notify } = useToast()

  const [tab, setTab] = useState<'upload' | 'url'>('upload')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [ytResult, setYtResult] = useState<YouTubeInspectResult | null>(null)
  const [ytLoading, setYtLoading] = useState(false)
  const [importingUrl, setImportingUrl] = useState(false)

  const [project, setProject] = useState<Project | null>(null)
  const [videoMeta, setVideoMeta] = useState<VideoMeta | null>(null)
  const [uploadPct, setUploadPct] = useState<number | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null)
  const [engine, setEngine] = useState<'auto' | 'llm' | 'local_rules'>('auto')
  const [whisperModel, setWhisperModel] = useState('base')
  const [maxClips, setMaxClips] = useState(10)
  const [minDuration, setMinDuration] = useState(15)
  const [maxDuration, setMaxDuration] = useState(60)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const urlLooksValid = useMemo(() => isHttpUrl(linkUrl), [linkUrl])
  const urlIsYouTube = useMemo(() => isYouTubeUrl(linkUrl), [linkUrl])
  const geminiReady = Boolean(sysStatus?.configured_providers?.gemini || sysStatus?.active_llm_provider === 'gemini')

  useEffect(() => {
    api
      .getSystemStatus()
      .then((st) => {
        setSysStatus(st)
        setWhisperModel(st.whisper_model || 'base')
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!existingProjectId) return
    api
      .getProject(existingProjectId)
      .then((p) => {
        setProject(p)
        setTitle(p.title)
        setDescription(p.description || '')
        if (p.video) setVideoMeta(p.video)
        if (p.source_url) {
          setLinkUrl(p.source_url)
          if (!p.video && p.source_type === 'youtube') setTab('url')
        }
      })
      .catch(() => {})
  }, [existingProjectId])

  const handleInspectOrImport = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setError(null)
    const trimmed = linkUrl.trim()
    if (!trimmed || !isHttpUrl(trimmed)) {
      setError('Please enter a valid http:// or https:// YouTube link or direct video URL.')
      return
    }

    if (isYouTubeUrl(trimmed)) {
      setYtLoading(true)
      try {
        const res = await api.inspectYouTube(trimmed)
        setYtResult(res)
        if (!res.valid) {
          setError(res.compliance_notice)
        } else {
          if (!title.trim() && res.title) setTitle(res.title)
          notify(
            res.can_ai_analyze
              ? 'YouTube link ready! Click "Analyze Video" for Gemini AI clip detection.'
              : 'Metadata fetched. Upload an authorized file or add GEMINI_API_KEY in backend/.env.',
            'info',
          )
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to inspect YouTube URL')
      } finally {
        setYtLoading(false)
      }
      return
    }

    // Direct video URL import (.mp4 / .mov / .webm / etc.)
    setImportingUrl(true)
    setYtResult(null)
    try {
      let activeProj = project
      if (!activeProj) {
        const derived = title.trim() || 'Imported Video Project'
        if (!title.trim()) setTitle(derived)
        activeProj = await api.createProject({
          title: derived,
          description: description.trim() || undefined,
          source_type: 'upload',
          source_url: trimmed,
        })
        setProject(activeProj)
      }
      const meta = await api.importVideoUrl(activeProj.id, trimmed)
      setVideoMeta(meta)
      notify(`Imported ${meta.original_filename} (${formatDuration(meta.duration_seconds)})`, 'success')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import direct video URL.')
    } finally {
      setImportingUrl(false)
    }
  }

  const handleFileSelected = async (file: File) => {
    setError(null)
    const allowed = ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
    if (!allowed.includes(ext)) {
      setError(`Unsupported file type "${ext}". Please upload MP4, MOV, MKV, WebM, AVI, or M4V.`)
      return
    }

    const derivedTitle = title.trim() || file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ')
    if (!title.trim()) setTitle(derivedTitle)

    try {
      let activeProj = project
      if (!activeProj) {
        activeProj = await api.createProject({
          title: derivedTitle,
          description: description.trim() || undefined,
          source_type: ytResult?.valid || urlIsYouTube ? 'youtube' : 'upload',
          source_url: urlLooksValid ? linkUrl.trim() : undefined,
        })
        setProject(activeProj)
      }

      setUploadPct(1)
      const meta = await api.uploadVideoWithProgress(activeProj.id, file, (pct) => setUploadPct(pct))
      setVideoMeta(meta)
      setUploadPct(null)
      notify(`Uploaded ${file.name} (${formatDuration(meta.duration_seconds)})`, 'success')
    } catch (err) {
      setUploadPct(null)
      const msg = err instanceof Error ? err.message : 'Upload failed'
      setError(msg)
      notify(msg, 'error')
    }
  }

  // Can the user click Analyze Video right now?
  const canAnalyze = Boolean(
    (videoMeta && videoMeta.has_audio) ||
      (tab === 'url' && urlLooksValid && (!urlIsYouTube || geminiReady)),
  )

  const handleStartAnalysis = async () => {
    setError(null)
    setStarting(true)
    try {
      let activeProj = project

      // Case 1: Uploaded or imported local video already ready
      if (activeProj && videoMeta) {
        await api.startAnalysis(activeProj.id, {
          engine,
          whisper_model: whisperModel,
          min_clips: 4,
          max_clips: maxClips,
          min_duration: minDuration,
          max_duration: maxDuration,
        })
        notify('Analysis pipeline started!', 'success')
        navigate(`/projects/${activeProj.id}/analysis`)
        return
      }

      // Case 2: YouTube link pasted -> direct Gemini AI analysis!
      if (urlLooksValid && urlIsYouTube) {
        let metaTitle = title.trim()
        if (!ytResult) {
          try {
            const inspected = await api.inspectYouTube(linkUrl.trim())
            setYtResult(inspected)
            if (!inspected.valid) {
              throw new Error(inspected.compliance_notice)
            }
            if (!metaTitle && inspected.title) metaTitle = inspected.title
          } catch (inspErr) {
            throw inspErr
          }
        }
        if (!activeProj) {
          activeProj = await api.createProject({
            title: metaTitle || 'YouTube Video Analysis',
            description: description.trim() || undefined,
            source_type: 'youtube',
            source_url: linkUrl.trim(),
          })
          setProject(activeProj)
        }
        await api.startAnalysis(activeProj.id, {
          engine: 'llm',
          min_clips: 4,
          max_clips: maxClips,
          min_duration: minDuration,
          max_duration: maxDuration,
        })
        notify('Gemini AI is analyzing your YouTube video!', 'success')
        navigate(`/projects/${activeProj.id}/analysis`)
        return
      }

      // Case 3: Direct video URL pasted -> import first, then start analysis!
      if (urlLooksValid && !urlIsYouTube) {
        if (!activeProj) {
          activeProj = await api.createProject({
            title: title.trim() || 'Imported Video Project',
            description: description.trim() || undefined,
            source_type: 'upload',
            source_url: linkUrl.trim(),
          })
          setProject(activeProj)
        }
        const meta = await api.importVideoUrl(activeProj.id, linkUrl.trim())
        setVideoMeta(meta)
        await api.startAnalysis(activeProj.id, {
          engine,
          whisper_model: whisperModel,
          min_clips: 4,
          max_clips: maxClips,
          min_duration: minDuration,
          max_duration: maxDuration,
        })
        notify('Video imported & analysis started!', 'success')
        navigate(`/projects/${activeProj.id}/analysis`)
        return
      }

      setError('Please upload a video file or enter a valid YouTube / direct video URL.')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start analysis'
      setError(msg)
      notify(msg, 'error')
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Create New Project</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Paste any YouTube link for instant Gemini AI clip detection, import a direct video URL, or upload your own file.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#111114] p-1">
        <button
          type="button"
          onClick={() => setTab('upload')}
          className={cn(
            'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition',
            tab === 'upload' ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-zinc-200',
          )}
        >
          <Upload className="h-3.5 w-3.5" />
          Upload Video File
        </button>
        <button
          type="button"
          onClick={() => setTab('url')}
          className={cn(
            'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition',
            tab === 'url' ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-zinc-200',
          )}
        >
          <Link2 className="h-3.5 w-3.5" />
          YouTube / Video Link
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.35fr_0.95fr]">
        {/* Left: Source & Preview */}
        <div className="space-y-5">
          <div className="surface-card space-y-4 rounded-2xl p-5">
            <div>
              <label htmlFor="project-title" className="mb-1.5 block text-xs font-medium text-zinc-300">
                Project Title <span className="text-zinc-500">(auto-filled from link/file if blank)</span>
              </label>
              <input
                id="project-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Founder Podcast Ep. 42 — Growth Lessons"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="project-desc" className="mb-1.5 block text-xs font-medium text-zinc-300">
                Notes <span className="text-zinc-500">(optional)</span>
              </label>
              <textarea
                id="project-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Topics, target audience, or editing goals..."
                className="w-full resize-y rounded-xl border border-white/10 bg-black/40 px-3.5 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
              />
            </div>
          </div>

          {/* Link Inspector & Direct URL Importer */}
          {tab === 'url' && (
            <form onSubmit={handleInspectOrImport} className="surface-card space-y-4 rounded-2xl p-5">
              <div>
                <label htmlFor="video-url" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  YouTube Link or Direct Video URL (.mp4, .mov, .webm)
                </label>
                <div className="flex gap-2">
                  <input
                    id="video-url"
                    type="url"
                    value={linkUrl}
                    onChange={(e) => {
                      setLinkUrl(e.target.value)
                      setYtResult(null)
                      setError(null)
                    }}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="https://www.youtube.com/watch?v=... or https://.../video.mp4"
                    className="flex-1 rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={ytLoading || importingUrl || !urlLooksValid}
                    className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
                  >
                    {ytLoading || importingUrl ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : urlIsYouTube ? (
                      'Inspect'
                    ) : (
                      'Import URL'
                    )}
                  </button>
                </div>
              </div>

              {urlLooksValid && urlIsYouTube && (
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] p-3 text-[11px] leading-relaxed text-emerald-100/90">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    {geminiReady
                      ? 'Ready! Click "Analyze Video" to let Gemini AI directly watch this public YouTube link and return the best clips with timestamps, hook scores, and descriptions (no DRM bypass). To export trimmed MP4 files later, upload the authorized file below.'
                      : 'Add GEMINI_API_KEY in backend/.env to analyze YouTube links directly with AI, or upload the authorized video file below.'}
                  </span>
                </div>
              )}

              {urlLooksValid && !urlIsYouTube && (
                <div className="flex items-start gap-2.5 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.07] p-3 text-[11px] leading-relaxed text-indigo-100/90">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                  <span>
                    Direct video link detected. Click <strong>Import URL</strong> or <strong>Analyze Video</strong> to
                    fetch the authorized video file, transcribe with Whisper, and detect best clips with AI.
                  </span>
                </div>
              )}

              {ytResult?.valid && (
                <div className="flex items-center gap-3.5 rounded-xl border border-white/[0.08] bg-black/30 p-3">
                  {ytResult.thumbnail_url && (
                    <img
                      src={ytResult.thumbnail_url}
                      alt={ytResult.title || 'YouTube thumbnail'}
                      className="h-16 w-28 shrink-0 rounded-lg object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-white">{ytResult.title}</div>
                    <div className="mt-0.5 text-[11px] text-zinc-400">
                      {ytResult.author_name || 'YouTube Creator'}
                      {ytResult.duration_seconds ? ` · ${formatDuration(ytResult.duration_seconds)}` : ''}
                      {` · via ${ytResult.source_api}`}
                    </div>
                  </div>
                </div>
              )}
            </form>
          )}

          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragActive(true)
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragActive(false)
              const f = e.dataTransfer.files?.[0]
              if (f) handleFileSelected(f)
            }}
            className={cn(
              'surface-card relative rounded-2xl border-dashed p-6 text-center transition',
              dragActive ? 'border-indigo-400 bg-indigo-500/10' : 'border-white/15',
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp4,.mov,.mkv,.webm,.avi,.m4v,video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFileSelected(f)
              }}
            />

            {uploadPct !== null ? (
              <div className="space-y-3 py-6">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-indigo-400" />
                <div className="text-sm font-medium text-white">Uploading & probing video... {uploadPct}%</div>
                <div className="mx-auto h-1.5 max-w-xs overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all"
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
              </div>
            ) : videoMeta ? (
              <div className="space-y-4 text-left">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" /> Video ready for full Whisper + AI + MP4 export
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs font-medium text-zinc-400 underline-offset-2 hover:text-white hover:underline"
                  >
                    Replace file
                  </button>
                </div>
                {videoMeta.stream_url && (
                  <video
                    src={videoMeta.stream_url}
                    controls
                    preload="metadata"
                    className="aspect-video w-full rounded-xl border border-white/10 bg-black"
                  />
                )}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ['Duration', formatDuration(videoMeta.duration_seconds)],
                    ['Resolution', `${videoMeta.width}×${videoMeta.height}`],
                    ['File Size', formatBytes(videoMeta.file_size_bytes)],
                    ['Audio Track', videoMeta.has_audio ? videoMeta.audio_codec || 'Detected' : 'Missing'],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg border border-white/[0.06] bg-black/30 px-3 py-2">
                      <div className="text-[10px] uppercase tracking-wider text-zinc-500">{k}</div>
                      <div className="font-mono-code mt-0.5 text-xs font-medium text-zinc-200">{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="py-7">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-300">
                  <Film className="h-6 w-6" />
                </div>
                <h3 className="text-sm font-semibold text-white">
                  {tab === 'url'
                    ? 'Optional: Upload authorized MP4 for trimming & export'
                    : 'Drop your video here'}
                </h3>
                <p className="mt-1 text-xs text-zinc-400">MP4, MOV, MKV, WebM, AVI, or M4V up to 2 GB</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white transition hover:bg-white/10"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Select Video File
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: AI Analysis Settings */}
        <div className="space-y-4">
          <div className="surface-card space-y-5 rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-white">AI Analysis Settings</h2>
            </div>

            <div>
              <label htmlFor="engine-select" className="mb-1.5 block text-xs font-medium text-zinc-300">
                Moment Detection Engine
              </label>
              <select
                id="engine-select"
                value={engine}
                onChange={(e) => setEngine(e.target.value as 'auto' | 'llm' | 'local_rules')}
                className="w-full rounded-xl border border-white/10 bg-[#0d0d10] px-3 py-2.5 text-xs text-white focus:border-indigo-500/70 focus:outline-none"
              >
                <option value="auto">
                  Auto ({sysStatus?.active_llm_provider ? `LLM: ${sysStatus.active_llm_provider}` : 'Local Rule Engine'})
                </option>
                <option value="llm" disabled={!sysStatus?.active_llm_provider}>
                  External LLM API {!sysStatus?.active_llm_provider ? '(No API key set)' : ''}
                </option>
                <option value="local_rules">Local Rule Engine (Real transcript scoring)</option>
              </select>
            </div>

            {videoMeta && (
              <div>
                <label htmlFor="whisper-select" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Whisper Model
                </label>
                <select
                  id="whisper-select"
                  value={whisperModel}
                  onChange={(e) => setWhisperModel(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0d0d10] px-3 py-2.5 text-xs text-white focus:border-indigo-500/70 focus:outline-none"
                >
                  <option value="tiny">tiny — Fastest (good for quick tests)</option>
                  <option value="base">base — Balanced accuracy & speed</option>
                  <option value="small">small — Higher accuracy (slower on CPU)</option>
                  <option value="medium">medium — Studio accuracy</option>
                </select>
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label htmlFor="max-clips" className="font-medium text-zinc-300">
                  Target Clip Count (max)
                </label>
                <span className="font-mono-code text-indigo-300">{maxClips}</span>
              </div>
              <input
                id="max-clips"
                type="range"
                min={3}
                max={15}
                value={maxClips}
                onChange={(e) => setMaxClips(Number(e.target.value))}
                className="studio-slider w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="min-dur" className="mb-1 block text-[11px] font-medium text-zinc-400">
                  Min Duration (s)
                </label>
                <input
                  id="min-dur"
                  type="number"
                  min={5}
                  max={120}
                  value={minDuration}
                  onChange={(e) => setMinDuration(Number(e.target.value))}
                  className="font-mono-code w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label htmlFor="max-dur" className="mb-1 block text-[11px] font-medium text-zinc-400">
                  Max Duration (s)
                </label>
                <input
                  id="max-dur"
                  type="number"
                  min={10}
                  max={180}
                  value={maxDuration}
                  onChange={(e) => setMaxDuration(Number(e.target.value))}
                  className="font-mono-code w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] text-zinc-400">
              <div className="flex items-center gap-1.5 font-medium text-zinc-200">
                <Cpu className="h-3.5 w-3.5 text-cyan-400" /> Pipeline Stages
              </div>
              <p className="mt-1 leading-relaxed">
                {tab === 'url' && urlIsYouTube && !videoMeta
                  ? 'Official YouTube metadata → Gemini AI full video understanding → Best moments, timestamps & hook scoring.'
                  : 'Audio extraction → Scene detection → Whisper transcription → Speaker diarization → Chunked AI ranking → Framing & thumbnails.'}
              </p>
            </div>

            <button
              type="button"
              disabled={!canAnalyze || starting || importingUrl}
              onClick={handleStartAnalysis}
              className="gradient-accent-btn flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-45"
            >
              {starting || importingUrl ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {importingUrl ? 'Importing Video...' : 'Starting Analysis...'}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  {tab === 'url' && urlIsYouTube && !videoMeta
                    ? 'Analyze YouTube Video'
                    : 'Analyze Video'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
