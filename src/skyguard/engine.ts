import {
  EmpiricalAnomalyScorerTS,
  FaultConfidenceModelTS,
  RulesDetectorTS,
  SeasonalResidualDetectorTS,
} from './detectors';
import { IncidentManagerTS } from './incidentManager';
import {
  CHANNELS,
  Channel,
  Incident,
  LiveStepRecord,
  ModelsBundle,
  Reading,
  ScenarioRow,
  StepSignal,
  SystemMode,
} from './types';

type InjectionOp =
  | { type: 'add'; value: number }
  | { type: 'set'; value: number }
  | { type: 'missing' }
  | { type: 'replay' };

export class LiveSkyGuardEngineTS {
  private readonly models: ModelsBundle;
  public mode: SystemMode;
  public budgetKey: string;
  public threshold: number;

  private readonly rulesDet: RulesDetectorTS;
  private readonly seasonalDet: SeasonalResidualDetectorTS;
  private readonly scorer: EmpiricalAnomalyScorerTS;
  private readonly confidenceModel: FaultConfidenceModelTS;
  private manager: IncidentManagerTS;

  private readonly historyBuf: Reading[] = [];
  private readonly residTrail: Record<Channel, number[]> = {
    temperature: [],
    pressure: [],
    humidity: [],
  };
  private readonly liveInjections: Record<Channel, InjectionOp[]> = {
    temperature: [],
    pressure: [],
    humidity: [],
  };

  public records: LiveStepRecord[] = [];

  constructor(models: ModelsBundle, mode: SystemMode = 'full_system', budget = '0.5') {
    this.models = models;
    this.mode = mode;
    this.budgetKey = budget;
    this.threshold = this.resolveThreshold(mode, budget);

    this.rulesDet = new RulesDetectorTS(models.rules_thresholds);
    this.seasonalDet = new SeasonalResidualDetectorTS(models.seasonal_model);
    this.scorer = new EmpiricalAnomalyScorerTS(models.anomaly_scorer);
    this.confidenceModel = new FaultConfidenceModelTS(models.confidence_model);

    this.manager = this.createManager();
  }

  private resolveThreshold(mode: SystemMode, budget: string): number {
    const modeCal = this.models.calibrated_thresholds[mode];
    if (modeCal && modeCal[budget]) {
      return modeCal[budget].threshold;
    }
    return mode === 'rules_only' ? 0.9995 : 0.9847;
  }

  private createManager(): IncidentManagerTS {
    return new IncidentManagerTS({
      threshold: this.threshold,
      confidenceModel: this.confidenceModel,
      onFreezeChange:
        this.mode === 'full_system'
          ? (ch, frozen) => this.seasonalDet.setFrozen(ch, frozen)
          : null,
      provisionalRevisionEnabled: this.mode === 'full_system',
      freezeEnabled: this.mode === 'full_system',
    });
  }

  reset(): void {
    this.rulesDet.reset();
    this.seasonalDet.reset();
    this.historyBuf.length = 0;
    this.residTrail.temperature = [];
    this.residTrail.pressure = [];
    this.residTrail.humidity = [];
    this.records = [];
    for (const ch of CHANNELS) {
      this.liveInjections[ch] = [];
    }
    this.manager = this.createManager();
  }

  scheduleSpike(ch: Channel, magnitude?: number, steps = 3): void {
    const mag = magnitude ?? { temperature: 8.0, pressure: 12.0, humidity: 30.0 }[ch];
    for (let i = 0; i < steps; i++) {
      this.liveInjections[ch].push({ type: 'add', value: mag });
    }
  }

  scheduleFreeze(ch: Channel, steps = 18): void {
    let lastVal: number | null = null;
    for (let i = this.historyBuf.length - 1; i >= 0; i--) {
      const v = this.historyBuf[i].values[ch];
      if (v !== null) {
        lastVal = v;
        break;
      }
    }
    const anchor = lastVal ?? { temperature: 12.0, pressure: 990.0, humidity: 75.0 }[ch];
    for (let i = 0; i < steps; i++) {
      this.liveInjections[ch].push({ type: 'set', value: anchor });
    }
  }

  scheduleDrift(ch: Channel, ratePerStep?: number, steps = 36): void {
    const rate = ratePerStep ?? { temperature: 0.25, pressure: 0.4, humidity: 1.2 }[ch];
    for (let k = 1; k <= steps; k++) {
      this.liveInjections[ch].push({ type: 'add', value: rate * k });
    }
  }

  scheduleGap(ch: Channel, steps = 6): void {
    for (let i = 0; i < steps; i++) {
      this.liveInjections[ch].push({ type: 'missing' });
    }
  }

  scheduleReplay(ch: Channel, steps = 6): void {
    for (let i = 0; i < steps; i++) {
      this.liveInjections[ch].push({ type: 'replay' });
    }
  }

  private applyLivePerturbations(row: ScenarioRow): Reading {
    const values: Record<Channel, number | null> = {
      temperature: row.temperature,
      pressure: row.pressure,
      humidity: row.humidity,
    };
    const flags = [...row.flags];

    for (const ch of CHANNELS) {
      const q = this.liveInjections[ch];
      if (q.length > 0) {
        const op = q.shift()!;
        if (op.type === 'missing') {
          values[ch] = null;
          if (!flags.includes('missing')) flags.push('missing');
        } else if (op.type === 'replay') {
          if (!flags.includes('replay')) flags.push('replay');
        } else if (op.type === 'add') {
          if (values[ch] !== null) {
            values[ch] = values[ch]! + op.value;
          }
        } else if (op.type === 'set') {
          values[ch] = op.value;
        }
      }
    }

    return {
      t: row.t,
      values,
      flags,
      dew_point: row.dew_point,
    };
  }

