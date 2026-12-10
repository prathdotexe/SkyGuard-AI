export type Channel = 'temperature' | 'pressure' | 'humidity';

export const CHANNELS: Channel[] = ['temperature', 'pressure', 'humidity'];

export const CHANNEL_UNITS: Record<Channel, string> = {
  temperature: '°C',
  pressure: 'mbar',
  humidity: '%',
};

export const CHANNEL_LABELS: Record<Channel, string> = {
  temperature: 'Air Temperature',
  pressure: 'Station Pressure',
  humidity: 'Relative Humidity',
};

export type IncidentState =
  | 'OPEN_PROVISIONAL'
  | 'CONFIRMED_FAULT'
  | 'RECLASSIFIED_WEATHER'
  | 'CLOSED';

export type Severity = 'Low' | 'Medium' | 'High';

export type SystemMode = 'full_system' | 'rules_only';

export interface Reading {
  t: string; // ISO-8601 CET (+01:00)
  values: Record<Channel, number | null>;
  flags: string[];
  dew_point?: number | null;
}

export interface DetectorOutput {
  channel: Channel;
  score: number;
  reason_code: string;
  forecast_low: number;
  forecast_high: number;
  forecast_mid: number;
  frozen?: boolean;
}

export interface Revision {
  t: string;
  from_state: IncidentState | null;
  to_state: IncidentState;
  reason_code: string;
  evidence: Record<string, string | number | boolean>;
}

export interface Incident {
  id: string;
  channel: Channel;
  kind: string;
  opened_at: string;
  state: IncidentState;
  anomaly_score: number;
  fault_confidence: number;
  severity: Severity;
  measured: number;
  forecast_low: number;
  forecast_high: number;
  deviation_native: number;
  duration_reports: number;
  revisions: Revision[];
}

export interface StepSignal {
  t: string;
  channel: Channel;
  measured: number;
  anomaly_score: number;
  forecast_low: number;
  forecast_high: number;
  forecast_mid: number;
  seasonal_z: number;
  lstm_full: number;
  lstm_withheld: number;
  rule_score: number;
  rule_reason: string;
  deviation_native: number;
  deviation_z: number;
  companion_max_z: number;
  companion_shrinkage: number;
}

export interface LiveStepRecord {
  t: string;
  values: Record<Channel, number | null>;
  forecast_low: Record<Channel, number>;
  forecast_mid: Record<Channel, number>;
  forecast_high: Record<Channel, number>;
  anomaly_score: Record<Channel, number>;
  rule_reason: Record<Channel, string>;
  flags: string[];
  frozen: Record<Channel, boolean>;
}

export interface ScenarioRow {
  t: string;
  temperature: number | null;
  pressure: number | null;
  humidity: number | null;
  dew_point: number | null;
  flags: string[];
}

export interface ScenarioData {
  key: string;
  name: string;
  description: string;
  source: string;
  start: string;
  end: string;
  rows: ScenarioRow[];
  injected_events: Array<{
    event_id: string;
    fault_type: string;
    channel: Channel;
    start_ts: string;
    end_ts: string;
    description: string;
  }>;
}

export interface ModelsBundle {
  seasonal_model: {
    seasonal_table: Record<Channel, number[][]>;
    ar_coeffs: Record<Channel, number[]>;
    base_scales: Record<Channel, number>;
    resolutions: Record<Channel, number>;
    ar_lags: number;
    offset_alpha: number;
    scale_alpha: number;
    band_z: number;
    cadence_minutes: number;
    max_interp_steps: number;
  };
  rules_thresholds: {
    step_limits: Record<Channel, number>;
    persistence_steps: Record<Channel, number>;
    physical_ranges: Record<Channel, [number, number]>;
    resolutions: Record<Channel, number>;
    humidity_saturation_floor: number;
    cadence_minutes: number;
  };
  robust_scales: Record<
    Channel,
    {
      median: number;
      mad_value: number;
      value_scale: number;
      mad_step: number;
      step_scale: number;
      resolution: number;
    }
  >;
  raw_detector_scales: Record<
    'seasonal' | 'iforest' | 'lstm',
    { median: number; mad_scale: number }
  >;
  calibrated_thresholds: Record<
    string,
    Record<string, { threshold: number; val_incidents: number; val_rate_per_1000h: number }>
  >;
  anomaly_scorer: {
    sorted_ref: number[];
    ref_probs: number[];
    tail_scale: number;
  };
  confidence_model: {
    feature_names: string[];
    mean: number[];
    scale: number[];
    coef: number[];
    intercept: number;
  };
}

export interface FaultTypeStats {
  count: number;
  detected: number;
  recall: number;
  early_recall: number;
  median_delay_reports: number | null;
  localisation_accuracy: number | null;
}

export interface SystemMetrics {
  label?: string;
  event_recall: number;
  n_detected: number;
  n_events: number;
  median_delay_minutes: number | null;
  localisation_accuracy: number;
  control_retention: number;
  test_clean_rate_confirmed_per_1000h: number;
  point_pr_auc_reference_only: number | null;
  threshold: number;
  by_fault_type: Record<string, FaultTypeStats>;
}

export interface NaturalIncident {
  id: string;
  channel: string;
  kind: string;
  opened_at: string;
  final_state: string;
  revisions: string[];
  anomaly_score: number;
  fault_confidence: number;
  severity: string;
}

export interface NaturalEpisode {
  id: string;
  label: string;
  expected_channel: string;
  expected_outcome: string;
  systems: Record<string, { n_incidents_in_episode: number; incidents: NaturalIncident[] }>;
}

export interface EvalResults {
  headline_budget_per_1000h: number;
  budgets_per_1000h: number[];
  test_station_hours: number;
  confidence_calibration_test: {
    brier_score: number;
    bins: Array<{
      bin_low?: number;
      bin_high?: number;
      mean_pred: number;
      frac_pos: number;
      count?: number;
    }>;
  };
  ablations_at_headline_budget: Record<string, SystemMetrics>;
  budget_sweep: Record<string, Record<string, SystemMetrics>>;
  natural_episodes: {
    episodes: NaturalEpisode[];
  };
}

export interface RawProfile {
  record_count: number;
  span_start: string;
  span_end: string;
  exact_duplicate_count: number;
  duplicate_timestamp_count: number;
  exact_duplicate_dates: string[];
  out_of_order_arrival_count: number;
  gaps_over_10min_count: number;
  gaps: Array<{ start: string; end: string; minutes: number; missing_steps: number }>;
  pressure_fault_min: number;
  pressure_fault_max: number;
  pressure_side_min: number;
  pressure_side_max: number;
  pressure_fault_count: number;
  pinned_rh_100_length: number;
  pinned_rh_100_start: string;
  pinned_rh_100_end: string;
  rapid_cooling_3c_count: number;
  sentinel_counts: Record<string, number>;
  fit_year: number;
  fit_year_rows: number;
  fit_year_gaps: number;
  fit_year_dups: number;
  fit_year_t_min: number;
  fit_year_t_max: number;
  fit_year_p_min: number;
  fit_year_p_max: number;
}

export interface CleaningLogStep {
  step: number;
  name: string;
  timestamp_utc: string;
  [key: string]: unknown;
}

export interface ManifestData {
  dataset: string;
  source_url?: string;
  downloaded_at_utc?: string;
  csv_filename?: string;
  csv_bytes?: number;
  csv_sha256?: string;
  zip_bytes?: number;
  zip_sha256?: string;
  sha256?: string;
  size_bytes?: number;
}
