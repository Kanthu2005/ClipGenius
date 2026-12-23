import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  CheckSquare,
  Download,
  Edit3,
  Film,
  Loader2,
  Play,
  Scissors,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react'
import { api } from '../lib/api'
import { categoryBadgeClass, cn, formatDuration, formatTimecode, scoreColor } from '../lib/utils'
import { CLIP_CATEGORIES, type Clip, type ProjectDetail } from '../types'
import { Modal } from '../components/ui/Modal'
import { ExportModal } from '../components/editor/ExportModal'
import { useToast } from '../components/ui/Toast'

export function ClipsPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const navigate = useNavigate()
  const { notify } = useToast()
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [category, setCategory] = useState<string>('All Clips')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [upgrading, setUpgrading] = useState(false)
  const [previewClip, setPreviewClip] = useState<Clip | null>(null)
  const [exportClipIds, setExportClipIds] = useState<string[] | null>(null)
  const previewVideoRef = useRef<HTMLVideoElement>(null)

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      const p = await api.getProject(projectId)
      setProject(p)
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!previewClip || !previewVideoRef.current) return
    const v = previewVideoRef.current
    v.currentTime = previewClip.start_time
    v.play().catch(() => {})
  }, [previewClip])

  const filteredClips = useMemo(() => {
    if (!project) return []
    if (category === 'All Clips') return project.clips
    return project.clips.filter((c) => c.category === category)
  }, [project, category])

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAllVisible = () => {
    if (selectedIds.size === filteredClips.length && filteredClips.length > 0) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filteredClips.map((c) => c.id)))
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-zinc-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-400" />
        Loading generated clips...
      </div>
    )
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center text-sm text-zinc-400">
        Project not found. <Link to="/dashboard" className="text-indigo-400 underline">Back to Dashboard</Link>
      </div>
    )
  }

  const handleUpgradeWithAI = async () => {
    if (!projectId) return
    setUpgrading(true)
    try {
      await api.reanalyzeClips(projectId, { min_clips: 5, max_clips: 12, min_duration: 15, max_duration: 65 })
      notify('Re-ranking your best clips with Gemini AI...', 'info')
      navigate(`/projects/${projectId}/analysis`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to upgrade clips', 'error')
    } finally {
      setUpgrading(false)
    }
  }

  const hasLocalVideo = Boolean(project?.video)

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {!hasLocalVideo && project.youtube_video_id && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.08] px-4 py-3 text-xs text-indigo-100">
          <span>
            <strong>YouTube AI Analysis Mode:</strong> Preview any recommended moment below via the embedded YouTube player. Upload the authorized MP4 file to trim & export downloadable 9:16 shorts.
          </span>
          <Link
            to={`/create?projectId=${project.id}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-400"
          >
            <Upload className="h-3 w-3" /> Upload MP4
          </Link>
        </div>
      )}

      {project.analysis_engine === 'local_rules' && project.transcript_summary && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] px-4 py-3 text-xs text-amber-100">
          <span>
            These clips were scored by the basic <strong>Local Rule Engine</strong> (likely due to a temporary LLM spike). Upgrade them with <strong>Gemini AI</strong> in seconds without re-transcribing.
          </span>
          <button
            type="button"
            disabled={upgrading}
            onClick={handleUpgradeWithAI}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            <Sparkles className="h-3 w-3" /> {upgrading ? 'Upgrading...' : 'Upgrade with Gemini AI'}
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs text-zinc-400">
            <Link to={`/projects/${project.id}/analysis`} className="hover:text-white">
              Analysis
            </Link>
            <span>/</span>
            <span className="text-zinc-200">Generated Clips</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">{project.title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>{project.clips.length} recommended clips</span>
            {project.analysis_engine && (
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                <Sparkles className="h-3 w-3" />
                {project.analysis_engine === 'llm' ? project.llm_provider_used || 'AI LLM' : 'Local Rule Engine'}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleAllVisible}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.07]"
          >
            {selectedIds.size === filteredClips.length && filteredClips.length > 0 ? (
              <CheckSquare className="h-3.5 w-3.5 text-indigo-400" />
            ) : (
              <Square className="h-3.5 w-3.5" />
            )}
            {selectedIds.size > 0 ? `${selectedIds.size} selected` : 'Select all'}
          </button>

          <button
            type="button"
            disabled={project.clips.length === 0 || !hasLocalVideo}
            title={hasLocalVideo ? 'Export clips as MP4/ZIP' : 'Upload authorized MP4 to export'}
            onClick={() =>
              setExportClipIds(selectedIds.size > 0 ? Array.from(selectedIds) : project.clips.map((c) => c.id))
            }
            className="gradient-accent-btn inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            {selectedIds.size > 0 ? `Export ${selectedIds.size} Selected` : 'Export All Clips'}
          </button>
        </div>
      </div>

      {/* Category Filters */}
      <div className="flex flex-wrap gap-2">
        {CLIP_CATEGORIES.map((cat) => {
          const count =
            cat === 'All Clips'
              ? project.clips.length
              : project.clips.filter((c) => c.category === cat).length
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={cn(
                'rounded-full border px-3.5 py-1.5 text-xs font-medium transition',
                category === cat
                  ? 'border-indigo-500/60 bg-indigo-500/15 text-white'
                  : 'border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-white/20 hover:text-zinc-200',
              )}
            >
              {cat}
              <span className="ml-1.5 text-[10px] opacity-65">{count}</span>
            </button>
          )
        })}
      </div>

      {/* Grid */}
      {filteredClips.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl border-dashed py-16 text-center">
          <Scissors className="mb-3 h-8 w-8 text-zinc-600" />
          <p className="text-sm font-medium text-zinc-300">No clips match this category</p>
          <p className="mt-1 text-xs text-zinc-500">Try selecting "All Clips" or re-run analysis.</p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredClips.map((clip) => {
            const isChecked = selectedIds.has(clip.id)
            return (
              <article
                key={clip.id}
                className={cn(
                  'surface-card group flex flex-col overflow-hidden rounded-2xl',
                  isChecked && 'border-indigo-500/70 ring-1 ring-indigo-500/30',
                )}
              >
                {/* Thumbnail */}
                <div className="relative aspect-video overflow-hidden bg-zinc-950">
                  {clip.thumbnail_url ? (
                    <img
                      src={clip.thumbnail_url}
                      alt={clip.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-700">
                      <Film className="h-7 w-7" />
                    </div>
                  )}

                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30" />

                  <button
                    type="button"
                    aria-label={isChecked ? 'Deselect clip' : 'Select clip'}
                    onClick={() => toggleSelect(clip.id)}
                    className="absolute left-3 top-3 rounded-md bg-black/60 p-1 text-zinc-200 backdrop-blur transition hover:bg-black/80"
                  >
                    {isChecked ? (
                      <CheckSquare className="h-4 w-4 text-indigo-400" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>

                  <div className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-2.5 py-0.5 backdrop-blur">
                    <span className={cn('font-mono-code text-xs font-bold', scoreColor(clip.engagement_score))}>
                      {clip.engagement_score}
                    </span>
                    <span className="text-[10px] text-zinc-400">/100</span>
                  </div>

                  <button
                    type="button"
                    aria-label={`Preview ${clip.title}`}
                    onClick={() => setPreviewClip(clip)}
                    className="absolute inset-0 m-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white opacity-0 backdrop-blur transition group-hover:opacity-100 hover:scale-105"
                  >
                    <Play className="ml-0.5 h-4 w-4 fill-white" />
                  </button>

                  <div className="font-mono-code absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] text-zinc-200">
                    <span>
                      {formatTimecode(clip.start_time)} – {formatTimecode(clip.end_time)}
                    </span>
                    <span className="rounded bg-black/70 px-1.5 py-0.5">{formatDuration(clip.duration)}</span>
                  </div>
                </div>

                {/* Body */}
                <div className="flex flex-1 flex-col p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium',
                        categoryBadgeClass(clip.category),
                      )}
                    >
                      {clip.category}
                    </span>
                    {clip.is_exported && (
                      <span className="text-[10px] font-medium text-emerald-400">Exported</span>
                    )}
                  </div>

                  <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-white">{clip.title}</h3>
                  <p className="mt-1.5 line-clamp-2 flex-1 text-xs leading-relaxed text-zinc-400">
                    {clip.description}
                  </p>

                  <div className="mt-3 rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-1.5 text-[10px] text-zinc-400">
                    <span className="font-medium text-zinc-300">Hook:</span> {clip.hook_strength}/100 · {clip.aspect_ratio}
                  </div>

                  {/* Actions */}
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewClip(clip)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.08]"
                    >
                      <Play className="h-3 w-3" /> Preview
                    </button>
                    <Link
                      to={`/editor/${clip.id}`}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/12 px-2.5 py-2 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/20"
                    >
                      <Edit3 className="h-3 w-3" /> Edit
                    </Link>
                    <button
                      type="button"
                      disabled={!hasLocalVideo}
                      title={hasLocalVideo ? 'Export MP4' : 'Upload authorized MP4 to export'}
                      onClick={() => setExportClipIds([clip.id])}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-white px-2.5 py-2 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Download className="h-3 w-3" /> Export
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Preview Modal */}
      <Modal
        open={Boolean(previewClip)}
        onClose={() => setPreviewClip(null)}
        title={previewClip?.title || 'Clip Preview'}
        description={
          previewClip
            ? `${formatTimecode(previewClip.start_time)} – ${formatTimecode(previewClip.end_time)} · ${previewClip.category}`
            : ''
        }
        maxWidthClass="max-w-3xl"
      >
        {previewClip && (
          <div className="space-y-4">
            {previewClip.preview_url ? (
              <video
                ref={previewVideoRef}
                src={previewClip.preview_url}
                controls
                className="aspect-video w-full rounded-xl border border-white/10 bg-black"
                onTimeUpdate={(e) => {
                  const v = e.currentTarget
                  if (v.currentTime >= previewClip.end_time) {
                    v.pause()
                    v.currentTime = previewClip.start_time
                  }
                }}
              />
            ) : project.youtube_video_id ? (
              <iframe
                title={previewClip.title}
                src={`https://www.youtube.com/embed/${project.youtube_video_id}?start=${Math.floor(previewClip.start_time)}&end=${Math.ceil(previewClip.end_time)}&autoplay=1`}
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
                className="aspect-video w-full rounded-xl border border-white/10 bg-black"
              />
            ) : null}
            <div className="rounded-xl border border-white/[0.06] bg-black/30 p-3.5 text-xs leading-relaxed text-zinc-300">
              {previewClip.transcript_text}
            </div>
            <p className="text-[11px] text-zinc-500">{previewClip.selection_reason}</p>
            <div className="flex justify-end gap-2">
              <Link
                to={`/editor/${previewClip.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.05] px-4 py-2 text-xs font-medium text-white hover:bg-white/10"
              >
                <Edit3 className="h-3.5 w-3.5" /> Open in Editor
              </Link>
              <button
                type="button"
                onClick={() => {
                  const id = previewClip.id
                  setPreviewClip(null)
                  setExportClipIds([id])
                }}
                className="gradient-accent-btn inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" /> Export MP4
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Export Modal */}
      <ExportModal
        open={Boolean(exportClipIds && exportClipIds.length > 0)}
        onClose={() => setExportClipIds(null)}
        projectId={project.id}
        clipIds={exportClipIds || []}
        onExported={() => load()}
      />
    </div>
  )
}
