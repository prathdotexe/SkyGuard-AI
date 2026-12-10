import React, { useMemo, useState } from 'react';
import {
  CHANNELS,
  CHANNEL_LABELS,
  CHANNEL_UNITS,
  Channel,
  Incident,
  LiveStepRecord,
} from '../skyguard/types';

export interface CompareTraceData {
  records: LiveStepRecord[];
  incidents: Incident[];
  threshold: number;
}

interface TelemetryChartsProps {
  records: LiveStepRecord[];
  incidents: Incident[];
  threshold: number;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
  compare?: CompareTraceData | null;
}

const CHANNEL_COLORS: Record<Channel, string> = {
  temperature: '#f59e0b',
  pressure: '#38bdf8',
  humidity: '#10b981',
};

const CHANNEL_BAND_FILLS: Record<Channel, string> = {
  temperature: 'rgba(245, 158, 11, 0.14)',
  pressure: 'rgba(56, 189, 248, 0.14)',
  humidity: 'rgba(16, 185, 129, 0.14)',
};

function formatShortTime(iso: string): string {
  return iso.slice(5, 16).replace('T', ' ');
}

function normalizeTriggerScore(score: number, thr: number): number {
  if (score >= thr) {
    const span = Math.max(1.0 - thr, 1e-6);
    return 0.75 + 0.25 * Math.min(1.0, (score - thr) / span);
  }
  return 0.75 * Math.max(0.0, score / Math.max(thr, 1e-6));
}

