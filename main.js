{
  const $ = (id) => document.getElementById(id), body = document.body;
  const S = { from: "ORD", to: "LGA", date: iso(plusDays(7)), wxA: "clear", wxO: "clear", wxD: "clear", chose: false, sel: null, risk: false, told: false };
  const START = { ORD: "Chicago", LGA: "New York" };
  const city = (c) => ((D && D.airports[c] ? D.airports[c].city : START[c]) || c);
  const day = (v, o = { weekday: "short", month: "short", day: "numeric" }) => parseDate(v).toLocaleDateString("en-US", o);
  const pct = (r) => (r < 0.005 ? "<1%" : `${Math.round(r * 100)}%`);
  const WORD = { clear: "clear skies", cloudy: "clouds", rain: "rain", storm: "storms", snow: "snow", fog: "fog", wind: "strong wind" };
  let night = new Date().getHours() < 6 || new Date().getHours() >= 19, busy;

  /* ---------- the question ---------- */
  const fit = () => {
    for (const k of ["from", "to"]) { $(`g-${k}`).textContent = $(k).value || " "; $(`c-${k}`).textContent = S[k] || ""; }
    $("g-date").textContent = day(S.date); $("g-wx").textContent = WORD[S.wxA]; $("wxA").setAttribute("aria-label", `Weather: ${WORD[S.wxA]}`);
  };
  function fill() { for (const k of ["from", "to"]) if (S[k]) $(k).value = city(S[k]); fit(); }
  const homeSky = () => { Sky.set(night ? 22 : 12, S.wxA); $("mode").textContent = night ? "Day" : "Night"; };
  $("mode").onclick = () => { night = !night; homeSky(); };

  // Put a panel under the word it belongs to, as tall as the window allows; scroll a little if there is no room.
  const touch = matchMedia("(pointer: coarse)");
  function place(panel, word) {
    panel.hidden = false; panel.style.maxHeight = "";
    const a = word.getBoundingClientRect(), b = panel.offsetParent.getBoundingClientRect(), want = Math.min(panel.scrollHeight, 440), room = (window.visualViewport ? visualViewport.height : innerHeight) - a.bottom - 24;
    panel.style.left = `${Math.max(0, Math.min(a.left - b.left, b.width - panel.offsetWidth))}px`; word.classList.add("open");
    // like iOS: open downward, or upward when there is more room above (the airport list always opens downward, under the typing)
    const up = !panel.id.startsWith("l-") && want > room && a.top - 24 > room, h = up ? Math.min(want, a.top - 24) : Math.max(want < 380 ? Math.min(want, 300) : 300, Math.min(want, room));
    panel.classList.toggle("up", up); panel.style.maxHeight = `${h}px`; panel.style.top = up ? `${a.top - b.top - h - 10}px` : `${a.bottom - b.top + 12}px`;
    if (up) return;
    if (touch.matches && panel.classList.contains("list")) { if (room < 110) scrollBy({ top: a.top - 8 }); return; }
    setTimeout(() => { if (panel.hidden) return; const over = panel.getBoundingClientRect().bottom + 12 - innerHeight; if (over > 0) scrollBy({ top: Math.min(over, word.getBoundingClientRect().top - 8), behavior: "smooth" }); }, 280);   // once it has finished opening
  }

  const row = (a) => ({ code: a.code, city: a.city, state: a.state && a.state !== a.city ? a.state : "" });
  const flightsOn = (o, d) => { const r = D.routes[`${o}-${d}`]; return r ? Object.values(r.c).reduce((n, c) => n + c[1], 0) : 0; };
  // Every airport is reachable by scrolling. "To" starts with the places you can fly to nonstop.
  function choices(k, text) {
    const q = norm(text), AZ = (l) => [...l].sort((a, b) => a.city.localeCompare(b.city) || b.n - a.n), other = S[k === "to" ? "from" : "to"];
    if (q) {
      const words = q.split(" ").map((w) => ` ${w}`), first = match(text), rest = D.list.filter((a) => words.every((w) => a.hay.includes(w)) && !first.includes(a));
      return [["", [...first, ...rest]]];
    }
    if (k === "to" && other) return [[`Nonstop from ${city(other)}`, D.list.filter((a) => flightsOn(other, a.code)).sort((a, b) => flightsOn(other, b.code) - flightsOn(other, a.code))]];
    return [["Busiest airports", D.list.slice(0, 8)], [`All ${D.list.length} airports`, AZ(D.list)]];
  }
  for (const k of ["from", "to"]) {
    const inp = $(k), ul = $(`l-${k}`), word = inp.parentElement; let items = [], at = 0;
    const shut = () => { ul.hidden = true; word.classList.remove("open"); inp.setAttribute("aria-expanded", "false"); inp.removeAttribute("aria-activedescendant"); };
    const mark = () => {
      ul.querySelectorAll("[role=option]").forEach((li, i) => li.setAttribute("aria-selected", i === at));
      const li = $(`${k}${at}`); if (!li) return; inp.setAttribute("aria-activedescendant", li.id);
      const a = li.getBoundingClientRect(), b = ul.getBoundingClientRect(); if (a.bottom > b.bottom - 8) ul.scrollTop += a.bottom - b.bottom + 8; else if (a.top < b.top + 40) ul.scrollTop -= b.top + 40 - a.top;
    };
    const show = () => {
      items = []; at = 0; let html = !D || !(S[k] || !inp.value) ? "" : touch.matches ? `<li class="find" role="presentation"><button type="button" data-find tabindex="-1">Search</button></li>` : `<li class="group hint" role="presentation">Type a city, or choose one</li>`;
      if (D) for (const [title, list] of choices(k, S[k] ? "" : inp.value)) {
        if (title) html += `<li class="group" role="presentation">${title}</li>`;
        for (const a of list) { const r = row(a); html += `<li role="option" class="${a.code === S[k] ? "on" : ""}" id="${k}${items.length}" data-i="${items.length}"><span>${r.city}</span><small>${r.state}</small><b>${r.code}</b></li>`; items.push(a); }
      }
      ul.innerHTML = html || `<li class="group">${D ? "No airport by that name. Try a city or a 3-letter code." : "Loading airports"}</li>`;
      ul.scrollTop = 0; inp.setAttribute("aria-expanded", "true"); place(ul, word); mark();
    };
    const pick = (a) => { S[k] = a.code; inp.value = a.city; fit(); shut(); $("msg").textContent = ""; };
    // On a phone the word opens the menu without the keyboard; the keyboard comes with Search.
    let typing = false; inp.readOnly = touch.matches; touch.addEventListener("change", () => (inp.readOnly = touch.matches));
    inp.onfocus = () => { if (!inp.readOnly) inp.select(); show(); };
    inp.onclick = () => { if (S[k] && !inp.readOnly) { inp.select(); setTimeout(() => document.activeElement === inp && S[k] && inp.select(), 0); } if (ul.hidden) show(); };   // Safari drops the selection made on focus
    inp.oninput = () => { S[k] = null; fit(); show(); };
    inp.onkeydown = (e) => {
      if (e.key === "ArrowDown") { if (ul.hidden) show(); else { at = Math.min(at + 1, items.length - 1); mark(); } e.preventDefault(); }
      else if (e.key === "ArrowUp") { at = Math.max(0, at - 1); mark(); e.preventDefault(); }
      else if (e.key === "Enter" && !ul.hidden && items[at] && (!S[k] || at)) { pick(items[at]); e.preventDefault(); }
      else if (e.key === "Escape") shut();
    };
    inp.onblur = () => { if (typing) return; shut(); inp.readOnly = touch.matches; if (!S[k]) { const a = resolve(inp.value); if (a) pick(a); } };
    ul.onmousedown = (e) => e.preventDefault();                 // keep the word focused while the list is scrolled or clicked
    ul.onclick = (e) => {
      if (e.target.closest("[data-find]")) { typing = true; inp.blur(); inp.readOnly = false; inp.focus(); typing = false; return; }
      const li = e.target.closest("[data-i]"); if (li) pick(items[+li.dataset.i]);
    };
  }

  /* our own calendar: the browser's is blocked inside embedded pages */
  const cal = $("cal"), dateBtn = $("date"); let month;
  const shutCal = (back) => { cal.hidden = true; dateBtn.classList.remove("open"); dateBtn.setAttribute("aria-expanded", "false"); if (back) dateBtn.focus({ preventScroll: true }); };
  function drawCal(focus) {
    const y = month.getFullYear(), m = month.getMonth(), lead = month.getDay(), n = new Date(y, m + 1, 0).getDate(), first = iso(month), end = iso(new Date(y, m, n));
    const arrow = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? "m15 5-7 7 7 7" : "m9 5 7 7-7 7"}"/></svg>`;
    cal.innerHTML = `<header><span aria-live="polite">${month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span><span><button type="button" data-m="-1" aria-label="Previous month" ${first <= DATE_MIN ? "disabled" : ""}>${arrow(-1)}</button><button type="button" data-m="1" aria-label="Next month" ${end >= DATE_MAX ? "disabled" : ""}>${arrow(1)}</button></span></header>
      <div>${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<span>${d}</span>`).join("")}${"<span></span>".repeat(lead)}${Array.from({ length: n }, (_, i) => { const v = iso(new Date(y, m, i + 1)); return `<button type="button" data-v="${v}" aria-label="${day(v, { weekday: "long", month: "long", day: "numeric" })}" aria-pressed="${v === S.date}" tabindex="${v === (focus || S.date) ? 0 : -1}" ${validDate(v) ? "" : "disabled"}>${i + 1}</button>`; }).join("")}</div>`;
    if (!cal.querySelector('[tabindex="0"]')) { const b = cal.querySelector("[data-v]:not(:disabled)"); if (b) b.tabIndex = 0; }
    if (focus) { const b = cal.querySelector(`[data-v="${focus}"]`); if (b) b.focus({ preventScroll: true }); }
  }
  if (window.visualViewport) visualViewport.addEventListener("resize", () => { for (const k of ["from", "to"]) if (!$(`l-${k}`).hidden) place($(`l-${k}`), $(k).parentElement); });
  dateBtn.onclick = () => {
    if (!cal.hidden) return shutCal();
    const d = parseDate(S.date); month = new Date(d.getFullYear(), d.getMonth(), 1); drawCal(); place(cal, dateBtn); dateBtn.setAttribute("aria-expanded", "true"); cal.querySelector('[tabindex="0"]').focus({ preventScroll: true });
  };
  cal.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.m) { const k = b.dataset.m; month = new Date(month.getFullYear(), month.getMonth() + +k, 1); drawCal(); const again = cal.querySelector(`[data-m="${k}"]`); (again.disabled ? cal.querySelector('[tabindex="0"]') : again).focus({ preventScroll: true }); }
    else { S.date = b.dataset.v; fit(); shutCal(true); }
  };
  cal.onkeydown = (e) => {
    if (e.key === "Escape") { shutCal(true); return; }
    const v = e.target.dataset.v, step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; if (!v || !step) return;
    e.preventDefault(); const d = parseDate(v); d.setDate(d.getDate() + step); if (!validDate(iso(d))) return;
    month = new Date(d.getFullYear(), d.getMonth(), 1); drawCal(iso(d));
  };
  document.addEventListener("pointerdown", (e) => { if (!cal.hidden && !cal.contains(e.target) && !dateBtn.contains(e.target)) shutCal(); });
  cal.addEventListener("focusout", (e) => { if (e.relatedTarget && !cal.contains(e.relatedTarget) && e.relatedTarget !== dateBtn) shutCal(); });

  // The list that opens would cover the message, so the reason is repeated at the top of the list.
  function ask(k, why) { $(k).focus(); $("msg").textContent = why; if (!$(`l-${k}`).hidden) $(`l-${k}`).insertAdjacentHTML("afterbegin", `<li class="why" role="presentation">${why}</li>`); }
  $("ask").onsubmit = (e) => {
    e.preventDefault(); shutWx();
    if (!D) { busy = true; $("msg").textContent = "One moment, the forecast is still loading."; return; }
    for (const k of ["from", "to"]) if (!S[k]) {
      const near = closest($(k).value), many = match($(k).value).length;
      ask(k, !$(k).value.trim() ? "Which city?" : many ? "There are a few airports by that name. Pick one from the list." : near ? `Did you mean ${near.city}?` : "We don't know that airport. Try a city or a 3-letter code."); return;
    }
    if (S.from === S.to) { ask("to", "Those are the same airport."); return; }
    if (!D.routes[`${S.from}-${S.to}`]) { ask("to", `There are no nonstop flights from ${city(S.from)} to ${city(S.to)} in our records. Try another city.`); return; }
    $("msg").textContent = ""; S.sel = null; S.wxO = S.wxD = S.wxA; tell(true); link(true);
  };

  /* ---------- the answer ---------- */
  function flights() {
    const key = `${S.from}-${S.to}`, route = D.routes[key], date = parseDate(S.date), dow = (date.getDay() + 6) % 7;
    let list = ((D.flights || {})[key] || []).filter((f) => (f[5] >> dow) & 1).map((f) => ({ id: f[0] + f[1], carrier: f[0], fn: f[1], dep: f[2], arr: f[3], elapsed: f[4], hour: Math.floor(f[2] / 100) % 24 }));
    const example = !list.length;
    if (example) list = Object.entries(route.c).map(([c, [el]]) => ({ id: c, carrier: c, fn: null, dep: 1700, arr: addMin(1700, el), elapsed: el, hour: 17 }));
    for (const f of list) Object.assign(f, score({ carrier: f.carrier, origin: S.from, dest: S.to, date, hour: f.hour, wxO: S.wxO, wxD: S.wxD, elapsed: f.elapsed, distance: route.d }));
    return { list, example };
  }
  const vague = (f) => Math.round(f.risk * 100) >= 40 || Math.round(f.delay) >= 60;       // too uncertain for a minute figure
  const sentence = (f) => {
    const r = Math.round(f.delay), p = Math.round(f.risk * 100);
    return vague(f) ? (p >= 50 ? "Expect a long delay." : "It could be very late.") : r <= -5 ? `Lands about ${-r} minutes early.` : r < 5 ? "Lands on time, most likely." : `Lands about ${r} minutes late.`;
  };
  const short = (f) => { const r = Math.round(f.delay); return vague(f) ? (f.risk >= 0.495 ? "Long delay likely" : "Long delay possible") : r <= -5 ? `${-r} min early` : r < 5 ? "On time" : `${r} min late`; };
  const air = (c) => D.carriers[c].replace(/ \(.*\)$/, "");
  const menu = (end) => `<button type="button" class="wx" id="${end}" aria-haspopup="listbox" aria-expanded="false" aria-label="Weather in ${city(end === "wxO" ? S.from : S.to)}: ${WORD[S[end]]}"><span>${WORD[S[end]]}</span><svg viewBox="0 0 12 8" aria-hidden="true"><path d="m1.5 1.5 4.5 4.5 4.5-4.5"/></svg></button>`;
  const wm = $("m-wx"); let wEnd = null;
  function shutWx(back) { if (!wEnd) return; const b = $(wEnd); wEnd = null; wm.hidden = true; b.classList.remove("open"); b.setAttribute("aria-expanded", "false"); if (back) b.focus({ preventScroll: true }); }
  function openWx(end) {
    if (wEnd === end) return shutWx(true); shutWx(); wEnd = end;
    wm.setAttribute("aria-label", "Weather");
    wm.innerHTML = Object.keys(WORD).map((k) => `<li role="option" tabindex="-1" data-k="${k}" class="${S[end] === k ? "on" : ""}" aria-selected="false">${WORD[k][0].toUpperCase()}${WORD[k].slice(1)}</li>`).join("");
    $(end).setAttribute("aria-expanded", "true"); place(wm, $(end)); wm.querySelector(".on").focus({ preventScroll: true });
  }
  wm.onclick = (e) => { const li = e.target.closest("[data-k]"); if (!li) return; const end = wEnd; S[end] = li.dataset.k; S.chose = true; shutWx(); if (end === "wxA") { fit(); homeSky(); } else { tell(); link(); } $(end).focus({ preventScroll: true }); };
  wm.onkeydown = (e) => {
    const li = e.target.closest("li"), to = { ArrowDown: li.nextElementSibling, ArrowUp: li.previousElementSibling, Home: wm.firstElementChild, End: wm.lastElementChild }[e.key];
    if (to) to.focus(); else if (e.key === "Enter" || e.key === " ") li.click(); else if (e.key === "Escape") shutWx(true); else if (e.key === "Tab") { shutWx(true); return; } else if (e.key.length === 1) { const m = [...wm.children].find((x) => x.textContent.toLowerCase().startsWith(e.key.toLowerCase())); if (m) m.focus(); } else return;
    e.preventDefault();
  };
  $("wxA").onclick = () => openWx("wxA");
  document.addEventListener("pointerdown", (e) => { if (wEnd && !wm.contains(e.target) && !$(wEnd).contains(e.target)) shutWx(); });

  // On a short window (a phone on its side) the horizon moves down so the words never touch it.
  function room() {
    const root = document.documentElement.style; root.removeProperty("--h"); if (!S.told) return;
    const need = $("answer").getBoundingClientRect().bottom - $("scene").getBoundingClientRect().top + 84; if (need > $("horizon").offsetTop) root.setProperty("--h", `${Math.ceil(need)}px`);
  }
  addEventListener("resize", room); document.fonts && document.fonts.ready.then(room);

  function tell(fresh) {
    shutWx(); $("msg").textContent = "";
    const { list, example } = flights(), low = list.reduce((a, b) => (b.risk < a.risk ? b : a));
    if (!list.some((f) => f.id === S.sel)) S.sel = low.id;
    const f = list.find((x) => x.id === S.sel), r = Math.round(f.delay), was = $("say").textContent, text = sentence(f);
    S.told = true; body.className = body.className.replace(/\bask\b/, "told"); $("ask").hidden = true; $("answer").hidden = $("horizon").hidden = $("ground").hidden = false; $("mode").textContent = "Ask again";
    Sky.set(Math.floor(f.arr / 100) % 24, S.wxD);
    const el = document.activeElement && document.activeElement.id;
    $("lead").innerHTML = `${air(f.carrier)}${f.fn ? ` ${f.fn}` : ""}, ${city(S.from)} (${S.from}) to ${city(S.to)} (${S.to}), ${day(S.date)} at ${hhmm(f.dep)}. ${S.chose ? "With" : "Assuming"} ${menu("wxO")} at departure and ${menu("wxD")} at arrival.`;
    for (const k of ["wxO", "wxD"]) $(k).onclick = () => openWx(k);
    if (el === "wxO" || el === "wxD") $(el).focus();
    $("say").textContent = text; if (text !== was) { $("say").classList.remove("rise"); void $("say").offsetWidth; $("say").classList.add("rise"); }
    $("odds").textContent = `The chance of arriving an hour or more late is ${pct(f.risk)}. On a typical US flight it's 9%.`;
    room();
    // horizon
    const x = (m) => ((m + 30) / 120) * 100, eta = addMin(f.arr, Math.max(r, -60)), v = vague(f), X = x(Math.max(-26, Math.min(56, r)));
    $("sun").hidden = $("guess").hidden = v; $("sun").style.left = $("guess").style.left = `${X}%`;
    $("guess").innerHTML = `<b>${hhmm(eta)}</b>`; $("t0").style.left = $("b0").style.left = `${x(0)}%`; $("t1").style.left = $("b1").style.left = `${x(60)}%`;
    $("b0").innerHTML = `<b>${hhmm(f.arr)}</b>scheduled`; $("b1").innerHTML = `<b>${hhmm(addMin(f.arr, 60))}</b>an hour late`;
    $("horizon").setAttribute("aria-label", `${v ? "No best guess." : `Best guess ${hhmm(eta)}.`} Scheduled ${hhmm(f.arr)}.`);
    // ground
    const lo = low.risk, hi = Math.max(...list.map((a) => a.risk));
    $("count").textContent = example ? "Airlines on this route" : list.length === 1 ? "The only flight that day" : pct(lo) === pct(hi) ? `All ${list.length} flights that day: ${pct(lo)}` : `${list.length} flights that day, ${pct(lo)} to ${pct(hi)}`;
    $("note").textContent = example ? "We don't have flight times for this route and day, so each airline is shown with an example 5 PM departure. The line under each one is its chance of arriving an hour or more late." : "The line under each flight is its chance of arriving an hour or more late.";
    $("sort").hidden = list.length < 2; $("sort").textContent = S.risk ? "Sort by time" : "Sort by lowest chance";
    list.sort(S.risk ? (a, b) => a.risk - b.risk : (a, b) => a.dep - b.dep);
    $("rows").innerHTML = list.map((a) => `<li><button type="button" data-id="${a.id}" aria-pressed="${a.id === S.sel}" style="--p:${Math.max(0.4, a.risk * 100)}%"><span class="t">${hhmm(a.dep)}</span><span class="f">${air(a.carrier)}${a.fn ? ` ${a.fn}` : ""}</span><span class="w">${short(a)}</span><span class="p">${pct(a.risk)}</span></button></li>`).join("");
    $("live").textContent = `${text} ${$("odds").textContent}`;
    if (fresh) { scrollTo(0, 0); $("say").focus({ preventScroll: true }); }
  }
  $("rows").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.sel = b.dataset.id; tell(); link(); scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); $("say").focus({ preventScroll: true }); };
  $("sort").onclick = () => { S.risk = !S.risk; tell(); };
  function again() { shutWx(); S.told = false; room(); if (S.wxO === S.wxD) S.wxA = S.wxO; body.className = body.className.replace(/\btold\b/, "ask"); $("ask").hidden = false; $("answer").hidden = $("horizon").hidden = $("ground").hidden = true; homeSky(); fill(); scrollTo(0, 0); }
  const day0 = $("mode").onclick; $("mode").onclick = () => { if (S.told) { again(); link(true); $("go").focus({ preventScroll: true }); } else day0(); };
  $("home").onclick = (e) => { e.preventDefault(); if (S.told) { again(); link(true); } };

  /* ---------- the address: Back returns to the question, and a copied link opens the same answer ---------- */
  function link(step) {
    const q = S.told ? `?${new URLSearchParams({ from: S.from, to: S.to, date: S.date, flight: S.sel, ...(S.chose ? { dep: S.wxO, arr: S.wxD } : {}) })}` : location.pathname;
    try { history[step ? "pushState" : "replaceState"](null, "", q); } catch (e) { /* not allowed inside some embedded pages */ }
  }
  function read() {
    const q = new URLSearchParams(location.search), from = q.get("from"), to = q.get("to"), date = q.get("date"), wx = (k) => (Object.hasOwn(WORD, q.get(k) || "") ? q.get(k) : "clear");
    if (![from, to].every((c) => /^[A-Z]{3}$/.test(c || "")) || !/^\d{4}-\d\d-\d\d$/.test(date || "") || !validDate(date) || iso(parseDate(date)) !== date) return false;
    if (D && !D.routes[`${from}-${to}`]) return false;
    Object.assign(S, { from, to, date, sel: q.get("flight"), wxO: wx("dep"), wxD: wx("arr"), chose: q.has("dep") || q.has("arr") }); S.wxA = S.wxO; return true;
  }
  const asked = () => new URLSearchParams(location.search).has("from");   // ignore ?utm_source, ?fbclid and other tracking tags
  function open() {                                             // show whatever the address says
    if (read()) { fill(); tell(true); link(); return; }
    if (asked()) { Object.assign(S, { from: "ORD", to: "LGA" }); fill(); $("msg").textContent = "That link doesn't work any more. Ask again here."; S.told = false; link(); }
  }
  addEventListener("popstate", () => { if (!D) return; if (asked()) open(); else if (S.told) again(); });

  /* ---------- start ---------- */
  if (location.search && read()) $("msg").textContent = "One moment, the forecast is still loading.";
  homeSky(); fill(); document.fonts && document.fonts.ready.then(fit);
  const get = (p) => fetch(`data/${p}.json`).then((r) => { if (!r.ok) throw new Error(p); return r.json(); });
  Promise.all(["lookups", "model_delay", "model_risk60", "climate", "flights"].map(get)).then(([d, a, b, c, f]) => {
    M_DELAY = a; M_RISK = b; CLIMATE = c; d.flights = f.flights; D = d; D.vidx = {};
    for (const k of ["carrier", "origin", "dest"]) D.vidx[k] = Object.fromEntries(D.vocab[k].map((v, i) => [v, i]));
    D.list = Object.entries(D.airports).map(([code, a]) => ({ code, ...a, hay: haystack(code, a) })).sort((x, y) => y.n - x.n);
    if (asked()) open(); else fill(); if (busy) $("ask").requestSubmit();
  }).catch((e) => { console.error(e); $("msg").textContent = "The forecast didn't load. Refresh the page to try again."; });
  window.__sky = { S, tell };                                   // used by the screenshot tests
}
