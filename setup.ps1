$ErrorActionPreference = "Stop"
Write-Host "Installing Python dependencies..."
pip install -r requirements.txt
Write-Host "Installing Frontend dependencies..."
Push-Location web
npm install
Pop-Location
Write-Host "Setup complete."
