import { AlertTriangle, CheckCircle2, Cpu, Database, Film, KeyRound, Radio, Terminal, XCircle } from 'lucide-react'
import type { SystemStatus } from '../../types'
import { Modal } from '../ui/Modal'

interface SystemStatusModalProps {
  open: boolean
  onClose: () => void
  status: SystemStatus | null
  onRefresh: () => void
}

function StatusRow({
  icon: Icon,
  label,
  detail,
  ok,
  warn,
}: {
  icon: typeof Database
  label: string
  detail: string
  ok: boolean
  warn?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-300">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-medium text-zinc-100">{label}</div>
          <div className="truncate text-[11px] text-zinc-400">{detail}</div>
        </div>
      </div>
      {ok ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
          <CheckCircle2 className="h-3 w-3" /> Active
        </span>
      ) : warn ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
          <AlertTriangle className="h-3 w-3" /> Fallback
        </span>
      ) : (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300">
          <XCircle className="h-3 w-3" /> Missing
        </span>
      )}
    </div>
  )
}

export function SystemStatusModal({ open, onClose, status, onRefresh }: SystemStatusModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="System Diagnostics & AI Setup"
      description="Live status of local processing engines, database, queue, and LLM API keys."
      maxWidthClass="max-w-2xl"
    >
      {!status ? (
        <div className="py-8 text-center text-sm text-zinc-400">Checking backend services...</div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <StatusRow
              icon={Film}
              label="FFmpeg Video Engine"
              detail={status.ffmpeg_version || 'Not found on PATH'}
              ok={status.ffmpeg_available}
            />
            <StatusRow
              icon={Cpu}
              label="Whisper Transcription"
              detail={`faster-whisper (${status.whisper_model} / ${status.whisper_device})`}
              ok={status.whisper_available}
            />
            <StatusRow
              icon={Database}
              label="Database"
              detail={
                status.database_engine === 'postgresql'
                  ? 'PostgreSQL connected'
                  : 'SQLite dev fallback active'
              }
              ok={status.database_connected && status.database_engine === 'postgresql'}
              warn={status.database_connected && status.database_engine === 'sqlite'}
            />
            <StatusRow
              icon={Radio}
              label="Redis / Celery Queue"
              detail={
                status.redis_connected
                  ? status.celery_enabled
                    ? 'Celery broker connected'
                    : 'Redis live (thread mode)'
                  : 'Offline (thread mode)'
              }
              ok={status.redis_connected}
              warn={!status.redis_connected}
            />
            <StatusRow
              icon={KeyRound}
              label="AI Moment Detection LLM"
              detail={
                status.active_llm_provider
                  ? `Provider: ${status.active_llm_provider}`
                  : 'No API key — Local Rule Engine active'
              }
              ok={Boolean(status.active_llm_provider)}
              warn={!status.active_llm_provider}
            />
            <StatusRow
              icon={KeyRound}
              label="YouTube Data API v3"
              detail={status.youtube_api_configured ? 'Configured' : 'Using public oEmbed metadata'}
              ok={status.youtube_api_configured}
              warn={!status.youtube_api_configured}
            />
          </div>

          {status.setup_notes.length > 0 && (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" /> Configuration Notes
              </div>
              <ul className="space-y-1.5 text-xs leading-relaxed text-amber-100/80">
                {status.setup_notes.map((note, idx) => (
                  <li key={idx}>• {note}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-xl border border-white/[0.07] bg-black/40 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-200">
              <Terminal className="h-3.5 w-3.5 text-indigo-400" /> Configure Keys in{' '}
              <code className="font-mono-code rounded bg-white/10 px-1.5 py-0.5 text-[11px]">backend/.env</code>
            </div>
            <pre className="font-mono-code overflow-x-auto text-[11px] leading-relaxed text-zinc-400">{`# Optional — copy backend/.env.example to backend/.env
GEMINI_API_KEY="your-gemini-key"
OPENAI_API_KEY="your-openai-key"
ANTHROPIC_API_KEY="your-anthropic-key"
YOUTUBE_API_KEY="your-youtube-data-api-v3-key"
DATABASE_URL="postgresql+psycopg://postgres:PASSWORD@127.0.0.1:5432/clipgenius"`}</pre>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onRefresh}
              className="rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.08]"
            >
              Re-check status
            </button>
            <button
              type="button"
              onClick={onClose}
              className="gradient-accent-btn rounded-lg px-4 py-2 text-xs font-medium text-white transition"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
