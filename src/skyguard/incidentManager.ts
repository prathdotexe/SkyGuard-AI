import { FaultConfidenceModelTS, computeSeverity } from './detectors';
import {
  CHANNELS,
  Channel,
  Incident,
  IncidentState,
  Revision,
  StepSignal,
} from './types';

interface ActiveTrack {
  incident: Incident;
  maxSeasonalZ: number;
  maxLstmFull: number;
  maxLstmWithheld: number;
  maxCompanionZ: number;
  maxShrinkage: number;
  maxDevZ: number;
  sumAnomaly: number;
  ruleHits: number;
  persHits: number;
  stepHits: number;
  gapReplayHits: number;
  belowCloseStreak: number;
}

const EVIDENCE_WINDOWS: Record<string, number> = {
  spike: 6,
  frozen: 12,
  drift: 36,
  gap: 6,
  replay: 6,
  unknown: 12,
};

const PERSISTENCE_STEPS: Record<Channel, number> = {
  temperature: 12,
  pressure: 12,
  humidity: 12,
};

function classifyKind(sig: StepSignal): string {
  if (sig.rule_reason === 'GAP') return 'gap';
  if (sig.rule_reason === 'REPLAY' || sig.rule_reason === 'OUT_OF_ORDER') return 'replay';
  if (sig.rule_reason === 'PERSISTENCE' || sig.rule_reason === 'PERSISTENCE_SATURATED') return 'frozen';
  if (sig.rule_reason === 'STEP_LIMIT' || sig.rule_reason === 'RANGE_LIMIT' || sig.rule_score >= 1.2) {
    return 'spike';
  }
  if (sig.lstm_full >= 1.5 || sig.seasonal_z >= 2.5) return 'drift';
  return 'unknown';
}

export class IncidentManagerTS {
  private readonly threshold: number;
  private readonly closeThreshold: number;
  private readonly confidenceModel: FaultConfidenceModelTS | null;
  private readonly onFreezeChange: ((ch: Channel, frozen: boolean) => void) | null;
  private readonly provisionalRevisionEnabled: boolean;
  private readonly freezeEnabled: boolean;
  private readonly refractoryReports = 6;
  private readonly reversalTol = 1.5;
  private readonly companionAgreeZ = 1.0;

  private active: Record<Channel, ActiveTrack | null> = {
    temperature: null,
    pressure: null,
    humidity: null,
  };
  private refractory: Record<Channel, number> = {
    temperature: 0,
    pressure: 0,
    humidity: 0,
  };
  private seq = 0;
  public history: Incident[] = [];

  constructor(opts: {
    threshold: number;
    confidenceModel?: FaultConfidenceModelTS | null;
    onFreezeChange?: ((ch: Channel, frozen: boolean) => void) | null;
    provisionalRevisionEnabled?: boolean;
    freezeEnabled?: boolean;
  }) {
    this.threshold = opts.threshold;
    this.closeThreshold = Math.max(
      0.8 * this.threshold,
      1.0 - 2.0 * (1.0 - this.threshold)
    );
    this.confidenceModel = opts.confidenceModel ?? null;
    this.onFreezeChange = opts.onFreezeChange ?? null;
    this.provisionalRevisionEnabled = opts.provisionalRevisionEnabled ?? true;
    this.freezeEnabled = opts.freezeEnabled ?? true;
  }

  reset(): void {
    this.active = { temperature: null, pressure: null, humidity: null };
    this.refractory = { temperature: 0, pressure: 0, humidity: 0 };
    this.seq = 0;
    this.history = [];
  }

  private setFreeze(ch: Channel, frozen: boolean): void {
    if (this.freezeEnabled && this.onFreezeChange) {
      this.onFreezeChange(ch, frozen);
    }
  }

