import { AlertTriangle, CheckCircle2, Clock, Loader2, Upload, Sparkles } from 'lucide-react'
import { cn } from '../../lib/utils'

const STATUS_MAP: Record<
  string,
  { label: string; cls: string; icon: typeof CheckCircle2; spin?: boolean }
> = {
  completed: {
    label: 'Completed',
    cls: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
    icon: CheckCircle2,
  },
  analyzing: {
    label: 'Analyzing',
    cls: 'border-indigo-500/30 bg-indigo-500/12 text-indigo-300',
    icon: Loader2,
    spin: true,
  },
  running: {
    label: 'Running',
    cls: 'border-indigo-500/30 bg-indigo-500/12 text-indigo-300',
    icon: Loader2,
    spin: true,
  },
  queued: {
    label: 'Queued',
    cls: 'border-zinc-500/25 bg-zinc-500/10 text-zinc-300',
    icon: Clock,
  },
  uploaded: {
    label: 'Ready to analyze',
    cls: 'border-cyan-500/25 bg-cyan-500/10 text-cyan-300',
    icon: Sparkles,
  },
  awaiting_upload: {
    label: 'Upload needed',
    cls: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
    icon: Upload,
  },
  draft: {
    label: 'Draft',
    cls: 'border-zinc-500/25 bg-zinc-500/10 text-zinc-300',
    icon: Clock,
  },
  failed: {
    label: 'Failed',
    cls: 'border-rose-500/25 bg-rose-500/10 text-rose-300',
    icon: AlertTriangle,
  },
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const cfg = STATUS_MAP[status] || STATUS_MAP.draft
  const Icon = cfg.icon
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
        cfg.cls,
        className,
      )}
    >
      <Icon className={cn('h-3 w-3', cfg.spin && 'animate-spin')} />
      {cfg.label}
    </span>
  )
}