export const TelemetryCharts: React.FC<TelemetryChartsProps> = ({
  records,
  incidents,
  threshold,
  selectedIncidentId,
  onSelectIncident,
  compare = null,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const isCompare = Boolean(compare);

  const visible = useMemo(() => {
    const maxPts = 360;
    return records.length > maxPts ? records.slice(-maxPts) : records;
  }, [records]);

  const compareVisible = useMemo(() => {
    if (!compare) return [];
    const maxPts = 360;
    return compare.records.length > maxPts ? compare.records.slice(-maxPts) : compare.records;
  }, [compare]);

  const tsIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    visible.forEach((r, idx) => m.set(r.t, idx));
    return m;
  }, [visible]);

  const width = 920;
  const padL = 56;
  const padR = 16;
  const plotW = width - padL - padR;

  const xForIdx = (idx: number, total: number): number => {
    if (total <= 1) return padL;
    return padL + (idx / (total - 1)) * plotW;
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (visible.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padL, Math.min(width - padR, relX));
    const idx = Math.round(((clamped - padL) / plotW) * Math.max(visible.length - 1, 1));
    setHoverIdx(Math.max(0, Math.min(visible.length - 1, idx)));
  };

  const hovered = hoverIdx !== null && visible[hoverIdx] ? visible[hoverIdx] : null;
  const hoveredCmp =
    hoverIdx !== null && compareVisible[hoverIdx] ? compareVisible[hoverIdx] : null;

  const incidentMarkersByChannel = useMemo(() => {
    const map: Record<
      Channel,
      Array<{
        idx: number;
        yVal: number;
        state: string;
        incidentId: string;
        reason: string;
      }>
    > = {
      temperature: [],
      pressure: [],
      humidity: [],
    };

    for (const inc of incidents) {
      for (const rev of inc.revisions) {
        if (
          rev.to_state === 'OPEN_PROVISIONAL' ||
          rev.to_state === 'CONFIRMED_FAULT' ||
          rev.to_state === 'RECLASSIFIED_WEATHER'
        ) {
          const idx = tsIndexMap.get(rev.t);
          if (idx !== undefined) {
            const rec = visible[idx];
            const val = rec.values[inc.channel];
            const yVal = val !== null ? val : rec.forecast_mid[inc.channel];
            map[inc.channel].push({
              idx,
              yVal,
              state: rev.to_state,
              incidentId: inc.id,
              reason: rev.reason_code,
            });
          }
        }
      }
    }
    return map;
  }, [incidents, tsIndexMap, visible]);

  const compareMarkersByChannel = useMemo(() => {
    const map: Record<
      Channel,
      Array<{
        idx: number;
        yVal: number;
        state: string;
        incidentId: string;
      }>
    > = {
      temperature: [],
      pressure: [],
      humidity: [],
    };
    if (!compare) return map;

    for (const inc of compare.incidents) {
      for (const rev of inc.revisions) {
        if (rev.to_state === 'CONFIRMED_FAULT' || rev.to_state === 'OPEN_PROVISIONAL') {
          const idx = tsIndexMap.get(rev.t);
          if (idx !== undefined) {
            const rec = visible[idx];
            const val = rec.values[inc.channel];
            const yVal = val !== null ? val : rec.forecast_mid[inc.channel];
            map[inc.channel].push({
              idx,
              yVal,
              state: rev.to_state,
              incidentId: inc.id,
            });
          }
        }
      }
    }
    return map;
  }, [compare, tsIndexMap, visible]);

  if (visible.length === 0) {
    return (
      <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-10 text-center text-sm text-slate-400">
        No telemetry steps replayed yet. Press Step or Play to start the stream.
      </div>
    );
  }

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const idx = Math.min(visible.length - 1, Math.round(f * (visible.length - 1)));
    return { idx, label: formatShortTime(visible[idx].t), x: xForIdx(idx, visible.length) };
  });

  return (
    <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
        <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <span className="text-sm font-semibold text-slate-100">
            {isCompare ? 'Side-by-Side Sensor Traces' : 'Stacked Sensor Traces'}
          </span>
          <span className="text-amber-400 font-medium">◆ Checking</span>
          <span className="text-rose-400 font-medium">
            ✖ {isCompare ? 'AI Real Fault' : 'Real Fault'}
          </span>
          <span className="text-teal-400 font-medium">
            ● {isCompare ? 'AI Normal Weather' : 'Normal Weather'}
          </span>
          {isCompare && (
            <>
              <span className="text-indigo-400 font-medium">▲ Rules Alert</span>
              <span className="text-indigo-300/80">Dashed lines: Rules step limits</span>
            </>
          )}
          <span className="text-slate-400">
            Shaded band: {isCompare ? 'AI expected weather range' : 'Expected normal range'}
          </span>
        </div>

        {hovered && (
          <div className="text-xs font-mono tabular-nums text-slate-300 flex flex-wrap items-center gap-3">
            <span className="font-semibold text-white">{formatShortTime(hovered.t)} CET</span>
            <span className="text-amber-300">
              Temp:{' '}
              {hovered.values.temperature !== null
                ? `${hovered.values.temperature.toFixed(2)}°C`
                : 'GAP'}
            </span>
            <span className="text-sky-300">
              Press:{' '}
              {hovered.values.pressure !== null
                ? `${hovered.values.pressure.toFixed(2)} mbar`
                : 'GAP'}
            </span>
            <span className="text-emerald-300">
              Humid:{' '}
              {hovered.values.humidity !== null ? `${hovered.values.humidity.toFixed(1)}%` : 'GAP'}
            </span>
            {isCompare && hoveredCmp ? (
              <>
                <span className="text-teal-300 font-semibold">
                  AI:{' '}
                  {Math.max(
                    hovered.anomaly_score.temperature,
                    hovered.anomaly_score.pressure,
                    hovered.anomaly_score.humidity
                  ).toFixed(4)}
                </span>
                <span className="text-indigo-300 font-semibold">
                  Rules:{' '}
                  {Math.max(
                    hoveredCmp.anomaly_score.temperature,
                    hoveredCmp.anomaly_score.pressure,
                    hoveredCmp.anomaly_score.humidity
                  ).toFixed(4)}
                </span>
              </>
            ) : (
              <span className="text-slate-200">
                Signal:{' '}
                {Math.max(
                  hovered.anomaly_score.temperature,
                  hovered.anomaly_score.pressure,
                  hovered.anomaly_score.humidity
                ).toFixed(4)}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="space-y-2.5">
        {CHANNELS.map((ch) => {
          const chHeight = 148;
          const padT = 14;
          const padB = 18;
          const plotH = chHeight - padT - padB;

          const vals: number[] = [];
          for (const r of visible) {
            const v = r.values[ch];
            if (v !== null && Number.isFinite(v)) vals.push(v);
            if (Number.isFinite(r.forecast_low[ch])) vals.push(r.forecast_low[ch]);
            if (Number.isFinite(r.forecast_high[ch])) vals.push(r.forecast_high[ch]);
          }
          let minV = Math.min(...vals);
          let maxV = Math.max(...vals);
          if (!Number.isFinite(minV) || !Number.isFinite(maxV) || minV === maxV) {
            minV = 0;
            maxV = 10;
          }
          const span = Math.max(maxV - minV, 0.5);
          const yLo = minV - span * 0.08;
          const yHi = maxV + span * 0.08;
          const yForVal = (v: number) =>
            padT + (1 - (v - yLo) / Math.max(yHi - yLo, 1e-6)) * plotH;
          const clampY = (v: number) => Math.max(padT, Math.min(chHeight - padB, yForVal(v)));

          const upperPts: string[] = [];
          const lowerPts: string[] = [];
          const cmpUpperPts: string[] = [];
          const cmpLowerPts: string[] = [];
          const lineSegments: string[] = [];
          let currentSeg: string[] = [];

          visible.forEach((r, i) => {
            const x = xForIdx(i, visible.length).toFixed(1);
            const fHi = yForVal(r.forecast_high[ch]).toFixed(1);
            const fLo = yForVal(r.forecast_low[ch]).toFixed(1);
            upperPts.push(`${x},${fHi}`);
            lowerPts.unshift(`${x},${fLo}`);

            if (isCompare && compareVisible[i]) {
              const cr = compareVisible[i];
              cmpUpperPts.push(
                `${i === 0 ? 'M' : 'L'}${x},${clampY(cr.forecast_high[ch]).toFixed(1)}`
              );
              cmpLowerPts.push(
                `${i === 0 ? 'M' : 'L'}${x},${clampY(cr.forecast_low[ch]).toFixed(1)}`
              );
            }

            const v = r.values[ch];
            if (v !== null && Number.isFinite(v)) {
              currentSeg.push(`${currentSeg.length === 0 ? 'M' : 'L'}${x},${yForVal(v).toFixed(1)}`);
            } else if (currentSeg.length > 0) {
              lineSegments.push(currentSeg.join(' '));
              currentSeg = [];
            }
          });
          if (currentSeg.length > 0) {
            lineSegments.push(currentSeg.join(' '));
          }

          const bandPolygon = [...upperPts, ...lowerPts].join(' ');
          const midTick = 0.5 * (yLo + yHi);
          const markers = incidentMarkersByChannel[ch];
          const cmpMarkers = compareMarkersByChannel[ch];
          const latestVal = visible[visible.length - 1].values[ch];

          return (
            <div key={ch} className="relative bg-[#0B111C] border border-slate-800/70 rounded-md px-3 pt-2 pb-1">
              <div className="flex items-center justify-between px-1 mb-0.5 text-xs">
                <span className="font-medium text-slate-200">
                  {CHANNEL_LABELS[ch]}{' '}
                  <span className="font-mono text-slate-500 font-normal">
                    ({CHANNEL_UNITS[ch]})
                  </span>
                </span>
                <span className="font-mono tabular-nums text-slate-300">
                  {latestVal !== null ? `${latestVal.toFixed(2)} ${CHANNEL_UNITS[ch]}` : 'MISSING'}
                </span>
              </div>
              <svg
                viewBox={`0 0 ${width} ${chHeight}`}
                className="w-full h-auto cursor-crosshair select-none block"
                onMouseMove={handleMouseMove}
                onMouseLeave={() => setHoverIdx(null)}
              >
                {[yHi, midTick, yLo].map((tickVal, tIdx) => {
                  const y = yForVal(tickVal);
                  return (
                    <g key={tIdx}>
                      <line
                        x1={padL}
                        x2={width - padR}
                        y1={y}
                        y2={y}
                        stroke="#1e293b"
                        strokeDasharray={tIdx === 1 ? '3 3' : undefined}
                        strokeWidth={1}
                      />
                      <text
                        x={padL - 6}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-400 text-[12px] font-mono"
                      >
                        {tickVal.toFixed(ch === 'pressure' ? 0 : 1)}
                      </text>
                    </g>
                  );
                })}

                {bandPolygon && <polygon points={bandPolygon} fill={CHANNEL_BAND_FILLS[ch]} />}

                {isCompare && cmpUpperPts.length > 1 && (
                  <>
                    <path
                      d={cmpUpperPts.join(' ')}
                      fill="none"
                      stroke="#818cf8"
                      strokeOpacity={0.4}
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                    <path
                      d={cmpLowerPts.join(' ')}
                      fill="none"
                      stroke="#818cf8"
                      strokeOpacity={0.4}
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                  </>
                )}

                {lineSegments.map((d, segIdx) => (
                  <path
                    key={segIdx}
                    d={d}
                    fill="none"
                    stroke={CHANNEL_COLORS[ch]}
                    strokeWidth={1.75}
                  />
                ))}

                {visible.map((r, i) =>
                  r.values[ch] === null ? (
                    <line
                      key={`gap-${i}`}
                      x1={xForIdx(i, visible.length)}
                      x2={xForIdx(i, visible.length)}
                      y1={padT}
                      y2={chHeight - padB}
                      stroke="#fb7185"
                      strokeOpacity={0.65}
                      strokeWidth={1.5}
                      strokeDasharray="2 2"
                    />
                  ) : null
                )}

                {isCompare &&
                  cmpMarkers.map((m, mIdx) => {
                    const cx = xForIdx(m.idx, visible.length);
                    const cy = Math.max(padT + 7, yForVal(m.yVal) - 10);
                    const isSelected = selectedIncidentId === `rules::${m.incidentId}`;
                    return (
                      <polygon
                        key={`cmp-${m.incidentId}-${mIdx}`}
                        points={`${cx},${cy - 5} ${cx + 4.5},${cy + 4} ${cx - 4.5},${cy + 4}`}
                        fill="#818cf8"
                        stroke={isSelected ? '#ffffff' : '#0b111c'}
                        strokeWidth={isSelected ? 1.8 : 1.1}
                        className="cursor-pointer"
                        onClick={() => onSelectIncident(`rules::${m.incidentId}`)}
                      />
                    );
                  })}

                {markers.map((m, mIdx) => {
                  const cx = xForIdx(m.idx, visible.length);
                  const cy = yForVal(m.yVal);
                  const targetKey = isCompare ? `ai::${m.incidentId}` : m.incidentId;
                  const isSelected =
                    selectedIncidentId === m.incidentId || selectedIncidentId === targetKey;
                  if (m.state === 'CONFIRMED_FAULT') {
                    return (
                      <g
                        key={`${m.incidentId}-${mIdx}`}
                        onClick={() => onSelectIncident(targetKey)}
                        className="cursor-pointer"
                      >
                        {isSelected && (
                          <circle cx={cx} cy={cy} r={8} fill="none" stroke="#fda4af" strokeWidth={1.5} />
                        )}
                        <path
                          d={`M${cx - 4.5},${cy - 4.5} L${cx + 4.5},${cy + 4.5} M${cx + 4.5},${cy - 4.5} L${cx - 4.5},${cy + 4.5}`}
                          stroke="#fb7185"
                          strokeWidth={2.2}
                        />
                      </g>
                    );
                  }
                  if (m.state === 'RECLASSIFIED_WEATHER') {
                    return (
                      <circle
                        key={`${m.incidentId}-${mIdx}`}
                        cx={cx}
                        cy={cy}
                        r={isSelected ? 6 : 4.5}
                        fill="#2dd4bf"
                        stroke="#0b111c"
                        strokeWidth={1.3}
                        className="cursor-pointer"
                        onClick={() => onSelectIncident(targetKey)}
                      />
                    );
                  }
                  return (
                    <polygon
                      key={`${m.incidentId}-${mIdx}`}
                      points={`${cx},${cy - 5.5} ${cx + 5},${cy} ${cx},${cy + 5.5} ${cx - 5},${cy}`}
                      fill="#fbbf24"
                      stroke="#0b111c"
                      strokeWidth={1.1}
                      className="cursor-pointer"
                      onClick={() => onSelectIncident(targetKey)}
                    />
                  );
                })}

                {hoverIdx !== null && (
                  <line
                    x1={xForIdx(hoverIdx, visible.length)}
                    x2={xForIdx(hoverIdx, visible.length)}
                    y1={padT}
                    y2={chHeight - padB}
                    stroke="#64748b"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                )}
              </svg>
            </div>
          );
        })}

        {/* Trace 4: Overall Alert Signal */}
        {isCompare && compare ? (
          (() => {
            const scoreH = 136;
            const padT = 14;
            const padB = 22;
            const plotH = scoreH - padT - padB;
            const yForNorm = (n: number) => padT + (1 - Math.max(0, Math.min(1, n))) * plotH;
            const trigY = yForNorm(0.75);

            const aiPath = visible
              .map((r, i) => {
                const s = Math.max(
                  r.anomaly_score.temperature,
                  r.anomaly_score.pressure,
                  r.anomaly_score.humidity
                );
                const n = normalizeTriggerScore(s, threshold);
                return `${i === 0 ? 'M' : 'L'}${xForIdx(i, visible.length).toFixed(1)},${yForNorm(n).toFixed(1)}`;
              })
              .join(' ');

            const rulesPath = compareVisible
              .map((r, i) => {
                const s = Math.max(
                  r.anomaly_score.temperature,
                  r.anomaly_score.pressure,
                  r.anomaly_score.humidity
                );
                const n = normalizeTriggerScore(s, compare.threshold);
                return `${i === 0 ? 'M' : 'L'}${xForIdx(i, visible.length).toFixed(1)},${yForNorm(n).toFixed(1)}`;
              })
              .join(' ');

            return (
              <div className="bg-[#0B111C] border border-slate-800/70 rounded-md px-3 pt-2 pb-1">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 mb-0.5 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="font-medium text-slate-200">
                      Alert Signal Comparison{' '}
                      <span className="font-normal text-slate-500">
                        (aligned to trigger threshold)
                      </span>
                    </span>
                    <span className="text-teal-400 font-medium">― Smart AI + Rules</span>
                    <span className="text-indigo-400 font-medium">- - Simple Rules Only</span>
                  </div>
                  <span className="font-mono tabular-nums text-rose-400">
                    Trigger Line (AI {threshold.toFixed(4)} / Rules {compare.threshold.toFixed(4)})
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${width} ${scoreH}`}
                  className="w-full h-auto cursor-crosshair select-none block"
                  onMouseMove={handleMouseMove}
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  <rect
                    x={padL}
                    y={padT}
                    width={plotW}
                    height={trigY - padT}
                    fill="rgba(244, 63, 94, 0.08)"
                  />

                  {[
                    { val: 1.0, label: 'Max', isTrig: false },
                    { val: 0.75, label: 'Trigger', isTrig: true },
                    { val: 0.0, label: 'Quiet', isTrig: false },
                  ].map((item, idx) => {
                    const y = yForNorm(item.val);
                    return (
                      <g key={idx}>
                        <line
                          x1={padL}
                          x2={width - padR}
                          y1={y}
                          y2={y}
                          stroke={item.isTrig ? '#f43f5e' : '#1e293b'}
                          strokeDasharray={item.isTrig ? '4 4' : undefined}
                          strokeWidth={item.isTrig ? 1.4 : 1}
                        />
                        <text
                          x={padL - 6}
                          y={y + 3}
                          textAnchor="end"
                          className={`text-[12px] font-mono ${
                            item.isTrig ? 'fill-rose-400 font-semibold' : 'fill-slate-400'
                          }`}
                        >
                          {item.label}
                        </text>
                      </g>
                    );
                  })}

                  <path
                    d={rulesPath}
                    fill="none"
                    stroke="#818cf8"
                    strokeWidth={1.6}
                    strokeDasharray="5 3"
                  />
                  <path d={aiPath} fill="none" stroke="#2dd4bf" strokeWidth={1.8} />

                  {visible.map((r, i) => {
                    const sAi = Math.max(
                      r.anomaly_score.temperature,
                      r.anomaly_score.pressure,
                      r.anomaly_score.humidity
                    );
                    const cr = compareVisible[i];
                    const sRules = cr
                      ? Math.max(
                          cr.anomaly_score.temperature,
                          cr.anomaly_score.pressure,
                          cr.anomaly_score.humidity
                        )
                      : 0;
                    return (
                      <g key={`cross-${i}`}>
                        {sRules >= compare.threshold && (
                          <circle
                            cx={xForIdx(i, visible.length)}
                            cy={yForNorm(normalizeTriggerScore(sRules, compare.threshold))}
                            r={2.5}
                            fill="#818cf8"
                          />
                        )}
                        {sAi >= threshold && (
                          <circle
                            cx={xForIdx(i, visible.length)}
                            cy={yForNorm(normalizeTriggerScore(sAi, threshold))}
                            r={2.8}
                            fill="#fb7185"
                          />
                        )}
                      </g>
                    );
                  })}

                  {xTicks.map((t, i) => (
                    <text
                      key={i}
                      x={t.x}
                      y={scoreH - 5}
                      textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                      className="fill-slate-400 text-[12px] font-mono"
                    >
                      {t.label}
                    </text>
                  ))}

                  {hoverIdx !== null && (
                    <line
                      x1={xForIdx(hoverIdx, visible.length)}
                      x2={xForIdx(hoverIdx, visible.length)}
                      y1={padT}
                      y2={scoreH - padB}
                      stroke="#64748b"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                  )}
                </svg>
              </div>
            );
          })()
        ) : (
          (() => {
            const scoreH = 122;
            const padT = 10;
            const padB = 22;
            const plotH = scoreH - padT - padB;
            const minS = Math.min(0.85, threshold - 0.04);
            const yForS = (s: number) => {
              const clamped = Math.max(minS, Math.min(1.0, s));
              return padT + (1 - (clamped - minS) / Math.max(1.0 - minS, 1e-4)) * plotH;
            };

            const pathD = visible
              .map((r, i) => {
                const s = Math.max(
                  r.anomaly_score.temperature,
                  r.anomaly_score.pressure,
                  r.anomaly_score.humidity
                );
                return `${i === 0 ? 'M' : 'L'}${xForIdx(i, visible.length).toFixed(1)},${yForS(s).toFixed(1)}`;
              })
              .join(' ');

            const thrY = yForS(threshold);

            return (
              <div className="bg-[#0B111C] border border-slate-800/70 rounded-md px-3 pt-2 pb-1">
                <div className="flex items-center justify-between px-1 mb-0.5 text-xs">
                  <span className="font-medium text-slate-200">
                    Overall Alert Signal{' '}
                    <span className="font-mono text-slate-500 font-normal">(0 to 1)</span>
                  </span>
                  <span className="font-mono tabular-nums text-rose-400">
                    Alert Trigger Line: {threshold.toFixed(4)}
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${width} ${scoreH}`}
                  className="w-full h-auto cursor-crosshair select-none block"
                  onMouseMove={handleMouseMove}
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  {[1.0, threshold, minS].map((val, idx) => {
                    const y = yForS(val);
                    return (
                      <g key={idx}>
                        <line
                          x1={padL}
                          x2={width - padR}
                          y1={y}
                          y2={y}
                          stroke={idx === 1 ? '#f43f5e' : '#1e293b'}
                          strokeDasharray={idx === 1 ? '4 4' : undefined}
                          strokeWidth={idx === 1 ? 1.3 : 1}
                        />
                        <text
                          x={padL - 6}
                          y={y + 3}
                          textAnchor="end"
                          className={`text-[12px] font-mono ${
                            idx === 1 ? 'fill-rose-400' : 'fill-slate-400'
                          }`}
                        >
                          {val.toFixed(3)}
                        </text>
                      </g>
                    );
                  })}

                  <path d={pathD} fill="none" stroke="#94a3b8" strokeWidth={1.65} />

                  {visible.map((r, i) => {
                    const s = Math.max(
                      r.anomaly_score.temperature,
                      r.anomaly_score.pressure,
                      r.anomaly_score.humidity
                    );
                    if (s < threshold) return null;
                    return (
                      <circle
                        key={`thr-${i}`}
                        cx={xForIdx(i, visible.length)}
                        cy={yForS(s)}
                        r={2.5}
                        fill="#fb7185"
                      />
                    );
                  })}

                  {xTicks.map((t, i) => (
                    <text
                      key={i}
                      x={t.x}
                      y={scoreH - 5}
                      textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                      className="fill-slate-400 text-[12px] font-mono"
                    >
                      {t.label}
                    </text>
                  ))}

                  {hoverIdx !== null && (
                    <line
                      x1={xForIdx(hoverIdx, visible.length)}
                      x2={xForIdx(hoverIdx, visible.length)}
                      y1={padT}
                      y2={scoreH - padB}
                      stroke="#64748b"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                  )}
                </svg>
                <div className="sr-only">Threshold y={thrY}</div>
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
};
