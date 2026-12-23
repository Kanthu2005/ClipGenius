import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Scissors,
  Sparkles,
  Users,
} from 'lucide-react'
import { api, openProjectWebSocket } from '../lib/api'
import { cn, formatDuration, formatTimecode } from '../lib/utils'
import type { ProcessingJob, ProjectDetail, Transcript } from '../types'
import { StatusBadge } from '../components/ui/StatusBadge'
import { useToast } from '../components/ui/Toast'

const STAGES = [
  { key: 'audio_extraction', label: 'Audio Extraction', desc: 'FFmpeg 16kHz PCM stream' },
  { key: 'scene_detection', label: 'Scene Detection', desc: 'Visual cut boundary scan' },
  { key: 'transcription', label: 'Whisper Transcription', desc: 'Speech-to-text & word timings' },
  { key: 'speaker_diarization', label: 'Speaker Diarization', desc: 'Voice profile & turn clustering' },
  { key: 'ai_analysis', label: 'Moment Detection', desc: 'Hook & engagement ranking' },
  { key: 'clip_generation', label: 'Face Framing & Previews', desc: 'OpenCV focus & thumbnails' },
]

function stageIndex(stage: string): number {
  if (stage === 'completed') return STAGES.length
  const idx = STAGES.findIndex((s) => s.key === stage)
  return idx === -1 ? -1 : idx
}

