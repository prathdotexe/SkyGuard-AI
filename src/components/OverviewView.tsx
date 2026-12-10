import React, { useMemo, useState } from 'react';
import { Play, Pause, RotateCcw, ArrowRight } from 'lucide-react';
import { getEffectiveOutcome, explainIncident, formatKindLabel } from '../skyguard/explainer';
import {
  CHANNELS,
  CHANNEL_LABELS,
  CHANNEL_UNITS,
  Channel,
  EvalResults,
  Incident,
  LiveStepRecord,
  RawProfile,
  ScenarioData,
} from '../skyguard/types';

interface OverviewViewProps {
  scenarioKey: string;
  scenarios: Record<string, ScenarioData>;
  friendlyScenarios: Record<string, { label: string; summary: string }>;
  records: LiveStepRecord[];
  rulesRecords: LiveStepRecord[];
  incidents: Incident[];
  rulesIncidents: Incident[];
  results: EvalResults | null;
  profile: RawProfile | null;
  cursor: number;
  totalRows: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onReset: () => void;
  onScenarioChange: (key: string) => void;
  onNavigate: (
    page:
      | 'overview'
      | 'monitoring'
      | 'trends'
      | 'investigation'
      | 'quality'
      | 'evaluation'
      | 'reports'
      | 'pipeline'
  ) => void;
  onSelectIncident: (id: string) => void;
}

const CHANNEL_COLOR: Record<Channel, string> = {
  temperature: '#f59e0b',
  pressure: '#38bdf8',
  humidity: '#10b981',
};

function normalizeSeries(vals: Array<number | null>): Array<number | null> {
  const nums = vals.filter((v): v is number => v !== null);
  if (nums.length === 0) return vals.map(() => null);
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const span = Math.max(hi - lo, 1e-6);
  return vals.map((v) => (v === null ? null : (v - lo) / span));
}

