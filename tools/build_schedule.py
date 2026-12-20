"""Flight numbers + scheduled times for the web app, from a BTS Reporting Carrier On-Time month that has
Flight_Number_Reporting_Airline (extracted to [route, carrier, flight_no, dep_hhmm, arr_hhmm, elapsed, weekday_mask]).
Keeps flights flown at least twice that month on routes the model knows. Output: site/data/flights.json
"""
import gzip, json, sys, collections
rows = json.load(gzip.open(sys.argv[1]))
known = json.load(open(sys.argv[2]))["routes"]
out = collections.defaultdict(list)
for route, c, fn, dep, arr, el, mask in rows:
    if route in known and c in known[route]["c"]:
        out[route].append([c, fn, dep % 2400, arr % 2400, el, mask])
# One row per flight number per weekday. A flight number can show up with several departure times in a month
# (schedule changes, weekday vs. weekend timings). For every weekday, keep only the version flown on the most
# weekdays overall (ties: earliest departure), so the same flight number never appears twice on one day.
for route, v in out.items():
    groups = collections.defaultdict(list)
    for r in v: groups[(r[0], r[1])].append(r)
    kept = []
    for variants in groups.values():
        variants.sort(key=lambda r: (-bin(r[5]).count("1"), r[2]))
        masks = [0] * len(variants)
        for bit in range(7):
            for i, r in enumerate(variants):
                if (r[5] >> bit) & 1:
                    masks[i] |= 1 << bit; break
        kept += [[*r[:5], m] for r, m in zip(variants, masks) if m]
    out[route] = sorted(kept, key=lambda r: (r[2], r[0], r[1]))
json.dump({"source": "BTS On-Time Reporting, September 2026", "flights": out}, open(sys.argv[3], "w"), separators=(",", ":"))
print("routes", len(out), "flights", sum(map(len, out.values())))