  private computeConfidence(tr: ActiveTrack): number {
    const dur = Math.max(tr.incident.duration_reports, 1);
    if (!this.confidenceModel) {
      let base =
        0.5 * tr.incident.anomaly_score + 0.3 * Math.min(tr.maxLstmFull / 3.0, 1.0);
      if (tr.gapReplayHits > 0) base = Math.max(base, 0.9);
      return Math.min(Math.max(base, 0.01), 0.99);
    }
    return this.confidenceModel.predictSingle({
      max_anomaly_score: tr.incident.anomaly_score,
      mean_anomaly_score: tr.sumAnomaly / dur,
      max_seasonal_z: tr.maxSeasonalZ,
      max_lstm_full: tr.maxLstmFull,
      max_lstm_withheld: tr.maxLstmWithheld,
      companion_max_z: tr.maxCompanionZ,
      companion_shrinkage: tr.maxShrinkage,
      duration_reports: dur,
      rule_hit_frac: tr.ruleHits / dur,
      persistence_frac: tr.persHits / dur,
      step_frac: tr.stepHits / dur,
      gap_or_replay_frac: tr.gapReplayHits / dur,
    });
  }

  private transition(
    tr: ActiveTrack,
    t: string,
    toState: IncidentState,
    reasonCode: string,
    evidence: Record<string, string | number | boolean>
  ): void {
    const inc = tr.incident;
    if (inc.state === toState) return;
    const rev: Revision = {
      t,
      from_state: inc.state,
      to_state: toState,
      reason_code: reasonCode,
      evidence,
    };
    inc.revisions.push(rev);
    inc.state = toState;
  }

