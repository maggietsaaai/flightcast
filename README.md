# FlightCast web app

Arrival-delay forecasts for US domestic flights, served as a static site: both LightGBM models run **in the browser**, so there is no backend.

**Live:** https://maggietsaaai.github.io/flightcast/

## What it does

- Search any nonstop route in the BTS on-time data (Jan 2025 – Sep 2026), with a date and departure hour.
- Set METAR weather at each airport 2 h before departure (clear, cloudy, rain, storm, snow, fog, windy).
- Every airline on the route is scored with
  - **median arrival delay** (minutes): `lgbm_te_wxnow_l1`, LightGBM with an L1 objective, test MAE 25.45 min
  - **P(delay ≥ 60 min)**: `clf60_te_wxnow`, LightGBM binary classifier, test AUC 0.717
- An hour-by-hour chart shows the lowest-risk departure time.

## How it's built

| Piece | File |
|---|---|
| LightGBM text model → compact JSON | `tools/convert_model.py` |
| Tree-ensemble evaluator (LightGBM semantics: categorical bitsets, missing-value routing) | `site/gbm.js` |
| Parity check vs. `lightgbm.Booster.predict` (max abs diff 4e-6 min / 2e-7 prob) | `tools/validate.py` |
| Target-encoding lookups + category vocab rebuilt with the pipeline's own split/encoding code | `tools/build_lookups.py` |
| App bundle (airports, routes, encodings) | `tools/build_app_data.py` → `site/data/lookups.json` |
| End-to-end check on 200k real 2026 flights | `tools/check_chain.py` |
| Team linear-regression baseline → JSON (shown next to every prediction; matches sklearn to 1e-14) | `tools/export_linear.py` → `site/data/model_linear.json` |
| Airport × month weather climatology from the METAR archive (shown on the weather chips) | `tools/build_weather_climate.py` → `site/data/climate.json` |
| Flight numbers + scheduled times (BTS Sep 2026 full file, flights flown 2+ times) | `tools/build_schedule.py` → `site/data/flights.json` |
| Model-comparison, calibration and feature-importance charts | `reports/model_results.json` → `site/data/results.json` |

The feature vector is the same 39 features as in training: airline/origin/destination (as training-category codes),
month, weekday, departure hour, distance, scheduled block time, six smoothed target encodings, log route count,
and 12 METAR features per airport.

## Run locally

```bash
cd site && python3 -m http.server 8000   # open http://localhost:8000
```

Data: BTS Reporting Carrier On-Time Performance; IEM ASOS/METAR. Map © OpenStreetMap contributors.
CS 441 Applied Machine Learning, UIUC.
