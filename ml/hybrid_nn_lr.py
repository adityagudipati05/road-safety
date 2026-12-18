"""Hybrid Neural Network (PyTorch MLP) + L2 Logistic Regression on hidden embeddings."""

from __future__ import annotations

import copy
import json
import random
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score

from ml.calibrate import ProbabilityCalibrator, fit_best_calibrator
from ml.features import BANNED_COLUMNS

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def set_global_seed(seed: int = 2026) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


class RoadRiskMLP(nn.Module):
    """Two-hidden-layer MLP whose second hidden activation is the embedding."""

    def __init__(self, input_dim: int, hidden1: int = 128, hidden2: int = 64, dropout: float = 0.3) -> None:
        super().__init__()
        self.input_dim = input_dim
        self.hidden1 = hidden1
        self.hidden2 = hidden2
        self.dropout_rate = dropout

        self.layer1 = nn.Sequential(
            nn.Linear(input_dim, hidden1),
            nn.BatchNorm1d(hidden1),
            nn.ReLU(),
            nn.Dropout(dropout),
        )
        self.layer2_pre = nn.Sequential(
            nn.Linear(hidden1, hidden2),
            nn.BatchNorm1d(hidden2),
            nn.ReLU(),
        )
        self.drop2 = nn.Dropout(dropout)
        self.head = nn.Linear(hidden2, 1)

    def encode(self, x: torch.Tensor) -> torch.Tensor:
        h1 = self.layer1(x)
        h2 = self.layer2_pre(h1)
        return h2

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        emb = self.encode(x)
        out = self.head(self.drop2(emb))
        return out.squeeze(-1)


def _train_single_mlp(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_val: np.ndarray,
    y_val: np.ndarray,
    hidden1: int,
    hidden2: int,
    dropout: float,
    lr: float,
    seed: int = 2026,
    max_epochs: int = 200,
    patience: int = 15,
    batch_size: int = 512,
) -> Tuple[RoadRiskMLP, Dict[str, Any]]:
    set_global_seed(seed)
    device = torch.device("cpu")

    X_tr_t = torch.tensor(X_train, dtype=torch.float32, device=device)
    y_tr_t = torch.tensor(y_train, dtype=torch.float32, device=device)
    X_va_t = torch.tensor(X_val, dtype=torch.float32, device=device)
    y_va_t = torch.tensor(y_val, dtype=torch.float32, device=device)

    pos = float(np.sum(y_train == 1))
    neg = float(np.sum(y_train == 0))
    pos_weight = torch.tensor([neg / max(pos, 1.0)], dtype=torch.float32, device=device)

    model = RoadRiskMLP(X_train.shape[1], hidden1=hidden1, hidden2=hidden2, dropout=dropout).to(device)
    criterion = nn.BCEWithLogitsLoss(pos_weight=pos_weight)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(
        optimizer, mode="min", factor=0.5, patience=5
    )

    best_val_loss = float("inf")
    best_val_ap = -1.0
    best_epoch = 0
    best_state = copy.deepcopy(model.state_dict())
    no_improve = 0
    curve: List[Dict[str, float]] = []

    n_samples = X_tr_t.shape[0]
    gen = torch.Generator(device=device).manual_seed(seed)

    for epoch in range(1, max_epochs + 1):
        model.train()
        perm = torch.randperm(n_samples, generator=gen, device=device)
        epoch_loss = 0.0
        n_batches = 0

        for start in range(0, n_samples, batch_size):
            idx = perm[start : start + batch_size]
            xb, yb = X_tr_t[idx], y_tr_t[idx]
            optimizer.zero_grad()
            logits = model(xb)
            loss = criterion(logits, yb)
            loss.backward()
            optimizer.step()
            epoch_loss += float(loss.item())
            n_batches += 1

        train_loss = epoch_loss / max(n_batches, 1)

        model.eval()
        with torch.no_grad():
            val_logits = model(X_va_t)
            val_loss = float(criterion(val_logits, y_va_t).item())
            val_probs = torch.sigmoid(val_logits).cpu().numpy()
            val_ap = float(average_precision_score(y_val, val_probs))

        scheduler.step(val_loss)
        curve.append(
            {
                "epoch": epoch,
                "train_loss": round(train_loss, 6),
                "val_loss": round(val_loss, 6),
                "val_AP": round(val_ap, 6),
            }
        )

        if val_loss < best_val_loss - 1e-5:
            best_val_loss = val_loss
            best_val_ap = val_ap
            best_epoch = epoch
            best_state = copy.deepcopy(model.state_dict())
            no_improve = 0
        else:
            no_improve += 1
            if no_improve >= patience:
                break

    model.load_state_dict(best_state)
    model.eval()
    with torch.no_grad():
        final_val_probs = torch.sigmoid(model(X_va_t)).cpu().numpy()
        final_val_ap = float(average_precision_score(y_val, final_val_probs))

    return model, {
        "hidden1": hidden1,
        "hidden2": hidden2,
        "dropout": dropout,
        "lr": lr,
        "early_stopping_epoch": best_epoch,
        "epochs_ran": len(curve),
        "best_val_loss": best_val_loss,
        "best_val_AP": final_val_ap,
        "curve": curve,
    }


