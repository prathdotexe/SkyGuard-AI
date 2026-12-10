import React, { useMemo, useState } from 'react';
import { explainIncident, formatKindLabel, getEffectiveOutcome } from '../skyguard/explainer';
import {
  CHANNELS,
  CHANNEL_LABELS,
  CHANNEL_UNITS,
  Channel,
  EvalResults,
  Incident,
  LiveStepRecord,
} from '../skyguard/types';

interface EventInvestigationViewProps {
  aiIncidents: Incident[];
  rulesIncidents: Incident[];
  aiRecords: LiveStepRecord[];
  rulesRecords: LiveStepRecord[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  results: EvalResults | null;
  onInspectNaturalScenario: (key: string) => void;
}

const CHANNEL_COLOR: Record<Channel, string> = {
  temperature: '#f59e0b',
  pressure: '#38bdf8',
  humidity: '#10b981',
};

function outcomeMeta(state: string): { text: string; glyph: string; cls: string } {
  switch (state) {
    case 'CONFIRMED_FAULT':
      return { text: 'Real Fault', glyph: '✖', cls: 'text-rose-400 font-semibold' };
    case 'RECLASSIFIED_WEATHER':
      return { text: 'Normal Weather', glyph: '●', cls: 'text-teal-400 font-medium' };
    case 'OPEN_PROVISIONAL':
      return { text: 'Checking', glyph: '◆', cls: 'text-amber-400 font-medium' };
    default:
      return { text: 'Resolved', glyph: '○', cls: 'text-slate-400' };
  }
}

export const EventInvestigationView: React.FC<EventInvestigationViewProps> = ({
  aiIncidents,
  rulesIncidents,
  aiRecords,
  selectedId,
  onSelect,
  results,
  onInspectNaturalScenario,
}) => {
  const [sourceSystem, setSourceSystem] = useState<'ai' | 'rules'>('ai');
  const [filter, setFilter] = useState<'all' | 'faults' | 'weather'>('all');
  const [showTechDetails, setShowTechDetails] = useState(false);

  const list = sourceSystem === 'ai' ? aiIncidents : rulesIncidents;

  const filtered = useMemo(() => {
    const rev = [...list].reverse();
    if (filter === 'faults') {
      return rev.filter((i) => {
        const eff = getEffectiveOutcome(i);
        return eff === 'CONFIRMED_FAULT' || eff === 'OPEN_PROVISIONAL';
      });
    }
    if (filter === 'weather') {
      return rev.filter((i) => getEffectiveOutcome(i) === 'RECLASSIFIED_WEATHER');
    }
    return rev;
  }, [list, filter]);

  const bareSelectedId = selectedId ? selectedId.replace(/^(ai|rules)::/, '') : null;

  const selected = useMemo(() => {
    if (bareSelectedId) {
      const hit = filtered.find((i) => i.id === bareSelectedId) ?? list.find((i) => i.id === bareSelectedId);
      if (hit) return hit;
    }
    return filtered[0] ?? list[list.length - 1] ?? null;
  }, [filtered, list, bareSelectedId]);

  const diag = useMemo(() => (selected ? explainIncident(selected) : null), [selected]);
  const effState = selected ? getEffectiveOutcome(selected) : null;
  const badge = effState ? outcomeMeta(effState) : null;

  // Focused +/- 24-step telemetry window around selected.opened_at
  const focusedSlice = useMemo(() => {
    if (!selected || aiRecords.length === 0) return [];
    const idx = aiRecords.findIndex((r) => r.t >= selected.opened_at);
    const center = idx === -1 ? aiRecords.length - 1 : idx;
    const start = Math.max(0, center - 24);
    const end = Math.min(aiRecords.length, center + 25);
    return aiRecords.slice(start, end);
  }, [selected, aiRecords]);

  const centerRec = useMemo(() => {
    if (!selected || aiRecords.length === 0) return null;
    return aiRecords.find((r) => r.t === selected.opened_at) ?? focusedSlice[Math.floor(focusedSlice.length / 2)] ?? null;
  }, [selected, aiRecords, focusedSlice]);

  // 5-axis radar values derived from real incident evidence + metrics
  const radarMetrics = useMemo(() => {
    if (!selected) return [];
    const lastEv = selected.revisions[selected.revisions.length - 1]?.evidence ?? {};
    const compZ = Number(lastEv.companion_max_z ?? 0);
    const ruleHit = Number(lastEv.rule_hit_frac ?? (selected.kind === 'spike' || selected.kind === 'gap' ? 0.9 : 0.3));
    const isolation = Math.max(0, Math.min(1, 1 - compZ / 4));
    const scoreStr = Math.max(0, Math.min(1, selected.anomaly_score));
    const confStr = Math.max(0, Math.min(1, selected.fault_confidence));
    const persistStr = Math.max(0.15, Math.min(1, selected.duration_reports / 18));
    return [
      { label: 'Score', val: scoreStr },
      { label: 'Confidence', val: confStr },
      { label: 'Rules', val: Math.max(0.15, Math.min(1, ruleHit)) },
      { label: 'Isolation', val: isolation },
      { label: 'Duration', val: persistStr },
    ];
  }, [selected]);

  // Normalize all 3 channels inside focused window for overlaid inspection
  const windowSvg = useMemo(() => {
    const w = 640;
    const h = 155;
    const pL = 36;
    const pR = 14;
    const pT = 14;
    const pB = 24;
    const plotW = w - pL - pR;
    const plotH = h - pT - pB;

    const paths: Record<Channel, string[]> = { temperature: [], pressure: [], humidity: [] };
    if (focusedSlice.length >= 2) {
      for (const ch of CHANNELS) {
        const vals = focusedSlice.map((r) => r.values[ch]);
        const nums = vals.filter((v): v is number => v !== null);
        if (nums.length === 0) continue;
        const lo = Math.min(...nums);
        const hi = Math.max(...nums);
        const span = Math.max(hi - lo, 1e-4);
        let cur: string[] = [];
        vals.forEach((v, i) => {
          if (v === null) {
            if (cur.length > 1) paths[ch].push(`M${cur.join(' L')}`);
            cur = [];
          } else {
            const x = pL + (i / (focusedSlice.length - 1)) * plotW;
            const y = pT + (1 - (v - lo) / span) * plotH;
            cur.push(`${x.toFixed(1)},${y.toFixed(1)}`);
          }
        });
        if (cur.length > 1) paths[ch].push(`M${cur.join(' L')}`);
      }
    }
    const triggerIdx = selected
      ? focusedSlice.findIndex((r) => r.t >= selected.opened_at)
      : -1;
    const triggerX =
      triggerIdx >= 0 && focusedSlice.length > 1
        ? pL + (triggerIdx / (focusedSlice.length - 1)) * plotW
        : null;

    return { w, h, pL, pR, pT, pB, plotW, plotH, paths, triggerX };
  }, [focusedSlice, selected]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Priority Events Queue */}
        <aside className="lg:col-span-4 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Priority Events Queue</h2>
            <div className="flex items-center gap-1 p-0.5 bg-[#0B111C] border border-slate-800 rounded">
              <button
                type="button"
                onClick={() => setSourceSystem('ai')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  sourceSystem === 'ai' ? 'bg-cyan-400 text-slate-950 font-semibold' : 'text-slate-400'
                }`}
              >
                Smart AI ({aiIncidents.length})
              </button>
              <button
                type="button"
                onClick={() => setSourceSystem('rules')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  sourceSystem === 'rules' ? 'bg-indigo-400 text-slate-950 font-semibold' : 'text-slate-400'
                }`}
              >
                Rules ({rulesIncidents.length})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-md">
            {(
              [
                { id: 'all', label: 'All Events' },
                { id: 'faults', label: 'Real Faults' },
                { id: 'weather', label: 'Normal Weather' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                className={`flex-1 px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  filter === btn.id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="max-h-[430px] overflow-y-auto space-y-2 pr-1">
            {filtered.length === 0 ? (
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-6 text-center text-xs text-slate-400">
                No incidents recorded for this filter yet.
              </div>
            ) : (
              filtered.map((inc) => {
                const eff = getEffectiveOutcome(inc);
                const b = outcomeMeta(eff);
                const active = selected?.id === inc.id;
                return (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => onSelect(inc.id)}
                    className={`w-full text-left p-3 rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B111C] border-cyan-400/80'
                        : 'bg-[#0B111C] border-slate-800/80 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-white">{inc.id}</span>
                      <span className={b.cls}>
                        {b.glyph} {b.text}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                      <span>
                        {CHANNEL_LABELS[inc.channel]} · {formatKindLabel(inc.kind)}
                      </span>
                      <span className="font-mono tabular-nums">
                        {(inc.fault_confidence * 100).toFixed(0)}% conf
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                      {inc.opened_at.slice(0, 16).replace('T', ' ')} CET
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Curated Jena Natural Episodes quick launcher */}
          {results && results.natural_episodes.episodes.length > 0 && (
            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Load Real Archive Incidents
              </div>
              <div className="space-y-1.5">
                {results.natural_episodes.episodes.map((ep) => {
                  const scKey = ep.id.includes('2011')
                    ? 'real_pressure_fault_2011'
                    : ep.id.includes('2013')
                    ? 'rh_saturation_plateau_2013'
                    : 'convective_cooling_2015';
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => onInspectNaturalScenario(scKey)}
                      className="w-full text-left px-2.5 py-2 rounded bg-[#0B111C] border border-slate-800 hover:border-cyan-400/60 text-xs text-slate-300 transition-colors cursor-pointer"
                    >
                      {ep.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* Right Deep-Dive Investigation Stage */}
        <div className="lg:col-span-8 space-y-4">
          {!selected || !diag || !badge ? (
            <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-10 text-center text-sm text-slate-400">
              Run replay in Overview or Station Monitoring to populate detected events for causal
              investigation.
            </div>
          ) : (
            <>
              {/* Top Row: Cross-Channel Coincidence Matrix + Confidence Score */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-8 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">
                      Cross-Channel Coincidence Check
                    </h3>
                    <span className="text-xs font-mono text-slate-400">
                      {selected.opened_at.slice(0, 16).replace('T', ' ')} CET
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {CHANNELS.map((ch) => {
                      const val = centerRec ? centerRec.values[ch] : null;
                      const lo = centerRec ? centerRec.forecast_low[ch] : null;
                      const hi = centerRec ? centerRec.forecast_high[ch] : null;
                      const isPrimary = selected.channel === ch;
                      const anomalous = centerRec ? centerRec.anomaly_score[ch] >= 0.95 : isPrimary;
                      return (
                        <div
                          key={ch}
                          className={`bg-[#0B111C] border rounded-md p-2.5 ${
                            isPrimary ? 'border-cyan-400/70' : 'border-slate-800'
                          }`}
                        >
                          <div className="text-xs text-slate-400 truncate">
                            {CHANNEL_LABELS[ch]}
                          </div>
                          <div
                            className="text-base font-mono font-semibold tabular-nums mt-0.5"
                            style={{ color: CHANNEL_COLOR[ch] }}
                          >
                            {val !== null ? `${val.toFixed(1)} ${CHANNEL_UNITS[ch]}` : 'MISSING'}
                          </div>
                          <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                            {lo !== null && hi !== null ? `Exp ${lo.toFixed(1)}..${hi.toFixed(1)}` : '—'}
                          </div>
                          <div
                            className={`text-xs font-medium mt-1 ${
                              anomalous ? 'text-rose-400' : 'text-teal-400'
                            }`}
                          >
                            {anomalous ? '✖ Deviating' : '● Normal'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="md:col-span-4 bg-[#0F1624] border border-slate-800 rounded-lg p-4 flex flex-col justify-between space-y-3">
                  <div>
                    <span className="text-xs text-slate-400 block">Calibrated Fault Confidence</span>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-2xl font-mono font-semibold tabular-nums text-white">
                        {(selected.fault_confidence * 100).toFixed(1)}%
                      </span>
                      <span className={`text-xs ${badge.cls}`}>
                        {badge.glyph} {badge.text}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="h-2 w-full bg-[#0B111C] rounded-full overflow-hidden border border-slate-800">
                      <div
                        className={`h-full ${
                          selected.fault_confidence >= 0.7
                            ? 'bg-rose-400'
                            : selected.fault_confidence >= 0.4
                            ? 'bg-amber-400'
                            : 'bg-teal-400'
                        }`}
                        style={{ width: `${Math.round(selected.fault_confidence * 100)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs font-mono tabular-nums text-slate-400">
                      <span>Severity: {selected.severity}</span>
                      <span>{(selected.duration_reports * 10)} min</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Middle Row: Focused Multi-Channel Window */}
              <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    Event Window Comparison (±4 Hours Around Trigger)
                  </h3>
                  <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
                    {CHANNELS.map((ch) => (
                      <span key={ch}>
                        <span
                          className="inline-block w-2.5 h-0.5 align-middle mr-1"
                          style={{ backgroundColor: CHANNEL_COLOR[ch] }}
                        />
                        {CHANNEL_LABELS[ch]}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2">
                  <svg viewBox={`0 0 ${windowSvg.w} ${windowSvg.h}`} className="w-full h-[155px]">
                    {[0, 0.5, 1].map((g) => {
                      const y = windowSvg.pT + (1 - g) * windowSvg.plotH;
                      return (
                        <line
                          key={g}
                          x1={windowSvg.pL}
                          x2={windowSvg.w - windowSvg.pR}
                          y1={y}
                          y2={y}
                          stroke="#1e293b"
                          strokeDasharray="3 3"
                        />
                      );
                    })}
                    {windowSvg.triggerX !== null && (
                      <line
                        x1={windowSvg.triggerX}
                        x2={windowSvg.triggerX}
                        y1={windowSvg.pT}
                        y2={windowSvg.h - windowSvg.pB}
                        stroke="#fb7185"
                        strokeDasharray="3 2"
                        strokeWidth={1.5}
                      />
                    )}
                    {CHANNELS.map((ch) =>
                      windowSvg.paths[ch].map((d, i) => (
                        <path
                          key={`${ch}-${i}`}
                          d={d}
                          fill="none"
                          stroke={CHANNEL_COLOR[ch]}
                          strokeWidth={selected.channel === ch ? 2.25 : 1.25}
                          strokeOpacity={selected.channel === ch ? 1 : 0.45}
                        />
                      ))
                    )}
                    {focusedSlice.length >= 2 && (
                      <>
                        <text
                          x={windowSvg.pL}
                          y={windowSvg.h - 6}
                          className="fill-slate-400 text-[11px] font-mono"
                        >
                          {focusedSlice[0].t.slice(5, 16).replace('T', ' ')}
                        </text>
                        <text
                          x={windowSvg.w - windowSvg.pR}
                          y={windowSvg.h - 6}
                          textAnchor="end"
                          className="fill-slate-400 text-[11px] font-mono"
                        >
                          {focusedSlice[focusedSlice.length - 1].t.slice(5, 16).replace('T', ' ')}
                        </text>
                      </>
                    )}
                  </svg>
                </div>
              </div>

              {/* Bottom Row: Radar Attribution + State Revision & Explanation */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-5 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-2">
                  <h3 className="text-sm font-semibold text-white">Anomaly Attribution</h3>
                  <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2 flex items-center justify-center">
                    <svg viewBox="0 0 240 200" className="w-full max-w-[240px] h-[190px]">
                      {[0.33, 0.66, 1].map((r) => {
                        const pts = radarMetrics
                          .map((_, i) => {
                            const ang = -Math.PI / 2 + (i * 2 * Math.PI) / radarMetrics.length;
                            const x = 120 + Math.cos(ang) * 66 * r;
                            const y = 104 + Math.sin(ang) * 66 * r;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(' ');
                        return (
                          <polygon
                            key={r}
                            points={pts}
                            fill="none"
                            stroke="#1e293b"
                            strokeWidth={1}
                          />
                        );
                      })}
                      {radarMetrics.map((m, i) => {
                        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / radarMetrics.length;
                        const x2 = 120 + Math.cos(ang) * 66;
                        const y2 = 104 + Math.sin(ang) * 66;
                        const lx = 120 + Math.cos(ang) * 84;
                        const ly = 104 + Math.sin(ang) * 84;
                        return (
                          <g key={m.label}>
                            <line x1={120} y1={104} x2={x2} y2={y2} stroke="#1e293b" />
                            <text
                              x={lx}
                              y={ly + 3}
                              textAnchor="middle"
                              className="fill-slate-300 text-[10px] font-mono"
                            >
                              {m.label}
                            </text>
                          </g>
                        );
                      })}
                      {radarMetrics.length > 0 && (
                        <polygon
                          points={radarMetrics
                            .map((m, i) => {
                              const ang = -Math.PI / 2 + (i * 2 * Math.PI) / radarMetrics.length;
                              const x = 120 + Math.cos(ang) * 66 * m.val;
                              const y = 104 + Math.sin(ang) * 66 * m.val;
                              return `${x.toFixed(1)},${y.toFixed(1)}`;
                            })
                            .join(' ')}
                          fill="rgba(56, 189, 248, 0.22)"
                          stroke="#38bdf8"
                          strokeWidth={2}
                        />
                      )}
                    </svg>
                  </div>
                </div>

                <div className="md:col-span-7 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">{diag.plain_title}</h3>
                    <button
                      type="button"
                      onClick={() => setShowTechDetails((v) => !v)}
                      className="text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
                    >
                      {showTechDetails ? 'Hide technical data' : 'Show technical data'}
                    </button>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{diag.plain_summary}</p>
                  <p className="text-xs text-slate-400 leading-relaxed">{diag.next_step}</p>

                  <div className="pt-2 border-t border-slate-800 space-y-1.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      State Revision Timeline
                    </div>
                    {selected.revisions.map((rev, idx) => (
                      <div
                        key={`${rev.t}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#0B111C] border border-slate-800/80 rounded px-2.5 py-1.5"
                      >
                        <span className="font-mono text-slate-400">
                          {rev.t.slice(5, 16).replace('T', ' ')}
                        </span>
                        <span className="text-slate-200 font-medium">
                          {rev.from_state ? `${rev.from_state} → ${rev.to_state}` : rev.to_state}
                        </span>
                      </div>
                    ))}
                  </div>

                  {showTechDetails && (
                    <pre className="bg-[#0B111C] border border-slate-800 rounded p-2.5 text-xs font-mono text-slate-300 overflow-x-auto">
                      {JSON.stringify(
                        selected.revisions[selected.revisions.length - 1]?.evidence ?? {},
                        null,
                        2
                      )}
                    </pre>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
