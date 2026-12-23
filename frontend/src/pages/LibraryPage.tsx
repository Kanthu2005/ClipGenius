import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, Film, FolderOpen, Plus, Search, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { formatDuration, formatRelativeDate } from '../lib/utils'
import type { ExportJob, Project } from '../types'
import { StatusBadge } from '../components/ui/StatusBadge'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'

export function LibraryPage() {
  const { notify } = useToast()
  const [projects, setProjects] = useState<Project[]>([])
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null)
  const [exportsModalProject, setExportsModalProject] = useState<Project | null>(null)
  const [exportJobs, setExportJobs] = useState<ExportJob[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await api.listProjects({ q: query || undefined, status: statusFilter })
      setProjects(list)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load projects', 'error')
    } finally {
      setLoading(false)
    }
  }, [query, statusFilter, notify])

  useEffect(() => {
    load()
  }, [load])

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    try {
      await api.deleteProject(deleteTarget.id)
      notify(`Deleted "${deleteTarget.title}"`, 'success')
      setDeleteTarget(null)
      load()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  const openExports = async (proj: Project) => {
    setExportsModalProject(proj)
    try {
      const jobs = await api.listExports(proj.id)
      setExportJobs(jobs)
    } catch {
      setExportJobs([])
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Projects Library</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Reopen past analyses, manage clips, download exported MP4s, or clean up old projects.
          </p>
        </div>
        <Link
          to="/create"
          className="gradient-accent-btn inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white"
        >
          <Plus className="h-4 w-4" />
          New Project
        </Link>
      </div>

      {/* Filters */}
      <search>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects by title..."
              className="w-full rounded-xl border border-white/10 bg-[#111114] py-2.5 pl-10 pr-4 text-xs text-white placeholder:text-zinc-500 focus:border-indigo-500/70 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter projects by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-white/10 bg-[#111114] px-3.5 py-2.5 text-xs text-zinc-200 focus:border-indigo-500/70 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="analyzing">Analyzing</option>
            <option value="uploaded">Ready to analyze</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </search>

      {/* Grid */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-56 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.02]" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl border-dashed py-16 text-center">
          <FolderOpen className="mb-3 h-8 w-8 text-zinc-600" />
          <p className="text-sm font-medium text-zinc-300">No projects found</p>
          <p className="mt-1 text-xs text-zinc-500">Create a project to start generating clips.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <article key={p.id} className="surface-card flex flex-col overflow-hidden rounded-2xl">
              <div className="relative aspect-video bg-zinc-950">
                {p.video?.thumbnail_url ? (
                  <img src={p.video.thumbnail_url} alt={p.title} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-700">
                    <Film className="h-8 w-8" />
                  </div>
                )}
                {p.video?.duration_seconds ? (
                  <span className="font-mono-code absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] text-zinc-200">
                    {formatDuration(p.video.duration_seconds)}
                  </span>
                ) : null}
                <div className="absolute left-2.5 top-2.5">
                  <StatusBadge status={p.status} />
                </div>
              </div>

              <div className="flex flex-1 flex-col p-4">
                <h3 className="truncate text-sm font-semibold text-white">{p.title}</h3>
                <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500">
                  <span>{p.clip_count} clips</span>
                  <span>·</span>
                  <span>{p.exported_count} exported</span>
                  <span>·</span>
                  <span>{formatRelativeDate(p.updated_at)}</span>
                </div>

                <div className="mt-4 flex items-center gap-2 pt-2 border-t border-white/[0.06]">
                  <Link
                    to={
                      p.status === 'completed'
                        ? `/projects/${p.id}/clips`
                        : p.status === 'analyzing'
                          ? `/projects/${p.id}/analysis`
                          : `/create?projectId=${p.id}`
                    }
                    className="flex-1 rounded-lg bg-white/[0.06] py-2 text-center text-xs font-medium text-white transition hover:bg-white/12"
                  >
                    Open
                  </Link>
                  <button
                    type="button"
                    aria-label="View downloads"
                    onClick={() => openExports(p)}
                    className="rounded-lg border border-white/10 p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete project"
                    onClick={() => setDeleteTarget(p)}
                    className="rounded-lg border border-white/10 p-2 text-zinc-400 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Confirm Delete Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this project?"
        description="This permanently deletes the project, uploaded video, transcript, clips, and exports."
        maxWidthClass="max-w-md"
      >
        <p className="text-xs text-zinc-300">
          Are you sure you want to delete <strong className="text-white">{deleteTarget?.title}</strong>?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setDeleteTarget(null)}
            className="rounded-lg border border-white/10 bg-white/[0.05] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmDelete}
            className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            Delete Project
          </button>
        </div>
      </Modal>

      {/* Downloads Modal */}
      <Modal
        open={Boolean(exportsModalProject)}
        onClose={() => setExportsModalProject(null)}
        title={`Exports — ${exportsModalProject?.title || ''}`}
        description="Download previously rendered MP4 clips and ZIP bundles."
        maxWidthClass="max-w-lg"
      >
        {exportJobs.length === 0 ? (
          <p className="py-6 text-center text-xs text-zinc-500">No exports rendered for this project yet.</p>
        ) : (
          <div className="space-y-2.5">
            {exportJobs.map((ej) => (
              <div
                key={ej.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-black/30 p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-white">
                    {ej.output_filename || `${ej.aspect_ratio} ${ej.resolution} export`}
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-500">
                    {ej.status} · {ej.aspect_ratio} · {ej.resolution} · {formatRelativeDate(ej.created_at)}
                  </div>
                </div>
                {ej.download_url ? (
                  <a
                    href={ej.download_url}
                    download
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <Download className="h-3 w-3" /> Download
                  </a>
                ) : (
                  <StatusBadge status={ej.status} />
                )}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  )
}
