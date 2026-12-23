import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Download, Film, Loader2, Sparkles } from 'lucide-react'
import { api, openProjectWebSocket } from '../../lib/api'
import { formatBytes } from '../../lib/utils'
import type { CaptionConfig, ExportJob } from '../../types'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'

interface ExportModalProps {
  open: boolean
  onClose: () => void
  projectId: string
  clipIds: string[]
  defaultAspectRatio?: '9:16' | '16:9' | '1:1'
  defaultCaptionStyle?: string
  onExported?: (job: ExportJob) => void
}

export function ExportModal({
  open,
  onClose,
  projectId,
  clipIds,
  defaultAspectRatio = '9:16',
  defaultCaptionStyle = 'bold_pop',
  onExported,
}: ExportModalProps) {
  const { notify } = useToast()
  const [aspectRatio, setAspectRatio] = useState<'9:16' | '16:9' | '1:1'>(defaultAspectRatio)
  const [resolution, setResolution] = useState<'720p' | '1080p' | '4k'>('1080p')
  const [captionStyle, setCaptionStyle] = useState(defaultCaptionStyle)
  const [burnCaptions, setBurnCaptions] = useState(true)
  const [presets, setPresets] = useState<Record<string, CaptionConfig>>({})
  const [job, setJob] = useState<ExportJob | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setAspectRatio(defaultAspectRatio)
  }, [defaultAspectRatio])

  useEffect(() => {
    setCaptionStyle(defaultCaptionStyle)
  }, [defaultCaptionStyle])

  useEffect(() => {
    if (!open) return
    setJob(null)
    api.getCaptionPresets().then((res) => setPresets(res.presets)).catch(() => {})
  }, [open])

  useEffect(() => {
    if (!job || job.status === 'completed' || job.status === 'failed') return
    const ws = openProjectWebSocket(projectId, (evt) => {
      if (evt.type === 'export_progress' && evt.export_id === job.id) {
        api.getExportJob(job.id).then((updated) => {
          setJob(updated)
          if (updated.status === 'completed') {
            notify('Export ready to download!', 'success')
            onExported?.(updated)
          }
        }).catch(() => {})
      }
    })
    const timer = setInterval(() => {
      api.getExportJob(job.id).then((updated) => {
        setJob(updated)
        if (updated.status === 'completed') {
          notify('Export ready to download!', 'success')
          onExported?.(updated)
        }
      }).catch(() => {})
    }, 1500)
    return () => {
      ws.close()
      clearInterval(timer)
    }
  }, [job?.id, job?.status, projectId, notify, onExported])

  const handleStartExport = async () => {
    setSubmitting(true)
    try {
      const created = await api.createExport(projectId, {
        clip_ids: clipIds,
        aspect_ratio: aspectRatio,
        resolution,
        caption_style: captionStyle,
        burn_captions: burnCaptions,
        bundle_zip: clipIds.length > 1,
      })
      setJob(created)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export failed to start', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={clipIds.length > 1 ? `Export ${clipIds.length} Clips (ZIP Bundle)` : 'Export Clip (MP4)'}
      description="Render with FFmpeg using your selected framing, resolution, and burned-in captions."
      maxWidthClass="max-w-lg"
    >
      {job ? (
        <div className="space-y-5 py-2">
          <div className="flex items-center gap-3">
            {job.status === 'completed' ? (
              <CheckCircle2 className="h-6 w-6 text-emerald-400" />
            ) : job.status === 'failed' ? (
              <Film className="h-6 w-6 text-rose-400" />
            ) : (
              <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white">
                {job.status === 'completed'
                  ? 'Render Complete'
                  : job.status === 'failed'
                    ? 'Render Failed'
                    : 'Rendering with FFmpeg...'}
              </div>
              <div className="truncate text-xs text-zinc-400">{job.message}</div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-all ${
                  job.status === 'failed' ? 'bg-rose-500' : job.status === 'completed' ? 'bg-emerald-500' : 'bg-indigo-500'
                }`}
                style={{ width: `${job.progress_percent}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-zinc-500">
              <span>{job.aspect_ratio} · {job.resolution}</span>
              <span className="font-mono-code">{job.progress_percent}%</span>
            </div>
          </div>

          {job.error_message && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {job.error_message}
            </div>
          )}

          {job.status === 'completed' && job.download_url && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5">
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-emerald-100">{job.output_filename}</div>
                <div className="text-[11px] text-emerald-300/80">{formatBytes(job.file_size_bytes)}</div>
              </div>
              <a
                href={job.download_url}
                download
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </div>
          )}

          <div className="flex justify-between pt-2">
            <Link to={`/projects/${projectId}/clips`} onClick={onClose} className="text-xs text-zinc-400 hover:text-white">
              Back to Clips
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 bg-white/[0.05] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
            >
              Close
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="mb-2 text-xs font-medium text-zinc-300">Aspect Ratio</div>
            <div className="grid grid-cols-3 gap-2">
              {(['9:16', '16:9', '1:1'] as const).map((ar) => (
                <button
                  key={ar}
                  type="button"
                  onClick={() => setAspectRatio(ar)}
                  className={`rounded-xl border px-3 py-2.5 text-center transition ${
                    aspectRatio === ar
                      ? 'border-indigo-500 bg-indigo-500/15 text-white'
                      : 'border-white/10 bg-white/[0.02] text-zinc-400 hover:border-white/20'
                  }`}
                >
                  <div className="text-xs font-semibold">{ar}</div>
                  <div className="text-[10px] text-zinc-500">
                    {ar === '9:16' ? 'Shorts/Reels' : ar === '16:9' ? 'YouTube' : 'Square'}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-zinc-300">Resolution</div>
            <div className="grid grid-cols-3 gap-2">
              {(['720p', '1080p', '4k'] as const).map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => setResolution(res)}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    resolution === res
                      ? 'border-indigo-500 bg-indigo-500/15 text-white'
                      : 'border-white/10 bg-white/[0.02] text-zinc-400 hover:border-white/20'
                  }`}
                >
                  {res.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-white/[0.07] bg-black/30 p-3.5">
            <label className="flex cursor-pointer items-center justify-between text-xs font-medium text-zinc-200">
              <span className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                Burn-in automatic captions
              </span>
              <input
                type="checkbox"
                checked={burnCaptions}
                onChange={(e) => setBurnCaptions(e.target.checked)}
                className="h-4 w-4 rounded accent-indigo-500"
              />
            </label>

            {burnCaptions && (
              <div>
                <label htmlFor="export-cap-style" className="mb-1 block text-[11px] text-zinc-400">
                  Caption Style Preset
                </label>
                <select
                  id="export-cap-style"
                  value={captionStyle}
                  onChange={(e) => setCaptionStyle(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0d0d10] px-3 py-2 text-xs text-white"
                >
                  {Object.keys(presets).length > 0 ? (
                    Object.entries(presets).map(([key, cfg]) => (
                      <option key={key} value={key}>
                        {cfg.name || key}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="bold_pop">Bold Pop</option>
                      <option value="neon_glow">Neon Glow</option>
                      <option value="podcast_box">Podcast Pill</option>
                      <option value="clean_minimal">Clean Minimal</option>
                      <option value="viral_impact">Viral Impact</option>
                    </>
                  )}
                </select>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting || clipIds.length === 0}
              onClick={handleStartExport}
              className="gradient-accent-btn inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Start Export
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