export function AnalysisPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const { notify } = useToast()

  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [job, setJob] = useState<ProcessingJob | null>(null)
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [loading, setLoading] = useState(true)
  const [restarting, setRestarting] = useState(false)

  const refresh = useCallback(async () => {
    if (!projectId) return
    try {
      const [p, j, tx] = await Promise.all([
        api.getProject(projectId),
        api.getAnalysisStatus(projectId),
        api.getTranscript(projectId),
      ])
      setProject(p)
      setJob(j)
      setTranscript(tx)
    } catch {
      // handled silently on poll
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    if (!projectId) return
    const ws = openProjectWebSocket(projectId, (evt) => {
      if (evt.type === 'job_progress') {
        setJob((prev) => ({
          id: String(evt.job_id || prev?.id || ''),
          project_id: projectId,
          job_type: String(evt.job_type || 'analysis'),
          status: (evt.status as ProcessingJob['status']) || 'running',
          stage: String(evt.stage || 'queued'),
          progress_percent: Number(evt.progress_percent ?? 0),
          message: String(evt.message || ''),
          error_detail: evt.error_detail ? String(evt.error_detail) : null,
          metadata_json: (evt.metadata_json as Record<string, unknown>) || null,
          created_at: prev?.created_at || new Date().toISOString(),
        }))
        if (evt.status === 'completed' || evt.status === 'failed') {
          refresh()
        }
      }
    })
    return () => ws.close()
  }, [projectId, refresh])

  useEffect(() => {
    const isActive = job?.status === 'queued' || job?.status === 'running' || project?.status === 'analyzing'
    if (!isActive) return
    const interval = setInterval(refresh, 1800)
    return () => clearInterval(interval)
  }, [job?.status, project?.status, refresh])

  const handleRerun = async () => {
    if (!projectId) return
    setRestarting(true)
    try {
      const newJob = await api.startAnalysis(projectId, { engine: 'auto' })
      setJob(newJob)
      notify('Re-running full analysis pipeline...', 'info')
      refresh()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to start analysis', 'error')
    } finally {
      setRestarting(false)
    }
  }

  const handleRerankClips = async () => {
    if (!projectId) return
    setRestarting(true)
    try {
      const newJob = await api.reanalyzeClips(projectId, { min_clips: 5, max_clips: 12, min_duration: 15, max_duration: 65 })
      setJob(newJob)
      notify('Re-ranking best clips with Gemini AI (skipping transcription)...', 'info')
      refresh()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to re-rank clips', 'error')
    } finally {
      setRestarting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-zinc-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-400" />
        Loading analysis state...
      </div>
    )
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-[#111114] p-8 text-center">
        <p className="text-sm text-zinc-300">Project not found.</p>
        <Link to="/dashboard" className="mt-4 inline-block text-xs text-indigo-400 hover:underline">
          Return to Dashboard
        </Link>
      </div>
    )
  }

  const currentStageIdx = stageIndex(job?.stage || (project.status === 'completed' ? 'completed' : ''))
  const pct = job?.progress_percent ?? (project.status === 'completed' ? 100 : 0)

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2.5">
            <StatusBadge status={job?.status || project.status} />
            {project.analysis_engine && (
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
                <Sparkles className="h-3 w-3" />
                {project.analysis_engine === 'llm' ? project.llm_provider_used || 'LLM API' : 'Local Rule Engine'}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">{project.title}</h1>
          <p className="mt-1 text-xs text-zinc-400">
            {job?.message || project.status_message || 'Real-time transcription and moment detection pipeline'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {project.transcript_summary && project.video && (
            <button
              type="button"
              disabled={restarting || job?.status === 'running'}
              onClick={handleRerankClips}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3.5 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-45"
            >
              <Sparkles className={cn('h-3.5 w-3.5', restarting && 'animate-spin')} />
              Re-rank with AI
            </button>
          )}
          {(project.video || project.source_type === 'youtube') && (
            <button
              type="button"
              disabled={restarting || job?.status === 'running'}
              onClick={handleRerun}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-45"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', restarting && 'animate-spin')} />
              Re-analyze
            </button>
          )}
          {project.clips.length > 0 && (
            <Link
              to={`/projects/${project.id}/clips`}
              className="gradient-accent-btn inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition"
            >
              <Scissors className="h-3.5 w-3.5" />
              View {project.clips.length} Clips
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      {/* Error alert */}
      {(job?.status === 'failed' || project.error_message) && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div>
            <div className="font-semibold">Analysis Error</div>
            <p className="mt-0.5 text-xs text-rose-100/80">{job?.error_detail || project.error_message}</p>
          </div>
        </div>
      )}

      {/* Pipeline Progress Bar */}
      <div className="surface-card rounded-2xl p-6">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold text-white">Pipeline Progress</span>
          <span className="font-mono-code text-xs font-semibold text-indigo-300">{pct}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-500',
              job?.status === 'failed'
                ? 'bg-rose-500'
                : pct >= 100
                  ? 'bg-gradient-to-r from-emerald-500 to-cyan-400'
                  : 'bg-gradient-to-r from-indigo-500 to-violet-500',
            )}
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {STAGES.map((st, idx) => {
            const done = currentStageIdx > idx || project.status === 'completed'
            const active = currentStageIdx === idx && job?.status === 'running'
            return (
              <div
                key={st.key}
                className={cn(
                  'rounded-xl border px-3.5 py-3 transition',
                  done
                    ? 'border-emerald-500/25 bg-emerald-500/[0.06]'
                    : active
                      ? 'border-indigo-500/40 bg-indigo-500/[0.08]'
                      : 'border-white/[0.06] bg-white/[0.015]',
                )}
              >
                <div className="flex items-center gap-2">
                  {done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : active ? (
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                  ) : (
                    <Clock className="h-4 w-4 text-zinc-600" />
                  )}
                  <span className={cn('text-xs font-semibold', done || active ? 'text-white' : 'text-zinc-500')}>
                    {st.label}
                  </span>
                </div>
                <p className="mt-1 pl-6 text-[11px] text-zinc-500">{st.desc}</p>
              </div>
            )
          })}
        </div>
      </div>

      {/* Results grid */}
      <div className="grid gap-6 lg:grid-cols-[1fr_1.35fr]">
        {/* Speakers & Recommended Moments */}
        <div className="space-y-5">
          <div className="surface-card rounded-2xl p-5">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-white">
              <Users className="h-4 w-4 text-cyan-400" />
              Detected Speakers ({project.speakers.length})
            </div>
            {project.speakers.length === 0 ? (
              <p className="text-xs text-zinc-500">Speakers will appear after transcription completes.</p>
            ) : (
              <div className="space-y-2.5">
                {project.speakers.map((sp) => (
                  <div
                    key={sp.id}
                    className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-black/30 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="h-3 w-3 rounded-full" style={{ backgroundColor: sp.color_hex }} />
                      <div>
                        <div className="text-xs font-medium text-white">{sp.display_name}</div>
                        <div className="text-[10px] text-zinc-500">
                          {sp.segment_count} segments · Focus: {sp.face_position || 'center'}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono-code text-xs text-zinc-300">
                      {formatDuration(sp.total_speaking_seconds)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="surface-card rounded-2xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-white">
                <Sparkles className="h-4 w-4 text-indigo-400" />
                Top Identified Moments ({project.clips.length})
              </span>
              {project.clips.length > 0 && (
                <Link
                  to={`/projects/${project.id}/clips`}
                  className="text-[11px] font-medium text-indigo-400 hover:underline"
                >
                  Open gallery
                </Link>
              )}
            </div>
            {project.clips.length === 0 ? (
              <p className="text-xs text-zinc-500">Ranked clips will appear once moment detection finishes.</p>
            ) : (
              <div className="space-y-2.5">
                {project.clips.slice(0, 6).map((c) => (
                  <Link
                    key={c.id}
                    to={`/editor/${c.id}`}
                    className="block rounded-xl border border-white/[0.06] bg-black/30 p-3 transition hover:border-indigo-500/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-white">{c.title}</span>
                      <span className="font-mono-code shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        {c.engagement_score}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[10px] text-zinc-500">
                      <span className="font-mono-code">
                        {formatTimecode(c.start_time)} – {formatTimecode(c.end_time)}
                      </span>
                      <span>·</span>
                      <span>{c.category}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Full Transcript Viewer */}
        <div className="surface-card flex flex-col rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Timestamped Transcript</span>
            {transcript && (
              <span className="font-mono-code text-[11px] text-zinc-500">
                {transcript.word_count} words · {transcript.language.toUpperCase()} · {transcript.provider}
              </span>
            )}
          </div>

          {!transcript ? (
            <div className="flex flex-1 items-center justify-center py-16 text-xs text-zinc-500">
              {job?.status === 'running' ? 'Generating transcript with Whisper...' : 'No transcript generated yet.'}
            </div>
          ) : (
            <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
              {transcript.segments.map((seg) => (
                <div key={seg.id} className="rounded-xl border border-white/[0.04] bg-white/[0.015] p-3">
                  <div className="mb-1 flex items-center gap-2 text-[10px]">
                    <span className="font-mono-code rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-300">
                      {formatTimecode(seg.start_time)}
                    </span>
                    <span className="font-medium text-zinc-400">{seg.speaker_label}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-200">{seg.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
