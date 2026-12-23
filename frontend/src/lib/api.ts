import type {
  CaptionConfig,
  Clip,
  DashboardStats,
  ExportJob,
  ProcessingJob,
  Project,
  ProjectDetail,
  Speaker,
  SystemStatus,
  Transcript,
  VideoMeta,
  WordTiming,
  YouTubeInspectResult,
} from '../types'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  })
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const err = await res.json()
      message = err.detail || err.message || message
    } catch {
      const text = await res.text()
      if (text) message = text.slice(0, 240)
    }
    throw new Error(message)
  }
  return res.json() as Promise<T>
}

export const api = {
  // System
  getSystemStatus: () => request<SystemStatus>('/api/system/status'),
  getCaptionPresets: () => request<{ presets: Record<string, CaptionConfig> }>('/api/system/caption-presets'),

  // Dashboard & Projects
  getDashboardStats: () => request<DashboardStats>('/api/dashboard/stats'),
  listProjects: (params?: { q?: string; status?: string }) => {
    const qs = new URLSearchParams()
    if (params?.q) qs.set('q', params.q)
    if (params?.status) qs.set('status', params.status)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<Project[]>(`/api/projects${suffix}`)
  },
  createProject: (body: {
    title: string
    description?: string
    source_type: 'upload' | 'youtube'
    source_url?: string
  }) => request<Project>('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
  getProject: (projectId: string) => request<ProjectDetail>(`/api/projects/${projectId}`),
  deleteProject: (projectId: string) =>
    request<{ deleted: boolean; project_id: string }>(`/api/projects/${projectId}`, { method: 'DELETE' }),

  // Videos
  inspectYouTube: (url: string) =>
    request<YouTubeInspectResult>('/api/videos/youtube/inspect', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  importVideoUrl: (projectId: string, url: string) =>
    request<VideoMeta>(`/api/videos/import-url/${projectId}`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  uploadVideoWithProgress: (
    projectId: string,
    file: File,
    onProgress: (percent: number) => void,
  ): Promise<VideoMeta> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `/api/videos/upload/${projectId}`)
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          onProgress(Math.round((evt.loaded / evt.total) * 100))
        }
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as VideoMeta)
          } catch {
            reject(new Error('Invalid server response after upload'))
          }
        } else {
          try {
            const err = JSON.parse(xhr.responseText)
            reject(new Error(err.detail || `Upload failed (${xhr.status})`))
          } catch {
            reject(new Error(`Upload failed (${xhr.status})`))
          }
        }
      }
      xhr.onerror = () => reject(new Error('Network error during video upload.'))
      const form = new FormData()
      form.append('file', file)
      xhr.send(form)
    }),

  // Analysis
  startAnalysis: (
    projectId: string,
    opts?: {
      engine?: 'auto' | 'llm' | 'local_rules'
      whisper_model?: string
      language?: string
      min_clips?: number
      max_clips?: number
      min_duration?: number
      max_duration?: number
    },
  ) =>
    request<ProcessingJob>(`/api/analysis/${projectId}/start`, {
      method: 'POST',
      body: JSON.stringify(opts || { engine: 'auto' }),
    }),
  reanalyzeClips: (
    projectId: string,
    opts?: {
      min_clips?: number
      max_clips?: number
      min_duration?: number
      max_duration?: number
    },
  ) =>
    request<ProcessingJob>(`/api/analysis/${projectId}/reanalyze-clips`, {
      method: 'POST',
      body: JSON.stringify({ engine: 'llm', ...(opts || {}) }),
    }),
  getAnalysisStatus: (projectId: string) => request<ProcessingJob | null>(`/api/analysis/${projectId}/status`),
  getTranscript: (projectId: string) => request<Transcript | null>(`/api/analysis/${projectId}/transcript`),
  getSpeakers: (projectId: string) => request<Speaker[]>(`/api/analysis/${projectId}/speakers`),

  // Clips
  listClips: (projectId: string, category?: string) => {
    const qs = category && category !== 'All Clips' ? `?category=${encodeURIComponent(category)}` : ''
    return request<Clip[]>(`/api/clips/${projectId}${qs}`)
  },
  getClip: (clipId: string) => request<Clip>(`/api/clips/detail/${clipId}`),
  updateClip: (clipId: string, patch: Partial<Clip>) =>
    request<Clip>(`/api/clips/${clipId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteClip: (clipId: string) =>
    request<{ deleted: boolean }>(`/api/clips/${clipId}`, { method: 'DELETE' }),
  getClipWords: (clipId: string) =>
    request<{ clip_id: string; words: WordTiming[]; is_override: boolean }>(`/api/clips/${clipId}/words`),
  redetectFace: (clipId: string) =>
    request<Clip>(`/api/clips/${clipId}/redetect-face`, { method: 'POST' }),

  // Export
  createExport: (
    projectId: string,
    payload: {
      clip_ids?: string[]
      aspect_ratio: '9:16' | '16:9' | '1:1'
      resolution: '720p' | '1080p' | '4k'
      caption_style: string
      burn_captions: boolean
      bundle_zip?: boolean
    },
  ) => request<ExportJob>(`/api/export/${projectId}`, { method: 'POST', body: JSON.stringify(payload) }),
  listExports: (projectId: string) => request<ExportJob[]>(`/api/export/${projectId}/jobs`),
  getExportJob: (exportId: string) => request<ExportJob>(`/api/export/job/${exportId}`),
}

export function openProjectWebSocket(
  projectId: string,
  onEvent: (event: Record<string, unknown>) => void,
): WebSocket {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const ws = new WebSocket(`${protocol}//${window.location.host}/ws/projects/${projectId}`)
  ws.onmessage = (evt) => {
    try {
      const data = JSON.parse(evt.data) as Record<string, unknown>
      onEvent(data)
    } catch {
      // ignore non-JSON frames
    }
  }
  return ws
}
