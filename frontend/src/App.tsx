import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ToastProvider } from './components/ui/Toast'
import { AppShell } from './components/layout/AppShell'
import { LandingPage } from './pages/LandingPage'
import { DashboardPage } from './pages/DashboardPage'
import { CreateProjectPage } from './pages/CreateProjectPage'
import { AnalysisPage } from './pages/AnalysisPage'
import { ClipsPage } from './pages/ClipsPage'
import { EditorPage } from './pages/EditorPage'
import { LibraryPage } from './pages/LibraryPage'

export function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route
            path="/dashboard"
            element={
              <AppShell>
                <DashboardPage />
              </AppShell>
            }
          />
          <Route
            path="/create"
            element={
              <AppShell>
                <CreateProjectPage />
              </AppShell>
            }
          />
          <Route
            path="/projects/:projectId/analysis"
            element={
              <AppShell>
                <AnalysisPage />
              </AppShell>
            }
          />
          <Route
            path="/projects/:projectId/clips"
            element={
              <AppShell>
                <ClipsPage />
              </AppShell>
            }
          />
          <Route
            path="/editor/:clipId"
            element={
              <AppShell>
                <EditorPage />
              </AppShell>
            }
          />
          <Route
            path="/library"
            element={
              <AppShell>
                <LibraryPage />
              </AppShell>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  )
}

export default App
