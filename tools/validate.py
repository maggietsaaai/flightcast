import json, subprocess, numpy as np, lightgbm as lgb
rng = np.random.default_rng(0)
N = 3000
for name, path in [("model_delay", "lgbm_te_wxnow_l1"), ("model_risk60", "clf60_te_wxnow")]:
    b = lgb.Booster(model_file=f"/mnt/user-data/uploads/flightcast/models/{path}.txt")
    nf = b.num_feature()
    X = np.zeros((N, nf), dtype=np.float64)
    X[:, 0] = rng.integers(0, 16, N); X[:, 1] = rng.integers(0, 360, N); X[:, 2] = rng.integers(0, 360, N)
    X[:, 3] = rng.integers(1, 13, N); X[:, 4] = rng.integers(1, 8, N); X[:, 5] = rng.integers(0, 24, N)
    X[:, 6] = rng.uniform(50, 2800, N); X[:, 7] = rng.uniform(40, 400, N)
    X[:, 8:14] = rng.normal(8, 8, (N, 6)); X[:, 14] = np.log1p(rng.integers(1, 5000, N))
    for base in (15, 27):
        X[:, base] = rng.uniform(-10, 100, N); X[:, base+1] = rng.uniform(0, 40, N); X[:, base+2] = rng.uniform(0, 10, N)
        X[:, base+3] = rng.choice([300, 1000, 5000, 20000], N); X[:, base+4] = rng.choice([0, 0.01, 0.2], N)
        X[:, base+5:base+11] = rng.integers(0, 2, (N, 6)); X[:, base+11] = rng.integers(0, 2, N)
    mask = rng.random(X.shape) < 0.05; mask[:, :1] = False; X[mask] = np.nan
    X[rng.random(N) < 0.03, 1] = np.nan
    p = b.predict(X)
    json.dump([[None if np.isnan(v) else v for v in r] for r in X.tolist()], open("/tmp/X.json", "w"))
    out = subprocess.run(["node", "-e", f"""
const G=require('./site/gbm.js'),m=require('./site/data/{name}.json'),X=require('/tmp/X.json');
console.log(JSON.stringify(X.map(r=>G.predict(m,r.map(v=>v===null?NaN:v)))));"""], capture_output=True, text=True, check=True).stdout
    q = np.array(json.loads(out))
    print(name, "max abs diff", np.abs(p - q).max(), "pred range", p.min(), p.max())
