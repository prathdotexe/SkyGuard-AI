# SkyGuard AI — Weather Station Sensor Health & Anomaly Observability

SkyGuard AI monitors automatic weather station sensors (**Air Temperature**, **Station Pressure**, and **Relative Humidity**) in real time and solves one core practical problem:

> **How do you catch real broken sensors immediately without flooding operators with false alarms during dramatic real weather?**

Demonstrated on **8 years (2009–2016)** of real 10-minute telemetry from the **Max Planck Institute Jena Climate archive** (`420,768` canonical readings), SkyGuard AI compares a **Smart AI + Rules** engine side by side against a **Simple Rules Only** baseline so anyone—engineers, meteorologists, or reviewers—can watch how each decision is made, why alerts happen, and what the other sensors were doing at that moment.

---

## Why This Project Exists (Plain-English Overview)

Traditional threshold rules are blunt: if temperature drops fast or humidity stays flat at `100%` during heavy fog, simple rules often panic and trigger false maintenance alarms—or conversely, miss subtle sensor drift until days of bad data corrupt forecasts.

SkyGuard AI avoids both traps by combining **three complementary checks**:

1. **Expectation Bands (Time-of-Day & Season Aware):** Knows what normal temperature, pressure, and humidity look like at every hour of the day across the seasons, plus recent short-term momentum.
2. **Cross-Channel Companion Context:** Real storms move multiple sensors together (for example, a summer thunderstorm cools the air *and* shifts pressure and humidity). A broken sensor usually jumps, freezes, or drifts **alone** while its companion sensors stay normal.
3. **Provisional Checking Window (`Check First, Confirm Second`):** Unusual readings open as **Checking Event (`OPEN_PROVISIONAL`)**. If companion sensors agree or the weather recovers naturally, the event is safely reclassified as **Normal Weather (`RECLASSIFIED_WEATHER`)**. If the fault persists or clearly violates physical sensor behavior, it becomes a **Real Sensor Fault (`CONFIRMED_FAULT`)**, and baseline learning is temporarily paused on that broken channel so bad readings never contaminate future predictions.

---

## How the 5-Stage Pipeline Works

| Stage | Name | What It Does |
|---:|---|---|
| **01** | **Raw Ingestion** | Loads raw archive telemetry (`420,551` original rows), profiles date spans, missing stamps, duplicates, and out-of-order entries. |
| **02** | **10-Minute Canonical Grid** | Aligns telemetry onto a uniform 10-minute timeline (`420,768` canonical steps), flagging gaps and logger packet replays without peeking into the future. |
| **03** | **Seasonal & Short-Term Baseline** | Uses strictly causal trailing windows (no future data) to forecast expected bounds (`forecast_low` to `forecast_high`) for Temperature, Pressure, and Humidity. |
| **04** | **Cross-Channel Gate & Scorer** | Scores single-channel rule violations alongside cross-channel residuals, producing an empirical anomaly score (`0–1`) and a calibrated fault probability (`0–100%`). |
| **05** | **State Machine & Baseline Freeze** | Manages the event lifecycle (`Checking` → `Real Fault` or `Normal Weather` → `Resolved`) with an append-only revision log and per-channel baseline freeze protection. |

---

## Dashboard Pages Guide (8-Page Bento Suite)

The web application is organized into **8 dedicated pages** accessible from the persistent left sidebar:

