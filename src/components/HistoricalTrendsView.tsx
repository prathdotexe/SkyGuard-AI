import React, { useMemo, useState } from 'react';
import {
  CHANNELS,
  CHANNEL_LABELS,
  CHANNEL_UNITS,
  Channel,
  LiveStepRecord,
  ScenarioData,
} from '../skyguard/types';

interface HistoricalTrendsViewProps {
  scenarioKey: string;
  scenarios: Record<string, ScenarioData>;
  friendlyScenarios: Record<string, { label: string; summary: string }>;
  onScenarioChange: (key: string) => void;
  records: LiveStepRecord[];
}

const CHANNEL_COLOR: Record<Channel, string> = {
  temperature: '#f59e0b',
  pressure: '#38bdf8',
  humidity: '#10b981',
};

const CHANNEL_FILL: Record<Channel, string> = {
  temperature: 'rgba(245, 158, 11, 0.14)',
  pressure: 'rgba(56, 189, 248, 0.14)',
  humidity: 'rgba(16, 185, 129, 0.14)',
};

export const HistoricalTrendsView: React.FC<HistoricalTrendsViewProps> = ({
  scenarioKey,
  scenarios,
  friendlyScenarios,
  onScenarioChange,
  records,
}) => {
  const [selectedChannel, setSelectedChannel] = useState<Channel>('temperature');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const scenario = scenarios[scenarioKey] ?? null;
  const rows = scenario?.rows ?? [];

  // Map timestamp -> live engine forecast bounds if evaluated so far
  const recordMap = useMemo(() => {
    const m = new Map<string, LiveStepRecord>();
    records.forEach((r) => m.set(r.t, r));
    return m;
  }, [records]);

  const series = useMemo(() => {
    const maxPts = 420;
    const step = Math.max(1, Math.floor(rows.length / maxPts));
    const sampled = rows.filter((_, i) => i % step === 0);
    return sampled.map((r) => {
      const live = recordMap.get(r.t);
      return {
        t: r.t,
        val: r[selectedChannel],
        lo: live ? live.forecast_low[selectedChannel] : null,
        hi: live ? live.forecast_high[selectedChannel] : null,
        anom: live ? live.anomaly_score[selectedChannel] : 0,
        flagged: r.flags.length > 0,
        temp: r.temperature,
        hum: r.humidity,
        pres: r.pressure,
      };
    });
  }, [rows, recordMap, selectedChannel]);

  // Diurnal 24h cycle from all scenario rows
  const diurnalStats = useMemo(() => {
    const buckets: number[][] = Array.from({ length: 24 }, () => []);
    rows.forEach((r) => {
      const hr = Number(r.t.slice(11, 13));
      const v = r[selectedChannel];
      if (!Number.isNaN(hr) && hr >= 0 && hr < 24 && v !== null) {
        buckets[hr].push(v);
      }
    });
    return buckets.map((arr, hr) => {
      if (arr.length === 0) return { hr, mean: null as number | null, min: null as number | null, max: null as number | null };
      const sum = arr.reduce((a, b) => a + b, 0);
      return {
        hr,
        mean: sum / arr.length,
        min: Math.min(...arr),
        max: Math.max(...arr),
      };
    });
  }, [rows, selectedChannel]);

  // Hourly channel anomaly/intensity matrix across up to 12 days x 24 hours
  const heatmapData = useMemo(() => {
    const dayMap = new Map<string, number[]>();
    rows.forEach((r) => {
      const day = r.t.slice(0, 10);
      const hr = Number(r.t.slice(11, 13));
      if (!dayMap.has(day)) dayMap.set(day, Array(24).fill(0));
      const live = recordMap.get(r.t);
      const val = r[selectedChannel];
      const score = live ? live.anomaly_score[selectedChannel] : r.flags.length > 0 ? 0.99 : 0.1;
      const arr = dayMap.get(day)!;
      if (val !== null && hr >= 0 && hr < 24) {
        arr[hr] = Math.max(arr[hr], score);
      }
    });
    return Array.from(dayMap.entries()).slice(-10);
  }, [rows, recordMap, selectedChannel]);

  // Histogram density buckets for selected channel
  const densityBins = useMemo(() => {
    const vals = rows.map((r) => r[selectedChannel]).filter((v): v is number => v !== null);
    if (vals.length === 0) return [];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(max - min, 1e-3);
    const nBins = 18;
    const counts = Array(nBins).fill(0);
    vals.forEach((v) => {
      const b = Math.min(nBins - 1, Math.floor(((v - min) / span) * nBins));
      counts[b] += 1;
    });
    const maxCount = Math.max(...counts, 1);
    return counts.map((c, idx) => ({
      xLabel: (min + ((idx + 0.5) / nBins) * span).toFixed(1),
      count: c,
      frac: c / maxCount,
    }));
  }, [rows, selectedChannel]);

  // Summary statistics
  const summaryStats = useMemo(() => {
    const vals = rows
      .map((r) => r[selectedChannel])
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);
    if (vals.length === 0) return null;
    const q = (p: number) => vals[Math.min(vals.length - 1, Math.floor(p * (vals.length - 1)))];
    return {
      min: vals[0],
      q25: q(0.25),
      median: q(0.5),
      q75: q(0.75),
      max: vals[vals.length - 1],
      count: vals.length,
    };
  }, [rows, selectedChannel]);

  // SVG constants for main trend chart
  const mainW = 920;
  const mainH = 220;
  const pL = 56;
  const pR = 16;
  const pT = 18;
  const pB = 28;
  const plotW = mainW - pL - pR;
  const plotH = mainH - pT - pB;

  const mainDomain = useMemo(() => {
    const nums: number[] = [];
    series.forEach((pt) => {
      if (pt.val !== null) nums.push(pt.val);
      if (pt.lo !== null) nums.push(pt.lo);
      if (pt.hi !== null) nums.push(pt.hi);
    });
    if (nums.length === 0) return [0, 1] as const;
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    const pad = Math.max((hi - lo) * 0.1, 0.5);
    return [lo - pad, hi + pad] as const;
  }, [series]);

  const yMap = (v: number) =>
    pT + (1 - (v - mainDomain[0]) / Math.max(mainDomain[1] - mainDomain[0], 1e-6)) * plotH;

  const mainPaths = useMemo(() => {
    const n = series.length;
    if (n < 2) return { actual: [] as string[], band: [] as string[] };
    const actual: string[] = [];
    let cur: string[] = [];
    const upperPts: string[] = [];
    const lowerPts: string[] = [];

    series.forEach((pt, idx) => {
      const x = pL + (idx / (n - 1)) * plotW;
      if (pt.val === null) {
        if (cur.length > 1) actual.push(`M${cur.join(' L')}`);
        cur = [];
      } else {
        cur.push(`${x.toFixed(1)},${yMap(pt.val).toFixed(1)}`);
      }
      if (pt.lo !== null && pt.hi !== null) {
        upperPts.push(`${x.toFixed(1)},${yMap(pt.hi).toFixed(1)}`);
        lowerPts.unshift(`${x.toFixed(1)},${yMap(pt.lo).toFixed(1)}`);
      }
    });
    if (cur.length > 1) actual.push(`M${cur.join(' L')}`);
    const band =
      upperPts.length > 1 ? [`M${upperPts.join(' L')} L${lowerPts.join(' L')} Z`] : [];
    return { actual, band };
  }, [series, mainDomain, plotW, plotH]);

  // Diurnal curve bounds
  const diurnalDomain = useMemo(() => {
    const nums = diurnalStats.flatMap((d) =>
      d.min !== null && d.max !== null ? [d.min, d.max] : []
    );
    if (nums.length === 0) return [0, 1] as const;
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    const pad = Math.max((hi - lo) * 0.12, 0.5);
    return [lo - pad, hi + pad] as const;
  }, [diurnalStats]);

  // Cross-channel scatter points (Temperature vs Relative Humidity)
  const scatterPts = useMemo(() => {
    const step = Math.max(1, Math.floor(rows.length / 260));
    const sampled = rows.filter((_, i) => i % step === 0);
    const temps = sampled.map((r) => r.temperature).filter((v): v is number => v !== null);
    const rhs = sampled.map((r) => r.humidity).filter((v): v is number => v !== null);
    if (temps.length === 0 || rhs.length === 0) return null;
    const tMin = Math.min(...temps);
    const tMax = Math.max(...temps);
    const hMin = Math.min(...rhs);
    const hMax = Math.max(...rhs);
    return {
      tMin,
      tMax,
      hMin,
      hMax,
      points: sampled
        .filter((r) => r.temperature !== null && r.humidity !== null)
        .map((r) => ({
          x: ((r.temperature! - tMin) / Math.max(tMax - tMin, 1e-3)) * 230 + 35,
          y: 135 - ((r.humidity! - hMin) / Math.max(hMax - hMin, 1e-3)) * 110,
          flagged: r.flags.length > 0,
        })),
    };
  }, [rows]);

  const hovered =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < series.length ? series[hoverIdx] : null;

  return (
    <div className="space-y-4">
      {/* Page 03 Header & Filter Strip */}
      <section className="bg-[#0F1624] border border-slate-800 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="trend-scenario" className="text-xs font-medium text-slate-400">
            Historical Span
          </label>
          <select
            id="trend-scenario"
            value={scenarioKey}
            onChange={(e) => onScenarioChange(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#0B111C] border border-slate-700 rounded focus:outline-none focus:border-cyan-400"
          >
            {Object.keys(scenarios).map((k) => (
              <option key={k} value={k}>
                {friendlyScenarios[k]?.label ?? scenarios[k].name}
              </option>
            ))}
          </select>
          <span className="text-xs font-mono text-slate-500">
            {rows.length.toLocaleString()} points · 10-min intervals
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-md self-start md:self-auto">
          {CHANNELS.map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setSelectedChannel(ch)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                selectedChannel === ch
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {CHANNEL_LABELS[ch]}
            </button>
          ))}
        </div>
      </section>

      {/* Page 03 Row 1: Full-Width Enveloped Trend Graph */}
      <section className="bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <h3 className="text-sm font-semibold text-white">
              {CHANNEL_LABELS[selectedChannel]} Trajectory &amp; Expected Band
            </h3>
            <p className="text-xs text-slate-400">
              {friendlyScenarios[scenarioKey]?.summary ?? scenario?.description}
            </p>
          </div>
          <div className="font-mono tabular-nums text-slate-300 text-xs">
            {hovered ? (
              <span>
                {hovered.t.slice(0, 16).replace('T', ' ')} ·{' '}
                {hovered.val !== null ? `${hovered.val.toFixed(2)} ${CHANNEL_UNITS[selectedChannel]}` : 'MISSING'}
              </span>
            ) : (
              <span>Hover curve to inspect timestamped readings</span>
            )}
          </div>
        </div>

        <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2">
          <svg
            viewBox={`0 0 ${mainW} ${mainH}`}
            className="w-full h-[210px] select-none cursor-crosshair"
            onMouseMove={(e) => {
              if (series.length < 2) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * mainW;
              const frac = Math.max(0, Math.min(1, (relX - pL) / plotW));
              setHoverIdx(Math.round(frac * (series.length - 1)));
            }}
            onMouseLeave={() => setHoverIdx(null)}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((g) => {
              const v = mainDomain[0] + g * (mainDomain[1] - mainDomain[0]);
              const y = yMap(v);
              return (
                <g key={g}>
                  <line
                    x1={pL}
                    x2={mainW - pR}
                    y1={y}
                    y2={y}
                    stroke="#1e293b"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={pL - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[11px] font-mono"
                  >
                    {v.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {mainPaths.band.map((d, i) => (
              <path key={i} d={d} fill={CHANNEL_FILL[selectedChannel]} />
            ))}
            {mainPaths.actual.map((d, i) => (
              <path
                key={i}
                d={d}
                fill="none"
                stroke={CHANNEL_COLOR[selectedChannel]}
                strokeWidth={2}
              />
            ))}

            {series.length > 2 &&
              [0, 0.25, 0.5, 0.75, 1].map((f) => {
                const idx = Math.min(series.length - 1, Math.round(f * (series.length - 1)));
                const x = pL + f * plotW;
                return (
                  <text
                    key={f}
                    x={x}
                    y={mainH - 6}
                    textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}
                    className="fill-slate-400 text-[11px] font-mono"
                  >
                    {series[idx].t.slice(5, 16).replace('T', ' ')}
                  </text>
                );
              })}

            {hoverIdx !== null && series.length > 1 && (
              <line
                x1={pL + (hoverIdx / (series.length - 1)) * plotW}
                x2={pL + (hoverIdx / (series.length - 1)) * plotW}
                y1={pT}
                y2={mainH - pB}
                stroke="#38bdf8"
                strokeDasharray="2 2"
              />
            )}
          </svg>
        </div>
      </section>

      {/* Page 03 Row 2: Diurnal Cycle + Hourly Anomaly Heatmap */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">
            Diurnal Cycle Pattern (00:00–23:00 CET)
          </h3>
          <p className="text-xs text-slate-400">
            Observed hourly mean and min–max envelope across this episode.
          </p>
          <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2">
            <svg viewBox="0 0 440 165" className="w-full h-[165px]">
              {[0, 0.5, 1].map((g) => {
                const v = diurnalDomain[0] + g * (diurnalDomain[1] - diurnalDomain[0]);
                const y = 14 + (1 - g) * 120;
                return (
                  <g key={g}>
                    <line x1={42} x2={425} y1={y} y2={y} stroke="#1e293b" strokeDasharray="3 3" />
                    <text x={36} y={y + 3} textAnchor="end" className="fill-slate-400 text-[11px] font-mono">
                      {v.toFixed(1)}
                    </text>
                  </g>
                );
              })}
              {(() => {
                const valid = diurnalStats.filter((d) => d.mean !== null);
                if (valid.length < 2) return null;
                const dSpan = Math.max(diurnalDomain[1] - diurnalDomain[0], 1e-4);
                const xOf = (hr: number) => 42 + (hr / 23) * (425 - 42);
                const yOf = (v: number) => 14 + (1 - (v - diurnalDomain[0]) / dSpan) * 120;
                const polyUpper = valid.map((d) => `${xOf(d.hr).toFixed(1)},${yOf(d.max!).toFixed(1)}`);
                const polyLower = [...valid]
                  .reverse()
                  .map((d) => `${xOf(d.hr).toFixed(1)},${yOf(d.min!).toFixed(1)}`);
                const meanLine = valid.map((d) => `${xOf(d.hr).toFixed(1)},${yOf(d.mean!).toFixed(1)}`).join(' ');
                return (
                  <>
                    <path
                      d={`M${polyUpper.join(' L')} L${polyLower.join(' L')} Z`}
                      fill={CHANNEL_FILL[selectedChannel]}
                    />
                    <polyline
                      fill="none"
                      stroke={CHANNEL_COLOR[selectedChannel]}
                      strokeWidth={2}
                      points={meanLine}
                    />
                  </>
                );
              })()}
              {[0, 6, 12, 18, 23].map((hr) => (
                <text
                  key={hr}
                  x={42 + (hr / 23) * (425 - 42)}
                  y={152}
                  textAnchor="middle"
                  className="fill-slate-400 text-[11px] font-mono"
                >
                  {String(hr).padStart(2, '0')}:00
                </text>
              ))}
            </svg>
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">
            Hourly Anomaly Intensity Grid
          </h3>
          <p className="text-xs text-slate-400">
            Peak residual intensity by day and hour in the replayed window.
          </p>
          <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-1.5 overflow-x-auto">
            {heatmapData.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">No hourly buckets</div>
            ) : (
              heatmapData.map(([day, hours]) => (
                <div key={day} className="flex items-center gap-2">
                  <span className="text-xs font-mono text-slate-400 w-[92px] shrink-0">
                    {day}
                  </span>
                  <div className="grid grid-cols-24 gap-0.5 flex-1 min-w-[260px]">
                    {hours.map((sc, hr) => {
                      const cls =
                        sc >= 0.98
                          ? 'bg-rose-500'
                          : sc >= 0.9
                          ? 'bg-amber-400'
                          : sc >= 0.6
                          ? 'bg-cyan-500/60'
                          : 'bg-slate-800';
                      return (
                        <div
                          key={hr}
                          title={`${day} ${String(hr).padStart(2, '0')}:00 · score ${(sc * 100).toFixed(1)}%`}
                          className={`h-4 rounded-[2px] ${cls}`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))
            )}
            <div className="flex items-center justify-between pt-1 text-xs font-mono text-slate-400">
              <span>00h</span>
              <span>06h</span>
              <span>12h</span>
              <span>18h</span>
              <span>23h</span>
            </div>
          </div>
        </div>
      </section>

      {/* Page 03 Row 3: Scatter + Value Density + Statistical Insights */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">Temperature vs Humidity Coupling</h3>
          <p className="text-xs text-slate-400">
            Natural thermodynamic inverse relationship (rose marks flagged packets).
          </p>
          <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2">
            {scatterPts ? (
              <svg viewBox="0 0 280 160" className="w-full h-[155px]">
                <line x1={35} x2={265} y1={135} y2={135} stroke="#1e293b" />
                <line x1={35} x2={35} y1={20} y2={135} stroke="#1e293b" />
                {scatterPts.points.map((pt, i) => (
                  <circle
                    key={i}
                    cx={pt.x}
                    cy={pt.y}
                    r={pt.flagged ? 3 : 2}
                    fill={pt.flagged ? '#fb7185' : '#38bdf8'}
                    fillOpacity={pt.flagged ? 0.9 : 0.55}
                  />
                ))}
                <text x={35} y={150} className="fill-slate-400 text-[10px] font-mono">
                  {scatterPts.tMin.toFixed(1)}°C
                </text>
                <text x={265} y={150} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {scatterPts.tMax.toFixed(1)}°C
                </text>
                <text x={30} y={135} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {scatterPts.hMin.toFixed(0)}%
                </text>
                <text x={30} y={26} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {scatterPts.hMax.toFixed(0)}%
                </text>
              </svg>
            ) : null}
          </div>
        </div>

        <div className="lg:col-span-4 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">
            {CHANNEL_LABELS[selectedChannel]} Distribution
          </h3>
          <p className="text-xs text-slate-400">
            Observed frequency distribution across {rows.length.toLocaleString()} steps.
          </p>
          <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2">
            <svg viewBox="0 0 280 160" className="w-full h-[155px]">
              {densityBins.map((b, i) => {
                const bw = 240 / Math.max(densityBins.length, 1);
                const h = b.frac * 110;
                return (
                  <rect
                    key={i}
                    x={20 + i * bw + 1}
                    y={132 - h}
                    width={Math.max(bw - 2, 2)}
                    height={h}
                    rx={2}
                    fill={CHANNEL_COLOR[selectedChannel]}
                    fillOpacity={0.75}
                  />
                );
              })}
              {densityBins.length > 0 && (
                <>
                  <text x={20} y={150} className="fill-slate-400 text-[10px] font-mono">
                    {densityBins[0].xLabel}
                  </text>
                  <text x={260} y={150} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                    {densityBins[densityBins.length - 1].xLabel} {CHANNEL_UNITS[selectedChannel]}
                  </text>
                </>
              )}
            </svg>
          </div>
        </div>

        <div className="lg:col-span-4 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">Observed Episode Statistics</h3>
          {summaryStats ? (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2.5">
                <span className="text-slate-400 block">Minimum</span>
                <span className="font-mono tabular-nums text-sm font-semibold text-white mt-0.5 block">
                  {summaryStats.min.toFixed(2)} {CHANNEL_UNITS[selectedChannel]}
                </span>
              </div>
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2.5">
                <span className="text-slate-400 block">Maximum</span>
                <span className="font-mono tabular-nums text-sm font-semibold text-white mt-0.5 block">
                  {summaryStats.max.toFixed(2)} {CHANNEL_UNITS[selectedChannel]}
                </span>
              </div>
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2.5">
                <span className="text-slate-400 block">Median (P50)</span>
                <span className="font-mono tabular-nums text-sm font-semibold text-cyan-400 mt-0.5 block">
                  {summaryStats.median.toFixed(2)} {CHANNEL_UNITS[selectedChannel]}
                </span>
              </div>
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2.5">
                <span className="text-slate-400 block">IQR (P25–P75)</span>
                <span className="font-mono tabular-nums text-sm font-semibold text-slate-200 mt-0.5 block">
                  {summaryStats.q25.toFixed(1)}–{summaryStats.q75.toFixed(1)}
                </span>
              </div>
            </div>
          ) : null}
          <p className="text-xs text-slate-400 leading-relaxed">
            SkyGuard checks companion channels alongside these baselines before confirming an
            isolated sensor anomaly.
          </p>
        </div>
      </section>
    </div>
  );
};
