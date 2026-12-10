import {
  CHANNELS,
  Channel,
  DetectorOutput,
  ModelsBundle,
  Reading,
  Severity,
} from './types';

function parseTimestampMs(iso: string): number {
  return Date.parse(iso);
}

/**
 * Extract day-of-year index [0..365] and hour [0..23] in CET (+01:00) from ISO string
 * matching Python's `t.timetuple().tm_yday - 1` and `t.hour`.
 */
function cetDoyAndHour(iso: string): { doyIdx: number; hour: number } {
  // Format is YYYY-MM-DDTHH:MM:SS+01:00
  const datePart = iso.slice(0, 10);
  const hourPart = Number.parseInt(iso.slice(11, 13), 10);
  const [y, m, d] = datePart.split('-').map((v) => Number.parseInt(v, 10));
  const curUtc = Date.UTC(y, m - 1, d);
  const jan1Utc = Date.UTC(y, 0, 1);
  const doy = Math.floor((curUtc - jan1Utc) / 86_400_000);
  return {
    doyIdx: Math.min(Math.max(doy, 0), 365),
    hour: Number.isFinite(hourPart) ? hourPart : 0,
  };
}

export class RulesDetectorTS {
  private readonly cfg: ModelsBundle['rules_thresholds'];
  private lastVal: Record<Channel, number | null> = {
    temperature: null,
    pressure: null,
    humidity: null,
  };
  private runLen: Record<Channel, number> = {
    temperature: 0,
    pressure: 0,
    humidity: 0,
  };
  private lastTsMs: number | null = null;

  constructor(cfg: ModelsBundle['rules_thresholds']) {
    this.cfg = cfg;
  }

  reset(): void {
    this.lastVal = { temperature: null, pressure: null, humidity: null };
    this.runLen = { temperature: 0, pressure: 0, humidity: 0 };
    this.lastTsMs = null;
  }

  update(reading: Reading): Record<Channel, DetectorOutput> {
    const tMs = parseTimestampMs(reading.t);
    const isReplay = reading.flags.includes('replay');
    const isOoo =
      reading.flags.includes('out_of_order') ||
      (this.lastTsMs !== null && tMs <= this.lastTsMs);
    const isGapFlag = reading.flags.includes('missing');

    let gapSteps = 1.0;
    if (this.lastTsMs !== null) {
      const dtMin = (tMs - this.lastTsMs) / 60_000;
      if (dtMin > this.cfg.cadence_minutes + 1e-6) {
        gapSteps = dtMin / this.cfg.cadence_minutes;
      }
    }

    const out = {} as Record<Channel, DetectorOutput>;

    for (const ch of CHANNELS) {
      const val = reading.values[ch];
      const [pmin, pmax] = this.cfg.physical_ranges[ch];
      const stepLim = this.cfg.step_limits[ch];
      const persLim = this.cfg.persistence_steps[ch];
      const res = this.cfg.resolutions[ch];

      if (val === null || Number.isNaN(val) || isGapFlag) {
        this.lastVal[ch] = null;
        this.runLen[ch] = 0;
        out[ch] = {
          channel: ch,
          score: isGapFlag || val === null || Number.isNaN(val) ? 1.5 : 0.0,
          reason_code: 'GAP',
          forecast_low: pmin,
          forecast_high: pmax,
          forecast_mid: 0.5 * (pmin + pmax),
        };
        continue;
      }

      const prev = this.lastVal[ch];
      let absStep = 0;
      if (prev === null || gapSteps > 1.0 + 1e-6) {
        absStep = 0.0;
        this.runLen[ch] = 1;
      } else {
        absStep = Math.abs(val - prev);
        this.runLen[ch] = absStep < 0.5 * res ? this.runLen[ch] + 1 : 1;
      }
      this.lastVal[ch] = val;

      let rangeRatio = 0.0;
      if (val < pmin) {
        rangeRatio = 1.0 + (pmin - val) / Math.max(stepLim, res);
      } else if (val > pmax) {
        rangeRatio = 1.0 + (val - pmax) / Math.max(stepLim, res);
      }

      const stepRatio = absStep / Math.max(stepLim, res);
      const persRatio = this.runLen[ch] / persLim;
      const isSat = ch === 'humidity' && val >= this.cfg.humidity_saturation_floor;
      const persCode = isSat ? 'PERSISTENCE_SATURATED' : 'PERSISTENCE';
      const persEffRatio = isSat && persRatio >= 1.0 ? Math.min(persRatio, 1.05) : persRatio;

      const packetRatio = isReplay || isOoo ? Math.max(1.5, stepRatio + 0.1) : 0.0;
      const candidates: Array<[number, string]> = [
        [rangeRatio, 'RANGE_LIMIT'],
        [stepRatio, 'STEP_LIMIT'],
        [persEffRatio, persCode],
        [packetRatio, isReplay ? 'REPLAY' : 'OUT_OF_ORDER'],
      ];

      let bestScore = -1;
      let bestCode = 'RULE_RATIO';
      for (const [sc, code] of candidates) {
        if (sc > bestScore) {
          bestScore = sc;
          bestCode = code;
        }
      }
      const ruleHit = bestScore >= 1.0;
      const reason = ruleHit ? bestCode : 'RULE_RATIO';

      let fLow = pmin;
      let fHigh = pmax;
      if (prev !== null && gapSteps <= 1.0 + 1e-6) {
        fLow = Math.max(pmin, prev - stepLim);
        fHigh = Math.min(pmax, prev + stepLim);
      }

      out[ch] = {
        channel: ch,
        score: bestScore,
        reason_code: reason,
        forecast_low: fLow,
        forecast_high: fHigh,
        forecast_mid: prev !== null ? prev : val,
      };
    }

    if (!isOoo) {
      this.lastTsMs = tMs;
    }

    return out;
  }
}

