import React, { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  CHANNELS,
  CHANNEL_LABELS,
  CHANNEL_UNITS,
  CleaningLogStep,
  EvalResults,
  Incident,
  ModelsBundle,
} from '../skyguard/types';

interface PipelineActivityViewProps {
  models: ModelsBundle | null;
  cleaningLog: CleaningLogStep[];
  results: EvalResults | null;
  aiIncidents: Incident[];
  rulesIncidents: Incident[];
  cursor: number;
  totalRows: number;
}

type StageId = 'ingest' | 'canonical' | 'seasonal' | 'fusion' | 'lifecycle';

const STAGES: Array<{ id: StageId; title: string; subtitle: string }> = [
  { id: 'ingest', title: 'Raw Ingestion', subtitle: '420,551 archive rows' },
  { id: 'canonical', title: '10-Min Grid', subtitle: 'Replay & sentinel checks' },
  { id: 'seasonal', title: 'Seasonal Baseline', subtitle: 'Median + AR(3) bands' },
  { id: 'fusion', title: 'Cross-Channel Gate', subtitle: 'Companion check & score' },
  { id: 'lifecycle', title: 'State Machine', subtitle: 'Reversible & Freeze' },
];

export const PipelineActivityView: React.FC<PipelineActivityViewProps> = ({
  models,
  cleaningLog,
  results,
  aiIncidents,
  rulesIncidents,
  cursor,
  totalRows,
}) => {
  const [selectedStage, setSelectedStage] = useState<StageId>('fusion');

  const fullHeadline = results?.ablations_at_headline_budget.full_system;
  const rulesHeadline = results?.ablations_at_headline_budget.rules_only;

  const faultTypes = ['replay', 'spike', 'gap', 'drift', 'frozen'] as const;

  const recentRevisions = useMemo(() => {
    const items: Array<{ t: string; sys: string; id: string; msg: string }> = [];
    aiIncidents.forEach((inc) => {
      inc.revisions.forEach((rev) => {
        items.push({
          t: rev.t,
          sys: 'Smart AI',
          id: inc.id,
          msg: `${CHANNEL_LABELS[inc.channel]} · ${
            rev.from_state ? `${rev.from_state} → ${rev.to_state}` : rev.to_state
          }`,
        });
      });
    });
    rulesIncidents.forEach((inc) => {
      inc.revisions.forEach((rev) => {
        items.push({
          t: rev.t,
          sys: 'Rules',
          id: inc.id,
          msg: `${CHANNEL_LABELS[inc.channel]} · ${
            rev.from_state ? `${rev.from_state} → ${rev.to_state}` : rev.to_state
          }`,
        });
      });
    });
    return items.slice(-10).reverse();
  }, [aiIncidents, rulesIncidents]);

  return (
    <div className="space-y-4">
      {/* Row 1: Interactive 5-Stage Causal Pipeline Diagram */}
      <section className="bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Causal Detection &amp; Ingestion Pipeline
            </h2>
            <p className="text-xs text-slate-400">
              Click any processing stage to inspect exact calibration parameters and model constants.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-cyan-400">
            Active Replay Step {cursor} / {totalRows}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {STAGES.map((st, idx) => {
            const active = selectedStage === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedStage(st.id)}
                className={`text-left rounded-md p-3 border transition-colors cursor-pointer relative ${
                  active
                    ? 'bg-[#0B111C] border-cyan-400'
                    : 'bg-[#0B111C] border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-mono text-slate-500">
                  <span>0{idx + 1}</span>
                  {idx < STAGES.length - 1 && (
                    <ArrowRight className="w-3.5 h-3.5 text-slate-600 hidden lg:block" />
                  )}
                </div>
                <div className="mt-1 text-sm font-semibold text-white">{st.title}</div>
                <div className="mt-0.5 text-xs text-slate-400">{st.subtitle}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Row 2: Pipeline Log + Active Stage Model Inspector */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">
            Canonical Pipeline &amp; Live State Activity Log
          </h3>
          <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 max-h-[300px] overflow-y-auto space-y-1.5 text-xs font-mono">
            {cleaningLog.map((step) => (
              <div
                key={step.step}
                className="flex items-start justify-between gap-3 py-1 border-b border-slate-800/50 last:border-0"
              >
                <span className="text-slate-400 shrink-0">Step 0{step.step}</span>
                <span className="text-slate-200 flex-1">{step.name}</span>
                <span className="text-teal-400 shrink-0">
                  {typeof step.rows === 'number'
                    ? `${step.rows.toLocaleString()} rows`
                    : typeof step.grid_rows === 'number'
                    ? `${step.grid_rows.toLocaleString()} grid`
                    : 'done'}
                </span>
              </div>
            ))}
            {recentRevisions.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                className="flex items-start justify-between gap-3 py-1 border-b border-slate-800/50 last:border-0"
              >
                <span className="text-cyan-400 shrink-0">{item.sys}</span>
                <span className="text-slate-300 flex-1 truncate">{item.msg}</span>
                <span className="text-slate-500 shrink-0 tabular-nums">
                  {item.t.slice(5, 16).replace('T', ' ')}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">
            Stage Configuration · {STAGES.find((s) => s.id === selectedStage)?.title}
          </h3>

          {!models ? (
            <div className="text-xs text-slate-400">Model weights not loaded.</div>
          ) : selectedStage === 'seasonal' || selectedStage === 'ingest' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {CHANNELS.map((ch) => (
                <div key={ch} className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-1">
                  <div className="font-semibold text-white">{CHANNEL_LABELS[ch]}</div>
                  <div className="font-mono text-slate-400">
                    Median: {models.robust_scales[ch].median.toFixed(2)} {CHANNEL_UNITS[ch]}
                  </div>
                  <div className="font-mono text-slate-400">
                    Scale: {models.robust_scales[ch].value_scale.toFixed(2)} {CHANNEL_UNITS[ch]}
                  </div>
                  <div className="font-mono text-cyan-400">
                    Step Limit: ±{models.rules_thresholds.step_limits[ch]} {CHANNEL_UNITS[ch]}
                  </div>
                </div>
              ))}
            </div>
          ) : selectedStage === 'canonical' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {CHANNELS.map((ch) => (
                <div key={ch} className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-1">
                  <div className="font-semibold text-white">{CHANNEL_LABELS[ch]}</div>
                  <div className="font-mono text-slate-400">
                    Bounds: {models.rules_thresholds.physical_ranges[ch][0]}..{models.rules_thresholds.physical_ranges[ch][1]} {CHANNEL_UNITS[ch]}
                  </div>
                  <div className="font-mono text-slate-400">
                    Freeze Limit: {models.rules_thresholds.persistence_steps[ch]} steps
                  </div>
                  <div className="font-mono text-slate-500">
                    Res: {models.rules_thresholds.resolutions[ch]} {CHANNEL_UNITS[ch]}
                  </div>
                </div>
              ))}
            </div>
          ) : selectedStage === 'fusion' ? (
            <div className="space-y-2.5 text-xs">
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3">
                <div className="text-slate-400 mb-1.5">
                  Calibrated Confidence Logistic Features ({models.confidence_model.feature_names.length} signals)
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-slate-300">
                  {models.confidence_model.feature_names.map((fn, idx) => (
                    <span key={fn}>
                      {fn} ({models.confidence_model.coef[idx]?.toFixed(2)})
                    </span>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5 font-mono text-xs">
                <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2.5">
                  <span className="text-slate-400 block">AR Lags</span>
                  <span className="text-white font-semibold">{models.seasonal_model.ar_lags} steps</span>
                </div>
                <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2.5">
                  <span className="text-slate-400 block">Band Width</span>
                  <span className="text-white font-semibold">{models.seasonal_model.band_z}σ</span>
                </div>
                <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2.5">
                  <span className="text-slate-400 block">RH Floor</span>
                  <span className="text-white font-semibold">
                    {models.rules_thresholds.humidity_saturation_floor}%
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-2 text-xs text-slate-300">
              <p>
                Incidents open as <span className="font-mono text-amber-400">OPEN_PROVISIONAL</span>{' '}
                while baseline adaptive learning freezes on the affected channel.
              </p>
              <p>
                If companion channels remain calm, the incident promotes to{' '}
                <span className="font-mono text-rose-400">CONFIRMED_FAULT</span>; if companion weather
                channels shift simultaneously, it downgrades to{' '}
                <span className="font-mono text-teal-400">RECLASSIFIED_WEATHER</span>.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Row 3: Detection Delay Breakdown + Calibrated Budget Thresholds */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">
            Median Detection Delay by Fault Class (10-Min Steps)
          </h3>
          <div className="space-y-2.5">
            {faultTypes.map((ft) => {
              const fullStats = fullHeadline?.by_fault_type[ft];
              const ruleStats = rulesHeadline?.by_fault_type[ft];
              const fullDelay = fullStats?.median_delay_reports ?? 0;
              const ruleDelay = ruleStats?.median_delay_reports ?? 0;
              const maxDelay = 100;
              return (
                <div key={ft} className="space-y-1 text-xs">
                  <div className="flex justify-between font-mono">
                    <span className="capitalize text-slate-200">{ft}</span>
                    <span className="text-slate-400 tabular-nums">
                      Smart AI: {fullDelay.toFixed(0)} steps · Rules: {ruleDelay.toFixed(0)} steps
                    </span>
                  </div>
                  <div className="h-2 bg-[#0B111C] rounded overflow-hidden flex gap-1">
                    <div
                      className="h-full bg-cyan-400 rounded-sm"
                      style={{ width: `${Math.max(4, Math.min(100, (fullDelay / maxDelay) * 100))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">
            Validation-Calibrated Decision Thresholds
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-medium">
                  <th className="pb-2 pr-3">Detector Mode</th>
                  <th className="pb-2 pr-3 text-right">Budget (/1,000h)</th>
                  <th className="pb-2 pr-3 text-right">Threshold</th>
                  <th className="pb-2 text-right">Val Alerts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {(['full_system', 'rules_only'] as const).flatMap((mode) =>
                  (['0.25', '0.5', '1.0'] as const).map((bKey) => {
                    const entry = models?.calibrated_thresholds[mode]?.[bKey];
                    if (!entry) return null;
                    return (
                      <tr key={`${mode}-${bKey}`}>
                        <td className="py-1.5 pr-3 font-sans text-slate-200">
                          {mode === 'full_system' ? 'Smart AI + Rules' : 'Simple Rules Only'}
                        </td>
                        <td className="py-1.5 pr-3 text-right text-slate-300">{bKey}</td>
                        <td className="py-1.5 pr-3 text-right text-cyan-400">
                          {entry.threshold.toFixed(5)}
                        </td>
                        <td className="py-1.5 text-right text-slate-400">
                          {entry.val_incidents} ({entry.val_rate_per_1000h.toFixed(2)})
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
