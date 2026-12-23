import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  AudioWaveform,
  Captions,
  Check,
  Film,
  Focus,
  Layers,
  Play,
  Scissors,
  Sparkles,
  Upload,
  Zap,
} from 'lucide-react'

const FEATURES = [
  {
    icon: AudioWaveform,
    title: 'Whisper Word-Level Transcription',
    description:
      'Accurate local speech-to-text powered by faster-whisper with VAD silence filtering and precise word timestamps.',
  },
  {
    icon: Sparkles,
    title: 'Context-Aware Moment Detection',
    description:
      'LLM analysis (Gemini, OpenAI, Anthropic, or Ollama) finds complete, high-retention hooks with engagement scoring.',
  },
  {
    icon: Focus,
    title: 'Active Speaker Smart Framing',
    description:
      'OpenCV face detection and acoustic speaker diarization keep the speaking person centered in 9:16 vertical cuts.',
  },
  {
    icon: Captions,
    title: 'Dynamic Highlighted Captions',
    description:
      'Five studio subtitle styles burned cleanly via FFmpeg ASS rendering with word-by-word karaoke highlights.',
  },
  {
    icon: Film,
    title: 'True FFmpeg Export Engine',
    description:
      'Real H.264 MP4 rendering in 9:16, 16:9, and 1:1 up to 4K resolution, with single or bulk ZIP downloads.',
  },
  {
    icon: Layers,
    title: 'Precision Timeline Editor',
    description:
      'Trim start/end timestamps, refine captions, inspect hook strength, and customize framing before exporting.',
  },
]

const WORKFLOW = [
  { step: '01', title: 'Upload or inspect URL', desc: 'Drop an authorized video or inspect official YouTube metadata.' },
  { step: '02', title: 'AI transcription', desc: 'Extract audio and generate word-timed transcripts with speakers.' },
  { step: '03', title: 'Best moment ranking', desc: 'Score hooks, completeness, emotion, and educational value.' },
  { step: '04', title: 'Edit & export MP4s', desc: 'Trim, style captions, reframe 9:16, and download ready-to-post shorts.' },
]