export class SeasonalResidualDetectorTS {
  private readonly model: ModelsBundle['seasonal_model'];
  public frozen: Record<Channel, boolean> = {
    temperature: false,
    pressure: false,
    humidity: false,
  };
  public freezeEnabled = true;
  private onlineOffset: Record<Channel, number> = {
    temperature: 0,
    pressure: 0,
    humidity: 0,
  };
  private onlineScale: Record<Channel, number>;
  private residHist: Record<Channel, number[]>;
  private prevTsMs: number | null = null;

  constructor(model: ModelsBundle['seasonal_model']) {
    this.model = model;
    this.onlineScale = { ...model.base_scales };
    this.residHist = {
      temperature: new Array(model.ar_lags).fill(0),
      pressure: new Array(model.ar_lags).fill(0),
      humidity: new Array(model.ar_lags).fill(0),
    };
  }

  reset(): void {
    this.frozen = { temperature: false, pressure: false, humidity: false };
    this.onlineOffset = { temperature: 0, pressure: 0, humidity: 0 };
    this.onlineScale = { ...this.model.base_scales };
    this.residHist = {
      temperature: new Array(this.model.ar_lags).fill(0),
      pressure: new Array(this.model.ar_lags).fill(0),
      humidity: new Array(this.model.ar_lags).fill(0),
    };
    this.prevTsMs = null;
  }

  setFrozen(ch: Channel, isFrozen: boolean): void {
    if (this.freezeEnabled) {
      this.frozen[ch] = isFrozen;
    }
  }

  update(reading: Reading): Record<Channel, DetectorOutput> {
    const tMs = parseTimestampMs(reading.t);
    const gapLimitMin =
      this.model.cadence_minutes * (this.model.max_interp_steps + 1) + 1e-6;
    const isFirstStep = this.prevTsMs === null;
    if (this.prevTsMs !== null && (tMs - this.prevTsMs) / 60_000 > gapLimitMin) {
      for (const ch of CHANNELS) {
        this.residHist[ch] = new Array(this.model.ar_lags).fill(0);
        this.onlineOffset[ch] = 0;
      }
    }
    this.prevTsMs = tMs;

    const { doyIdx, hour } = cetDoyAndHour(reading.t);
    const isMissingFlag = reading.flags.includes('missing');
    const out = {} as Record<Channel, DetectorOutput>;

    for (const ch of CHANNELS) {
      const val = reading.values[ch];
      const clim = this.model.seasonal_table[ch][doyIdx][hour];
      const scale = Math.max(this.onlineScale[ch], this.model.resolutions[ch]);

      if (val === null || Number.isNaN(val) || isMissingFlag) {
        out[ch] = {
          channel: ch,
          score: 0.0,
          reason_code: 'SEASONAL_MISSING',
          forecast_low: clim - this.model.band_z * scale,
          forecast_high: clim + this.model.band_z * scale,
          forecast_mid: clim,
          frozen: this.frozen[ch],
        };
        continue;
      }

      if (isFirstStep) {
        this.onlineOffset[ch] = val - clim;
      }

      const hist = this.residHist[ch];
      const ar = this.model.ar_coeffs[ch];
      let arPred = 0;
      for (let i = 0; i < ar.length; i++) {
        arPred += ar[i] * hist[hist.length - 1 - i];
      }
      const forecastMid = clim + this.onlineOffset[ch] + arPred;
      const err = val - forecastMid;
      const zScore = Math.abs(err) / scale;
      const fLow = forecastMid - this.model.band_z * scale;
      const fHigh = forecastMid + this.model.band_z * scale;

      if (!this.frozen[ch]) {
        const rawResid = val - (clim + this.onlineOffset[ch]);
        hist.push(rawResid);
        if (hist.length > this.model.ar_lags) {
          hist.shift();
        }
        this.onlineOffset[ch] =
          (1.0 - this.model.offset_alpha) * this.onlineOffset[ch] +
          this.model.offset_alpha * (val - clim);
        const cappedAbsErr = Math.min(Math.abs(err), 4.0 * scale);
        const updatedScale =
          (1.0 - this.model.scale_alpha) * this.onlineScale[ch] +
          this.model.scale_alpha * (1.4826 * cappedAbsErr);
        this.onlineScale[ch] = Math.max(
          updatedScale,
          this.model.resolutions[ch],
          0.5 * this.model.base_scales[ch]
        );
      }

      out[ch] = {
        channel: ch,
        score: zScore,
        reason_code: 'SEASONAL_RESIDUAL',
        forecast_low: fLow,
        forecast_high: fHigh,
        forecast_mid: forecastMid,
        frozen: this.frozen[ch],
      };
    }

    return out;
  }
}

