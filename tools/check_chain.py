import json, numpy as np, pandas as pd, lightgbm as lgb, pyarrow.dataset as ds
L = json.load(open("lookups_raw.json"))
gm, m = L["global_mean"], L["smoothing"]
def tab(name, keys):
    return {tuple(r[k] for k in keys): (r[f"te_{name}"], r[f"n_{name}"]) for r in L[name]}
T = {n: tab(n, k) for n, k in [("route",["origin","dest"]),("carrier",["carrier"]),("origin",["origin"]),("dest",["dest"]),("origin_hour",["origin","dep_hour"]),("carrier_month",["carrier","month"])]}
t = ds.dataset("lake/silver/flights/year=2026", format="parquet", partitioning="hive").to_table().to_pandas()
t = t.sample(200000, random_state=1)
voc = {c: {v:i for i,v in enumerate(L["vocab"][c])} for c in ["carrier","origin","dest"]}
X = np.full((len(t), 39), np.nan)
for j,c in enumerate(["carrier","origin","dest"]): X[:,j] = t[c].map(voc[c]).astype(float)
X[:,3]=t.month; X[:,4]=t.day_of_week; X[:,5]=t.dep_hour; X[:,6]=t.distance; X[:,7]=t.crs_elapsed_time
keys = {"route":["origin","dest"],"carrier":["carrier"],"origin":["origin"],"dest":["dest"],"origin_hour":["origin","dep_hour"],"carrier_month":["carrier","month"]}
for j,(n,k) in enumerate(keys.items()):
    X[:,8+j] = [T[n].get(tuple(r), (gm,0))[0] for r in t[k].itertuples(index=False, name=None)]
X[:,14] = np.log1p([T["route"].get(tuple(r),(gm,0))[1] for r in t[["origin","dest"]].itertuples(index=False,name=None)])
X[:,26]=0; X[:,38]=0   # has_obs = 0, weather NaN
b = lgb.Booster(model_file="/mnt/user-data/uploads/flightcast/models/lgbm_te_wxnow_l1.txt")
p = b.predict(X); y = t.arr_delay.to_numpy()
print("test MAE no-weather input:", np.abs(p-y).mean(), " median-baseline:", np.abs(y-np.median(y)).mean())
c = lgb.Booster(model_file="/mnt/user-data/uploads/flightcast/models/clf60_te_wxnow.txt")
from sklearn.metrics import roc_auc_score
print("AUC>=60:", roc_auc_score(y>=60, c.predict(X)))