export function LandingPage() {
  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#09090b]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/25">
              <Scissors className="h-4 w-4 text-white" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">
              ClipGenius <span className="text-indigo-400">AI</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-xs font-medium text-zinc-400 md:flex">
            <a href="#how-it-works" className="transition hover:text-white">How it works</a>
            <a href="#features" className="transition hover:text-white">Features</a>
            <a href="#preview" className="transition hover:text-white">Studio</a>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              to="/dashboard"
              className="hidden text-xs font-medium text-zinc-300 transition hover:text-white sm:inline-block"
            >
              Dashboard
            </Link>
            <Link
              to="/create"
              className="gradient-accent-btn inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition"
            >
              Get Started
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-white/[0.06]">
        <div className="bg-grid-subtle pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" />
        <div className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[760px] -translate-x-1/2 rounded-full bg-indigo-600/18 blur-[120px]" />

        <div className="relative mx-auto max-w-5xl px-6 pb-20 pt-24 text-center sm:pt-28">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium text-indigo-200"
          >
            <Zap className="h-3 w-3 text-indigo-400" />
            Built with Whisper, FastAPI & FFmpeg — Zero Mock Processing
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.05 }}
            className="gradient-text mx-auto max-w-4xl text-4xl font-bold tracking-tight sm:text-6xl sm:leading-[1.08]"
          >
            Turn long-form podcasts into viral vertical clips in minutes.
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.12 }}
            className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg"
          >
            ClipGenius AI transcribes every word, detects speaker turns and compelling hooks, reframes faces to 9:16,
            adds highlighted captions, and exports real MP4 shorts ready for YouTube Shorts and Reels.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.18 }}
            className="mt-9 flex flex-wrap items-center justify-center gap-3.5"
          >
            <Link
              to="/create"
              className="gradient-accent-btn inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white transition"
            >
              <Upload className="h-4 w-4" />
              Create New Project
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl border border-white/12 bg-white/[0.03] px-6 py-3 text-sm font-medium text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.06]"
            >
              <Play className="h-3.5 w-3.5" />
              Open Workspace
            </Link>
          </motion.div>

          {/* Studio Preview Mockup Frame */}
          <motion.div
            id="preview"
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.25 }}
            className="mx-auto mt-16 max-w-5xl rounded-2xl border border-white/10 bg-[#111114] p-2 shadow-2xl shadow-black/70"
          >
            <div className="flex items-center gap-1.5 border-b border-white/[0.06] px-4 py-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
              <span className="font-mono-code ml-3 text-[11px] text-zinc-500">clipgenius-studio / editor</span>
            </div>
            <div className="grid gap-4 p-5 md:grid-cols-[1.2fr_0.8fr]">
              <div className="flex flex-col justify-between rounded-xl border border-white/[0.07] bg-black/50 p-5 text-left">
                <div className="flex items-center justify-between">
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                    Real-Time Pipeline
                  </span>
                  <span className="font-mono-code text-[11px] text-zinc-500">9:16 · 1080×1920</span>
                </div>
                <div className="my-8 space-y-2.5">
                  {[
                    ['FFmpeg Audio Extraction', '16kHz PCM WAV', '100%'],
                    ['Whisper Speech Transcription', 'Word-level timestamps', '100%'],
                    ['Moment & Hook Scoring', 'Complete sentences, zero overlaps', '100%'],
                    ['OpenCV Face Framing', 'Auto active-speaker focus', '100%'],
                  ].map(([title, sub, pct]) => (
                    <div
                      key={title}
                      className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.025] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                          <Check className="h-3 w-3" />
                        </span>
                        <div>
                          <div className="text-xs font-medium text-zinc-100">{title}</div>
                          <div className="text-[11px] text-zinc-500">{sub}</div>
                        </div>
                      </div>
                      <span className="font-mono-code text-[11px] text-emerald-400">{pct}</span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <span className="block h-full w-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400" />
                  </span>
                  <span className="font-mono-code text-zinc-300">Ready to Export</span>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.07] bg-gradient-to-b from-indigo-950/30 to-black/70 p-6">
                <div className="relative flex aspect-[9/16] w-44 flex-col justify-between overflow-hidden rounded-2xl border border-white/15 bg-zinc-950 p-3 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-semibold text-rose-300">
                      92 SCORE
                    </span>
                    <span className="font-mono-code rounded bg-black/70 px-1.5 py-0.5 text-[9px] text-zinc-300">
                      00:42
                    </span>
                  </div>
                  <div className="mx-auto my-auto flex h-16 w-16 items-center justify-center rounded-full border border-indigo-400/30 bg-indigo-500/15">
                    <Focus className="h-7 w-7 text-indigo-300" />
                  </div>
                  <div className="rounded-lg bg-black/70 p-2 text-center">
                    <p className="text-[11px] font-extrabold uppercase tracking-wide text-white">
                      The <span className="text-yellow-400">one habit</span> that changes everything
                    </p>
                  </div>
                </div>
                <p className="mt-4 text-[11px] text-zinc-500">Live 9:16 caption & smart-crop preview</p>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-6 py-20">
        <div className="mb-12 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-400">Workflow</p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            From raw episode to published clips
          </h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW.map((item) => (
            <div key={item.step} className="surface-card rounded-2xl p-5">
              <div className="font-mono-code text-xs font-semibold text-indigo-400">{item.step}</div>
              <h3 className="mt-3 text-sm font-semibold text-white">{item.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-t border-white/[0.06] bg-[#0b0b0e]/60">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <div className="mb-12 max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-400">Capabilities</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Production-grade AI video engineering
            </h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <div key={title} className="surface-card rounded-2xl p-6">
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/20 bg-indigo-500/10 text-indigo-300">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-semibold text-white">{title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer CTA */}
      <section className="mx-auto max-w-5xl px-6 py-20 text-center">
        <div className="rounded-3xl border border-white/10 bg-gradient-to-b from-indigo-950/35 to-[#111114] px-6 py-14">
          <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Start clipping your next podcast episode
          </h2>
          <p className="mx-auto mt-3 max-w-lg text-sm text-zinc-400">
            Upload any authorized MP4, MOV, MKV, or WebM video and generate ready-to-edit vertical shorts locally.
          </p>
          <div className="mt-7 flex justify-center gap-3">
            <Link
              to="/create"
              className="gradient-accent-btn inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white transition"
            >
              Launch Studio
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
        <p className="mt-8 text-xs text-zinc-600">
          ClipGenius AI · Respects platform terms & DRM. Process only videos you own or are authorized to edit.
        </p>
      </section>
    </div>
  )
}
