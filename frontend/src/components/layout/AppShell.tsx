import React, { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import {
  FolderKanban,
  LayoutDashboard,
  Menu,
  Plus,
  Scissors,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react'
import { api } from '../../lib/api'
import { cn } from '../../lib/utils'
import type { SystemStatus } from '../../types'
import { SystemStatusModal } from '../settings/SystemStatusModal'

interface AppShellProps {
  children: React.ReactNode
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/create', label: 'Create Project', icon: Plus },
  { to: '/library', label: 'Projects Library', icon: FolderKanban },
]

export function AppShell({ children }: AppShellProps) {
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [statusOpen, setStatusOpen] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const location = useLocation()

  const loadStatus = () => {
    api.getSystemStatus().then(setStatus).catch(() => {})
  }

  useEffect(() => {
    loadStatus()
  }, [])

  useEffect(() => {
    setMobileNav(false)
  }, [location.pathname])

  const allReady = status?.ffmpeg_available && status?.whisper_available && status?.database_connected

  return (
    <div className="flex min-h-screen bg-[#09090b] text-zinc-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-white/[0.06] bg-[#0b0b0e] lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-white/[0.06] px-5">
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/25">
              <Scissors className="h-4 w-4 text-white" />
            </div>
            <div>
              <span className="text-sm font-semibold tracking-tight text-white">ClipGenius</span>
              <span className="ml-1 rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                AI
              </span>
            </div>
          </Link>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Main navigation">
          <div className="px-3 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Workspace
          </div>
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition',
                  isActive
                    ? 'bg-white/[0.08] text-white shadow-sm'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200',
                )
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="space-y-2 border-t border-white/[0.06] p-3">
          <button
            type="button"
            onClick={() => setStatusOpen(true)}
            className="flex w-full items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 text-left transition hover:border-white/15 hover:bg-white/[0.04]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={cn(
                  'h-2 w-2 shrink-0 rounded-full',
                  allReady ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]' : 'bg-amber-400',
                )}
              />
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-zinc-200">
                  {status?.active_llm_provider ? `LLM: ${status.active_llm_provider}` : 'Local Rule Engine'}
                </div>
                <div className="truncate text-[10px] text-zinc-500">
                  {status
                    ? `${status.database_engine} · Whisper ${status.whisper_model}`
                    : 'Checking services...'}
                </div>
              </div>
            </div>
            <Settings2 className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNav && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setMobileNav(false)} />
          <aside className="relative flex h-full w-64 flex-col border-r border-white/10 bg-[#0b0b0e] p-4">
            <div className="mb-6 flex items-center justify-between">
              <Link to="/" className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600">
                  <Scissors className="h-3.5 w-3.5 text-white" />
                </div>
                <span className="text-sm font-semibold text-white">ClipGenius AI</span>
              </Link>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNav(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="space-y-1">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium',
                      isActive ? 'bg-white/10 text-white' : 'text-zinc-400 hover:bg-white/5',
                    )
                  }
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </NavLink>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[0.06] bg-[#09090b]/85 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileNav(true)}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden items-center gap-2 text-xs text-zinc-400 sm:flex">
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
              <span>AI Video Repurposing Studio</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setStatusOpen(true)}
              className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-white/20 hover:text-white"
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  allReady ? 'bg-emerald-400' : 'bg-amber-400',
                )}
              />
              <span>System Status</span>
            </button>
            <Link
              to="/create"
              className="gradient-accent-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium text-white transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Project</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 overflow-x-clip px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>

      <SystemStatusModal
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        status={status}
        onRefresh={loadStatus}
      />
    </div>
  )
}