| Page | Name | What You Can Do Here |
|---:|---|---|
| **01** | **Overview** | High-level command center: interactive normalized multi-sensor hero trace, live Play/Reset controls, 4 headline benchmark KPIs, per-channel sparklines, 1-click launcher for curated historical & injected scenarios, priority events preview, and Smart AI vs. Simple Rules comparison. |
| **02** | **Station Monitoring** | Live real-time station operations view: choose an episode, step forward (`+10m`, `+3h`, `Play` at `1x–30x`), switch between **Smart AI + Rules**, **Simple Rules Only**, or **Compare Side-by-Side** directly on the same synchronized charts, or open **Test a Sensor Fault** to inject a Spike, Stuck Sensor, Drift, Missing Data, or Repeated Packet live. Includes the **Station Focus** card (health, CET clock, live readouts, 4-hour cadence availability grid) and full **Event Inspector / Comparison Panel**. |
| **03** | **Historical Trends** | Deep exploratory analytics for any selected episode: full trajectory with expected seasonal band, 24-hour diurnal cycle envelope, day × hour anomaly intensity heatmap, Temperature vs. Humidity thermodynamic scatter plot, frequency distribution histogram, and quantile statistics. |
| **04** | **Event Investigation** | Forensics workbench: switch between Smart AI and Rules priority queues, filter by `All Events`, `Real Faults`, or `Normal Weather`, inspect cross-channel coincidence across all 3 sensors at trigger time, view the calibrated fault confidence bar, ±4-hour centered event window trace, 5-axis Anomaly Attribution radar, plain-English diagnosis, and state revision timeline. |
| **05** | **Data Quality** | Full audit of the Jena 2009–2016 archive: raw vs. canonical row counts, chronological Train (`2009–2013`, `262,943` steps) / Validation (`2014–2015`, `105,120` steps) / Test (`2016`, `52,705` steps) split allocation with 24-hour purge boundaries, annual integrity tiles (`2009–2016`), recorded archive outages (`5 gaps > 10m`), clean reference year bounds (`2012`), 8-step preprocessing log, and honest system guarantees & known limits. |
| **06** | **Model & Evaluation** | Verified test performance on untouched 2016 data (`8,784.2 station-hours`, zero point adjustment): KPI strip, Recall by Fault Class bars, full 7-system ablation comparison table, interactive Alert Sensitivity Budget Sweep (`0.25`, `0.5`, `1.0` alerts / `1,000h`), Confidence Reliability calibration curve (`Brier = 0.0376`), and downloadable benchmark plots (`fig1`–`fig4`). |
| **07** | **Reports & Exports** | Searchable artifact browser & previewer for Markdown reports (`results.md`), live session incident CSV exports, raw evaluation JSON (`results.json`), dataset audit JSONs, and publication PNG figures with instant Copy and Download actions. |
| **08** | **System & Pipeline** | Interactive 5-stage causal pipeline diagram, canonical + live state transition log, per-stage model weight inspector (`models_bundle.json`), median detection delay breakdown, and validation-calibrated decision thresholds. |

---

## Project Architecture & Component Breakdown

### 1. Frontend Web Application (`src/`)

#### Core Shell & Live TypeScript Engine (`src/App.tsx` & `src/skyguard/`)
- **`src/App.tsx`**: Hosts the persistent 8-page sidebar navigation, top header with Export Report action, responsive mobile drawer, shared scenario & sensitivity state, Fault Simulator controls, and **two synchronized `LiveSkyGuardEngineTS` instances** (`Smart AI + Rules` and `Simple Rules Only`) so switching views or enabling side-by-side comparison shows identical timestamps and live fault injections on both engines.
- **`src/skyguard/types.ts`**: Shared TypeScript interfaces for sensor readings, scenarios, calibrated model bundles, evaluation metrics, incidents, revisions, and dataset profiles.
- **`src/skyguard/detectors.ts`**: Implements the causal browser-side detectors:
  - `RulesDetectorTS`: Physical range checks, step-change rate limits, stuck-value persistence tracking (with special handling for `100%` wet-weather humidity saturation), gap detection, and packet replay/out-of-order flags.
  - `SeasonalResidualDetectorTS`: Day-of-year + hour-of-day seasonal baseline with causal AR(3) residual tracking and freeze protection when a channel is confirmed faulty.
  - `EmpiricalAnomalyScorerTS` & `FaultConfidenceModelTS`: Validation-calibrated empirical ECDF scoring (`0–1`) and logistic fault probability calibration (`0–100%`).
- **`src/skyguard/incidentManager.ts`**: Implements `IncidentManagerTS`, the append-only state machine (`OPEN_PROVISIONAL`, `CONFIRMED_FAULT`, `RECLASSIFIED_WEATHER`, `CLOSED`) with cross-channel companion checks, refractory cooldowns, and baseline-freeze callbacks.
- **`src/skyguard/engine.ts`**: Implements `LiveSkyGuardEngineTS`, combining the detectors, scorer, confidence model, incident manager, and live fault injector (`scheduleSpike`, `scheduleFreeze`, `scheduleDrift`, `scheduleGap`, `scheduleReplay`) into a step-by-step replay engine.
- **`src/skyguard/explainer.ts`**: Translates technical detector outputs, z-scores, and revision codes into clear, human-readable titles, summaries, companion context notes, and next-step recommendations (`explainIncident`, `formatKindLabel`, `formatStateLabel`).

