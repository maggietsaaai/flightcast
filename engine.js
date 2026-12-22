/* Everything that touches the model, copied unchanged from the current FlightCast app.js:
   the 39-feature vector, weather presets, scoring, airport search. */
let D, M_DELAY, M_RISK, CLIMATE;
  // Weather presets -> the 12 METAR features per airport (tmpf, wind_kt, vsby, ceiling_ft, precip_in,
  // ts, sn, fz, ra, fg, heavy, has_obs). "No ceiling" is the 20,000 ft cap used in pipeline/weather.py.
  const WX = {
    clear:  { label: "Clear",        v: [65, 7, 10, 20000, 0, 0, 0, 0, 0, 0, 0, 1] },
    cloudy: { label: "Cloudy",     v: [55, 9, 8, 2500, 0, 0, 0, 0, 0, 0, 0, 1] },
    rain:   { label: "Rain",         v: [52, 12, 4, 1800, 0.08, 0, 0, 0, 1, 1, 0, 1] },
    storm:  { label: "Storm", v: [76, 24, 3, 2500, 0.3, 1, 0, 0, 1, 1, 1, 1] },
    snow:   { label: "Snow",         v: [26, 15, 1, 1000, 0.06, 0, 1, 0, 0, 1, 0, 1] },
    fog:    { label: "Fog",          v: [48, 4, 0.5, 300, 0, 0, 0, 0, 0, 1, 0, 1] },
    wind:   { label: "Windy",  v: [58, 34, 10, 6000, 0, 0, 0, 0, 0, 0, 0, 1] },
  };

  function te(table, key) {
    const r = D[table][key];
    return r ? r : [D.meta.global_mean, 0];
  }

  // Typical conditions for an airport in a month (share of hours, median temperature), from the METAR archive.
  function climate(code, month) { return CLIMATE && CLIMATE[code] ? CLIMATE[code][month] : null; }
  function wxVector(preset, code, month) {
    const v = WX[preset].v.slice();
    const c = climate(code, month);
    if (c && c.tmpf != null) {                      // use the airport's typical temperature for that month
      v[0] = preset === "snow" ? Math.min(c.tmpf, 30) : preset === "storm" ? Math.max(c.tmpf, 65) : c.tmpf;
    }
    return v;
  }

  function features({ carrier, origin, dest, date, hour, wxO, wxD, elapsed, distance }) {
    const month = date.getMonth() + 1;
    const dow = ((date.getDay() + 6) % 7) + 1;               // BTS: 1 = Monday ... 7 = Sunday
    const idx = (c, v) => (v in D.vidx[c] ? D.vidx[c][v] : NaN);
    const route = te("te_route", `${origin}-${dest}`);
    return [
      idx("carrier", carrier), idx("origin", origin), idx("dest", dest),
      month, dow, hour, distance, elapsed,
      route[0], te("te_carrier", carrier)[0], te("te_origin", origin)[0], te("te_dest", dest)[0],
      te("te_origin_hour", `${origin}|${hour}`)[0], te("te_carrier_month", `${carrier}|${month}`)[0],
      Math.log1p(route[1]),
      ...wxVector(wxO, origin, month), ...wxVector(wxD, dest, month),
    ];
  }

  function score(opts) {
    const x = features(opts);
    return { delay: GBM.predict(M_DELAY, x), risk: GBM.predict(M_RISK, x) };
  }

  const ALIAS = { JFK: "nyc new york city", LGA: "nyc new york city", EWR: "nyc new york city", DCA: "dc washington", IAD: "dc washington",
    BWI: "dc washington", ORD: "chicago", MDW: "chicago", LAX: "la" };
  const norm = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'’.]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\bsaint\b/g, "st").trim();
  const haystack = (code, a) => ` ${norm(`${code} ${a.city} ${a.state || ""} ${a.name} ${ALIAS[code] || ""}`)}`;

  function match(text) {
    if (!D) return [];
    const q = norm(text);
    if (!q) return D.list.slice(0, 8);
    const words = q.split(" ").map((w) => ` ${w}`);
    const hit = D.list.filter((a) => words.every((w) => a.hay.includes(w)));
    const rank = (a) => (a.code.toLowerCase() === q || (ALIAS[a.code] || "").split(" ").includes(q) ? 0 : norm(a.city).startsWith(q) ? 1 : 2);
    return hit.map((a, i) => [rank(a), i, a]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map((x) => x[2]).slice(0, 8);
  }
  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  }
  function closest(text) {
    const q = norm(text); if (!D || q.length < 4) return null;
    let best = null, bd = 3;
    for (const a of D.list) { const d = distance(q, norm(a.city)); if (d < bd) { bd = d; best = a; } }
    return best;
  }
  // The one airport this text can only mean, or null.
  function resolve(text) {
    const m = match(text); if (!norm(text) || !m.length) return null;
    return m.length === 1 || m[0].code.toLowerCase() === norm(text) ? m[0] : null;
  }

  const hhmm = (t) => { t = ((t % 2400) + 2400) % 2400; const h = Math.floor(t / 100), m = t % 100; return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
  const addMin = (t, min) => { let m = Math.floor(t / 100) * 60 + (t % 100) + Math.round(min); m = ((m % 1440) + 1440) % 1440; return Math.floor(m / 60) * 100 + (m % 60); };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const plusDays = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
  const DATE_MIN = iso(plusDays(0)), DATE_MAX = iso(plusDays(330));
  const validDate = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && v >= DATE_MIN && v <= DATE_MAX;
  const parseDate = (v) => { const [y, m, d] = v.split("-").map(Number); return new Date(y, m - 1, d); };
