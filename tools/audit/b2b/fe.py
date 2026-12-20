"""Shared: Poisson regression with player fixed effects (conditional / profiled likelihood), and a date-cluster bootstrap.

Each player is compared with himself: the fixed effect absorbs his level, so a B2B coefficient is how far his own
B2B games sit from his own other games, net of the other covariates. Works for counts and (quasi) for minutes.
"""
import numpy as np


def fe_poisson(y, X, g, offset=None, iters=30):
    """y (n,), X (n,k), g (n,) int group ids 0..G-1. Returns beta (k,). Profiled Poisson: a_g = log(sum y / sum exp(xb))."""
    y = np.asarray(y, float); X = np.asarray(X, float); g = np.asarray(g)
    off = np.zeros(len(y)) if offset is None else np.asarray(offset, float)
    G = g.max() + 1; k = X.shape[1]
    ysum = np.bincount(g, y, G)
    keep = ysum[g] > 0
    y, X, g, off = y[keep], X[keep], g[keep], off[keep]
    ysum = np.bincount(g, y, G)
    b = np.zeros(k)
    for _ in range(iters):
        eta = X @ b + off
        w = np.exp(eta - eta.max())
        den = np.bincount(g, w, G)
        p = w / den[g]                       # share of the player's total each game gets
        mu = ysum[g] * p                     # fitted value
        grad = X.T @ (y - mu)
        # Hessian of the profiled log-lik: -sum_i ysum_i [sum_t p x x' - (sum_t p x)(sum_t p x)']
        px = X * p[:, None]
        mbar = np.zeros((G, k))
        for j in range(k):
            mbar[:, j] = np.bincount(g, px[:, j], G)
        H = (X * mu[:, None]).T @ X - (mbar * ysum[:, None]).T @ mbar
        step = np.linalg.solve(H + 1e-9 * np.eye(k), grad)
        b = b + step
        if np.abs(step).max() < 1e-9:
            break
    return b


def boot(fn, dates, reps=400, seed=7):
    """Cluster bootstrap over dates: fn(index array) -> vector. Returns (point, lo, hi) at 95%."""
    rng = np.random.default_rng(seed)
    dates = np.asarray(dates)
    u, inv = np.unique(dates, return_inverse=True)
    by = [np.flatnonzero(inv == j) for j in range(len(u))]
    point = np.asarray(fn(np.arange(len(dates))))
    draws = []
    for _ in range(reps):
        pick = rng.integers(0, len(u), len(u))
        idx = np.concatenate([by[j] for j in pick])
        draws.append(fn(idx))
    draws = np.asarray(draws)
    return point, np.percentile(draws, 2.5, axis=0), np.percentile(draws, 97.5, axis=0)
