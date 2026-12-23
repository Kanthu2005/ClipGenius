import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatTimecode(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const hrs = Math.floor(s / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const secs = Math.floor(s % 60)
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function formatTimecodeMs(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const mins = Math.floor(s / 60)
  const secs = Math.floor(s % 60)
  const tenths = Math.floor((s - Math.floor(s)) * 10)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const r = s % 60
  return r > 0 ? `${m}m ${r}s` : `${m}m`
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let val = bytes
  let idx = 0
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx++
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso)
  const diffMs = Date.now() - date.getTime()
  const mins = Math.floor(diffMs / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d ago`
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function scoreColor(score: number): string {
  if (score >= 85) return 'text-emerald-400'
  if (score >= 70) return 'text-indigo-300'
  if (score >= 55) return 'text-amber-300'
  return 'text-zinc-400'
}

export function categoryBadgeClass(category: string): string {
  switch (category) {
    case 'Viral Moments':
      return 'bg-rose-500/12 text-rose-300 border-rose-500/25'
    case 'Funny':
      return 'bg-amber-500/12 text-amber-300 border-amber-500/25'
    case 'Educational':
      return 'bg-cyan-500/12 text-cyan-300 border-cyan-500/25'
    case 'Motivational':
      return 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25'
    case 'Emotional':
      return 'bg-purple-500/12 text-purple-300 border-purple-500/25'
    case 'Interesting Discussions':
      return 'bg-indigo-500/12 text-indigo-300 border-indigo-500/25'
    default:
      return 'bg-zinc-500/12 text-zinc-300 border-zinc-500/25'
  }
}
