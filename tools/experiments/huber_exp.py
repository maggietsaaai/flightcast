"""Huber vs. L1 on the same leakage-safe split and the same features (te_wxnow) as the deployed model.

1. Tune Huber's alpha (the |error| in minutes where the loss switches from quadratic to linear) on val,
   using a 30% day-grouped sample of train for speed.
2. Refit the best alpha on all of train, same budget as lgbm_te_wxnow_l1 (<= 300 rounds, early stopping on val MAE).
3. Evaluate on the 2026 test set once, next to the saved L1 model, with a day-clustered bootstrap.
"""
import json, time, sys
import numpy as np, pandas as pd, lightgbm as lgb, pyarrow.dataset as ds
from sklearn.metrics import roc_auc_score
import train_models as tm
from pipeline import config

FSET = "te_wxnow"; ROUNDS = 300
PARAMS = {"learning_rate": 0.1, "metric": ["l1", "l2"], "first_metric_only": True,
          "num_leaves": 127, "min_data_in_leaf": 200, "feature_fraction": 0.9, "bagging_fraction": 0.8,
          "bagging_freq": 1, "lambda_l2": 1.0, "max_cat_to_onehot": 8, "cat_smooth": 20, "max_bin": 255,
          "num_threads": 0, "seed": tm.SEED, "verbose": -1}

def dates(split):
    return ds.dataset(str(config.GOLD_DIR / "features" / f"split={split}"), format="parquet").to_table(
        columns=["flight_date"]).column(0).to_numpy()

def fit(train, val, cats, alpha, rounds=ROUNDS):
    p = {**PARAMS, "objective": "huber", "alpha": alpha}
    dtr = tm.lgb_dataset(train, FSET, cats); dva = tm.lgb_dataset(val, FSET, cats, reference=dtr)
    t = time.perf_counter()
    b = lgb.train(p, dtr, num_boost_round=rounds, valid_sets=[dva], valid_names=["val"],
                  callbacks=[lgb.early_stopping(50, first_metric_only=True, verbose=False)])
    return b, round(time.perf_counter() - t, 1)

def report(y, p, X=None):
    e = p - y
    r = {"mae": float(np.mean(np.abs(e))), "rmse": float(np.sqrt(np.mean(e ** 2))),
         "within_15min": float(np.mean(np.abs(e) <= 15)), "auc_ge60": float(roc_auc_score(y >= 60, p))}
    if X is not None:
        bad = ((X["wn_o_ts"] == 1) | (X["wn_d_ts"] == 1) | (X["wn_o_sn"] == 1) | (X["wn_d_sn"] == 1)
               | (X["wn_o_vsby"] < 1) | (X["wn_d_vsby"] < 1)).to_numpy()
        r["mae_bad_weather"] = float(np.mean(np.abs(e[bad]))); r["mae_other"] = float(np.mean(np.abs(e[~bad])))
        r["mean_error_ge60"] = float(np.mean(e[y >= 60]))   # how much big delays are under-predicted
    return r

out = {"fset": FSET, "rounds_cap": ROUNDS}
train = tm.load("train", (FSET,)); val = tm.load("val", (FSET,))
cats = tm.train_categories(train)
yv = val[tm.LABEL].to_numpy()
print("rows", len(train), len(val), flush=True)

# 1. alpha sweep on a 30% sample of training DAYS (day-grouped, like the split itself)
td = dates("train"); days = np.unique(td); rng = np.random.default_rng(tm.SEED)
keep = np.isin(td, rng.choice(days, int(len(days) * 0.3), replace=False))
sub = train[keep].reset_index(drop=True)
sweep = {}
for a in [5.0, 15.0, 30.0, 60.0]:
    b, s = fit(sub, val, cats, a)
    sweep[a] = {**report(yv, b.predict(tm.lgb_frame(val, FSET, cats), num_iteration=b.best_iteration)),
                "best_iter": b.best_iteration, "train_s": s}
    print("alpha", a, sweep[a], flush=True)
out["alpha_sweep_30pct"] = sweep
best_a = min(sweep, key=lambda a: sweep[a]["mae"]); out["alpha"] = best_a
del sub

# 2. full fit
b, s = fit(train, val, cats, best_a)
b.save_model(str(tm.MODELS_DIR / "lgbm_te_wxnow_huber.txt"), num_iteration=b.best_iteration)
out["huber_full"] = {"best_iter": b.best_iteration, "train_s": s}
pv_h = b.predict(tm.lgb_frame(val, FSET, cats), num_iteration=b.best_iteration)
l1 = lgb.Booster(model_file=str(tm.MODELS_DIR / "lgbm_te_wxnow_l1.txt"))
pv_l1 = l1.predict(tm.lgb_frame(val, FSET, cats))
out["val"] = {"huber": report(yv, pv_h, val), "l1": report(yv, pv_l1, val)}
print("val", out["val"], flush=True)
del train

# 3. test, once
test = tm.load("test", (FSET,)); yt = test[tm.LABEL].to_numpy()
pt_h = b.predict(tm.lgb_frame(test, FSET, cats), num_iteration=b.best_iteration)
pt_l1 = l1.predict(tm.lgb_frame(test, FSET, cats))
out["test"] = {"huber": report(yt, pt_h, test), "l1": report(yt, pt_l1, test)}
out["test_bootstrap_mae_huber_minus_l1"] = tm.day_cluster_bootstrap(yt, pt_h, pt_l1, dates("test"))
print("test", json.dumps(out["test"], indent=1), out["test_bootstrap_mae_huber_minus_l1"], flush=True)
json.dump(out, open(config.REPORTS_DIR / "huber_vs_l1.json", "w"), indent=2, default=float)
print("DONE")