  step(row: ScenarioRow): LiveStepRecord {
    const reading = this.applyLivePerturbations(row);
    this.historyBuf.push(reading);
    if (this.historyBuf.length > 256) {
      this.historyBuf.shift();
    }

    const rulesOuts = this.rulesDet.update(reading);
    const seasOuts = this.seasonalDet.update(reading);

    const sMed = this.models.raw_detector_scales.seasonal.median;
    const sMad = Math.max(this.models.raw_detector_scales.seasonal.mad_scale, 0.1);

    const seasZ: Record<Channel, number> = {
      temperature: seasOuts.temperature.score,
      pressure: seasOuts.pressure.score,
      humidity: seasOuts.humidity.score,
    };

    // Update trailing 36-step causal residual buffer per channel (for drift & temporal context)
    const trailMeanZ: Record<Channel, number> = { temperature: 0, pressure: 0, humidity: 0 };
    for (const ch of CHANNELS) {
      const arr = this.residTrail[ch];
      arr.push(seasZ[ch]);
      if (arr.length > 36) arr.shift();
      const recent = arr.slice(-18);
      trailMeanZ[ch] = recent.reduce((a, b) => a + b, 0) / Math.max(recent.length, 1);
    }

    const fLow = {} as Record<Channel, number>;
    const fMid = {} as Record<Channel, number>;
    const fHigh = {} as Record<Channel, number>;
    const anomScores = {} as Record<Channel, number>;
    const reasons = {} as Record<Channel, string>;
    const sigs = {} as Record<Channel, StepSignal>;

    for (const ch of CHANNELS) {
      const rOut = rulesOuts[ch];
      const sOut = seasOuts[ch];
      const rSc = rOut.score;
      reasons[ch] = rOut.reason_code;

      const compZ = Math.max(
        ...CHANNELS.filter((c) => c !== ch).map((c) => seasZ[c])
      );
      const compTrailZ = Math.max(
        ...CHANNELS.filter((c) => c !== ch).map((c) => trailMeanZ[c])
      );

      let anom: number;
      if (this.mode === 'rules_only') {
        fLow[ch] = rOut.forecast_low;
        fMid[ch] = rOut.forecast_mid;
        fHigh[ch] = rOut.forecast_high;
        // Map rule exceedance ratio to [0..1] aligned with rules_only calibrated threshold (~0.9995 at rSc >= 1.0)
        if (rSc >= 1.0) {
          anom = 1.0 - 0.0005 * Math.exp(-Math.max(0, rSc - 1.0));
        } else {
          anom = Math.min(0.998, Math.max(0.0, rSc * 0.998));
        }
      } else {
        fLow[ch] = sOut.forecast_low;
        fMid[ch] = sOut.forecast_mid;
        fHigh[ch] = sOut.forecast_high;

        const sn = Math.log1p(Math.max(0.0, (seasZ[ch] - sMed) / sMad));
        const warmedUp = this.historyBuf.length >= 6;
        // Causal temporal drift & cross-channel isolation signal (proxy for IForest + companion-context LSTM)
        const isolatedDrift =
          warmedUp && trailMeanZ[ch] >= 2.0 && compTrailZ < 1.2
            ? (trailMeanZ[ch] - 1.8) * 20.0
            : 0.0;
        const isolatedPoint =
          warmedUp && seasZ[ch] >= 3.2 && compZ < 1.4 ? (seasZ[ch] - 3.0) * 15.0 : 0.0;
        const rPos = Math.max(0.0, rSc);
        const rBoost =
          rPos >= 1.0 && rOut.reason_code !== 'PERSISTENCE_SATURATED'
            ? 45.0 + 18.0 * (rPos - 1.0)
            : rPos > 0.95
            ? 12.0 * (rPos - 0.95)
            : 0.0;

        const rawV = 0.72 * sn + isolatedDrift + isolatedPoint + 0.25 * rPos + rBoost;
        anom = this.scorer.transformScalar(rawV);
      }

      anomScores[ch] = anom;

      const measured = reading.values[ch] !== null ? reading.values[ch]! : fMid[ch];
      const devNat = measured - fMid[ch];
      const valScale = Math.max(this.models.robust_scales[ch].value_scale, 1e-3);
      const devZ = Math.abs(devNat) / valScale;
      const localRes = Math.max(0.0, seasZ[ch] - 1.0);
      const shrinkage =
        compZ > 1.0 ? Math.max(0.0, (localRes - compZ) / Math.max(localRes, 1e-3)) : 0.0;

      sigs[ch] = {
        t: reading.t,
        channel: ch,
        measured,
        anomaly_score: anom,
        forecast_low: fLow[ch],
        forecast_high: fHigh[ch],
        forecast_mid: fMid[ch],
        seasonal_z: seasZ[ch],
        lstm_full: Math.max(0.0, seasZ[ch] - 1.2),
        lstm_withheld: Math.max(0.0, seasZ[ch] - 0.8),
        rule_score: rSc,
        rule_reason: rOut.reason_code,
        deviation_native: devNat,
        deviation_z: devZ,
        companion_max_z: compZ,
        companion_shrinkage: shrinkage,
      };
    }

    this.manager.step(sigs);

    const rec: LiveStepRecord = {
      t: reading.t,
      values: { ...reading.values },
      forecast_low: fLow,
      forecast_mid: fMid,
      forecast_high: fHigh,
      anomaly_score: anomScores,
      rule_reason: reasons,
      flags: reading.flags,
      frozen: { ...this.seasonalDet.frozen },
    };

    this.records.push(rec);
    return rec;
  }

  getIncidents(): Incident[] {
    return this.manager.history;
  }

  getFrozenState(): Record<Channel, boolean> {
    return { ...this.seasonalDet.frozen };
  }
}