def extract_embeddings(model: RoadRiskMLP, X: np.ndarray, batch_size: int = 2048) -> np.ndarray:
    """Extract post-ReLU Stage-A embeddings in eval mode."""
    model.eval()
    feats = []
    with torch.no_grad():
        for start in range(0, len(X), batch_size):
            xb = torch.tensor(X[start : start + batch_size], dtype=torch.float32)
            feats.append(model.encode(xb).cpu().numpy())
    return np.vstack(feats)


def _fit_stage_b_lr(
    emb_train: np.ndarray,
    y_train: np.ndarray,
    emb_val: np.ndarray,
    y_val: np.ndarray,
    X_train_raw: np.ndarray | None = None,
    X_val_raw: np.ndarray | None = None,
    concat_raw: bool = False,
    seed: int = 2026,
) -> Tuple[LogisticRegression, float, float]:
    Z_tr = np.hstack([emb_train, X_train_raw]) if concat_raw and X_train_raw is not None else emb_train
    Z_va = np.hstack([emb_val, X_val_raw]) if concat_raw and X_val_raw is not None else emb_val

    best_c = 1.0
    best_ap = -1.0
    best_lr = None
    for c in [0.01, 0.03, 0.1, 0.3, 1.0, 3.0, 10.0]:
        lr_model = LogisticRegression(
            penalty="l2",
            solver="lbfgs",
            C=c,
            max_iter=2000,
            class_weight="balanced",
            random_state=seed,
        )
        lr_model.fit(Z_tr, y_train)
        ap = float(average_precision_score(y_val, lr_model.predict_proba(Z_va)[:, 1]))
        if ap > best_ap:
            best_ap = ap
            best_c = c
            best_lr = lr_model
    assert best_lr is not None
    return best_lr, best_c, best_ap


class HybridPipeline:
    """End-to-end pipeline: raw DataFrame -> preprocessor -> MLP embedding -> L2-LR -> calibrator."""

    def __init__(
        self,
        preprocessor: Any,
        mlp_state_dict: Dict[str, Any],
        mlp_config: Dict[str, Any],
        stage_b_lr: LogisticRegression,
        calibrator: ProbabilityCalibrator,
        concat_raw: bool = False,
    ) -> None:
        self.preprocessor = preprocessor
        self.mlp_state_dict = mlp_state_dict
        self.mlp_config = mlp_config
        self.stage_b_lr = stage_b_lr
        self.calibrator = calibrator
        self.concat_raw = concat_raw
        self._mlp_cache: RoadRiskMLP | None = None

    def _get_mlp(self) -> RoadRiskMLP:
        if self._mlp_cache is None:
            mlp = RoadRiskMLP(
                input_dim=int(self.mlp_config["input_dim"]),
                hidden1=int(self.mlp_config["hidden1"]),
                hidden2=int(self.mlp_config["hidden2"]),
                dropout=float(self.mlp_config["dropout"]),
            )
            mlp.load_state_dict(self.mlp_state_dict)
            mlp.eval()
            self._mlp_cache = mlp
        return self._mlp_cache

    def predict_uncalibrated_from_preprocessed(self, X_scaled: np.ndarray) -> np.ndarray:
        mlp = self._get_mlp()
        emb = extract_embeddings(mlp, np.asarray(X_scaled, dtype=np.float32))
        Z = np.hstack([emb, X_scaled]) if self.concat_raw else emb
        return self.stage_b_lr.predict_proba(Z)[:, 1]

    def predict_proba_from_preprocessed(self, X_scaled: np.ndarray) -> np.ndarray:
        raw_p = self.predict_uncalibrated_from_preprocessed(X_scaled)
        return self.calibrator.transform(raw_p)

    def predict_proba(self, df_raw: pd.DataFrame) -> np.ndarray:
        clean = df_raw.drop(columns=[c for c in BANNED_COLUMNS if c in df_raw.columns], errors="ignore")
        X_scaled = self.preprocessor.transform(clean).astype(np.float32)
        return self.predict_proba_from_preprocessed(X_scaled)

    def score_stretches(self, df_raw: pd.DataFrame) -> Tuple[np.ndarray, np.ndarray]:
        probs = self.predict_proba(df_raw)
        scores = self.calibrator.to_risk_score(probs)
        return probs, scores