function buildSvgPolyline(
  pts: Array<number | null>,
  w: number,
  h: number,
  padX = 8,
  padY = 8
): string {
  const n = pts.length;
  if (n < 2) return '';
  const plotW = w - padX * 2;
  const plotH = h - padY * 2;
  const coords: string[] = [];
  pts.forEach((v, i) => {
    if (v === null) return;
    const x = padX + (i / (n - 1)) * plotW;
    const y = padY + (1 - Math.max(0, Math.min(1, v))) * plotH;
    coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  return coords.join(' ');
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  scenarioKey,
  scenarios,
  friendlyScenarios,
  records,
  incidents,
  rulesIncidents,
  results,
  profile,
  cursor,
  totalRows,
  isPlaying,
  onTogglePlay,
  onReset,
  onScenarioChange,
  onNavigate,
  onSelectIncident,
}) => {
  const [heroFilter, setHeroFilter] = useState<'all' | Channel>('all');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visible = useMemo(() => {
    const maxPts = 300;
    return records.length > maxPts ? records.slice(-maxPts) : records;
  }, [records]);

  const heroW = 920;
  const heroH = 190;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = heroW - padL - padR;
  const plotH = heroH - padT - padB;

  const seriesByChannel = useMemo(() => {
    const out = {} as Record<Channel, Array<number | null>>;
    for (const ch of CHANNELS) {
      out[ch] = normalizeSeries(visible.map((r) => r.values[ch]));
    }
    return out;
  }, [visible]);

  const heroPaths = useMemo(() => {
    const res = {} as Record<Channel, string[]>;
    const n = visible.length;
    for (const ch of CHANNELS) {
      const segs: string[] = [];
      let cur: string[] = [];
      seriesByChannel[ch].forEach((norm, idx) => {
        if (norm === null || n < 2) {
          if (cur.length > 1) segs.push(`M${cur.join(' L')}`);
          cur = [];
        } else {
          const x = padL + (idx / (n - 1)) * plotW;
          const y = padT + (1 - norm) * plotH;
          cur.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }
      });
      if (cur.length > 1) segs.push(`M${cur.join(' L')}`);
      res[ch] = segs;
    }
    return res;
  }, [visible.length, seriesByChannel, plotW, plotH]);

  const fullHeadline = results?.ablations_at_headline_budget.full_system;
  const rulesHeadline = results?.ablations_at_headline_budget.rules_only;

  const scenarioKeys = Object.keys(scenarios);
  const recentEvents = useMemo(() => [...incidents].reverse().slice(0, 5), [incidents]);
  const latestRec = visible.length > 0 ? visible[visible.length - 1] : null;
  const hoveredRec =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visible.length ? visible[hoverIdx] : null;

  return (
    <div className="space-y-4">
      {/* Page 01 Row 1: Hero Multi-Channel Telemetry Overview */}
      <section className="bg-[#0F1624] border border-slate-800 rounded-lg p-4 sm:p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-sm font-semibold text-white">
                Multi-Channel Station Telemetry Overview
              </h2>
              <select
                value={scenarioKey}
                onChange={(e) => onScenarioChange(e.target.value)}
                aria-label="Select weather episode"
                className="px-2.5 py-1 text-xs font-medium text-slate-100 bg-[#0B111C] border border-slate-700 rounded focus:outline-none focus:border-cyan-400"
              >
                {scenarioKeys.map((k) => (
                  <option key={k} value={k}>
                    {friendlyScenarios[k]?.label ?? scenarios[k].name}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-slate-400">
              {friendlyScenarios[scenarioKey]?.summary ?? scenarios[scenarioKey]?.description ?? ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-md">
              {(
                [
                  { id: 'all', label: 'All Sensors' },
                  { id: 'temperature', label: 'Temp' },
                  { id: 'pressure', label: 'Pressure' },
                  { id: 'humidity', label: 'Humidity' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setHeroFilter(item.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    heroFilter === item.id
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={cursor >= totalRows}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                isPlaying
                  ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                  : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
              }`}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>

            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-[#0B111C] border border-slate-700 hover:border-slate-500 rounded-md cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1 text-xs font-mono text-slate-400">
            <div className="flex items-center gap-4">
              {CHANNELS.map((ch) => (
                <span
                  key={ch}
                  className={heroFilter !== 'all' && heroFilter !== ch ? 'opacity-40' : ''}
                >
                  <span
                    className="inline-block w-2.5 h-0.5 align-middle mr-1.5"
                    style={{ backgroundColor: CHANNEL_COLOR[ch] }}
                  />
                  {CHANNEL_LABELS[ch]}
                </span>
              ))}
            </div>
            <div className="tabular-nums text-slate-300">
              {hoveredRec ? (
                <span>
                  {hoveredRec.t.slice(0, 16).replace('T', ' ')} ·{' '}
                  T:{hoveredRec.values.temperature?.toFixed(1) ?? '—'}°C ·{' '}
                  P:{hoveredRec.values.pressure?.toFixed(1) ?? '—'} mbar ·{' '}
                  RH:{hoveredRec.values.humidity?.toFixed(0) ?? '—'}%
                </span>
              ) : (
                <span>
                  Step {cursor}/{totalRows} (normalized 0–100% span overlay)
                </span>
              )}
            </div>
          </div>

          <svg
            viewBox={`0 0 ${heroW} ${heroH}`}
            className="w-full h-[180px] select-none cursor-crosshair"
            onMouseMove={(e) => {
              if (visible.length < 2) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * heroW;
              const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
              setHoverIdx(Math.round(frac * (visible.length - 1)));
            }}
            onMouseLeave={() => setHoverIdx(null)}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((g) => {
              const y = padT + (1 - g) * plotH;
              return (
                <g key={g}>
                  <line
                    x1={padL}
                    x2={heroW - padR}
                    y1={y}
                    y2={y}
                    stroke="#1e293b"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[11px] font-mono"
                  >
                    {Math.round(g * 100)}%
                  </text>
                </g>
              );
            })}

            {CHANNELS.map((ch) => {
              const active = heroFilter === 'all' || heroFilter === ch;
              return heroPaths[ch].map((d, i) => (
                <path
                  key={`${ch}-${i}`}
                  d={d}
                  fill="none"
                  stroke={CHANNEL_COLOR[ch]}
                  strokeWidth={active ? 2 : 1}
                  strokeOpacity={active ? 0.95 : 0.2}
                />
              ));
            })}

            {visible.length > 2 &&
              [0, 0.25, 0.5, 0.75, 1].map((f) => {
                const idx = Math.min(visible.length - 1, Math.round(f * (visible.length - 1)));
                const x = padL + f * plotW;
                return (
                  <text
                    key={f}
                    x={x}
                    y={heroH - 6}
                    textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}
                    className="fill-slate-400 text-[11px] font-mono"
                  >
                    {visible[idx].t.slice(5, 16).replace('T', ' ')}
                  </text>
                );
              })}

            {hoverIdx !== null && visible.length > 1 && (
              <line
                x1={padL + (hoverIdx / (visible.length - 1)) * plotW}
                x2={padL + (hoverIdx / (visible.length - 1)) * plotW}
                y1={padT}
                y2={heroH - padB}
                stroke="#38bdf8"
                strokeDasharray="2 2"
              />
            )}
          </svg>
        </div>
      </section>

      {/* Page 01 Row 2: 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-4">
          <p className="text-xs text-slate-400">Weather Control Retention</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-emerald-400">
            {fullHeadline ? `${(fullHeadline.control_retention * 100).toFixed(1)}%` : '100.0%'}
          </p>
          <p className="mt-1 text-xs font-mono text-slate-400">
            vs {rulesHeadline ? `${(rulesHeadline.control_retention * 100).toFixed(1)}%` : '96.0%'} rules only
          </p>
        </div>

        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-4">
          <p className="text-xs text-slate-400">Jena Archive Readings</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-white">
            {profile ? profile.record_count.toLocaleString() : '420,551'}
          </p>
          <p className="mt-1 text-xs font-mono text-slate-400">
            {results ? `${results.test_station_hours.toFixed(0)} h unseen 2016 test` : '2009–2016'}
          </p>
        </div>

        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-4">
          <p className="text-xs text-slate-400">Confirmed False Alert Rate</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-rose-400">
            {fullHeadline ? fullHeadline.test_clean_rate_confirmed_per_1000h.toFixed(2) : '0.46'}
            <span className="text-xs text-slate-400 font-normal ml-1">/ 1,000h</span>
          </p>
          <p className="mt-1 text-xs font-mono text-slate-400">
            Target budget: {results?.headline_budget_per_1000h ?? 0.5} / 1,000h
          </p>
        </div>

        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-4">
          <p className="text-xs text-slate-400">Probability Calibration (Brier)</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-amber-400">
            {results ? results.confidence_calibration_test.brier_score.toFixed(4) : '0.0376'}
          </p>
          <p className="mt-1 text-xs font-mono text-slate-400">
            Strict zero point-adjustment policy
          </p>
        </div>
      </section>

      {/* Page 01 Row 3: Channel Sparklines + Benchmark Coverage Episodes */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Channel Health &amp; Sparklines</h3>
            <button
              type="button"
              onClick={() => onNavigate('monitoring')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Open Station Monitoring
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {CHANNELS.map((ch) => {
              const latestVal = latestRec ? latestRec.values[ch] : null;
              const lo = latestRec ? latestRec.forecast_low[ch] : null;
              const hi = latestRec ? latestRec.forecast_high[ch] : null;
              const pts = buildSvgPolyline(seriesByChannel[ch].slice(-120), 220, 44);
              const frozen = latestRec?.frozen[ch] ?? false;

              return (
                <div
                  key={ch}
                  className="bg-[#0B111C] border border-slate-800/80 rounded-md px-3.5 py-2.5 flex items-center justify-between gap-4"
                >
                  <div className="min-w-[130px]">
                    <div className="text-xs font-semibold text-slate-200">
                      {CHANNEL_LABELS[ch]}
                    </div>
                    <div
                      className="text-lg font-mono font-semibold tabular-nums mt-0.5"
                      style={{ color: CHANNEL_COLOR[ch] }}
                    >
                      {latestVal !== null ? `${latestVal.toFixed(1)} ${CHANNEL_UNITS[ch]}` : 'MISSING'}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500">
                      {lo !== null && hi !== null
                        ? `Exp ${lo.toFixed(1)}–${hi.toFixed(1)}`
                        : 'Calibrating'}
                      {frozen ? ' · Baseline Paused' : ''}
                    </div>
                  </div>

                  <svg viewBox="0 0 220 44" className="w-[220px] h-[44px] shrink-0">
                    {pts && (
                      <polyline
                        fill="none"
                        stroke={CHANNEL_COLOR[ch]}
                        strokeWidth={1.75}
                        points={pts}
                      />
                    )}
                  </svg>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Curated Benchmark &amp; Real Historical Episodes
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('trends')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Analyze Trends
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {scenarioKeys.map((key) => {
              const sc = scenarios[key];
              const isSelected = key === scenarioKey;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    onScenarioChange(key);
                    onNavigate('monitoring');
                  }}
                  className={`text-left rounded-md p-3 border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#0B111C] border-cyan-400/70'
                      : 'bg-[#0B111C] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">
                      {friendlyScenarios[key]?.label ?? sc.name}
                    </span>
                    <span className="text-xs font-mono text-cyan-400 shrink-0">
                      {sc.rows.length} steps
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400 line-clamp-2 leading-relaxed">
                    {friendlyScenarios[key]?.summary ?? sc.description}
                  </p>
                  <div className="mt-2 text-xs font-mono text-slate-500">
                    {sc.start.slice(0, 10)} to {sc.end.slice(0, 10)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Page 01 Row 4: Priority Events Preview + Smart AI vs Simple Rules Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Priority Events Preview</h3>
            <button
              type="button"
              onClick={() => onNavigate('investigation')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Investigate All ({incidents.length})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentEvents.length === 0 ? (
            <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-6 text-center text-xs text-slate-400">
              No anomalies opened in the current replay window yet. Advance replay to inspect
              detected events.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-medium">
                    <th className="pb-2 pr-3">Event</th>
                    <th className="pb-2 pr-3">Sensor</th>
                    <th className="pb-2 pr-3">Pattern</th>
                    <th className="pb-2 pr-3">Time (CET)</th>
                    <th className="pb-2 text-right">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {recentEvents.map((inc) => {
                    const eff = getEffectiveOutcome(inc);
                    const outcomeText =
                      eff === 'CONFIRMED_FAULT'
                        ? '✖ Real Fault'
                        : eff === 'RECLASSIFIED_WEATHER'
                        ? '● Normal Weather'
                        : '◆ Checking';
                    const outcomeCls =
                      eff === 'CONFIRMED_FAULT'
                        ? 'text-rose-400'
                        : eff === 'RECLASSIFIED_WEATHER'
                        ? 'text-teal-400'
                        : 'text-amber-400';

                    return (
                      <tr
                        key={inc.id}
                        onClick={() => {
                          onSelectIncident(inc.id);
                          onNavigate('investigation');
                        }}
                        className="hover:bg-[#0B111C] cursor-pointer transition-colors"
                      >
                        <td className="py-2 pr-3 font-mono text-slate-200">{inc.id}</td>
                        <td className="py-2 pr-3 text-slate-300">{CHANNEL_LABELS[inc.channel]}</td>
                        <td className="py-2 pr-3 text-slate-400">{formatKindLabel(inc.kind)}</td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-slate-400">
                          {inc.opened_at.slice(5, 16).replace('T', ' ')}
                        </td>
                        <td className={`py-2 text-right font-medium ${outcomeCls}`}>
                          {outcomeText}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Recent Replay Activity &amp; Rule Comparison
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('evaluation')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Benchmark Proof
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3">
              <div className="text-xs text-slate-400">Smart AI + Rules Alerts</div>
              <div className="text-xl font-mono font-semibold tabular-nums text-cyan-400 mt-1">
                {incidents.length}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                {incidents.filter((i) => getEffectiveOutcome(i) === 'CONFIRMED_FAULT').length} real faults ·{' '}
                {incidents.filter((i) => getEffectiveOutcome(i) === 'RECLASSIFIED_WEATHER').length} weather safely kept
              </div>
            </div>

            <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3">
              <div className="text-xs text-slate-400">Simple Rules Only Alerts</div>
              <div className="text-xl font-mono font-semibold tabular-nums text-indigo-400 mt-1">
                {rulesIncidents.length}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                Direct threshold triggers without companion context
              </div>
            </div>
          </div>

          {recentEvents[0] && (
            <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-1">
              <div className="text-xs font-semibold text-slate-200">
                Latest Diagnosis · {explainIncident(recentEvents[0]).plain_title}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {explainIncident(recentEvents[0]).plain_summary}
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