  step(signals: Record<Channel, StepSignal>): Incident[] {
    const updated: Incident[] = [];

    for (const ch of CHANNELS) {
      const sig = signals[ch];
      if (this.refractory[ch] > 0 && this.active[ch] === null) {
        this.refractory[ch] -= 1;
      }

      const isHardPacket =
        (sig.rule_reason === 'GAP' ||
          sig.rule_reason === 'REPLAY' ||
          sig.rule_reason === 'OUT_OF_ORDER' ||
          sig.rule_reason === 'RANGE_LIMIT') &&
        sig.rule_score >= 1.0;

      const isTrigger = sig.anomaly_score >= this.threshold || isHardPacket;
      let tr = this.active[ch];

      if (tr !== null && tr.incident.state === 'RECLASSIFIED_WEATHER' && isHardPacket) {
        this.transition(tr, sig.t, 'CLOSED', 'SUPERSEDED_BY_PACKET_FAULT', {
          rule_reason: sig.rule_reason,
        });
        this.setFreeze(ch, false);
        this.active[ch] = null;
        tr = null;
      }

      if (tr === null) {
        if (isTrigger) {
          this.seq += 1;
          const kind = classifyKind(sig);
          const initState: IncidentState = this.provisionalRevisionEnabled
            ? 'OPEN_PROVISIONAL'
            : 'CONFIRMED_FAULT';
          const incId = `INC-${String(this.seq).padStart(5, '0')}-${ch.slice(0, 1).toUpperCase()}`;
          const sev = computeSeverity(ch, kind, sig.deviation_z, 1);

          const rev: Revision = {
            t: sig.t,
            from_state: null,
            to_state: initState,
            reason_code: `TRIGGER_${sig.rule_reason}`,
            evidence: {
              anomaly_score: Number(sig.anomaly_score.toFixed(4)),
              deviation_z: Number(sig.deviation_z.toFixed(3)),
              companion_max_z: Number(sig.companion_max_z.toFixed(3)),
              lstm_full: Number(sig.lstm_full.toFixed(3)),
            },
          };

          const inc: Incident = {
            id: incId,
            channel: ch,
            kind,
            opened_at: sig.t,
            state: initState,
            anomaly_score: sig.anomaly_score,
            fault_confidence: 0.5,
            severity: sev,
            measured: sig.measured,
            forecast_low: sig.forecast_low,
            forecast_high: sig.forecast_high,
            deviation_native: sig.deviation_native,
            duration_reports: 1,
            revisions: [rev],
          };

          const newTr: ActiveTrack = {
            incident: inc,
            maxSeasonalZ: sig.seasonal_z,
            maxLstmFull: sig.lstm_full,
            maxLstmWithheld: sig.lstm_withheld,
            maxCompanionZ: sig.companion_max_z,
            maxShrinkage: sig.companion_shrinkage,
            maxDevZ: sig.deviation_z,
            sumAnomaly: sig.anomaly_score,
            ruleHits: sig.rule_score >= 1.0 ? 1 : 0,
            persHits:
              sig.rule_reason === 'PERSISTENCE' || sig.rule_reason === 'PERSISTENCE_SATURATED'
                ? 1
                : 0,
            stepHits:
              sig.rule_reason === 'STEP_LIMIT' || sig.rule_reason === 'RANGE_LIMIT' ? 1 : 0,
            gapReplayHits:
              sig.rule_reason === 'GAP' ||
              sig.rule_reason === 'REPLAY' ||
              sig.rule_reason === 'OUT_OF_ORDER'
                ? 1
                : 0,
            belowCloseStreak: 0,
          };

          inc.fault_confidence = this.computeConfidence(newTr);
          this.active[ch] = newTr;
          this.history.push(inc);
          this.setFreeze(ch, true);

          if (
            initState === 'OPEN_PROVISIONAL' &&
            (sig.rule_reason === 'GAP' ||
              sig.rule_reason === 'REPLAY' ||
              sig.rule_reason === 'OUT_OF_ORDER' ||
              sig.rule_reason === 'RANGE_LIMIT')
          ) {
            this.transition(
              newTr,
              sig.t,
              'CONFIRMED_FAULT',
              `IMMEDIATE_${sig.rule_reason}`,
              { rule_score: Number(sig.rule_score.toFixed(3)) }
            );
          }

          updated.push(inc);
        }
        continue;
      }

      const inc = tr.incident;
      inc.duration_reports += 1;
      inc.anomaly_score = Math.max(inc.anomaly_score, sig.anomaly_score);
      if (Math.abs(sig.deviation_z) >= tr.maxDevZ) {
        inc.measured = sig.measured;
        inc.forecast_low = sig.forecast_low;
        inc.forecast_high = sig.forecast_high;
        inc.deviation_native = sig.deviation_native;
      }

      tr.maxSeasonalZ = Math.max(tr.maxSeasonalZ, sig.seasonal_z);
      tr.maxLstmFull = Math.max(tr.maxLstmFull, sig.lstm_full);
      tr.maxLstmWithheld = Math.max(tr.maxLstmWithheld, sig.lstm_withheld);
      tr.maxCompanionZ = Math.max(tr.maxCompanionZ, sig.companion_max_z);
      tr.maxShrinkage = Math.max(tr.maxShrinkage, sig.companion_shrinkage);
      tr.maxDevZ = Math.max(tr.maxDevZ, sig.deviation_z);
      tr.sumAnomaly += sig.anomaly_score;

      if (sig.rule_score >= 1.0) tr.ruleHits += 1;
      if (sig.rule_reason === 'PERSISTENCE' || sig.rule_reason === 'PERSISTENCE_SATURATED') {
        tr.persHits += 1;
      }
      if (sig.rule_reason === 'STEP_LIMIT' || sig.rule_reason === 'RANGE_LIMIT') {
        tr.stepHits += 1;
      }
      if (
        sig.rule_reason === 'GAP' ||
        sig.rule_reason === 'REPLAY' ||
        sig.rule_reason === 'OUT_OF_ORDER'
      ) {
        tr.gapReplayHits += 1;
      }

      const newKind = classifyKind(sig);
      if (inc.kind === 'unknown' && newKind !== 'unknown') {
        inc.kind = newKind;
      } else if (
        (newKind === 'gap' || newKind === 'replay' || newKind === 'frozen') &&
        (inc.kind === 'spike' || inc.kind === 'unknown')
      ) {
        inc.kind = newKind;
      }

      inc.fault_confidence = this.computeConfidence(tr);
      inc.severity = computeSeverity(ch, inc.kind, tr.maxDevZ, inc.duration_reports);

      const evWin = EVIDENCE_WINDOWS[inc.kind] ?? EVIDENCE_WINDOWS.unknown;
      if (inc.state === 'OPEN_PROVISIONAL' && this.provisionalRevisionEnabled) {
        const hardFault = tr.gapReplayHits > 0 || sig.rule_reason === 'RANGE_LIMIT';
        const satRh = sig.rule_reason === 'PERSISTENCE_SATURATED' && tr.persHits >= 3;
        const companionsCoMoving =
          tr.persHits === 0 &&
          tr.maxCompanionZ >= this.companionAgreeZ &&
          tr.maxLstmFull < 1.5;
        const naturalReversal =
          inc.kind === 'spike' &&
          inc.duration_reports >= 3 &&
          sig.deviation_z <= this.reversalTol &&
          tr.maxCompanionZ >= 0.8 * this.companionAgreeZ;

        if (hardFault || (tr.persHits >= PERSISTENCE_STEPS[ch] && !satRh)) {
          this.transition(tr, sig.t, 'CONFIRMED_FAULT', 'PERSISTENT_OR_PACKET_FAULT', {
            duration_reports: inc.duration_reports,
            max_lstm_full: Number(tr.maxLstmFull.toFixed(3)),
            companion_max_z: Number(tr.maxCompanionZ.toFixed(3)),
          });
        } else if (satRh || companionsCoMoving || naturalReversal) {
          const reason = satRh
            ? 'SATURATED_HUMIDITY_PLATEAU'
            : companionsCoMoving
            ? 'COMPANION_WEATHER_AGREEMENT'
            : 'RAPID_WEATHER_REVERSAL';
          this.transition(tr, sig.t, 'RECLASSIFIED_WEATHER', reason, {
            duration_reports: inc.duration_reports,
            max_lstm_full: Number(tr.maxLstmFull.toFixed(3)),
            companion_max_z: Number(tr.maxCompanionZ.toFixed(3)),
            confidence: Number(inc.fault_confidence.toFixed(3)),
          });
          this.setFreeze(ch, false);
        } else if (inc.duration_reports >= evWin) {
          if (tr.maxLstmFull >= 1.0 || inc.fault_confidence >= 0.55) {
            this.transition(tr, sig.t, 'CONFIRMED_FAULT', 'LOCALISED_RESIDUAL_PERSISTED', {
              duration_reports: inc.duration_reports,
              max_lstm_full: Number(tr.maxLstmFull.toFixed(3)),
              companion_max_z: Number(tr.maxCompanionZ.toFixed(3)),
              confidence: Number(inc.fault_confidence.toFixed(3)),
            });
          } else {
            this.transition(tr, sig.t, 'RECLASSIFIED_WEATHER', 'EXPLAINED_BY_CONTEXT', {
              duration_reports: inc.duration_reports,
              max_lstm_full: Number(tr.maxLstmFull.toFixed(3)),
              companion_max_z: Number(tr.maxCompanionZ.toFixed(3)),
            });
            this.setFreeze(ch, false);
          }
        }
      }

      if (!isTrigger && sig.anomaly_score < this.closeThreshold) {
        tr.belowCloseStreak += 1;
      } else {
        tr.belowCloseStreak = 0;
      }

      if (tr.belowCloseStreak >= this.refractoryReports) {
        if (inc.state === 'OPEN_PROVISIONAL') {
          const isIsolatedSpikeFault =
            inc.kind === 'spike' &&
            tr.maxCompanionZ < this.companionAgreeZ &&
            inc.fault_confidence >= 0.65;
          const toSt: IncidentState =
            tr.gapReplayHits > 0 || isIsolatedSpikeFault
              ? 'CONFIRMED_FAULT'
              : 'RECLASSIFIED_WEATHER';
          this.transition(
            tr,
            sig.t,
            toSt,
            isIsolatedSpikeFault ? 'ISOLATED_SPIKE_CONFIRMED' : 'TRANSIENT_CLEARED',
            {
              duration_reports: inc.duration_reports,
              confidence: Number(inc.fault_confidence.toFixed(3)),
              companion_max_z: Number(tr.maxCompanionZ.toFixed(3)),
            }
          );
        }
        this.transition(tr, sig.t, 'CLOSED', 'RETURNED_TO_BAND', {
          below_close_streak: tr.belowCloseStreak,
        });
        this.setFreeze(ch, false);
        this.active[ch] = null;
        this.refractory[ch] = this.refractoryReports;
      }

      updated.push(inc);
    }

    return updated;
  }
}
