"""Export the team linear-regression baseline (team_linear_model/outputs/linear_model.joblib) to JSON."""
import json, sys, numpy as np, joblib

from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]).resolve().parents[1]))   # team_linear_model/, so the pickle finds linear_model.OLS

m = joblib.load(sys.argv[1])
pipe = m["model"] if isinstance(m, dict) else m
hubs = m.get("hubs") if isinstance(m, dict) else None
ct = pipe.named_steps["features"]; ols = pipe.named_steps["ols"]
oh = ct.named_transformers_["onehot"]; sc = ct.named_transformers_["scale"]
names = list(ct.get_feature_names_out())
coef = dict(zip(names, ols.coef_.tolist()))
out = {"intercept": ols.intercept_, "hubs": hubs,
       "num": {n: {"mean": float(mu), "std": float(sd), "coef": coef[f"scale__{n}"]}
               for n, mu, sd in zip(["distance", "crs_elapsed_time"], sc.mean_, sc.scale_)},
       "cat": {}}
for feat, cats, drop in zip(oh.feature_names_in_, oh.categories_, oh.drop_idx_):
    out["cat"][feat] = {str(c if not isinstance(c, (np.integer,)) else int(c)): coef.get(f"onehot__{feat}_{c}", 0.0)
                        for c in cats}
json.dump(out, open(sys.argv[2], "w"), separators=(",", ":"))
print(type(m), "hubs", hubs is not None, {k: len(v) for k, v in out["cat"].items()}, out["num"])