export class EmpiricalAnomalyScorerTS {
  private readonly sortedRef: number[];
  private readonly refProbs: number[];
  private readonly tailScale: number;
  private readonly refMax: number;
  private readonly probMax: number;

  constructor(cfg: ModelsBundle['anomaly_scorer']) {
    this.sortedRef = cfg.sorted_ref;
    this.refProbs = cfg.ref_probs;
    this.tailScale = Math.max(cfg.tail_scale, 1e-3);
    const n = this.sortedRef.length;
    this.refMax = n > 0 ? this.sortedRef[n - 1] : 1.0;
    this.probMax = n > 0 ? this.refProbs[n - 1] : 0.99999;
  }

  transformScalar(val: number): number {
    const n = this.sortedRef.length;
    if (n <= 1) {
      return val >= this.refMax ? this.probMax : 0.0;
    }
    // bisect_right
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.sortedRef[mid] <= val) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const idx = lo;
    if (idx === 0) return 0.0;
    if (idx >= n) {
      const excess = (val - this.refMax) / this.tailScale;
      const tailRoom = 1.0 - this.probMax;
      const out = 1.0 - tailRoom * Math.exp(-excess);
      return Math.min(Math.max(out, 0.0), 1.0);
    }
    const xLo = this.sortedRef[idx - 1];
    const xHi = this.sortedRef[idx];
    const pLo = this.refProbs[idx - 1];
    const pHi = this.refProbs[idx];
    const denom = xHi - xLo;
    const frac = denom > 1e-12 ? Math.min(Math.max((val - xLo) / denom, 0.0), 1.0) : 0.0;
    return pLo + frac * (pHi - pLo);
  }
}

export class FaultConfidenceModelTS {
  private readonly cfg: ModelsBundle['confidence_model'];

  constructor(cfg: ModelsBundle['confidence_model']) {
    this.cfg = cfg;
  }

  predictSingle(features: Record<string, number>): number {
    let z = this.cfg.intercept;
    for (let i = 0; i < this.cfg.feature_names.length; i++) {
      const name = this.cfg.feature_names[i];
      const val = features[name] ?? 0.0;
      const scale = this.cfg.scale[i] > 1e-12 ? this.cfg.scale[i] : 1.0;
      z += this.cfg.coef[i] * ((val - this.cfg.mean[i]) / scale);
    }
    if (z >= 35.0) return 1.0;
    if (z <= -35.0) return 0.0;
    return 1.0 / (1.0 + Math.exp(-z));
  }
}

export function computeSeverity(
  channel: Channel,
  kind: string,
  deviationZ: number,
  durationReports: number
): Severity {
  const importance = channel === 'pressure' || channel === 'temperature' ? 2 : 1;
  let points = 0;
  if (importance >= 2) points += 1;
  if (deviationZ >= 10.0 || kind === 'gap' || kind === 'replay' || kind === 'range') {
    points += 2;
  } else if (deviationZ >= 4.0) {
    points += 1;
  }
  if (durationReports >= 18) {
    points += 2;
  } else if (durationReports >= 6) {
    points += 1;
  }
  if (points >= 4) return 'High';
  if (points >= 2) return 'Medium';
  return 'Low';
}
