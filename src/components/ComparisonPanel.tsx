import React, { useMemo, useState } from 'react';
import { explainIncident, formatKindLabel, getEffectiveOutcome } from '../skyguard/explainer';
import { CHANNELS, CHANNEL_LABELS, Channel, Incident } from '../skyguard/types';

interface ComparisonPanelProps {
  aiIncidents: Incident[];
  rulesIncidents: Incident[];
  aiFrozen: Record<Channel, boolean>;
  aiThreshold: number;
  rulesThreshold: number;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
}

function outcomeDisplay(state: string): { text: string; glyph: string; cls: string } {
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

export const ComparisonPanel: React.FC<ComparisonPanelProps> = ({
  aiIncidents,
  rulesIncidents,
  aiFrozen,
  aiThreshold,
  rulesThreshold,
  selectedIncidentId,
  onSelectIncident,
}) => {
  const [showTechDetails, setShowTechDetails] = useState(false);

  const aiOrdered = useMemo(() => [...aiIncidents].reverse(), [aiIncidents]);
  const rulesOrdered = useMemo(() => [...rulesIncidents].reverse(), [rulesIncidents]);

  const aiConfirmed = useMemo(
    () => aiIncidents.filter((i) => getEffectiveOutcome(i) === 'CONFIRMED_FAULT').length,
    [aiIncidents]
  );
  const aiWeather = useMemo(
    () => aiIncidents.filter((i) => getEffectiveOutcome(i) === 'RECLASSIFIED_WEATHER').length,
    [aiIncidents]
  );
  const aiProv = useMemo(
    () => aiIncidents.filter((i) => getEffectiveOutcome(i) === 'OPEN_PROVISIONAL').length,
    [aiIncidents]
  );
  const rulesConfirmed = useMemo(
    () =>
      rulesIncidents.filter((i) => {
        const eff = getEffectiveOutcome(i);
        return eff === 'CONFIRMED_FAULT' || eff === 'CLOSED';
      }).length,
    [rulesIncidents]
  );
  const aiFrozenList = useMemo(() => CHANNELS.filter((c) => aiFrozen[c]), [aiFrozen]);

  const selectedEntry = useMemo(() => {
    if (selectedIncidentId?.startsWith('rules::')) {
      const rawId = selectedIncidentId.slice('rules::'.length);
      const fromRules = rulesOrdered.find((i) => i.id === rawId);
      if (fromRules)
        return { inc: fromRules, source: 'Simple Rules Only' as const, key: selectedIncidentId };
    }
    if (selectedIncidentId?.startsWith('ai::')) {
      const rawId = selectedIncidentId.slice('ai::'.length);
      const fromAi = aiOrdered.find((i) => i.id === rawId);
      if (fromAi)
        return { inc: fromAi, source: 'Smart AI + Rules' as const, key: selectedIncidentId };
    }
    const fromAi = aiOrdered.find((i) => i.id === selectedIncidentId);
    if (fromAi)
      return { inc: fromAi, source: 'Smart AI + Rules' as const, key: `ai::${fromAi.id}` };
    const fromRules = rulesOrdered.find((i) => i.id === selectedIncidentId);
    if (fromRules)
      return {
        inc: fromRules,
        source: 'Simple Rules Only' as const,
        key: `rules::${fromRules.id}`,
      };
    if (aiOrdered[0])
      return { inc: aiOrdered[0], source: 'Smart AI + Rules' as const, key: `ai::${aiOrdered[0].id}` };
    if (rulesOrdered[0])
      return {
        inc: rulesOrdered[0],
        source: 'Simple Rules Only' as const,
        key: `rules::${rulesOrdered[0].id}`,
      };
    return null;
  }, [aiOrdered, rulesOrdered, selectedIncidentId]);

  const expl = selectedEntry ? explainIncident(selectedEntry.inc) : null;

  return (
    <div className="space-y-5">
      {/* Side-by-Side Scoreboard */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <span className="text-sm font-semibold text-teal-400">
              ● Smart AI + Rules (SkyGuard)
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              Trigger {aiThreshold.toFixed(4)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-slate-400 block">Real Faults Caught</span>
              <span className="text-2xl font-mono font-semibold tabular-nums text-rose-400">
                {aiConfirmed}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Weather Kept Safely</span>
              <span className="text-2xl font-mono font-semibold tabular-nums text-teal-400">
                {aiWeather}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Still Checking</span>
              <span className="text-2xl font-mono font-semibold tabular-nums text-amber-400">
                {aiProv}
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-400">
            {aiFrozenList.length > 0
              ? `▲ Forecast learning paused on ${aiFrozenList.join(', ')} to protect baseline.`
              : '● Uses cross-sensor weather patterns to separate storms from broken sensors.'}
          </p>
        </div>

        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <span className="text-sm font-semibold text-indigo-400">
              ▲ Simple Rules Only (Baseline)
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              Trigger {rulesThreshold.toFixed(4)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-slate-400 block">Alerts Raised</span>
              <span className="text-2xl font-mono font-semibold tabular-nums text-indigo-400">
                {rulesConfirmed}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Weather Filtering</span>
              <span className="text-2xl font-mono font-semibold tabular-nums text-slate-500">
                0
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Checking Queue</span>
              <span className="text-2xl font-mono font-semibold tabular-nums text-slate-500">
                0
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-400">
            Watches fixed step jumps, physical bounds, flatlines, and missing gaps without checking
            other sensors.
          </p>
        </div>
      </div>

      {/* Side-by-Side Event Feeds */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="bg-[#0F1624] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-teal-400">
              Smart AI + Rules Events ({aiIncidents.length})
            </h3>
            <span className="text-xs text-slate-400">Click row to inspect</span>
          </div>
          {aiOrdered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No events flagged yet by Smart AI + Rules.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[280px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#0B111C] border-b border-slate-800 text-xs font-semibold text-slate-400 sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Time &amp; Sensor</th>
                    <th className="py-2 px-3">What Happened</th>
                    <th className="py-2 px-3">Outcome</th>
                    <th className="py-2 px-3 text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {aiOrdered.map((inc) => {
                    const st = outcomeDisplay(getEffectiveOutcome(inc));
                    const rowKey = `ai::${inc.id}`;
                    const isSel = selectedEntry?.key === rowKey;
                    return (
                      <tr
                        key={rowKey}
                        onClick={() => onSelectIncident(rowKey)}
                        className={`cursor-pointer transition-colors ${
                          isSel ? 'bg-slate-800/80' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-100">
                            {CHANNEL_LABELS[inc.channel]}
                          </div>
                          <div className="font-mono tabular-nums text-slate-400">
                            {inc.opened_at.slice(5, 16).replace('T', ' ')}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-slate-300">{formatKindLabel(inc.kind)}</td>
                        <td className={`py-2 px-3 whitespace-nowrap ${st.cls}`}>
                          <span aria-hidden="true" className="mr-1">
                            {st.glyph}
                          </span>
                          {st.text}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-400">
                          {inc.duration_reports * 10}m
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-[#0F1624] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-indigo-400">
              Simple Rules Only Events ({rulesIncidents.length})
            </h3>
            <span className="text-xs text-slate-400">Click row to inspect</span>
          </div>
          {rulesOrdered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No direct rule alerts fired yet in this replay.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[280px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#0B111C] border-b border-slate-800 text-xs font-semibold text-slate-400 sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Time &amp; Sensor</th>
                    <th className="py-2 px-3">Rule Triggered</th>
                    <th className="py-2 px-3">Outcome</th>
                    <th className="py-2 px-3 text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {rulesOrdered.map((inc) => {
                    const rowKey = `rules::${inc.id}`;
                    const isSel = selectedEntry?.key === rowKey;
                    return (
                      <tr
                        key={rowKey}
                        onClick={() => onSelectIncident(rowKey)}
                        className={`cursor-pointer transition-colors ${
                          isSel ? 'bg-slate-800/80' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-100">
                            {CHANNEL_LABELS[inc.channel]}
                          </div>
                          <div className="font-mono tabular-nums text-slate-400">
                            {inc.opened_at.slice(5, 16).replace('T', ' ')}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-slate-300">{formatKindLabel(inc.kind)}</td>
                        <td className="py-2 px-3 whitespace-nowrap text-indigo-400 font-semibold">
                          <span aria-hidden="true" className="mr-1">
                            ▲
                          </span>
                          Rules Alert
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-400">
                          {inc.duration_reports * 10}m
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Selected Event Plain-English Explanation */}
      {selectedEntry && expl && (
        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div>
              <div className="text-xs font-medium text-slate-400">
                Selected from {selectedEntry.source}
              </div>
              <h3 className="text-sm font-semibold text-white mt-0.5">{expl.plain_title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowTechDetails((v) => !v)}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showTechDetails ? 'Hide Technical Details' : 'Show Technical Details'}
            </button>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">{expl.plain_summary}</p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-800 text-xs">
            <div>
              <span className="block text-slate-400">How Unusual</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-white">
                {expl.anomaly_score.toFixed(4)}
              </span>
            </div>
            <div>
              <span className="block text-slate-400">Fault Likelihood</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-cyan-300">
                {(expl.fault_confidence * 100).toFixed(0)}%
              </span>
            </div>
            <div>
              <span className="block text-slate-400">Urgency</span>
              <span
                className={`text-sm font-semibold ${
                  expl.severity === 'High'
                    ? 'text-rose-400'
                    : expl.severity === 'Medium'
                    ? 'text-amber-400'
                    : 'text-slate-200'
                }`}
              >
                {expl.severity}
              </span>
            </div>
            <div>
              <span className="block text-slate-400">Measured vs Expected</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-white">
                {expl.measured.toFixed(2)} {expl.unit}
              </span>
            </div>
          </div>

          {showTechDetails && (
            <div className="space-y-1.5">
              {selectedEntry.inc.revisions.map((rev, idx) => (
                <div
                  key={idx}
                  className="text-xs font-mono bg-[#0B111C] border border-slate-800 rounded p-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="text-slate-200">
                    {rev.from_state ? `${rev.from_state} -> ` : ''}
                    <strong className="text-cyan-300">{rev.to_state}</strong> · {rev.reason_code}
                  </span>
                  <span className="text-slate-500">{rev.t.slice(5, 16).replace('T', ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
