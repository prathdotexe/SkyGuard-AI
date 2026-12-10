import React, { useState } from 'react';
import { EvalResults } from '../skyguard/types';

interface EvaluationViewProps {
  results: EvalResults;
}

const BUDGET_NAMES: Record<string, string> = {
  '0.25': 'Strict (0.25)',
  '0.5': 'Balanced (0.5)',
  '1.0': 'Sensitive (1.0)',
};

const FIGURES = [
  {
    src: '/skyguard/fig1_budget_recall.png',
    title: 'Faults Caught Across False-Alarm Settings',
    caption:
      'Share of injected test faults caught across Strict (0.25), Balanced (0.5), and Sensitive (1.0) false-alarm settings.',
  },
  {
    src: '/skyguard/fig2_fault_type_recall.png',
    title: 'Performance by Fault Type',
    caption:
      'Detection breakdown across repeated packets, slow drift, sudden spikes, stuck sensors, and missing gaps.',
  },
  {
    src: '/skyguard/fig3_ablation_summary.png',
    title: 'What Each Part of SkyGuard Contributes',
    caption:
      'Shows how cross-sensor context and reversible checking cut false alarms during real storms.',
  },
  {
    src: '/skyguard/fig4_reliability_curve.png',
    title: 'How Accurate Are the Probability Scores?',
    caption:
      'When SkyGuard predicts an 80% fault chance, roughly 80% of those events actually turn out to be real faults.',
  },
];

function FigureFrame({ src, title, caption }: { src: string; title: string; caption: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="bg-[#0F1624] border border-slate-800 rounded-lg overflow-hidden">
      <div className="bg-slate-100 border-b border-slate-800 p-3 flex items-center justify-center min-h-[240px]">
        {failed ? (
          <div className="text-center px-6 py-10 text-sm text-slate-500">
            Chart unavailable: {title}
          </div>
        ) : (
          <img
            src={src}
            alt={title}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-auto object-contain max-h-[340px]"
          />
        )}
      </div>
      <figcaption className="p-4">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">{caption}</p>
      </figcaption>
    </figure>
  );
}