#### Dashboard UI Modules (`src/components/`)
- **`OverviewView.tsx`**: Page `01` — normalized hero telemetry chart, KPI cards, channel sparklines, scenario episode cards, priority events table, and Smart AI vs. Simple Rules replay summary.
- **`TelemetryCharts.tsx`**: Page `02` — stacked synchronized SVG traces for Air Temperature, Station Pressure, Relative Humidity, and Overall Alert Signal, featuring expected bands, clickable event markers, hover crosshairs, and direct side-by-side overlay of Simple Rules Only bounds/triggers.
- **`ComparisonPanel.tsx`**: Page `02` (Compare mode) — side-by-side KPI cards, event tables, and plain-language inspection comparing Smart AI + Rules vs. Simple Rules Only on the exact same episode and injected faults.
- **`IncidentInspector.tsx`**: Page `02` (Single-engine mode) — interactive event log paired with a plain-English diagnosis card and expandable technical revision log.
- **`HistoricalTrendsView.tsx`**: Page `03` — single-channel trajectory explorer, 24h diurnal cycle envelope, hourly anomaly intensity heatmap, T-vs-RH scatter plot, frequency histogram, and statistical quantile cards.
- **`EventInvestigationView.tsx`**: Page `04` — priority event queue (`Smart AI` vs. `Rules` toggle + real-episode quick launcher), cross-channel coincidence matrix, confidence meter, `±4h` centered window trace, 5-axis anomaly attribution radar, and revision timeline.
- **`DataAuditView.tsx`**: Page `05` — archive row counts, chronological Train/Validation/Test split bar, `2009–2016` annual integrity tiles, outage gap table, clean year bounds, 8-step cleaning log, and honest guarantees/limitations.
- **`EvaluationView.tsx`**: Page `06` — benchmark KPI row, recall-by-fault-class bars, 7-system ablation table, interactive Sensitivity Budget Sweep SVG curve (`0.25 / 0.5 / 1.0`), calibrated reliability curve, and embedded `fig1`–`fig4` figures.
- **`ReportsExportsView.tsx`**: Page `07` — searchable artifact browser, live previewer (Markdown/JSON/CSV/PNG), clipboard copy, and local file export.
- **`PipelineActivityView.tsx`**: Page `08` — interactive 5-stage causal pipeline node strip, activity log, stage-by-stage `models_bundle.json` parameter inspector, detection delay breakdown, and calibrated threshold table.
- **`NaturalEpisodesView.tsx`**: Standalone component summarizing curated real Jena natural episodes (`2011` barometer drop, `2013` wet-weather saturation plateau, `2015` summer storm cooling).

---

### 2. Backend & Static Benchmark Assets (`server.ts` & `public/skyguard/`)
- **`server.ts`**: Express + Vite server running on port `3000` (serves the React SPA and exposes real read-only benchmark API endpoints):
  - `GET /api/health` — service health check
  - `GET /api/results` — evaluation metrics, ablations, budget sweep, calibration curve, and natural episode verdicts (`results.json`)
  - `GET /api/scenarios` — curated real and injected replay episodes (`scenarios.json`)
  - `GET /api/models` — trained seasonal baselines, robust scales, rule limits, ECDF scorer, and logistic calibration weights (`models_bundle.json`)
  - `GET /api/audit` — raw profile, 8-step preprocessing log, and manifest checksums (`raw_profile.json`, `cleaning_log.json`, `MANIFEST.json`)
- **`public/skyguard/`**: Pre-generated JSON bundles, `results.md`, and high-resolution benchmark plots (`fig1_budget_recall.png` through `fig4_reliability_curve.png`).

---

### 3. Offline Research, Training & Evaluation Pipeline (`skyguard-ai/`)
The `skyguard-ai/` Python package implements the offline training, strict causal feature verification, seeded fault injection, calibration, and benchmark reporting pipeline that produces all artifacts served in `public/skyguard/`:

