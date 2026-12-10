import { CHANNEL_LABELS, CHANNEL_UNITS, Incident } from './types';

export interface IncidentExplanation {
  incident_id: string;
  channel: string;
  channel_label: string;
  kind: string;
  kind_label: string;
  state: string;
  state_label: string;
  opened_at: string;
  measured: number;
  unit: string;
  forecast_band: [number, number];
  deviation_native: number;
  duration_reports: number;
  duration_minutes: number;
  anomaly_score: number;
  fault_confidence: number;
  severity: string;
  plain_title: string;
  plain_summary: string;
  companion_summary: string;
  headline: string;
  next_step: string;
}

const KIND_LABELS: Record<string, string> = {
  spike: 'Sudden Jump',
  drift: 'Slow Drift',
  frozen: 'Stuck Sensor',
  gap: 'Missing Readings',
  replay: 'Repeated Packet',
  packet_fault: 'Packet / Range Error',
  range: 'Out of Physical Range',
  weather: 'Weather Shift',
};

const STATE_LABELS: Record<string, string> = {
  OPEN_PROVISIONAL: 'Checking Event',
  CONFIRMED_FAULT: 'Real Sensor Fault',
  RECLASSIFIED_WEATHER: 'Normal Weather',
  CLOSED: 'Resolved',
};

export function formatKindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind.replace(/_/g, ' ');
}

export function formatStateLabel(state: string): string {
  return STATE_LABELS[state] ?? state;
}

export function getEffectiveOutcome(
  inc: Incident
): 'CONFIRMED_FAULT' | 'RECLASSIFIED_WEATHER' | 'OPEN_PROVISIONAL' | 'CLOSED' {
  for (let i = inc.revisions.length - 1; i >= 0; i--) {
    const st = inc.revisions[i].to_state;
    if (st !== 'CLOSED') return st;
  }
  return inc.state;
}

export function explainIncident(inc: Incident): IncidentExplanation {
  const unit = CHANNEL_UNITS[inc.channel];
  const label = CHANNEL_LABELS[inc.channel];
  const kindLabel = formatKindLabel(inc.kind);
  const effectiveState = getEffectiveOutcome(inc);
  const stateLabel = formatStateLabel(effectiveState);
  const decisionRev =
    [...inc.revisions].reverse().find((r) => r.to_state !== 'CLOSED') ??
    inc.revisions[inc.revisions.length - 1];
  const ev = decisionRev?.evidence ?? {};
  const compZ = ev.companion_max_z;
  const lstmFull = ev.lstm_full ?? ev.max_lstm_full;

  const otherSensors =
    inc.channel === 'temperature'
      ? 'Station Pressure and Relative Humidity'
      : inc.channel === 'pressure'
      ? 'Air Temperature and Relative Humidity'
      : 'Air Temperature and Station Pressure';

  const durationMinutes = inc.duration_reports * 10;
  const signDev =
    inc.deviation_native >= 0 ? `+${inc.deviation_native.toFixed(2)}` : inc.deviation_native.toFixed(2);

  let plainSummary: string;
  let companionSummary: string;

  if (effectiveState === 'RECLASSIFIED_WEATHER') {
    plainSummary = `${label} moved outside its usual range (${inc.measured.toFixed(2)} ${unit} vs expected ${inc.forecast_low.toFixed(2)}–${inc.forecast_high.toFixed(2)} ${unit}), but ${otherSensors} shifted together in a physically consistent way. SkyGuard kept this as normal weather.`;
    companionSummary = `Other weather sensors moved together consistently (max companion z=${compZ ?? '—'}, residual=${lstmFull ?? '—'}).`;
  } else if (inc.kind === 'gap') {
    plainSummary = `${label} stopped reporting valid readings for ${durationMinutes} minutes. Because the sensor stream went silent, SkyGuard flagged this as a missing-data fault.`;
    companionSummary = 'Sensor stream reported missing/null values on this channel.';
  } else if (inc.kind === 'replay') {
    plainSummary = `${label} received duplicated or out-of-order data packets from the logger. SkyGuard flagged this as a transmission fault.`;
    companionSummary = 'Packet timestamp or sequence repeated previous archive packets.';
  } else if (inc.kind === 'frozen') {
    plainSummary = `${label} stayed flat at ${inc.measured.toFixed(2)} ${unit} without normal atmospheric variation while ${otherSensors} continued changing normally.`;
    companionSummary = `Other sensors continued varying normally while ${label.toLowerCase()} remained flat.`;
  } else {
    plainSummary = `${label} read ${inc.measured.toFixed(2)} ${unit} instead of the expected ${inc.forecast_low.toFixed(2)}–${inc.forecast_high.toFixed(2)} ${unit} (a ${signDev} ${unit} difference), while ${otherSensors} stayed normal.`;
    companionSummary =
      compZ !== undefined
        ? `Other sensors stayed near normal forecast (max companion z=${compZ}) while ${label.toLowerCase()} deviated (residual=${lstmFull ?? '—'}).`
        : 'Cross-channel temperature, pressure, and humidity context checked at every step.';
  }

  const plainTitle = `${kindLabel} on ${label} — ${stateLabel}`;
  const headline = `[${inc.severity}] ${label} ${inc.kind} (${inc.state}) — measured ${inc.measured.toFixed(2)} ${unit} vs expected [${inc.forecast_low.toFixed(2)}, ${inc.forecast_high.toFixed(2)}] ${unit} (deviation ${signDev} ${unit}, duration ${durationMinutes} min).`;

  const nextStep =
    inc.state === 'OPEN_PROVISIONAL'
      ? 'Wait & see: checking the next readings to tell whether this is a real fault or passing weather.'
      : inc.state === 'CONFIRMED_FAULT'
      ? `Forecast learning is paused on ${label} so faulty data does not corrupt future expectations.`
      : inc.state === 'RECLASSIFIED_WEATHER'
      ? `Recorded as real weather on ${label}; normal monitoring continues without false alarms.`
      : `Event finished and normal monitoring resumed on ${label}.`;

  return {
    incident_id: inc.id,
    channel: inc.channel,
    channel_label: label,
    kind: inc.kind,
    kind_label: kindLabel,
    state: inc.state,
    state_label: stateLabel,
    opened_at: inc.opened_at,
    measured: Number(inc.measured.toFixed(3)),
    unit,
    forecast_band: [Number(inc.forecast_low.toFixed(3)), Number(inc.forecast_high.toFixed(3))],
    deviation_native: Number(inc.deviation_native.toFixed(3)),
    duration_reports: inc.duration_reports,
    duration_minutes: durationMinutes,
    anomaly_score: Number(inc.anomaly_score.toFixed(4)),
    fault_confidence: Number(inc.fault_confidence.toFixed(4)),
    severity: inc.severity,
    plain_title: plainTitle,
    plain_summary: plainSummary,
    companion_summary: companionSummary,
    headline,
    next_step: nextStep,
  };
}
