import json, math, airportsdata, collections
L = json.load(open("lookups_raw.json"))
A = airportsdata.load("IATA")
r1 = lambda x: round(x, 3)
CARRIERS = {"AA":"American Airlines","AS":"Alaska Airlines","B6":"JetBlue","DL":"Delta Air Lines","F9":"Frontier",
 "G4":"Allegiant Air","HA":"Hawaiian Airlines","MQ":"Envoy Air (American Eagle)","NK":"Spirit Airlines",
 "OH":"PSA Airlines (American Eagle)","OO":"SkyWest","UA":"United Airlines","WN":"Southwest","YX":"Republic Airways"}
te = lambda name, keyf: {keyf(r): [r1(r[f"te_{name}"]), r[f"n_{name}"]] for r in L[name]}
origin = te("origin", lambda r: r["origin"]); dest = te("dest", lambda r: r["dest"])
codes = sorted({r["origin"] for r in L["routes"]} | {r["dest"] for r in L["routes"]})
traffic = collections.Counter()
for r in L["routes"]:
    traffic[r["origin"]] += r["n"]; traffic[r["dest"]] += r["n"]
airports = {}
for c in codes:
    a = A.get(c)
    if not a: continue
    airports[c] = {"name": a["name"], "city": a["city"], "state": a["subd"], "lat": round(a["lat"], 4),
                   "lon": round(a["lon"], 4), "tz": a["tz"], "n": traffic[c]}
missing = [c for c in codes if c not in airports]
routes = collections.defaultdict(lambda: {"c": {}})
for r in L["routes"]:
    k = r["origin"] + "-" + r["dest"]
    routes[k]["d"] = r["distance"]
    routes[k]["c"][r["carrier"]] = [r["elapsed"], r["n"], r["last_date"]]
rte = te("route", lambda r: r["origin"] + "-" + r["dest"])
out = {
  "meta": {"global_mean": r1(L["global_mean"]), "n_train": L["n_train"], "smoothing": L["smoothing"]},
  "vocab": L["vocab"], "carriers": {c: CARRIERS[c] for c in L["vocab"]["carrier"]},
  "airports": airports, "routes": routes, "te_route": rte,
  "te_carrier": te("carrier", lambda r: r["carrier"]), "te_origin": origin, "te_dest": dest,
  "te_origin_hour": te("origin_hour", lambda r: f'{r["origin"]}|{r["dep_hour"]}'),
  "te_carrier_month": te("carrier_month", lambda r: f'{r["carrier"]}|{r["month"]}'),
}
json.dump(out, open("/home/claude/fc/site/data/lookups.json", "w"), separators=(",", ":"))
print("airports", len(airports), "missing coords", missing, "routes", len(routes))
