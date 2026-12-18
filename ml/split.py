"""Time-based and grouped stretch-level splits with strict leakage checks."""

from __future__ import annotations

from typing import Iterable, Tuple
import numpy as np
import pandas as pd


def temporal_split(
    df: pd.DataFrame,
    train_years: Iterable[int] = (2016, 2017, 2018, 2019, 2020, 2021),
    val_years: Iterable[int] = (2022,),
    test_years: Iterable[int] = (2023, 2024),
    year_col: str = "year",
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split stretch-year rows strictly by year without overlap."""
    tr_y = set(int(y) for y in train_years)
    va_y = set(int(y) for y in val_years)
    te_y = set(int(y) for y in test_years)

    if tr_y & va_y or tr_y & te_y or va_y & te_y:
        raise ValueError("Time split year sets must be pairwise disjoint.")

    train_df = df[df[year_col].isin(tr_y)].copy().reset_index(drop=True)
    val_df = df[df[year_col].isin(va_y)].copy().reset_index(drop=True)
    test_df = df[df[year_col].isin(te_y)].copy().reset_index(drop=True)

    assert set(train_df[year_col]).isdisjoint(set(val_df[year_col]))
    assert set(train_df[year_col]).isdisjoint(set(test_df[year_col]))
    assert set(val_df[year_col]).isdisjoint(set(test_df[year_col]))

    return train_df, val_df, test_df


def grouped_stretch_split(
    df: pd.DataFrame,
    train_frac: float = 0.70,
    seed: int = 2026,
    group_col: str = "stretch_id",
) -> Tuple[pd.DataFrame, pd.DataFrame]:
    """Split by unique stretch_id for the grouped sanity check."""
    unique_stretches = np.sort(df[group_col].unique())
    rng = np.random.default_rng(seed)
    perm = rng.permutation(unique_stretches)
    n_train = int(round(len(perm) * train_frac))
    train_ids = set(perm[:n_train])
    train_df = df[df[group_col].isin(train_ids)].copy().reset_index(drop=True)
    test_df = df[~df[group_col].isin(train_ids)].copy().reset_index(drop=True)
    return train_df, test_df
