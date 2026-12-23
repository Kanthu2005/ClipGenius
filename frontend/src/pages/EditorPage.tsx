import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Captions,
  Download,
  FileText,
  Focus,
  Loader2,
  Pause,
  Play,
  Save,
  Scissors,
  Sliders,
} from 'lucide-react'
import { api } from '../lib/api'
import { cn, formatDuration, formatTimecodeMs } from '../lib/utils'
import {
  CLIP_CATEGORIES,
  type CaptionConfig,
  type Clip,
  type ProjectDetail,
  type WordTiming,
} from '../types'
import { ExportModal } from '../components/editor/ExportModal'
import { useToast } from '../components/ui/Toast'

const DEFAULT_PRESETS: Record<string, CaptionConfig> = {
  bold_pop: { name: 'Bold Pop', text_color: '#FFFFFF', highlight_color: '#FACC15', position: 'bottom', uppercase: true, show_background: false, font_size: 58, max_words_per_line: 4 },
  neon_glow: { name: 'Neon Glow', text_color: '#F8FAFC', highlight_color: '#22D3EE', position: 'center', uppercase: true, show_background: false, font_size: 54, max_words_per_line: 3 },
  podcast_box: { name: 'Podcast Pill', text_color: '#FFFFFF', highlight_color: '#A78BFA', position: 'bottom', uppercase: false, show_background: true, background_color: '#09090B', background_opacity: 0.72, font_size: 46, max_words_per_line: 5 },
  clean_minimal: { name: 'Clean Minimal', text_color: '#FFFFFF', highlight_color: '#34D399', position: 'bottom', uppercase: false, show_background: true, background_color: '#000000', background_opacity: 0.45, font_size: 44, max_words_per_line: 6 },
  viral_impact: { name: 'Viral Impact', text_color: '#FFFFFF', highlight_color: '#FB7185', position: 'center', uppercase: true, show_background: false, font_size: 62, max_words_per_line: 3 },
}

