/* FlightCast front end: builds the 39-feature vector exactly as train_models.py / pipeline/gold.py do,
   then scores it with the two exported LightGBM models (gbm.js). */
(() => {
  const $ = (s) => document.querySelector(s);
  const state = { origin: null, dest: null, carrier: null, wxO: "clear", wxD: "clear" };
  let D, M_DELAY, M_RISK, map, layer;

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
  const TILES = {
    light: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    dark: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
  };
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
    const get = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p); return r.json(); });
    [D, M_DELAY, M_RISK] = await Promise.all([get("data/lookups.json"), get("data/model_delay.json"), get("data/model_risk60.json")]);
    D.vidx = {};
    for (const c of ["carrier", "origin", "dest"]) D.vidx[c] = Object.fromEntries(D.vocab[c].map((v, i) => [v, i]));
    D.list = Object.entries(D.airports).map(([code, a]) => ({ code, ...a })).sort((a, b) => b.n - a.n);
    $("#loader").classList.add("hidden");
  }

  function te(table, key) {
    const r = D[table][key];
    return r ? r : [D.meta.global_mean, 0];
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
      ...WX[wxO].v, ...WX[wxD].v,
    ];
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
    for (let h = 0; h < 24; h++) hs.add(new Option(fmtHour(h), h));
    hs.value = 17;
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
    $("#hour").addEventListener("change", () => { if (!$("#app").classList.contains("hidden")) run(); });
    $("#date").addEventListener("change", () => { if (!$("#app").classList.contains("hidden")) run(); });

    const pop = [["ORD", "LGA"], ["ATL", "MCO"], ["DEN", "LAS"], ["JFK", "LAX"], ["DFW", "ORD"], ["SFO", "SEA"]];
    $("#quick").innerHTML = pop.map(([o, de]) => `<button data-o="${o}" data-d="${de}"><b>${o}</b> → <b>${de}</b></button>`).join("");
    $("#quick").onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.o, b.dataset.d); };
  }

  function go(o, de) {
    state.origin = o; state.dest = de; state.carrier = null;
    $("#origin").value = airportLabel(o); $("#dest").value = airportLabel(de);
    run();
  }

  function chips(el, key) {
    el.innerHTML = Object.entries(WX).map(([k, w]) =>
      `<button class="chip ${state[key] === k ? "on" : ""}" data-k="${k}"><span class="ic">${w.ic}</span>${w.label}</button>`).join("");
    el.onclick = (e) => { const b = e.target.closest(".chip"); if (b) { state[key] = b.dataset.k; chips(el, key); render(); } };
  }

  // ---------------- results ----------------
  function inputs() {
    const [y, m, d] = $("#date").value.split("-").map(Number);
    return { date: new Date(y, m - 1, d), hour: +$("#hour").value };
  }

  function run() {
    if (!D) return;
    if (!state.origin || !state.dest) {
      (!state.origin ? $("#origin") : $("#dest")).focus(); return;
    }
    if (state.origin === state.dest) { $("#dest").focus(); return; }
    document.body.classList.add("app-mode");
    $("#app").classList.remove("hidden");
    chips($("#wx-o"), "wxO"); chips($("#wx-d"), "wxD");
    if (!map) initMap();
    setTimeout(() => map.invalidateSize(), 0);
    state.carrier = null;
    render();
    drawRoute();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function classify(min) { return min < 5 ? "good" : min < 20 ? "warn" : "bad"; }
  function delayText(min) {
    const r = Math.round(min);
    if (r < 0) return `${-r} min early`;
    if (r === 0) return "On time";
    return `${r} min late`;
  }

  function render() {
    const { origin, dest } = state;
    const { date, hour } = inputs();
    const A = D.airports[origin], B = D.airports[dest];
    const key = `${origin}-${dest}`;
    const route = D.routes[key];
    $("#route-title").innerHTML = `${origin} <svg viewBox="0 0 24 24"><path d="M4 12h15m-5-5 5 5-5 5"/></svg> ${dest}`;
    $("#route-sub").textContent = `${A.city} to ${B.city} · ${date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · ${fmtHour(hour)}`;
    $("#wx-o-label").textContent = `Weather at ${origin}`;
    $("#wx-d-label").textContent = `Weather at ${dest}`;

    if (!route) { renderNoRoute(origin, dest); return; }

    const opts = Object.entries(route.c).map(([carrier, [elapsed, n, last]]) => {
      const s = score({ carrier, origin, dest, date, hour, wxO: state.wxO, wxD: state.wxD, elapsed, distance: route.d });
      return { carrier, elapsed, n, last, ...s };
    }).sort((a, b) => a.risk - b.risk);
    if (!state.carrier || !route.c[state.carrier]) state.carrier = opts[0].carrier;

    $("#opt-count").textContent = `${opts.length} airline${opts.length > 1 ? "s" : ""} · sorted by risk`;
    $("#options").innerHTML = opts.map((o, i) => `
      <div class="opt ${o.carrier === state.carrier ? "sel" : ""}" data-c="${o.carrier}">
        ${badge(o.carrier)}
        <div>
          <div class="opt-name">${D.carriers[o.carrier]}${i === 0 && opts.length > 1 ? `<span class="tag-best">Lowest risk</span>` : ""}</div>
          <div class="opt-meta">${Math.floor(o.elapsed / 60)}h ${Math.round(o.elapsed % 60)}m scheduled · ${fmtNum(o.n)} flights in data${o.last < "2026-01-01" ? " · not flown in 2026" : ""}</div>
        </div>
        <div class="opt-right">
          <span class="pill ${classify(o.delay)}">${delayText(o.delay)}</span>
          <div class="opt-risk">${(o.risk * 100).toFixed(0)}% chance 60+ min</div>
        </div>
      </div>`).join("");
    $("#options").onclick = (e) => { const el = e.target.closest(".opt"); if (el) { state.carrier = el.dataset.c; render(); } };

    renderCard(opts.find((o) => o.carrier === state.carrier), route, date, hour);
  }

  function renderNoRoute(origin, dest) {
    $("#opt-count").textContent = "";
    const from = Object.entries(D.routes).filter(([k]) => k.startsWith(origin + "-"))
      .map(([k, r]) => [k.split("-")[1], Object.values(r.c).reduce((s, c) => s + c[1], 0)])
      .sort((a, b) => b[1] - a[1]).slice(0, 6);
    $("#options").innerHTML = `<div class="empty"><h4>No nonstop flights found</h4>
      The BTS data (Jan 2025 to Sep 2026) has no nonstop ${origin} → ${dest} service, so there is nothing to score.
      ${from.length ? `Popular nonstops from ${origin}:<div class="quick">${from.map(([d]) => `<button data-o="${origin}" data-d="${d}"><b>${origin}</b> → <b>${d}</b></button>`).join("")}</div>` : ""}</div>`;
    $("#options").onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.o, b.dataset.d); };
    $("#card").innerHTML = `<div class="card-when">Pick another destination to see a forecast.</div>`;
  }

  function ring(p) {
    const r = 32, c = 2 * Math.PI * r, col = p < 0.1 ? "var(--good)" : p < 0.2 ? "var(--warn)" : "var(--bad)";
    return `<svg class="ring" viewBox="0 0 76 76"><circle class="bg" cx="38" cy="38" r="${r}"/>
      <circle class="fg" cx="38" cy="38" r="${r}" stroke="${col}" stroke-dasharray="${(c * Math.min(p, 1)).toFixed(1)} ${c.toFixed(1)}"/>
      <text x="38" y="38">${Math.round(p * 100)}%</text></svg>`;
  }

  function renderCard(o, route, date, hour) {
    const { origin, dest } = state;
    const cls = classify(o.delay);
    const verdict = o.delay < 0 ? "Likely to arrive early" : o.delay < 5 ? "Likely on time" : o.delay < 20 ? "Some delay expected" : "Significant delay expected";
    const base = 0.086;
    const rel = o.risk / base;

    // hour-by-hour profile for this airline
    const hours = [];
    for (let h = 5; h <= 23; h++) {
      const s = score({ carrier: o.carrier, origin, dest, date, hour: h, wxO: state.wxO, wxD: state.wxD, elapsed: o.elapsed, distance: route.d });
      hours.push({ h, ...s });
    }
    const maxR = Math.max(...hours.map((x) => x.risk), 0.05);
    const best = hours.reduce((a, b) => (b.risk < a.risk ? b : a));
    const bars = hours.map((x) => `<div class="bar ${x.h === hour ? "cur" : ""} ${x.h === best.h ? "best" : ""}" data-h="${x.h}"
        style="height:${Math.max(6, (x.risk / maxR) * 100)}%"><span class="tip">${fmtHour(x.h)} · ${(x.risk * 100).toFixed(0)}% · ${delayText(x.delay)}</span></div>`).join("");

    const big = Math.round(o.delay);
    $("#card").innerHTML = `
      <div class="card-top">
        ${badge(o.carrier)}
        <div><div class="card-air">${D.carriers[o.carrier]}</div>
        <div class="card-when">${origin} → ${dest} · departs ${fmtHour(hour)}</div></div>
      </div>
      <div class="big"><span class="n">${big > 0 ? "+" : big < 0 ? "−" : ""}${Math.abs(big)}</span><span class="u">min</span></div>
      <div class="verdict ${cls}">${verdict}</div>
      <div class="card-when" style="margin-top:4px">Median predicted arrival vs. schedule. ${delayText(o.delay)}.</div>

      <div class="card-sec">
        <div class="sec-title">Risk of a 60+ minute delay</div>
        <div class="risk">${ring(o.risk)}
          <div class="risk-txt"><b>${rel >= 1 ? rel.toFixed(1) + "× the" : Math.round((1 - rel) * 100) + "% below the"}</b> average flight (8.6% of 2026 flights arrived 60+ min late).</div>
        </div>
      </div>

      <div class="card-sec">
        <div class="sec-title">Best time to fly <span class="muted">${D.carriers[o.carrier]} · 5 AM–11 PM</span></div>
        <div class="bars" id="bars">${bars}</div>
        <div class="bars-x"><span>5 AM</span><span>11 AM</span><span>5 PM</span><span>11 PM</span></div>
        <div class="best-line">${best.h === hour ? "You picked the lowest-risk hour." : `Lowest risk at <b>${fmtHour(best.h)}</b>: ${(best.risk * 100).toFixed(0)}% vs. ${(o.risk * 100).toFixed(0)}% now.`} Tap a bar to switch.</div>
      </div>

      <div class="card-sec">
        <div class="sec-title">Route facts</div>
        <div class="facts">
          <div class="fact"><div class="k">Distance</div><div class="v">${fmtNum(Math.round(route.d))} mi</div></div>
          <div class="fact"><div class="k">Scheduled time</div><div class="v">${Math.floor(o.elapsed / 60)}h ${Math.round(o.elapsed % 60)}m</div></div>
          <div class="fact"><div class="k">Route avg. delay (2025)</div><div class="v">${te("te_route", `${origin}-${dest}`)[0].toFixed(1)} min</div></div>
          <div class="fact"><div class="k">${origin} at ${fmtHour(hour)}</div><div class="v">${te("te_origin_hour", `${origin}|${hour}`)[0].toFixed(1)} min avg</div></div>
        </div>
        <div class="fine">The model's typical error is about 25 minutes, so read this as a risk signal, not a guarantee. Historical averages are from 2025 training flights and smoothed toward the overall mean (+${D.meta.global_mean.toFixed(1)} min).</div>
      </div>`;
    $("#bars").onclick = (e) => { const b = e.target.closest(".bar"); if (b) { $("#hour").value = b.dataset.h; render(); } };
  }

  // ---------------- map ----------------
  function initMap() {
    map = L.map("map", { zoomControl: false, attributionControl: true, worldCopyJump: true }).setView([39, -96], 4);
    L.control.zoom({ position: "bottomleft" }).addTo(map);
    tiles = L.tileLayer(TILES[theme()], {
      maxZoom: 18, subdomains: "abcd",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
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
