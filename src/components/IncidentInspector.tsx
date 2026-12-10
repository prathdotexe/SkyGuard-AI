import React, { useMemo, useState } from 'react';
import { explainIncident, formatKindLabel, getEffectiveOutcome } from '../skyguard/explainer';
import { CHANNEL_LABELS, Incident } from '../skyguard/types';

interface IncidentInspectorProps {
  incidents: Incident[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

type EventFilter = 'all' | 'faults' | 'weather';

function stateLabel(state: string): { text: string; glyph: string; cls: string } {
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

export const IncidentInspector: React.FC<IncidentInspectorProps> = ({
  incidents,
  selectedId,
  onSelect,
}) => {
  const [filter, setFilter] = useState<EventFilter>('all');
  const [showTechDetails, setShowTechDetails] = useState(false);

  const ordered = useMemo(() => [...incidents].reverse(), [incidents]);

  const filtered = useMemo(() => {
    if (filter === 'faults') {
      return ordered.filter((i) => {
        const eff = getEffectiveOutcome(i);
        return eff === 'CONFIRMED_FAULT' || eff === 'OPEN_PROVISIONAL';
      });
    }
    if (filter === 'weather') {
      return ordered.filter((i) => getEffectiveOutcome(i) === 'RECLASSIFIED_WEATHER');
    }
    return ordered;
  }, [ordered, filter]);

  const activeInc =
    filtered.find((inc) => inc.id === selectedId) ??
    ordered.find((inc) => inc.id === selectedId) ??
    filtered[0] ??
    ordered[0] ??
    null;

  const expl = activeInc ? explainIncident(activeInc) : null;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left: Event Feed */}
      <div className="xl:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg overflow-hidden flex flex-col">
        <div className="px-4 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Detected Events ({incidents.length})
            </h3>
            <p className="text-xs text-slate-400">
              Click any row or chart marker to inspect what happened
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-md">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'faults', label: 'Faults' },
                { id: 'weather', label: 'Weather' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === opt.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            {incidents.length === 0
              ? 'No unusual events detected so far in this replay.'
              : 'No events match this filter yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#0B111C] border-b border-slate-800 text-xs font-semibold text-slate-400 sticky top-0">
                <tr>
                  <th className="py-2.5 px-4">Time &amp; Sensor</th>
                  <th className="py-2.5 px-3">What Happened</th>
                  <th className="py-2.5 px-3">Outcome</th>
                  <th className="py-2.5 px-4 text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {filtered.map((inc) => {
                  const st = stateLabel(getEffectiveOutcome(inc));
                  const isSelected = activeInc?.id === inc.id;
                  return (
                    <tr
                      key={inc.id}
                      onClick={() => onSelect(inc.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-slate-800/80' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-100">
                          {CHANNEL_LABELS[inc.channel]}
                        </div>
                        <div className="font-mono tabular-nums text-slate-400">
                          {inc.opened_at.slice(5, 16).replace('T', ' ')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        <div>{formatKindLabel(inc.kind)}</div>
                        <div className="text-xs text-slate-500">Urgency: {inc.severity}</div>
                      </td>
                      <td className={`py-2.5 px-3 whitespace-nowrap ${st.cls}`}>
                        <span aria-hidden="true" className="mr-1.5">
                          {st.glyph}
                        </span>
                        {st.text}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                        {inc.duration_reports * 10} min
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Right: Plain-English Event Explanation */}
      <div className="xl:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="pb-3 border-b border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Event Explanation</h3>
            <p className="text-xs text-slate-400">
              Plain-language breakdown of how SkyGuard reached its decision
            </p>
          </div>
          {activeInc && (
            <button
              type="button"
              onClick={() => setShowTechDetails((v) => !v)}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showTechDetails ? 'Hide Technical Details' : 'Show Technical Details'}
            </button>
          )}
        </div>

        {!activeInc || !expl ? (
          <div className="py-12 text-center text-sm text-slate-400">
            Select any row or chart marker to see a clear explanation of the reading, expected
            weather range, and decision timeline.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-white">{expl.plain_title}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{expl.plain_summary}</p>
            </div>

            <div className="grid grid-cols-3 gap-4 py-3 border-y border-slate-800 text-xs">
              <div>
                <span className="block text-slate-400">How Unusual</span>
                <span className="font-mono tabular-nums text-base font-semibold text-white">
                  {expl.anomaly_score.toFixed(3)}
                </span>
                <span className="block text-xs text-slate-500">on 0–1 scale</span>
              </div>
              <div>
                <span className="block text-slate-400">Fault Likelihood</span>
                <span className="font-mono tabular-nums text-base font-semibold text-cyan-300">
                  {(expl.fault_confidence * 100).toFixed(0)}%
                </span>
                <span className="block text-xs text-slate-500">calibrated chance</span>
              </div>
              <div>
                <span className="block text-slate-400">Urgency</span>
                <span
                  className={`text-base font-semibold ${
                    expl.severity === 'High'
                      ? 'text-rose-400'
                      : expl.severity === 'Medium'
                      ? 'text-amber-400'
                      : 'text-slate-200'
                  }`}
                >
                  {expl.severity}
                </span>
                <span className="block text-xs text-slate-500">impact level</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-300">
              <div>
                <span className="text-slate-400 block">Measured vs Expected Normal Range</span>
                <span className="font-mono tabular-nums font-medium text-slate-100">
                  {expl.measured.toFixed(2)} {expl.unit} (expected {expl.forecast_band[0].toFixed(2)}{' '}
                  to {expl.forecast_band[1].toFixed(2)} {expl.unit})
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Difference &amp; Duration</span>
                <span className="font-mono tabular-nums font-medium text-slate-100">
                  {expl.deviation_native >= 0 ? '+' : ''}
                  {expl.deviation_native.toFixed(2)} {expl.unit} over {expl.duration_minutes} min
                </span>
              </div>
            </div>

            <div className="bg-[#0B111C] border border-slate-800 rounded-md p-3 text-xs text-slate-300">
              <span className="font-semibold text-slate-100">What happens next: </span>
              {expl.next_step}
            </div>

            {showTechDetails && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span className="font-semibold text-slate-200">
                    Append-Only Technical Revision Log ({activeInc.id})
                  </span>
                  <span className="font-mono text-slate-400">{expl.companion_summary}</span>
                </div>
                <div className="space-y-1.5 max-h-[150px] overflow-y-auto pr-1">
                  {activeInc.revisions.map((rev, idx) => (
                    <div
                      key={idx}
                      className="text-xs font-mono bg-[#0B111C] border border-slate-800 rounded p-2 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-slate-200">
                        <span>
                          {rev.from_state ? `${rev.from_state} -> ` : ''}
                          <span className="font-semibold text-cyan-300">{rev.to_state}</span>
                        </span>
                        <span className="text-slate-500">
                          {rev.t.slice(5, 16).replace('T', ' ')}
                        </span>
                      </div>
                      <div className="text-slate-400">
                        {rev.reason_code}
                        {Object.keys(rev.evidence).length > 0 && (
                          <span className="text-slate-500 ml-2">
                            {Object.entries(rev.evidence)
                              .map(([k, v]) => `${k}=${v}`)
                              .join(' · ')}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