export const EvaluationView: React.FC<EvaluationViewProps> = ({ results }) => {
  const [breakdownView, setBreakdownView] = useState<'fault_type' | 'ablation'>('fault_type');
  const [selectedBudget, setSelectedBudget] = useState<string>(
    String(results.headline_budget_per_1000h)
  );

  const fullHeadline = results.ablations_at_headline_budget.full_system;
  const rulesHeadline = results.ablations_at_headline_budget.rules_only;
  const sweepAtBudget = results.budget_sweep[selectedBudget];

  const relBins = results.confidence_calibration_test.bins;
  const svgW = 420;
  const svgH = 250;
  const pL = 44;
  const pR = 16;
  const pT = 16;
  const pB = 34;
  const plotW = svgW - pL - pR;
  const plotH = svgH - pT - pB;
  const xS = (v: number) => pL + v * plotW;
  const yS = (v: number) => pT + (1 - v) * plotH;

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-white">
          Accuracy &amp; Honest Test Results (2016)
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Evaluated once on a full unseen year (2016) with zero future peeking and zero point
          adjustment.
        </p>
      </div>

      {/* Bento KPI Strip */}
      {fullHeadline && rulesHeadline && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5">
            <p className="text-xs text-slate-400">Faults Caught (Smart AI + Rules)</p>
            <p className="mt-2 text-3xl font-mono font-semibold tabular-nums text-white">
              {(fullHeadline.event_recall * 100).toFixed(1)}%
            </p>
            <p className="mt-1.5 text-xs font-mono tabular-nums text-cyan-400">
              {fullHeadline.n_detected} of {fullHeadline.n_events} test faults
            </p>
          </div>

          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5">
            <p className="text-xs text-slate-400">False Alarms per 1,000 Hours</p>
            <p className="mt-2 text-3xl font-mono font-semibold tabular-nums text-white">
              {fullHeadline.test_clean_rate_confirmed_per_1000h.toFixed(2)}
            </p>
            <p className="mt-1.5 text-xs font-mono tabular-nums text-slate-400">
              Simple rules: {rulesHeadline.test_clean_rate_confirmed_per_1000h.toFixed(2)} / 1,000h
            </p>
          </div>

          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5">
            <p className="text-xs text-slate-400">Valid Weather Kept Safely</p>
            <p className="mt-2 text-3xl font-mono font-semibold tabular-nums text-teal-400">
              {(fullHeadline.control_retention * 100).toFixed(1)}%
            </p>
            <p className="mt-1.5 text-xs font-mono tabular-nums text-slate-400">
              Right sensor pinpointed: {(fullHeadline.localisation_accuracy * 100).toFixed(1)}%
            </p>
          </div>

          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5">
            <p className="text-xs text-slate-400">Probability Accuracy (Brier)</p>
            <p className="mt-2 text-3xl font-mono font-semibold tabular-nums text-amber-400">
              {results.confidence_calibration_test.brier_score.toFixed(3)}
            </p>
            <p className="mt-1.5 text-xs font-mono tabular-nums text-slate-400">
              Across {results.test_station_hours.toFixed(0)} unseen station hours
            </p>
          </div>
        </div>
      )}

      {/* Visual Sensitivity & Table Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-white">Detailed Comparison</h3>
            <p className="text-xs text-slate-400">
              Compare detection accuracy by fault type or across all seven ablation runs.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0F1624] border border-slate-800 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setBreakdownView('fault_type')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                breakdownView === 'fault_type'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              By Fault Type
            </button>
            <button
              type="button"
              onClick={() => setBreakdownView('ablation')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                breakdownView === 'ablation'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All 7 System Ablations
            </button>
          </div>
        </div>

        {breakdownView === 'fault_type' ? (
          fullHeadline &&
          rulesHeadline && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Visual Bar Bento Card */}
              <div className="xl:col-span-5 bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-white">Recall by Fault Class</h4>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-teal-400">■ AI + Rules</span>
                    <span className="text-indigo-400">■ Simple Rules</span>
                  </div>
                </div>
                <div className="space-y-3.5">
                  {Object.keys(fullHeadline.by_fault_type).map((ftype) => {
                    const f = fullHeadline.by_fault_type[ftype];
                    const r = rulesHeadline.by_fault_type[ftype];
                    return (
                      <div key={ftype} className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="capitalize font-medium text-slate-200">{ftype}</span>
                          <span className="font-mono tabular-nums text-slate-400">
                            AI {(f.recall * 100).toFixed(0)}% · Rules {(r.recall * 100).toFixed(0)}%
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="h-2 bg-[#0B111C] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-teal-400 rounded-full"
                              style={{ width: `${Math.round(f.recall * 100)}%` }}
                            />
                          </div>
                          <div className="h-1.5 bg-[#0B111C] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-indigo-400/80 rounded-full"
                              style={{ width: `${Math.round(r.recall * 100)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Clean Table Card */}
              <div className="xl:col-span-7 bg-[#0F1624] border border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-[#0B111C] text-xs font-semibold text-slate-400">
                      <th className="py-3 px-4">Fault Type</th>
                      <th className="py-3 px-4 text-right">Simple Rules</th>
                      <th className="py-3 px-4 text-right">Smart AI + Rules</th>
                      <th className="py-3 px-4 text-right">Median Delay</th>
                      <th className="py-3 px-4 text-right">Right Sensor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums text-xs">
                    {Object.keys(fullHeadline.by_fault_type).map((ftype) => {
                      const r = rulesHeadline.by_fault_type[ftype];
                      const f = fullHeadline.by_fault_type[ftype];
                      return (
                        <tr key={ftype} className="hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-sans text-sm capitalize text-slate-100">
                            {ftype}
                          </td>
                          <td className="py-3 px-4 text-right text-indigo-300">
                            {(r.recall * 100).toFixed(1)}%
                          </td>
                          <td className="py-3 px-4 text-right font-semibold text-white">
                            {(f.recall * 100).toFixed(1)}%
                          </td>
                          <td className="py-3 px-4 text-right text-slate-300">
                            {f.median_delay_reports !== null
                              ? `${(f.median_delay_reports * 10).toFixed(0)} min`
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-right text-teal-400">
                            {f.localisation_accuracy !== null
                              ? `${(f.localisation_accuracy * 100).toFixed(1)}%`
                              : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : (
          <div className="bg-[#0F1624] border border-slate-800 rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-[#0B111C] text-xs font-semibold text-slate-400">
                  <th className="py-3 px-4">System Variant</th>
                  <th className="py-3 px-4 text-right">Faults Caught</th>
                  <th className="py-3 px-4 text-right">Median Delay</th>
                  <th className="py-3 px-4 text-right">Right Sensor</th>
                  <th className="py-3 px-4 text-right">Weather Kept</th>
                  <th className="py-3 px-4 text-right">False Alarms / 1,000h</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums text-xs">
                {Object.entries(results.ablations_at_headline_budget).map(([key, row]) => {
                  const isFull = key === 'full_system';
                  return (
                    <tr
                      key={key}
                      className={isFull ? 'bg-teal-500/10 font-medium' : 'hover:bg-slate-800/40'}
                    >
                      <td className="py-3 px-4 font-sans text-sm text-slate-100">
                        {row.label ?? key}
                      </td>
                      <td className="py-3 px-4 text-right text-white">
                        {(row.event_recall * 100).toFixed(1)}% ({row.n_detected}/{row.n_events})
                      </td>
                      <td className="py-3 px-4 text-right text-slate-300">
                        {row.median_delay_minutes !== null
                          ? `${row.median_delay_minutes.toFixed(0)} min`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-200">
                        {(row.localisation_accuracy * 100).toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right text-teal-400">
                        {(row.control_retention * 100).toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right text-slate-300">
                        {row.test_clean_rate_confirmed_per_1000h.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Sensitivity Comparison + Confidence Calibration */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-[#0F1624] border border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-5">
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-white">
                Sensitivity Tradeoff (Catch More vs. Fewer False Alarms)
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Pick a sensitivity level calibrated on validation years to compare test outcomes.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-lg self-start">
              {Object.keys(results.budget_sweep).map((bKey) => (
                <button
                  key={bKey}
                  type="button"
                  onClick={() => setSelectedBudget(bKey)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedBudget === bKey
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {BUDGET_NAMES[bKey] ?? `${bKey} / 1,000h`}
                </button>
              ))}
            </div>

            {sweepAtBudget && (
              <div className="space-y-4">
                <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-2">
                  <svg viewBox="0 0 420 125" className="w-full h-[125px]">
                    {[0.5, 0.75, 1].map((v) => {
                      const y = 12 + (1 - (v - 0.4) / 0.65) * 90;
                      return (
                        <g key={v}>
                          <line x1={38} x2={402} y1={y} y2={y} stroke="#1e293b" strokeDasharray="3 3" />
                          <text x={32} y={y + 3} textAnchor="end" className="fill-slate-400 text-[11px] font-mono">
                            {Math.round(v * 100)}%
                          </text>
                        </g>
                      );
                    })}
                    {(['rules_only', 'full_system'] as const).map((sysKey) => {
                      const color = sysKey === 'full_system' ? '#2dd4bf' : '#818cf8';
                      const bKeys = Object.keys(results.budget_sweep);
                      const pts = bKeys.map((bk, idx) => {
                        const x = 58 + (idx / Math.max(bKeys.length - 1, 1)) * 320;
                        const rec = results.budget_sweep[bk]?.[sysKey]?.event_recall ?? 0;
                        const y = 12 + (1 - (rec - 0.4) / 0.65) * 90;
                        return { x, y, bk, rec };
                      });
                      const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                      return (
                        <g key={sysKey}>
                          <polyline fill="none" stroke={color} strokeWidth={2} points={poly} />
                          {pts.map((p) => (
                            <circle
                              key={p.bk}
                              cx={p.x}
                              cy={p.y}
                              r={p.bk === selectedBudget ? 4.5 : 3}
                              fill={color}
                              stroke="#0b111c"
                              strokeWidth={1.2}
                            />
                          ))}
                        </g>
                      );
                    })}
                    {Object.keys(results.budget_sweep).map((bk, idx, arr) => (
                      <text
                        key={bk}
                        x={58 + (idx / Math.max(arr.length - 1, 1)) * 320}
                        y={118}
                        textAnchor="middle"
                        className={`text-[11px] font-mono ${bk === selectedBudget ? 'fill-cyan-400' : 'fill-slate-400'}`}
                      >
                        {bk} / 1kh
                      </text>
                    ))}
                  </svg>
                </div>

                <div className="grid grid-cols-2 gap-6 pt-2 border-t border-slate-800 font-mono tabular-nums text-xs">
                  <div>
                    <span className="block text-slate-400 font-sans">Simple Rules Only</span>
                    <span className="text-xl font-semibold text-indigo-400">
                      {(sweepAtBudget.rules_only.event_recall * 100).toFixed(1)}% caught
                    </span>
                    <span className="block text-slate-400 mt-1">
                      {sweepAtBudget.rules_only.test_clean_rate_confirmed_per_1000h.toFixed(2)} false
                      alarms / 1,000h
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-400 font-sans">Smart AI + Rules</span>
                    <span className="text-xl font-semibold text-teal-400">
                      {(sweepAtBudget.full_system.event_recall * 100).toFixed(1)}% caught
                    </span>
                    <span className="block text-slate-400 mt-1">
                      {sweepAtBudget.full_system.test_clean_rate_confirmed_per_1000h.toFixed(2)} false
                      alarms / 1,000h
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Confidence Score Reliability</h3>
              <span className="text-xs font-mono tabular-nums text-cyan-400">
                Brier = {results.confidence_calibration_test.brier_score.toFixed(3)}
              </span>
            </div>
            <div className="bg-[#0B111C] border border-slate-800/70 rounded-md p-2">
              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block">
                {[0, 0.25, 0.5, 0.75, 1].map((v) => (
                  <g key={v}>
                    <line
                      x1={pL}
                      x2={svgW - pR}
                      y1={yS(v)}
                      y2={yS(v)}
                      stroke="#1e293b"
                      strokeWidth={1}
                    />
                    <text
                      x={pL - 6}
                      y={yS(v) + 3}
                      textAnchor="end"
                      className="fill-slate-400 text-[12px] font-mono"
                    >
                      {(v * 100).toFixed(0)}%
                    </text>
                    <text
                      x={xS(v)}
                      y={svgH - 10}
                      textAnchor="middle"
                      className="fill-slate-400 text-[12px] font-mono"
                    >
                      {(v * 100).toFixed(0)}%
                    </text>
                  </g>
                ))}
                <line
                  x1={xS(0)}
                  y1={yS(0)}
                  x2={xS(1)}
                  y2={yS(1)}
                  stroke="#475569"
                  strokeDasharray="4 4"
                  strokeWidth={1.3}
                />
                {relBins.length > 1 && (
                  <path
                    d={relBins
                      .map(
                        (b, i) =>
                          `${i === 0 ? 'M' : 'L'}${xS(b.mean_pred).toFixed(1)},${yS(b.frac_pos).toFixed(1)}`
                      )
                      .join(' ')}
                    fill="none"
                    stroke="#2dd4bf"
                    strokeWidth={2}
                  />
                )}
                {relBins.map((b, i) => (
                  <circle
                    key={i}
                    cx={xS(b.mean_pred)}
                    cy={yS(b.frac_pos)}
                    r={4}
                    fill="#2dd4bf"
                    stroke="#0b111c"
                    strokeWidth={1.3}
                  />
                ))}
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* Benchmark Figures */}
      <section className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-white">Benchmark Charts</h3>
          <p className="text-xs text-slate-400">
            Generated directly from the frozen 2016 evaluation run.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {FIGURES.map((fig) => (
            <FigureFrame key={fig.src} {...fig} />
          ))}
        </div>
      </section>
    </div>
  );
};
