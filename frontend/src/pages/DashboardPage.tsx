import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Download,
  Film,
  FolderOpen,
  Plus,
  Scissors,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { api } from '../lib/api'
import { formatDuration, formatRelativeDate } from '../lib/utils'
import type { DashboardStats } from '../types'
import { StatusBadge } from '../components/ui/StatusBadge'

export function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    api
      .getDashboardStats()
      .then(setStats)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load dashboard'))
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Welcome back</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Analyze long-form videos, review AI-scored clips, and export studio-ready shorts.
          </p>
        </div>
        <Link
          to="/create"
          className="gradient-accent-btn inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-white transition"
        >
          <Plus className="h-4 w-4" />
          Create New Project
        </Link>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Videos Analyzed',
            value: stats?.total_videos_analyzed ?? 0,
            sub: `${stats?.total_projects ?? 0} total projects`,
            icon: Film,
          },
          {
            label: 'Clips Generated',
            value: stats?.total_clips_generated ?? 0,
            sub: 'Real FFmpeg-ready moments',
            icon: Scissors,
          },
          {
            label: 'Avg Engagement Score',
            value: stats && stats.avg_engagement_score > 0 ? `${stats.avg_engagement_score}` : '—',
            sub: 'Out of 100 scale',
            icon: TrendingUp,
          },
          {
            label: 'Exports Completed',
            value: stats?.total_exports ?? 0,
            sub: 'MP4 & ZIP archives',
            icon: Download,
          },
        ].map(({ label, value, sub, icon: Icon }) => (
          <div key={label} className="surface-card rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">{label}</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.04] text-indigo-300">
                <Icon className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 text-2xl font-semibold tracking-tight text-white">
              {loading ? <span className="inline-block h-7 w-12 animate-pulse rounded bg-white/10" /> : value}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">{sub}</div>
          </div>
        ))}
      </div>

      {/* Main grid */}
      <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
        {/* Recent Projects */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Projects</h2>
            <Link
              to="/library"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 transition hover:text-white"
            >
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl border border-white/[0.05] bg-white/[0.02]" />
              ))}
            </div>
          ) : !stats || stats.recent_projects.length === 0 ? (
            <div className="surface-card flex flex-col items-center justify-center rounded-2xl border-dashed px-6 py-14 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-300">
                <FolderOpen className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-semibold text-white">No projects yet</h3>
              <p className="mt-1 max-w-xs text-xs text-zinc-400">
                Upload your first podcast or long-form video to run real Whisper transcription and generate clips.
              </p>
              <Link
                to="/create"
                className="gradient-accent-btn mt-5 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Create Project
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {stats.recent_projects.map((p) => {
                const target =
                  p.status === 'completed'
                    ? `/projects/${p.id}/clips`
                    : p.status === 'analyzing'
                      ? `/projects/${p.id}/analysis`
                      : `/create?projectId=${p.id}`
                return (
                  <Link
                    key={p.id}
                    to={target}
                    className="surface-card group flex items-center gap-4 rounded-2xl p-3.5"
                  >
                    <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl bg-zinc-900">
                      {p.video?.thumbnail_url ? (
                        <img
                          src={p.video.thumbnail_url}
                          alt={p.title}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <Film className="h-5 w-5" />
                        </div>
                      )}
                      {p.video?.duration_seconds ? (
                        <span className="font-mono-code absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] text-zinc-200">
                          {formatDuration(p.video.duration_seconds)}
                        </span>
                      ) : null}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-sm font-medium text-white group-hover:text-indigo-300">
                          {p.title}
                        </h3>
                        <StatusBadge status={p.status} />
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                        <span>{p.clip_count} clips</span>
                        <span>·</span>
                        <span>{formatRelativeDate(p.updated_at)}</span>
                        {p.analysis_engine && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 text-indigo-300/80">
                              <Sparkles className="h-3 w-3" />
                              {p.analysis_engine === 'llm' ? p.llm_provider_used || 'LLM' : 'Local Rule Engine'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          )}
        </section>

        {/* Processing History */}
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-white">Processing History</h2>
          <div className="surface-card rounded-2xl p-4">
            {!stats || stats.recent_jobs.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                Background transcription and export jobs will appear here.
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {stats.recent_jobs.map((job) => (
                  <li key={job.id} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium capitalize text-zinc-200">
                        {job.job_type} · {job.stage.replace(/_/g, ' ')}
                      </span>
                      <StatusBadge status={job.status} />
                    </div>
                    <p className="mt-1 truncate text-[11px] text-zinc-400">{job.message}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className="h-full rounded-full bg-indigo-500 transition-all"
                          style={{ width: `${job.progress_percent}%` }}
                        />
                      </div>
                      <span className="font-mono-code text-[10px] text-zinc-500">{job.progress_percent}%</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
