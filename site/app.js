/* FlightCast front end: builds the 39-feature vector exactly as train_models.py / pipeline/gold.py do,
   then scores it with the two exported LightGBM models (gbm.js). */
(() => {
  const $ = (s) => document.querySelector(s);
  const state = { origin: null, dest: null, sel: null, sort: "time", wxO: "clear", wxD: "clear" };
  let D, M_DELAY, M_RISK, LIN, CLIMATE, RESULTS, map, layer;

  // Optional airline logos: drop image files you have the right to use into site/logos/ and list them here,
  // e.g. DL: "logos/DL.svg". Airlines without an entry get a generic tail-fin icon in a neutral color.
  const LOGOS = {};

  const COLORS = { AA: "#0078d2", AS: "#01426a", B6: "#003876", DL: "#c8102e", F9: "#2b7a3d", G4: "#f58025",
    HA: "#7b2d8e", MQ: "#4f7fbf", NK: "#b8a600", OH: "#5c8ac7", OO: "#3c4f6b", UA: "#1a3e8c", WN: "#e0a100", YX: "#5a6b7a" };

  // Weather presets -> the 12 METAR features per airport (tmpf, wind_kt, vsby, ceiling_ft, precip_in,
  // ts, sn, fz, ra, fg, heavy, has_obs). "No ceiling" is the 20,000 ft cap used in pipeline/weather.py.
  const WX = {
    clear:  { ic: "☀️", label: "Clear",        v: [65, 7, 10, 20000, 0, 0, 0, 0, 0, 0, 0, 1] },
    cloudy: { ic: "☁️", label: "Cloudy",     v: [55, 9, 8, 2500, 0, 0, 0, 0, 0, 0, 0, 1] },
    rain:   { ic: "🌧️", label: "Rain",         v: [52, 12, 4, 1800, 0.08, 0, 0, 0, 1, 1, 0, 1] },
    storm:  { ic: "⛈️", label: "Storm", v: [76, 24, 3, 2500, 0.3, 1, 0, 0, 1, 1, 1, 1] },
    snow:   { ic: "🌨️", label: "Snow",         v: [26, 15, 1, 1000, 0.06, 0, 1, 0, 0, 1, 0, 1] },
    fog:    { ic: "🌫️", label: "Fog",          v: [48, 4, 0.5, 300, 0, 0, 0, 0, 0, 1, 0, 1] },
    wind:   { ic: "💨", label: "Windy",  v: [58, 34, 10, 6000, 0, 0, 0, 0, 0, 0, 0, 1] },
  };

  function badge(code) {
    if (LOGOS[code]) return `<div class="badge"><img src="${LOGOS[code]}" alt="${D.carriers[code]}"></div>`;
    const col = COLORS[code] || "#6b7280";
    return `<div class="badge"><svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 21h14l-2.2-4.2L9.5 3.2c-.4-.8-1.6-.6-1.7.3L6.6 15.5 5 21z" fill="${col}"/>
      <path d="M8.3 12.2l7.4 2.9" style="stroke:var(--surface)" stroke-width="1.3" stroke-linecap="round" opacity=".85"/></svg></div>`;
  }

  // ---------------- theme ----------------
  // OpenStreetMap standard tiles (free, attribution required). Night mode darkens them with a CSS filter.
  const TILES = { light: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", dark: "https://tile.openstreetmap.org/{z}/{x}/{y}.png" };
  let tiles;
  const theme = () => document.documentElement.dataset.theme || "light";
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("fc-theme", t); } catch (e) {}
    if (tiles) tiles.setUrl(TILES[t]);
    if (layer && state.origin && state.dest && D) drawRoute(false);
  }
  document.getElementById("theme").addEventListener("click", () => setTheme(theme() === "dark" ? "light" : "dark"));

  const fmtHour = (h) => { const a = h % 12 === 0 ? 12 : h % 12; return `${a} ${h < 12 ? "AM" : "PM"}`; };
  const fmtNum = (n) => n.toLocaleString("en-US");

  // ---------------- data ----------------
  async function load() {
    let done = 0; const total = 6;
    const get = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p); return r.json(); })
      .then((j) => { done++; const el = document.querySelector("#loader span"); if (el && done <= total) el.textContent = `Loading model… ${Math.round((done / total) * 100)}%`; return j; });
    [D, M_DELAY, M_RISK, LIN, CLIMATE, RESULTS] = await Promise.all([get("data/lookups.json"), get("data/model_delay.json"),
      get("data/model_risk60.json"), get("data/model_linear.json"), get("data/climate.json"), get("data/results.json")]);
    get("data/flights.json").then((f) => { D.flights = f.flights; if (state.origin && state.dest && !$("#app").classList.contains("hidden")) { state.sel = null; render(); } }).catch(() => {});
    renderCharts();
    D.vidx = {};
    for (const c of ["carrier", "origin", "dest"]) D.vidx[c] = Object.fromEntries(D.vocab[c].map((v, i) => [v, i]));
    D.list = Object.entries(D.airports).map(([code, a]) => ({ code, ...a })).sort((a, b) => b.n - a.n);
    $("#loader").classList.add("hidden");
  }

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

  // Team baseline: OLS on one-hot (top-30 hubs + "Other") and standardized distance / block time.
  function linear({ carrier, origin, dest, date, hour, elapsed, distance }) {
    const hub = (a) => (LIN.hubs.includes(a) ? a : "Other");
    const vals = { carrier, origin: hub(origin), dest: hub(dest), month: date.getMonth() + 1,
      day_of_week: ((date.getDay() + 6) % 7) + 1, dep_hour: hour };
    let s = LIN.intercept;
    for (const [f, v] of Object.entries(vals)) s += LIN.cat[f][String(v)] || 0;   // unseen -> reference level
    s += LIN.num.distance.coef * (distance - LIN.num.distance.mean) / LIN.num.distance.std;
    s += LIN.num.crs_elapsed_time.coef * (elapsed - LIN.num.crs_elapsed_time.mean) / LIN.num.crs_elapsed_time.std;
    return s;
  }

  function score(opts) {
    const x = features(opts);
    return { delay: GBM.predict(M_DELAY, x), risk: GBM.predict(M_RISK, x) };
  }

  // ---------------- search UI ----------------
  function airportLabel(c) { const a = D.airports[c]; return a ? `${a.city} (${c})` : c; }

  function match(q) {
    q = q.trim().toLowerCase();
    if (!q) return D.list.slice(0, 8);
    const up = q.toUpperCase();
    const exact = D.list.filter((a) => a.code === up);
    const rest = D.list.filter((a) => a.code !== up && (a.code.toLowerCase().startsWith(q) ||
      a.city.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || (a.state || "").toLowerCase() === q));
    return exact.concat(rest).slice(0, 8);
  }

  function setupAuto(which) {
    const inp = $(`#${which}`), dd = $(`#${which}-dd`);
    let items = [], active = 0;
    const render = () => {
      items = match(inp.value);
      const head = inp.value.trim() ? "" : `<div class="dd-head">Busiest airports</div>`;
      dd.innerHTML = head + items.map((a, i) => `
        <div class="dd-item ${i === active ? "active" : ""}" data-i="${i}">
          <div class="dd-icon">${a.code}</div>
          <div><div class="dd-main">${a.city}${a.state ? ", " + a.state : ""}</div><div class="dd-sub">${a.name}</div></div>
        </div>`).join("") || `<div class="dd-sub" style="padding:12px">No airport matches “${inp.value}”.</div>`;
      dd.classList.add("open");
    };
    const pick = (a) => {
      state[which] = a.code; inp.value = airportLabel(a.code); dd.classList.remove("open");
      if (which === "origin" && !state.dest) $("#dest").focus();
    };
    inp.addEventListener("focus", () => { active = 0; inp.select(); render(); });
    inp.addEventListener("input", () => { active = 0; state[which] = null; render(); });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { active = Math.min(active + 1, items.length - 1); render(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { active = Math.max(active - 1, 0); render(); e.preventDefault(); }
      else if (e.key === "Enter" && dd.classList.contains("open") && items[active]) { pick(items[active]); e.preventDefault(); }
      else if (e.key === "Escape") dd.classList.remove("open");
    });
    dd.addEventListener("mousedown", (e) => { const el = e.target.closest(".dd-item"); if (el) { e.preventDefault(); pick(items[+el.dataset.i]); } });
    inp.addEventListener("blur", () => setTimeout(() => {
      dd.classList.remove("open");
      if (!state[which]) { const m = match(inp.value); if (inp.value.trim() && m[0]) pick(m[0]); }
    }, 120));
  }

  function setupForm() {
    const hs = $("#hour");
    hs.add(new Option("Any time", ""));
    for (let h = 5; h < 24; h++) hs.add(new Option(`Around ${fmtHour(h)}`, h));
    hs.value = "";
    const d = new Date(); d.setDate(d.getDate() + 7);
    $("#date").value = d.toISOString().slice(0, 10);
    setupAuto("origin"); setupAuto("dest");
    $("#swap").onclick = () => {
      [state.origin, state.dest] = [state.dest, state.origin];
      $("#origin").value = state.origin ? airportLabel(state.origin) : "";
      $("#dest").value = state.dest ? airportLabel(state.dest) : "";
      if (state.origin && state.dest && !$("#app").classList.contains("hidden")) run();
    };
    $("#search").addEventListener("submit", (e) => { e.preventDefault(); run(); });
    $("#hour").addEventListener("change", () => { state.sel = null; if (!$("#app").classList.contains("hidden")) render(); });
    $("#date").addEventListener("change", () => { state.sel = null; if (!$("#app").classList.contains("hidden")) render(); });
    $("#sort").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      state.sort = b.dataset.k; $("#sort").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); render();
    };

    const pop = [["ORD", "LGA"], ["ATL", "MCO"], ["DEN", "LAS"], ["JFK", "LAX"], ["DFW", "ORD"], ["SFO", "SEA"]];
    $("#quick").innerHTML = pop.map(([o, de]) => `<button data-o="${o}" data-d="${de}"><b>${o}</b> → <b>${de}</b></button>`).join("");
    $("#quick").onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.o, b.dataset.d); };
  }

  function go(o, de) {
    state.origin = o; state.dest = de; state.sel = null;
    $("#origin").value = airportLabel(o); $("#dest").value = airportLabel(de);
    run();
  }

  function chips(el, key) {
    const code = key === "wxO" ? state.origin : state.dest;
    const c = climate(code, inputs().date.getMonth() + 1);
    el.innerHTML = Object.entries(WX).map(([k, w]) => {
      const pct = c ? Math.round(c[k] * 100) : null;
      const share = pct === null ? "" : `<span class="pct">${pct < 1 && c[k] > 0 ? "<1" : pct}%</span>`;
      return `<button class="chip ${state[key] === k ? "on" : ""}" data-k="${k}"><span class="ic">${w.ic}</span>${w.label}${share}</button>`;
    }).join("");
    el.onclick = (e) => { const b = e.target.closest(".chip"); if (b) { state[key] = b.dataset.k; render(); } };
  }

  // ---------------- results ----------------
  function inputs() {
    const [y, m, d] = $("#date").value.split("-").map(Number);
    const h = $("#hour").value;
    return { date: new Date(y, m - 1, d), hour: h === "" ? null : +h };
  }

  function run() {
    if (!D) return;
    if (!state.origin || !state.dest) { (!state.origin ? $("#origin") : $("#dest")).focus(); return; }
    if (state.origin === state.dest) { $("#dest").focus(); return; }
    document.body.classList.add("app-mode");
    $("#app").classList.remove("hidden");
    if (!map) initMap();
    setTimeout(() => map.invalidateSize(), 0);
    state.sel = null;
    render();
    drawRoute();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const hhmm = (t) => { t = ((t % 2400) + 2400) % 2400; const h = Math.floor(t / 100), m = t % 100; return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
  const addMin = (t, min) => { let m = Math.floor(t / 100) * 60 + (t % 100) + Math.round(min); m = ((m % 1440) + 1440) % 1440; return Math.floor(m / 60) * 100 + (m % 60); };
  const dur = (min) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, "0")}m`;
  function classify(min) { return min < 5 ? "good" : min < 20 ? "warn" : "bad"; }
  function shortVerdict(min) {
    const r = Math.round(min);
    if (r <= -5) return `~${-r} min early`;
    if (r < 5) return "On time";
    return `~${r} min late`;
  }

  // Scheduled flights on this route for the chosen weekday (from the latest BTS month), or one row per airline.
  function flightsFor(key, route, date, hour) {
    const dow = ((date.getDay() + 6) % 7) + 1;
    const sched = D.flights && D.flights[key];
    if (sched && sched.length) {
      const list = sched.filter((f) => (f[5] >> (dow - 1)) & 1).map((f) => ({
        carrier: f[0], fn: f[1], dep: f[2], arr: f[3], elapsed: f[4], hour: Math.floor(f[2] / 100) % 24,
      }));
      if (list.length) {
        if (hour == null) return list;
        const near = list.filter((f) => Math.abs(f.hour - hour) <= 2);   // "Around 5 PM" -> 3 PM to 7 PM
        return near.length ? near : list;
      }
    }
    const h = hour ?? 17;
    return Object.entries(route.c).map(([carrier, [elapsed]]) => ({
      carrier, fn: null, dep: h * 100, arr: addMin(h * 100, elapsed), elapsed, hour: h, approx: true,
    }));
  }

  function render() {
    const { origin, dest } = state;
    const { date, hour } = inputs();
    const A = D.airports[origin], B = D.airports[dest];
    const key = `${origin}-${dest}`;
    const route = D.routes[key];
    $("#route-title").innerHTML = `${origin} <svg viewBox="0 0 24 24"><path d="M4 12h15m-5-5 5 5-5 5"/></svg> ${dest}`;
    $("#route-sub").textContent = `${A.city} to ${B.city} · ${date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}`;
    const mName = date.toLocaleDateString("en-US", { month: "long" });
    $("#wx-o-label").innerHTML = `${A.city} (${origin})`;
    $("#wx-d-label").innerHTML = `${B.city} (${dest})`;
    $("#wx-month").textContent = mName;
    chips($("#wx-o"), "wxO"); chips($("#wx-d"), "wxD");

    if (!route) { renderNoRoute(origin, dest); return; }

    let flights = flightsFor(key, route, date, hour).map((f) => ({
      ...f, ...score({ carrier: f.carrier, origin, dest, date, hour: f.hour, wxO: state.wxO, wxD: state.wxD, elapsed: f.elapsed, distance: route.d }),
    }));
    flights.forEach((f, i) => (f.id = `${f.carrier}${f.fn ?? ""}-${f.dep}-${i}`));
    const safest = flights.reduce((a, b) => (b.risk < a.risk ? b : a));
    flights.sort(state.sort === "risk" ? (a, b) => a.risk - b.risk : (a, b) => a.dep - b.dep);
    if (!state.sel || !flights.some((f) => f.id === state.sel)) {
      const near = hour == null ? safest : flights.reduce((a, b) => (Math.abs(b.hour - hour) < Math.abs(a.hour - hour) ? b : a));
      state.sel = near.id;
    }
    const approx = flights[0].approx;
    $("#opt-count").textContent = approx ? `${flights.length} airline${flights.length > 1 ? "s" : ""}` : `${flights.length} flight${flights.length > 1 ? "s" : ""}`;
    $("#options").innerHTML = (approx ? `<div class="note">No regular schedule for this route in September 2026, so each airline is shown at your chosen time.</div>` : "") +
      flights.map((f) => `
      <div class="opt ${f.id === state.sel ? "sel" : ""}" data-id="${f.id}">
        ${badge(f.carrier)}
        <div class="opt-mid">
          <div class="opt-name">${f.fn ? `${f.carrier} ${f.fn}` : D.carriers[f.carrier]}${f === safest && flights.length > 1 ? `<span class="tag-best">Safest</span>` : ""}</div>
          <div class="opt-time">${hhmm(f.dep)} → ${hhmm(f.arr)}</div>
          <div class="opt-meta">${f.fn ? D.carriers[f.carrier] + " · " : ""}${dur(f.elapsed)}</div>
        </div>
        <div class="opt-right">
          <span class="pill ${classify(f.delay)}">${shortVerdict(f.delay)}</span>
          <div class="opt-risk">${Math.round(f.risk * 100)}% chance 1h+ late</div>
        </div>
      </div>`).join("");
    $("#options").onclick = (e) => { const el = e.target.closest(".opt"); if (el) { state.sel = el.dataset.id; render(); } };
    renderCard(flights.find((f) => f.id === state.sel), route, date);
  }

  function renderNoRoute(origin, dest) {
    $("#opt-count").textContent = "";
    const from = Object.entries(D.routes).filter(([k]) => k.startsWith(origin + "-"))
      .map(([k, r]) => [k.split("-")[1], Object.values(r.c).reduce((s, c) => s + c[1], 0)])
      .sort((a, b) => b[1] - a[1]).slice(0, 6);
    $("#options").innerHTML = `<div class="empty"><h4>No nonstop flights found</h4>
      We couldn't find nonstop ${origin} → ${dest} flights in the 2025–2026 flight records.
      ${from.length ? `Try one of these nonstops from ${origin}:<div class="quick">${from.map(([d]) => `<button data-o="${origin}" data-d="${d}"><b>${origin}</b> → <b>${d}</b></button>`).join("")}</div>` : ""}</div>`;
    $("#options").onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.o, b.dataset.d); };
    $("#card").innerHTML = `<div class="card-when">Pick another destination to see a forecast.</div>`;
  }

  function ring(p) {
    const r = 32, c = 2 * Math.PI * r, col = p < 0.1 ? "var(--good)" : p < 0.2 ? "var(--warn)" : "var(--bad)";
    return `<svg class="ring" viewBox="0 0 76 76"><circle class="bg" cx="38" cy="38" r="${r}"/>
      <circle class="fg" cx="38" cy="38" r="${r}" stroke="${col}" stroke-dasharray="${(c * Math.min(p, 1)).toFixed(1)} ${c.toFixed(1)}"/>
      <text x="38" y="38">${Math.round(p * 100)}%</text></svg>`;
  }

  function renderCard(f, route, date) {
    const { origin, dest } = state;
    const cls = classify(f.delay);
    const r = Math.round(f.delay);
    const headline = r <= -5 ? `About ${-r} min early` : r < 5 ? "Likely on time" : `About ${r} min late`;
    const eta = addMin(f.arr, Math.max(r, -60));
    const base = 0.086, rel = f.risk / base;
    const compare = rel >= 1.25 ? `That's about <b>${rel.toFixed(1)}×</b> as likely as a typical US flight.` :
      rel <= 0.8 ? `That's <b>lower</b> than a typical US flight (about 9%).` : `That's <b>about the same</b> as a typical US flight (about 9%).`;

    const hours = [];
    for (let h = 5; h <= 23; h++) {
      const s = score({ carrier: f.carrier, origin, dest, date, hour: h, wxO: state.wxO, wxD: state.wxD, elapsed: f.elapsed, distance: route.d });
      hours.push({ h, ...s });
    }
    const maxR = Math.max(...hours.map((x) => x.risk), 0.05);
    const best = hours.reduce((a, b) => (b.risk < a.risk ? b : a));
    const bars = hours.map((x) => `<div class="bar ${x.h === f.hour ? "cur" : ""} ${x.h === best.h ? "best" : ""}"
        style="height:${Math.max(6, (x.risk / maxR) * 100)}%"><span class="tip">${fmtHour(x.h)} · ${Math.round(x.risk * 100)}% chance 1h+ late</span></div>`).join("");

    $("#card").innerHTML = `
      <div class="card-top">
        ${badge(f.carrier)}
        <div><div class="card-air">${f.fn ? `${f.carrier} ${f.fn} · ` : ""}${D.carriers[f.carrier]}</div>
        <div class="card-when">${origin} ${hhmm(f.dep)} → ${dest} ${hhmm(f.arr)}${f.approx ? " (your chosen time)" : ""}</div></div>
      </div>
      <div class="verdict-big ${cls}">${headline}</div>
      <div class="eta">Expected arrival around <b>${hhmm(eta)}</b> <span class="muted">(scheduled ${hhmm(f.arr)})</span></div>

      <div class="card-sec">
        <div class="sec-title">Chance of arriving 1 hour or more late</div>
        <div class="risk">${ring(f.risk)}<div class="risk-txt">${compare}</div></div>
      </div>

      <div class="card-sec">
        <div class="sec-title">Safest time to fly this route <span class="muted">${D.carriers[f.carrier]}</span></div>
        <div class="bars">${bars}</div>
        <div class="bars-x"><span>5 AM</span><span>11 AM</span><span>5 PM</span><span>11 PM</span></div>
        <div class="best-line">Shorter bar = lower chance of a long delay. ${best.h === f.hour ? "This flight leaves in the safest hour." : `Flights around <b>${fmtHour(best.h)}</b> are the safest bet.`}</div>
      </div>

      <div class="fine">Estimates come from 2025–26 flight records and the weather you picked, and can be off by about 25 minutes either way. <a href="#model">How it works</a></div>`;
  }

  // ---------------- model section ----------------
  function renderCharts() {
    const R = RESULTS, el = document.getElementById("charts");
    if (!R || !el) return;
    // calibration as paired bars: what we predicted vs. what happened, 5 groups (pairs of deciles)
    const groups = [];
    for (let i = 0; i < 10; i += 2) {
      const a = R.calibration[i], b = R.calibration[i + 1];
      groups.push({ p: (a.p + b.p) / 2, o: (a.o + b.o) / 2 });
    }
    const names = ["Lowest risk", "Low", "Medium", "High", "Highest risk"];
    const mx = Math.max(...groups.map((g) => Math.max(g.p, g.o)));
    const cal = groups.map((g, i) => `
      <div class="cg">
        <div class="cbars">
          <div class="cb pred" style="height:${(g.p / mx) * 100}%"><span>${Math.round(g.p * 100)}%</span></div>
          <div class="cb obs" style="height:${(g.o / mx) * 100}%"><span>${Math.round(g.o * 100)}%</span></div>
        </div>
        <div class="cl">${names[i]}</div>
      </div>`).join("");
    const imp = R.importance.map((r) => `<div class="hrow"><span class="hl">${r.label}</span>
        <span class="htrack"><span class="hbar" style="width:${(r.pct / R.importance[0].pct) * 100}%"></span></span><span class="hv">${r.pct.toFixed(0)}%</span></div>`).join("");
    const maxM = Math.max(...R.regression.map((r) => r.mae_bad));
    const regRows = (key) => R.regression.map((r) => `<div class="hrow ${r.key === "lgbm_te_wxnow_l1" ? "hi" : ""}"><span class="hl">${r.label}</span>
        <span class="htrack"><span class="hbar" style="width:${(r[key] / maxM) * 100}%"></span></span><span class="hv">${r[key].toFixed(1)}</span></div>`).join("");

    el.innerHTML = `
      <div class="chart wide">
        <div class="ch-title">When FlightCast says “20%”, does it happen about 20% of the time?</div>
        <div class="legend"><span><i class="pred"></i>What we predicted</span><span><i class="obs"></i>What actually happened</span></div>
        <div class="cal-bars">${cal}</div>
        <div class="ch-note">5.2 million 2026 flights, split into five equal groups by predicted risk of a 1-hour+ delay. Matching bars mean the percentages can be trusted.</div>
      </div>
      <div class="chart">
        <div class="ch-title">What matters most for delays</div>
        <div class="hbars">${imp}</div>
        <div class="ch-note">How much the model leans on each kind of information. Which airports you fly between matters most; weather is third.</div>
      </div>`;
    const tech = document.getElementById("tech-reg");
    if (tech) {
      tech.innerHTML = regRows("mae");
      document.getElementById("tech-seg").onclick = (e) => {
        const b = e.target.closest("button"); if (!b) return;
        document.querySelectorAll("#tech-seg button").forEach((x) => x.classList.toggle("on", x === b));
        tech.innerHTML = regRows(b.dataset.k);
      };
    }
  }

  // ---------------- map ----------------
  function initMap() {
    // Page scrolling stays page scrolling: zoom with Ctrl/⌘ + scroll, pan with two fingers on touch screens.
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    map = L.map("map", {
      zoomControl: false, attributionControl: true, worldCopyJump: true,
      gestureHandling: true,
      gestureHandlingOptions: { duration: 1200, text: {
        touch: "Use two fingers to move the map",
        scroll: `Use ${mac ? "⌘" : "Ctrl"} + scroll to zoom the map`,
        scrollMac: "Use ⌘ + scroll to zoom the map" } },
    }).setView([39, -96], 4);
    L.control.zoom({ position: "bottomleft" }).addTo(map);
    tiles = L.tileLayer(TILES[theme()], {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }

  function arc(a, b, n = 64) {
    const rad = Math.PI / 180, deg = 180 / Math.PI;
    const [la1, lo1, la2, lo2] = [a.lat * rad, a.lon * rad, b.lat * rad, b.lon * rad];
    const d = 2 * Math.asin(Math.sqrt(Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
    if (d === 0) return [[a.lat, a.lon]];
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
      const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
      const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
      const z = A * Math.sin(la1) + B * Math.sin(la2);
      pts.push([Math.atan2(z, Math.sqrt(x * x + y * y)) * deg, Math.atan2(y, x) * deg]);
    }
    for (let i = 1; i < pts.length; i++) {           // keep longitudes continuous across the antimeridian
      while (pts[i][1] - pts[i - 1][1] > 180) pts[i][1] -= 360;
      while (pts[i][1] - pts[i - 1][1] < -180) pts[i][1] += 360;
    }
    return pts;
  }

  function drawRoute(fit = true) {
    layer.clearLayers();
    const a = D.airports[state.origin], b = D.airports[state.dest];
    const pts = arc(a, b);
    L.polyline(pts, { color: cssVar("--accent"), weight: 9, opacity: 0.15 }).addTo(layer);
    L.polyline(pts, { color: cssVar("--accent"), weight: 3, opacity: 0.95 }).addTo(layer);
    const pin = (p, code, cls) => L.marker([p.lat, p.lon], { icon: L.divIcon({ className: "", html: `<span class="apt-pin ${cls}">${code}</span>`, iconSize: [0, 0] }) }).addTo(layer);
    pin(a, state.origin, ""); pin(pts[pts.length - 1] && { lat: pts[pts.length - 1][0], lon: pts[pts.length - 1][1] }, state.dest, "dst");
    if (!fit) return;
    const wide = window.innerWidth > 860;
    map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [60, 60], paddingBottomRight: [wide ? 460 : 40, 60], maxZoom: 7 });
  }

  // ---------------- boot ----------------
  setupForm();
  load().then(() => {
    const p = new URLSearchParams(location.search);
    if (p.get("from") && p.get("to") && D.airports[p.get("from")] && D.airports[p.get("to")]) go(p.get("from"), p.get("to"));
  }).catch((e) => {
    $("#loader").innerHTML = "Couldn't load the model. Refresh to try again.";
    console.error(e);
  });
})();
