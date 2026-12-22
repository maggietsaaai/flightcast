# FlightCast web app

Arrival-delay forecasts for US domestic flights, served as a static site: both LightGBM models run **in the browser**, so there is no backend.

**Live:** https://maggietsaaai.github.io/flightcast/

## What it does

One question, one answer. The words of the question are the controls:

> Will a flight from **Chicago** to **New York** on **Tue, Dec 29** land on time in **clear skies**?

- Pick any nonstop route in the BTS on-time data (Jan 2025 – Sep 2026) and a date. You choose the weather; the site does not fetch a forecast.
- The answer is one sentence, the chance of arriving an hour or more late, and a list of every flight that day. On the answer page the weather can be set separately for departure and arrival.
- The background is the sky you would land under, drawn in WebGL from the arrival hour and weather. The horizon is the arrival timeline.
- The address holds the whole answer, so a copied link opens the same flight and Back returns to the question.

Two models score every flight:

- **median arrival delay** (minutes): `lgbm_te_wxnow_l1`, LightGBM with an L1 objective, test mean absolute error 25.45 min
- **P(delay ≥ 60 min)**: `clf60_te_wxnow`, LightGBM binary classifier, test AUC (area under the ROC curve) 0.717

When the chance of a long delay is 40% or more, or the estimate is an hour or more, the page says so in words instead of giving a minute figure. That is a display choice, not a model output.

## How it's built

| Piece | File |
|---|---|
| LightGBM text model → compact JSON | `tools/convert_model.py` |
| Page and interaction | `site/index.html`, `site/style.css`, `site/main.js` |
| Sky (WebGL shader) | `site/sky.js` |
| Feature vector, scoring and airport search | `site/engine.js` |
| Tree-ensemble evaluator (LightGBM semantics: categorical bitsets, missing-value routing) | `site/gbm.js` |
| Parity check vs. `lightgbm.Booster.predict` (max abs diff 4e-6 min / 2e-7 prob) | `tools/validate.py` |
| Target-encoding lookups + category vocab rebuilt with the pipeline's own split/encoding code | `tools/build_lookups.py` |
| App bundle (airports, routes, encodings) | `tools/build_app_data.py` → `site/data/lookups.json` |
| End-to-end check on 200k real 2026 flights | `tools/check_chain.py` |
| Team linear-regression baseline → JSON (matches sklearn to 1e-14; used by the earlier version of the site) | `tools/export_linear.py` → `site/data/model_linear.json` |
| Airport × month weather climatology from the METAR archive | `tools/build_weather_climate.py` → `site/data/climate.json` |
| Flight numbers + scheduled times (BTS Sep 2026 full file, flights flown 2+ times) | `tools/build_schedule.py` → `site/data/flights.json` |
| Model-comparison, calibration and feature-importance charts (earlier version of the site) | `reports/model_results.json` → `site/data/results.json` |

The feature vector is the same 39 features as in training: airline/origin/destination (as training-category codes),
month, weekday, departure hour, distance, scheduled block time, six smoothed target encodings, log route count,
and 12 METAR features per airport.

## Run locally

```bash
cd site && python3 -m http.server 8000   # open http://localhost:8000
```

Data: BTS Reporting Carrier On-Time Performance; IEM ASOS/METAR. Typeface: Familjen Grotesk (SIL Open Font License, `site/FONT-LICENSE.txt`).
The earlier version of the site, with the map and model-comparison charts, is at commit `082d32b`.

CS 441 Applied Machine Learning, UIUC.