export function EditorPage() {
  const { clipId } = useParams<{ clipId: string }>()
  const { notify } = useToast()
  const videoRef = useRef<HTMLVideoElement>(null)

  const [clip, setClip] = useState<Clip | null>(null)
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [words, setWords] = useState<WordTiming[]>([])
  const [presets, setPresets] = useState<Record<string, CaptionConfig>>(DEFAULT_PRESETS)

  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('Viral Moments')
  const [description, setDescription] = useState('')
  const [startTime, setStartTime] = useState(0)
  const [endTime, setEndTime] = useState(30)
  const [aspectRatio, setAspectRatio] = useState<'9:16' | '16:9' | '1:1'>('9:16')
  const [cropMode, setCropMode] = useState<'auto_face' | 'center' | 'split' | 'manual'>('auto_face')
  const [cropX, setCropX] = useState(0.5)
  const [cropY, setCropY] = useState(0.42)
  const [cropZoom, setCropZoom] = useState(1.0)
  const [captionStyle, setCaptionStyle] = useState('bold_pop')
  const [captionConfig, setCaptionConfig] = useState<CaptionConfig>(DEFAULT_PRESETS.bold_pop)

  const [activeTab, setActiveTab] = useState<'captions' | 'crop' | 'details'>('captions')
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [saving, setSaving] = useState(false)
  const [detectingFace, setDetectingFace] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!clipId) return
    try {
      const [c, wRes, presetRes] = await Promise.all([
        api.getClip(clipId),
        api.getClipWords(clipId),
        api.getCaptionPresets().catch(() => ({ presets: DEFAULT_PRESETS })),
      ])
      setClip(c)
      setTitle(c.title)
      setCategory(c.category)
      setDescription(c.description)
      setStartTime(c.start_time)
      setEndTime(c.end_time)
      setCurrentTime(c.start_time)
      setAspectRatio(c.aspect_ratio)
      setCropMode(c.crop_mode)
      setCropX(c.crop_x_offset)
      setCropY(c.crop_y_offset)
      setCropZoom(c.crop_zoom)
      setCaptionStyle(c.caption_style)
      setWords(wRes.words)

      const mergedPresets = { ...DEFAULT_PRESETS, ...presetRes.presets }
      setPresets(mergedPresets)
      setCaptionConfig({
        ...(mergedPresets[c.caption_style] || DEFAULT_PRESETS.bold_pop),
        ...(c.caption_config_json || {}),
      })

      const proj = await api.getProject(c.project_id)
      setProject(proj)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load clip editor', 'error')
    } finally {
      setLoading(false)
    }
  }, [clipId, notify])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const v = videoRef.current
    if (!v || !clip) return
    v.currentTime = startTime
  }, [clip?.id])

  const handleTogglePlay = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      if (v.currentTime < startTime || v.currentTime >= endTime - 0.1) {
        v.currentTime = startTime
      }
      v.play().then(() => setPlaying(true)).catch(() => {})
    } else {
      v.pause()
      setPlaying(false)
    }
  }

  const handleSave = async () => {
    if (!clip) return
    if (endTime <= startTime + 1) {
      notify('End time must be at least 1 second after start time.', 'error')
      return
    }
    setSaving(true)
    try {
      const updated = await api.updateClip(clip.id, {
        title: title.trim() || clip.title,
        category,
        description,
        start_time: startTime,
        end_time: endTime,
        aspect_ratio: aspectRatio,
        crop_mode: cropMode,
        crop_x_offset: cropX,
        crop_y_offset: cropY,
        crop_zoom: cropZoom,
        caption_style: captionStyle,
        caption_config_json: captionConfig,
        words_override_json: words,
      })
      setClip(updated)
      notify('Changes saved to database.', 'success')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleRedetectFace = async () => {
    if (!clip) return
    setDetectingFace(true)
    try {
      const updated = await api.redetectFace(clip.id)
      setClip(updated)
      setCropX(updated.crop_x_offset)
      setCropY(updated.crop_y_offset)
      setCropMode(updated.crop_mode)
      const count = updated.active_speaker_json?.face_count_max ?? 0
      notify(
        count > 0 ? `Detected ${count} face(s) — auto-framed to focus.` : 'No faces detected; centered framing applied.',
        'info',
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Face detection failed', 'error')
    } finally {
      setDetectingFace(false)
    }
  }

  const selectPreset = (styleKey: string) => {
    setCaptionStyle(styleKey)
    const p = presets[styleKey] || DEFAULT_PRESETS.bold_pop
    setCaptionConfig({ ...p })
  }

  // Active live caption line for current playhead
  const activeCaptionGroup = useMemo(() => {
    const relTime = Math.max(0, currentTime - startTime)
    const maxW = captionConfig.max_words_per_line || 4
    const groups: WordTiming[][] = []
    let cur: WordTiming[] = []
    for (const w of words) {
      if (cur.length > 0 && (cur.length >= maxW || w.start - cur[cur.length - 1].end > 0.7)) {
        groups.push(cur)
        cur = []
      }
      cur.push(w)
      if (/[.!?]$/.test(w.word) && cur.length >= 2) {
        groups.push(cur)
        cur = []
      }
    }
    if (cur.length) groups.push(cur)

    for (const g of groups) {
      const gStart = g[0].start
      const gEnd = Math.max(gStart + 0.3, g[g.length - 1].end)
      if (relTime >= gStart - 0.1 && relTime <= gEnd + 0.25) {
        return { words: g, relTime }
      }
    }
    return null
  }, [words, currentTime, startTime, captionConfig.max_words_per_line])

  if (loading) {
    return (
      <div className="flex h-72 items-center justify-center text-sm text-zinc-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-400" />
        Loading video editor...
      </div>
    )
  }

  if (!clip || !project) {
    return (
      <div className="py-16 text-center text-sm text-zinc-400">
        Clip not found. <Link to="/dashboard" className="text-indigo-400 underline">Back to Dashboard</Link>
      </div>
    )
  }

  const totalVideoDur = project.video?.duration_seconds || Math.max(endTime + 10, 60)
  const clipDuration = Math.max(0, endTime - startTime)

  const frameClass =
    aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-[460px] w-auto'
      : aspectRatio === '1:1'
        ? 'aspect-square max-h-[440px] w-auto'
        : 'aspect-video w-full max-w-[700px]'

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={`/projects/${project.id}/clips`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]"
            aria-label="Back to clips"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold text-white">{title}</h1>
            <div className="font-mono-code text-[11px] text-zinc-400">
              {formatTimecodeMs(startTime)} → {formatTimecodeMs(endTime)} ({formatDuration(clipDuration)}) · {aspectRatio}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={`/api/clips/${clip.id}/srt`}
            download
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.08]"
          >
            <FileText className="h-3.5 w-3.5" /> SRT
          </a>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white hover:bg-white/12 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Changes
          </button>
          <button
            type="button"
            onClick={async () => {
              await handleSave()
              setExportOpen(true)
            }}
            className="gradient-accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Export MP4
          </button>
        </div>
      </div>

      {/* Editor Split */}
      <div className="grid gap-5 lg:grid-cols-[1.35fr_0.9fr]">
        {/* Left: Preview Stage & Timeline */}
        <div className="space-y-4">
          <div className="surface-card flex flex-col items-center justify-center rounded-2xl bg-[#0b0b0e] p-5">
            {/* Aspect-ratio masked live video frame */}
            <div className={cn('relative overflow-hidden rounded-2xl border border-white/15 bg-black shadow-2xl', frameClass)}>
              {clip.preview_url ? (
                <video
                  ref={videoRef}
                  src={clip.preview_url}
                  className="h-full w-full object-cover"
                  style={{
                    objectPosition: `${cropX * 100}% ${cropY * 100}%`,
                    transform: `scale(${cropZoom})`,
                    transformOrigin: `${cropX * 100}% ${cropY * 100}%`,
                  }}
                  onTimeUpdate={(e) => {
                    const v = e.currentTarget
                    setCurrentTime(v.currentTime)
                    if (v.currentTime >= endTime) {
                      v.pause()
                      v.currentTime = startTime
                      setPlaying(false)
                    }
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onClick={handleTogglePlay}
                />
              ) : project.youtube_video_id ? (
                <iframe
                  title={clip.title}
                  src={`https://www.youtube.com/embed/${project.youtube_video_id}?start=${Math.floor(startTime)}&end=${Math.ceil(endTime)}`}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full"
                />
              ) : null}

              {/* Live synchronized caption overlay */}
              {activeCaptionGroup && (
                <div
                  className={cn(
                    'pointer-events-none absolute inset-x-4 flex justify-center text-center',
                    captionConfig.position === 'top'
                      ? 'top-[12%]'
                      : captionConfig.position === 'center'
                        ? 'top-1/2 -translate-y-1/2'
                        : 'bottom-[14%]',
                  )}
                >
                  <div
                    className={cn(
                      'inline-flex flex-wrap justify-center gap-x-1.5 gap-y-0.5 rounded-lg px-2.5 py-1 font-extrabold leading-tight',
                      captionConfig.uppercase && 'uppercase',
                    )}
                    style={{
                      fontSize: `${Math.max(13, Math.round((captionConfig.font_size || 52) * 0.34))}px`,
                      backgroundColor: captionConfig.show_background
                        ? `rgba(0,0,0,${captionConfig.background_opacity ?? 0.6})`
                        : 'transparent',
                      textShadow: captionConfig.show_background
                        ? 'none'
                        : '0 2px 6px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,1)',
                    }}
                  >
                    {activeCaptionGroup.words.map((w, i) => {
                      const isActive =
                        activeCaptionGroup.relTime >= w.start - 0.04 &&
                        activeCaptionGroup.relTime <= w.end + 0.08
                      return (
                        <span
                          key={`${i}-${w.word}`}
                          style={{
                            color: isActive
                              ? captionConfig.highlight_color || '#FACC15'
                              : captionConfig.text_color || '#FFFFFF',
                          }}
                        >
                          {w.word}
                        </span>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Subtle badge */}
              <span className="font-mono-code absolute left-2.5 top-2.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-zinc-200">
                {aspectRatio}
              </span>
            </div>

            {/* Playback bar */}
            <div className="mt-4 flex w-full max-w-lg items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-950 transition hover:bg-zinc-200"
                aria-label={playing ? 'Pause' : 'Play'}
              >
                {playing ? <Pause className="h-4 w-4 fill-zinc-950" /> : <Play className="ml-0.5 h-4 w-4 fill-zinc-950" />}
              </button>
              <span className="font-mono-code text-xs text-zinc-300">
                {formatTimecodeMs(currentTime)}
              </span>
              <div className="flex items-center gap-1.5">
                {(['9:16', '16:9', '1:1'] as const).map((ar) => (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => setAspectRatio(ar)}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-[11px] font-medium transition',
                      aspectRatio === ar
                        ? 'border-indigo-500 bg-indigo-500/20 text-white'
                        : 'border-white/10 text-zinc-400 hover:text-white',
                    )}
                  >
                    {ar}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Interactive Timeline & Trim Controls */}
          <div className="surface-card space-y-4 rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-white">
                <Scissors className="h-3.5 w-3.5 text-indigo-400" />
                Timeline & Trim Range
              </span>
              <span className="font-mono-code text-[11px] text-zinc-400">
                Clip length: {formatDuration(clipDuration)} / Source: {formatDuration(totalVideoDur)}
              </span>
            </div>

            {/* Visual Track */}
            <div
              className="relative h-12 w-full cursor-pointer overflow-hidden rounded-xl border border-white/10 bg-black/60"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
                const target = ratio * totalVideoDur
                if (videoRef.current) videoRef.current.currentTime = target
                setCurrentTime(target)
              }}
            >
              {/* Scene cut markers */}
              {(project.video?.scenes_json || []).map((sc, i) => (
                <div
                  key={i}
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/15"
                  style={{ left: `${(sc.timestamp / Math.max(totalVideoDur, 1)) * 100}%` }}
                />
              ))}

              {/* Active clip region */}
              <div
                className="pointer-events-none absolute top-1 bottom-1 rounded-lg border border-indigo-400/80 bg-indigo-500/25"
                style={{
                  left: `${(startTime / Math.max(totalVideoDur, 1)) * 100}%`,
                  width: `${Math.max(1, ((endTime - startTime) / Math.max(totalVideoDur, 1)) * 100)}%`,
                }}
              />

              {/* Playhead */}
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_white]"
                style={{ left: `${(currentTime / Math.max(totalVideoDur, 1)) * 100}%` }}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <label htmlFor="trim-start" className="text-zinc-400">Start Timestamp</label>
                  <span className="font-mono-code text-indigo-300">{formatTimecodeMs(startTime)}</span>
                </div>
                <input
                  id="trim-start"
                  type="range"
                  min={0}
                  max={Math.max(0, endTime - 2)}
                  step={0.1}
                  value={startTime}
                  onChange={(e) => {
                    const val = Number(e.target.value)
                    setStartTime(val)
                    if (videoRef.current) videoRef.current.currentTime = val
                  }}
                  className="studio-slider w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <label htmlFor="trim-end" className="text-zinc-400">End Timestamp</label>
                  <span className="font-mono-code text-indigo-300">{formatTimecodeMs(endTime)}</span>
                </div>
                <input
                  id="trim-end"
                  type="range"
                  min={Math.min(totalVideoDur, startTime + 2)}
                  max={totalVideoDur}
                  step={0.1}
                  value={endTime}
                  onChange={(e) => setEndTime(Number(e.target.value))}
                  className="studio-slider w-full"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: Inspector Tabs */}
        <div className="surface-card flex flex-col overflow-hidden rounded-2xl">
          <div className="grid grid-cols-3 border-b border-white/[0.07] bg-black/25 p-1">
            {[
              { id: 'captions', label: 'Captions', icon: Captions },
              { id: 'crop', label: 'Smart Crop', icon: Focus },
              { id: 'details', label: 'Details', icon: Sliders },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id as typeof activeTab)}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition',
                  activeTab === id ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-zinc-200',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {activeTab === 'captions' && (
              <>
                <div>
                  <div className="mb-2 text-xs font-medium text-zinc-300">Caption Style Presets</div>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(presets).map(([key, p]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => selectPreset(key)}
                        className={cn(
                          'rounded-xl border px-3 py-2.5 text-left transition',
                          captionStyle === key
                            ? 'border-indigo-500 bg-indigo-500/15'
                            : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20',
                        )}
                      >
                        <div className="text-xs font-semibold text-white">{p.name || key}</div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: p.highlight_color || '#FACC15' }}
                          />
                          <span className="text-[10px] text-zinc-500">{p.position || 'bottom'}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cap-pos" className="mb-1 block text-[11px] text-zinc-400">Position</label>
                    <select
                      id="cap-pos"
                      value={captionConfig.position || 'bottom'}
                      onChange={(e) =>
                        setCaptionConfig((prev) => ({
                          ...prev,
                          position: e.target.value as 'top' | 'center' | 'bottom',
                        }))
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#0d0d10] px-2.5 py-2 text-xs text-white"
                    >
                      <option value="top">Top</option>
                      <option value="center">Center</option>
                      <option value="bottom">Bottom</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cap-hl" className="mb-1 block text-[11px] text-zinc-400">Highlight Color</label>
                    <input
                      id="cap-hl"
                      type="color"
                      value={captionConfig.highlight_color || '#FACC15'}
                      onChange={(e) =>
                        setCaptionConfig((prev) => ({ ...prev, highlight_color: e.target.value }))
                      }
                      className="h-9 w-full cursor-pointer rounded-lg border border-white/10 bg-black/40 p-1"
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-zinc-400">Font Size</span>
                      <span className="font-mono-code text-zinc-300">{captionConfig.font_size || 54}px</span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={80}
                      value={captionConfig.font_size || 54}
                      onChange={(e) =>
                        setCaptionConfig((prev) => ({ ...prev, font_size: Number(e.target.value) }))
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                  <label className="flex items-center justify-between text-xs text-zinc-300">
                    <span>Uppercase text</span>
                    <input
                      type="checkbox"
                      checked={Boolean(captionConfig.uppercase)}
                      onChange={(e) =>
                        setCaptionConfig((prev) => ({ ...prev, uppercase: e.target.checked }))
                      }
                      className="h-4 w-4 rounded accent-indigo-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-zinc-300">
                    <span>Background pill box</span>
                    <input
                      type="checkbox"
                      checked={Boolean(captionConfig.show_background)}
                      onChange={(e) =>
                        setCaptionConfig((prev) => ({ ...prev, show_background: e.target.checked }))
                      }
                      className="h-4 w-4 rounded accent-indigo-500"
                    />
                  </label>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-300">Word-Level Caption Editor</span>
                    <span className="font-mono-code text-[10px] text-zinc-500">{words.length} words</span>
                  </div>
                  <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                    {words.length === 0 ? (
                      <p className="text-xs text-zinc-500">No word timings available for this clip.</p>
                    ) : (
                      words.map((w, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <span className="font-mono-code w-12 shrink-0 text-[10px] text-zinc-500">
                            {w.start.toFixed(1)}s
                          </span>
                          <input
                            type="text"
                            value={w.word}
                            onChange={(e) => {
                              const next = [...words]
                              next[idx] = { ...w, word: e.target.value }
                              setWords(next)
                            }}
                            className="flex-1 rounded-md border border-white/[0.07] bg-black/40 px-2 py-1 text-xs text-zinc-200 focus:border-indigo-500/60 focus:outline-none"
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}

            {activeTab === 'crop' && (
              <>
                <div className="space-y-2">
                  <div className="text-xs font-medium text-zinc-300">Framing Mode</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['auto_face', 'center', 'manual'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setCropMode(m)
                          if (m === 'center') {
                            setCropX(0.5)
                            setCropY(0.5)
                          }
                        }}
                        className={cn(
                          'rounded-xl border px-2.5 py-2 text-[11px] font-medium capitalize transition',
                          cropMode === m
                            ? 'border-indigo-500 bg-indigo-500/15 text-white'
                            : 'border-white/10 text-zinc-400 hover:text-white',
                        )}
                      >
                        {m.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={detectingFace}
                  onClick={handleRedetectFace}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 py-2.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-50"
                >
                  {detectingFace ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Focus className="h-3.5 w-3.5" />}
                  Re-detect Active Speaker Face (OpenCV)
                </button>

                <div className="space-y-4 pt-2">
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-zinc-400">Horizontal Focus (X)</span>
                      <span className="font-mono-code text-zinc-300">{Math.round(cropX * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={cropX}
                      onChange={(e) => {
                        setCropMode('manual')
                        setCropX(Number(e.target.value))
                      }}
                      className="studio-slider w-full"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-zinc-400">Vertical Focus (Y)</span>
                      <span className="font-mono-code text-zinc-300">{Math.round(cropY * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={cropY}
                      onChange={(e) => {
                        setCropMode('manual')
                        setCropY(Number(e.target.value))
                      }}
                      className="studio-slider w-full"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-zinc-400">Zoom</span>
                      <span className="font-mono-code text-zinc-300">{cropZoom.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={2.2}
                      step={0.05}
                      value={cropZoom}
                      onChange={(e) => setCropZoom(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                {clip.active_speaker_json && (
                  <div className="rounded-xl border border-white/[0.06] bg-black/30 p-3 text-[11px] text-zinc-400">
                    Layout detected:{' '}
                    <span className="font-medium text-zinc-200">{clip.active_speaker_json.layout || 'center'}</span> ·
                    Max faces:{' '}
                    <span className="font-mono-code text-zinc-200">
                      {clip.active_speaker_json.face_count_max ?? 0}
                    </span>
                  </div>
                )}
              </>
            )}

            {activeTab === 'details' && (
              <>
                <div>
                  <label htmlFor="clip-title-input" className="mb-1.5 block text-xs font-medium text-zinc-300">
                    Clip Title
                  </label>
                  <input
                    id="clip-title-input"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white focus:border-indigo-500/70 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="clip-cat-select" className="mb-1.5 block text-xs font-medium text-zinc-300">
                    Category
                  </label>
                  <select
                    id="clip-cat-select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#0d0d10] px-3 py-2.5 text-xs text-white"
                  >
                    {CLIP_CATEGORIES.filter((c) => c !== 'All Clips').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="clip-desc-input" className="mb-1.5 block text-xs font-medium text-zinc-300">
                    Description
                  </label>
                  <textarea
                    id="clip-desc-input"
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full resize-y rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs leading-relaxed text-white focus:border-indigo-500/70 focus:outline-none"
                  />
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-black/30 p-3.5 text-xs text-zinc-400">
                  <div className="mb-1 font-medium text-zinc-200">AI Selection Reason</div>
                  <p className="leading-relaxed">{clip.selection_reason}</p>
                  <div className="mt-2 font-mono-code text-[10px] text-indigo-300">
                    Engagement: {clip.engagement_score}/100 · Hook: {clip.hook_strength}/100
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        projectId={project.id}
        clipIds={[clip.id]}
        defaultAspectRatio={aspectRatio}
        defaultCaptionStyle={captionStyle}
      />
    </div>
  )
}