def train_hybrid_model(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_val: np.ndarray,
    y_val: np.ndarray,
    preprocessor: Any,
    seed: int = 2026,
    run_search: bool = True,
) -> Dict[str, Any]:
    """Train Stage-A MLP search, Stage-B L2-LR (no-skip & skip), and calibrators."""
    if run_search:
        # Representative 6-trial search spanning all hidden sizes, dropouts, and learning rates
        configs = [
            (128, 64, 0.3, 1e-3),
            (128, 64, 0.2, 3e-4),
            (64, 32, 0.3, 1e-3),
            (64, 32, 0.4, 3e-4),
            (256, 64, 0.3, 1e-3),
            (256, 64, 0.4, 3e-4),
        ]
    else:
        configs = [(128, 64, 0.3, 1e-3)]

    search_rows = []
    best_model = None
    best_meta: Dict[str, Any] = {}
    best_val_ap = -1.0

    for idx, (h1, h2, dr, lr) in enumerate(configs):
        model, meta = _train_single_mlp(
            X_train,
            y_train,
            X_val,
            y_val,
            hidden1=h1,
            hidden2=h2,
            dropout=dr,
            lr=lr,
            seed=seed,
        )
        search_rows.append(
            {
                "trial": idx + 1,
                "hidden1": h1,
                "hidden2": h2,
                "dropout": dr,
                "lr": lr,
                "early_stopping_epoch": meta["early_stopping_epoch"],
                "epochs_ran": meta["epochs_ran"],
                "best_val_loss": round(meta["best_val_loss"], 6),
                "best_val_AP": round(meta["best_val_AP"], 6),
            }
        )
        if meta["best_val_AP"] > best_val_ap:
            best_val_ap = meta["best_val_AP"]
            best_model = model
            best_meta = meta

    assert best_model is not None
    search_df = pd.DataFrame(search_rows).sort_values("best_val_AP", ascending=False)

    # Extract embeddings
    emb_train = extract_embeddings(best_model, X_train)
    emb_val = extract_embeddings(best_model, X_val)

    # Stage B without skip and with skip
    lr_emb, c_emb, ap_emb = _fit_stage_b_lr(emb_train, y_train, emb_val, y_val, concat_raw=False, seed=seed)
    lr_skip, c_skip, ap_skip = _fit_stage_b_lr(
        emb_train, y_train, emb_val, y_val, X_train_raw=X_train, X_val_raw=X_val, concat_raw=True, seed=seed
    )

    # Calibration on validation year only
    raw_val_emb = lr_emb.predict_proba(emb_val)[:, 1]
    cal_emb, cal_stats_emb = fit_best_calibrator(raw_val_emb, y_val, raw_probs_ref=raw_val_emb)

    raw_val_skip = lr_skip.predict_proba(np.hstack([emb_val, X_val]))[:, 1]
    cal_skip, cal_stats_skip = fit_best_calibrator(raw_val_skip, y_val, raw_probs_ref=raw_val_skip)

    mlp_config = {
        "input_dim": int(X_train.shape[1]),
        "hidden1": int(best_meta["hidden1"]),
        "hidden2": int(best_meta["hidden2"]),
        "dropout": float(best_meta["dropout"]),
        "lr": float(best_meta["lr"]),
        "early_stopping_epoch": int(best_meta["early_stopping_epoch"]),
    }
    state_dict_cpu = {k: v.cpu() for k, v in best_model.state_dict().items()}

    pipeline_emb = HybridPipeline(
        preprocessor=preprocessor,
        mlp_state_dict=state_dict_cpu,
        mlp_config=mlp_config,
        stage_b_lr=lr_emb,
        calibrator=cal_emb,
        concat_raw=False,
    )
    pipeline_skip = HybridPipeline(
        preprocessor=preprocessor,
        mlp_state_dict=state_dict_cpu,
        mlp_config=mlp_config,
        stage_b_lr=lr_skip,
        calibrator=cal_skip,
        concat_raw=True,
    )

    return {
        "pipeline_emb": pipeline_emb,
        "pipeline_skip": pipeline_skip,
        "mlp_config": mlp_config,
        "training_curve": {
            "early_stopping_epoch": int(best_meta["early_stopping_epoch"]),
            "best_val_loss": float(best_meta["best_val_loss"]),
            "best_val_AP": float(best_meta["best_val_AP"]),
            "epochs": best_meta["curve"],
        },
        "search_df": search_df,
        "stage_b": {
            "emb_only": {"best_C": c_emb, "val_AP": ap_emb, "calibration": cal_stats_emb},
            "emb_plus_skip": {"best_C": c_skip, "val_AP": ap_skip, "calibration": cal_stats_skip},
        },
    }


if __name__ == "__main__":
    splits = joblib.load(ARTIFACTS_DIR / "prepared_splits.joblib")
    prep = joblib.load(ARTIFACTS_DIR / "preprocessor.joblib")
    res = train_hybrid_model(
        splits["X_train"], splits["y_train"], splits["X_val"], splits["y_val"], prep
    )
    res["search_df"].to_csv(ARTIFACTS_DIR / "nn_search.csv", index=False)
    with open(ARTIFACTS_DIR / "training_curve.json", "w", encoding="utf-8") as f:
        json.dump(res["training_curve"], f, indent=2)
    joblib.dump(res["pipeline_emb"], ARTIFACTS_DIR / "hybrid_pipeline.joblib")
    joblib.dump(res["pipeline_skip"], ARTIFACTS_DIR / "hybrid_skip_pipeline.joblib")
    print("Hybrid NN+L2 trained:", res["mlp_config"], res["stage_b"])
