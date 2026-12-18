$ErrorActionPreference = "Stop"
Write-Host "Starting Road Safety Digital Twin API (port 8000) and Web UI (port 5173)..."
$apiProc = Start-Process -FilePath "python" -ArgumentList "-m", "uvicorn", "api.main:app", "--host", "127.0.0.1", "--port", "8000" -PassThru
try {
    Push-Location web
    npm run dev -- --host 127.0.0.1 --port 5173
} finally {
    Pop-Location
    if ($apiProc -and !$apiProc.HasExited) {
        Stop-Process -Id $apiProc.Id -Force
    }
}
