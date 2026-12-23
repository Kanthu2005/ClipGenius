# ClipGenius AI — Local Development Launcher (Windows PowerShell)
Write-Host "Starting ClipGenius AI..." -ForegroundColor Cyan

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $root "backend"
$frontendDir = Join-Path $root "frontend"

# Copy .env.example -> .env if missing
if (-not (Test-Path (Join-Path $backendDir ".env"))) {
    Copy-Item (Join-Path $backendDir ".env.example") (Join-Path $backendDir ".env")
    Write-Host "Created backend/.env from .env.example — edit it to add LLM/YouTube/PostgreSQL credentials." -ForegroundColor Yellow
}

# Start FastAPI backend
Write-Host "Launching FastAPI backend on http://127.0.0.1:8000 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$backendDir'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"

# Start Vite frontend
Write-Host "Launching React frontend on http://localhost:5173 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$frontendDir'; npm run dev"

Write-Host "`nClipGenius AI is starting up!" -ForegroundColor Cyan
Write-Host "  Frontend : http://localhost:5173"
Write-Host "  API Docs : http://127.0.0.1:8000/docs"
Write-Host "  Optional Celery worker: cd backend; .\.venv\Scripts\celery.exe -A app.workers.celery_app worker --pool=solo --loglevel=info"
