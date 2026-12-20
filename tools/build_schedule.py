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
for v in out.values(): v.sort(key=lambda r: (r[2], r[0], r[1]))
json.dump({"source": "BTS On-Time Reporting, September 2026", "flights": out}, open(sys.argv[3], "w"), separators=(",", ":"))
print("routes", len(out), "flights", sum(map(len, out.values())))