- **`scripts/fetch_jena.py` & `scripts/build_dataset.py`**: Downloads the Jena Climate dataset, audits anomalies/gaps, constructs the canonical 10-minute grid, and builds chronologically split train/validation/test datasets with 24-hour (`144`-step) purge buffers.
- **`scripts/inject_faults.py`**: Generates seeded, non-overlapping synthetic sensor faults (`spike`, `drift`, `frozen`, `gap`, `replay`) alongside matched normal-weather control windows.
- **`scripts/train_all.py` & `scripts/score_lstm.py`**: Fits scalers, Seasonal + AR(3) baselines, Isolation Forest, companion-dropout quantile LSTMs, empirical ECDF anomaly scorer, and calibrated logistic fault confidence weights strictly on the training/validation splits.
- **`scripts/run_eval.py` & `scripts/make_report.py`**: Runs validation threshold calibration (`0.25`, `0.5`, `1.0` alerts per `1,000h`), executes the 7-system ablation study once on the held-out 2016 test year, exports `results.json` / `results.md` / `fig1`–`fig4`, and runs pytest causality invariance checks (`tests/`).

---

## Verified Benchmark Highlights (Untouched 2016 Test Year)

All numbers below come directly from `public/skyguard/results.json` and `public/skyguard/results.md` using **strict event-level matching with zero point adjustment** at the headline budget of **`0.5` false alerts per `1,000` station-hours**:

| Metric | Simple Rules Only | Smart AI + Rules (Full System) |
|---|---:|---:|
| **Weather Control Retention** (no false alarms on tough weather) | `96.0%` | **`100.0%`** |
| **Confirmed Clean False Alert Rate** (per `1,000` station-hours) | `0.68 / 1,000h` | **`0.46 / 1,000h`** |
| **Event Recall** (all 75 test faults) | `90.7%` (`68/75`) | `76.0%` (`57/75`) |
| **Median Detection Delay** | `0 min` | `0 min` |
| **Probability Calibration (Brier Score)** | — | **`0.0376`** |
| **2011 Real Barometer Drop (`913.6–918.5 mbar`)** | Detected (`CLOSED`) | **Detected & Confirmed (`CONFIRMED_FAULT`)** |
| **2013 Real `100%` Humidity Fog Plateau (`239` steps)** | `0` false alerts | **`0` false alerts** |
| **2015 Real Summer Storm Cooling Drop** | `0` false alerts | **`0` false alerts** |

---

## Running Locally

### 1. Web Dashboard & API Server (Node.js / TypeScript)

**Prerequisites:** Node.js `>= 20`

```bash
# Install dependencies
npm install

# Run development server (Express API + Vite on http://localhost:3000)
npm run dev

# Build and run production server
npm run build
npm start

# Type-check with TypeScript
npm run lint
```

### 2. Python Research & Model Pipeline (Optional — Artifacts Already Included)

All trained weights, scenarios, and benchmark results are already bundled in `public/skyguard/`, so the web app runs out of the box without Python. To re-run the offline Python pipeline from scratch:

```bash
python3 -m venv skyguard-ai/.venv
./skyguard-ai/.venv/bin/pip install --extra-index-url https://download.pytorch.org/whl/cpu -r skyguard-ai/requirements.txt
./skyguard-ai/.venv/bin/pip install --no-deps -e skyguard-ai

./skyguard-ai/.venv/bin/python skyguard-ai/scripts/fetch_jena.py
./skyguard-ai/.venv/bin/python skyguard-ai/scripts/build_dataset.py
./skyguard-ai/.venv/bin/python skyguard-ai/scripts/inject_faults.py
OMP_NUM_THREADS=1 ./skyguard-ai/.venv/bin/python skyguard-ai/scripts/train_all.py
OMP_NUM_THREADS=1 ./skyguard-ai/.venv/bin/python skyguard-ai/scripts/score_lstm.py
OMP_NUM_THREADS=1 ./skyguard-ai/.venv/bin/python skyguard-ai/scripts/run_eval.py --stage calibrate
OMP_NUM_THREADS=1 ./skyguard-ai/.venv/bin/python skyguard-ai/scripts/run_eval.py --stage ablations
OMP_NUM_THREADS=1 ./skyguard-ai/.venv/bin/python skyguard-ai/scripts/run_eval.py --stage final
./skyguard-ai/.venv/bin/python skyguard-ai/scripts/make_report.py

# Run causality & unit tests
OMP_NUM_THREADS=1 ./skyguard-ai/.venv/bin/pytest skyguard-ai/tests -v
```
