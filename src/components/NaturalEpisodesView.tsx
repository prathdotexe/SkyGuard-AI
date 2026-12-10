import React from 'react';
import { Play } from 'lucide-react';
import { EvalResults } from '../skyguard/types';

interface NaturalEpisodesViewProps {
  results: EvalResults;
  onInspectScenario: (scenarioKey: string) => void;
}

const EPISODE_META: Record<
  string,
  { scenarioKey: string; friendlyTitle: string; story: string; targetBadge: string }
> = {
  real_pressure_fault_2011_06_06: {
    scenarioKey: 'real_pressure_fault_2011',
    friendlyTitle: '2011 Barometer Failure (Real Sensor Fault)',
    story:
      'Air pressure suddenly dropped ~55 mbar in 10 minutes while temperature and humidity stayed completely normal — an unmistakable barometer hardware fault.',
    targetBadge: 'Expected: Real Fault Alert',
  },
  pinned_rh_100_2013_11_22: {
    scenarioKey: 'rh_saturation_plateau_2013',
    friendlyTitle: '2013 Heavy Fog — 100% Humidity for 40 Hours',
    story:
      'Relative humidity stayed flat at 100% across 239 consecutive readings during wet late-autumn weather. Simple stuck-sensor rules often mistake this for a broken sensor.',
    targetBadge: 'Expected: Normal Weather Kept',
  },
  rapid_cooling_2015_07: {
    scenarioKey: 'convective_cooling_2015',
    friendlyTitle: '2015 Summer Storm Cooling Drop',
    story:
      'Air temperature fell rapidly during an afternoon thunderstorm while humidity surged and pressure shifted — a real storm, not a broken thermometer.',
    targetBadge: 'Expected: Normal Weather Kept',
  },
};

export const NaturalEpisodesView: React.FC<NaturalEpisodesViewProps> = ({
  results,
  onInspectScenario,
}) => {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-white">
          Real Historical Tests: Weather vs. Broken Sensors
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Three real episodes held completely out of model training to verify whether SkyGuard catches
          hardware failures while ignoring extreme but genuine weather.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {results.natural_episodes.episodes.map((ep) => {
          const meta = EPISODE_META[ep.id];
          const scenarioKey = meta?.scenarioKey;
          return (
            <div
              key={ep.id}
              className="bg-[#0F1624] border border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="text-xs font-medium text-cyan-400">
                  {meta?.targetBadge ?? `Expected: ${ep.expected_outcome}`}
                </div>
                <h3 className="text-base font-semibold text-white">
                  {meta?.friendlyTitle ?? ep.label}
                </h3>
                {meta?.story && (
                  <p className="text-xs text-slate-300 leading-relaxed">{meta.story}</p>
                )}

                <div className="space-y-3 pt-3 border-t border-slate-800">
                  {(['rules_only', 'full_system'] as const).map((sysKey) => {
                    const sysRes = ep.systems[sysKey];
                    if (!sysRes) return null;
                    const firstInc = sysRes.incidents[0];
                    const sysLabel =
                      sysKey === 'rules_only' ? 'Simple Rules Only' : 'Smart AI + Rules (SkyGuard)';
                    return (
                      <div
                        key={sysKey}
                        className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-medium text-slate-200">
                          <span>{sysLabel}</span>
                          <span className="font-mono tabular-nums text-slate-400">
                            {sysRes.n_incidents_in_episode} alert
                            {sysRes.n_incidents_in_episode === 1 ? '' : 's'}
                          </span>
                        </div>
                        {firstInc ? (
                          <div className="font-mono tabular-nums text-rose-400">
                            ✖ Caught {firstInc.channel} {firstInc.kind} ({firstInc.severity},{' '}
                            {(firstInc.fault_confidence * 100).toFixed(0)}% fault chance)
                          </div>
                        ) : (
                          <div className="text-teal-400">
                            ● Cleanly kept as real weather (0 false alerts)
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {scenarioKey && (
                <button
                  type="button"
                  onClick={() => onInspectScenario(scenarioKey)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Watch Side-by-Side Replay
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
