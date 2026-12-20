// Minimal LightGBM tree-ensemble evaluator (text-model semantics), for in-browser inference.
(function (root) {
  function catHit(t, ti, fval) {
    if (!(fval >= 0) || Number.isNaN(fval)) return false;   // NaN / negative -> right
    const iv = Math.trunc(fval);
    const lo = t.cb[ti], hi = t.cb[ti + 1];
    const w = iv >>> 5;
    if (w >= hi - lo) return false;
    return ((t.ct[lo + w] >>> (iv & 31)) & 1) === 1;
  }
  function leaf(t, x) {
    if (!t.f) return t.v[0];
    let n = 0;
    for (;;) {
      const dt = t.d[n], f = x[t.f[n]];
      let left;
      if (dt & 1) {
        left = catHit(t, t.t[n] | 0, f);
      } else {
        const missing = (dt >> 2) & 3;            // 0 none, 1 zero, 2 nan
        let v = f;
        if (Number.isNaN(v) && missing !== 2) v = 0;
        if ((missing === 1 && Math.abs(v) <= 1e-35) || (missing === 2 && Number.isNaN(v))) {
          left = (dt & 2) !== 0;                  // default_left
        } else {
          left = v <= t.t[n];
        }
      }
      const c = left ? t.l[n] : t.r[n];
      if (c < 0) return t.v[~c];
      n = c;
    }
  }
  function raw(model, x) { let s = 0; for (const t of model.trees) s += leaf(t, x); return s; }
  function predict(model, x) {
    const s = raw(model, x);
    return model.objective === "binary" ? 1 / (1 + Math.exp(-s)) : s;
  }
  root.GBM = { predict, raw };
  if (typeof module !== "undefined") module.exports = root.GBM;
})(typeof window !== "undefined" ? window : globalThis);
