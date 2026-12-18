$ErrorActionPreference = "Stop"
Write-Host "Running Phase 1: Data preparation..."
python -m ml.data_prep
Write-Host "Running Phase 2: Training models & evaluation..."
python -m ml.train_all
Write-Host "Running Phase 3: Computing SHAP explanations..."
python -m ml.explain
Write-Host "Running Phase 4: Building twin records..."
python -m engine.twin_builder
Write-Host "Training pipeline complete. Artifacts saved to artifacts/."
