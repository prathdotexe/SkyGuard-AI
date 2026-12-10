import React from 'react';
import { CleaningLogStep, ManifestData, RawProfile } from '../skyguard/types';

interface DataAuditViewProps {
  profile: RawProfile | null;
  cleaningLog: CleaningLogStep[];
  manifest: ManifestData | null;
}

export const DataAuditView: React.FC<DataAuditViewProps> = ({
  profile,
  cleaningLog,
  manifest,
}) => {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-white">
          Dataset Summary, Data Checks &amp; Known Limits
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Measured invariants directly from the 8-year Jena Climate weather station archive
          (10-minute readings from 2009 to 2016).
        </p>
      </div>

      {profile && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5">
            <p className="text-xs text-slate-400">Total Station Readings</p>
            <p className="mt-2 text-3xl font-mono font-semibold tabular-nums text-white">
              {profile.record_count.toLocaleString()}
            </p>
            <p className="mt-1.5 text-xs font-mono text-slate-400">
              {profile.span_start.slice(0, 10)} to {profile.span_end.slice(0, 10)}
            </p>
          </div>

          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5">
            <p className="text-xs text-slate-400">Repeated Logger Packets</p>
            <p className="mt-2 text-3xl font-mono font-semibold tabular-nums text-amber-400">
              {profile.exact_duplicate_count}
            </p>
            <p className="mt-1.5 text-xs font-mono text-slate-400">
              2 archive blocks · {profile.out_of_order_arrival_count} out-of-order jumps
            </p>
          </div>

          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5">
            <p className="text-xs text-slate-400">Missing Data Outages</p>
            <p className="mt-2 text-3xl font-mono font-semibold tabular-nums text-rose-400">
              {profile.gaps_over_10min_count}
            </p>
            <p className="mt-1.5 text-xs font-mono text-slate-400">
              Longest outage:{' '}
              {profile.gaps.length > 0
                ? Math.max(...profile.gaps.map((g) => g.minutes)).toLocaleString()
                : '0'}{' '}
              min
            </p>
          </div>

          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5">
            <p className="text-xs text-slate-400">Rapid Storm Coolings (&ge;3°C/10m)</p>
            <p className="mt-2 text-3xl font-mono font-semibold tabular-nums text-cyan-400">
              {profile.rapid_cooling_3c_count}
            </p>
            <p className="mt-1.5 text-xs font-mono text-slate-400">
              Clean training year {profile.fit_year}: {profile.fit_year_rows.toLocaleString()} rows
            </p>
          </div>
        </div>
      )}

      {/* Canonical Split Allocation & Year Availability Bar */}
      {(() => {
        const splitStep = cleaningLog.find((s) => s.name === 'splits');
        const splitCounts = splitStep?.split_counts as
          | { train?: number; validation?: number; test?: number }
          | undefined;
        const trainN = splitCounts?.train ?? 262943;
        const valN = splitCounts?.validation ?? 105120;
        const testN = splitCounts?.test ?? 52705;
        const totalN = Math.max(trainN + valN + testN, 1);
        const years = [2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016];
        return (
          <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Canonical 10-Minute Grid Split &amp; Annual Coverage
                </h3>
                <p className="text-xs text-slate-400">
                  Strict chronological splits with zero random shuffling and {String(splitStep?.excluded_from_fit_rows ?? 1466)} compromised rows excluded from model fitting.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-cyan-400">
                {totalN.toLocaleString()} canonical steps
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="h-3 w-full bg-[#0B111C] rounded-full overflow-hidden flex border border-slate-800">
                <div
                  className="h-full bg-teal-400"
                  style={{ width: `${(trainN / totalN) * 100}%` }}
                  title={`Train (2009-2013): ${trainN.toLocaleString()}`}
                />
                <div
                  className="h-full bg-sky-400"
                  style={{ width: `${(valN / totalN) * 100}%` }}
                  title={`Validation (2014-2015): ${valN.toLocaleString()}`}
                />
                <div
                  className="h-full bg-amber-400"
                  style={{ width: `${(testN / totalN) * 100}%` }}
                  title={`Test (2016): ${testN.toLocaleString()}`}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums text-slate-400">
                <span className="text-teal-400">Train (2009–2013): {trainN.toLocaleString()} ({((trainN / totalN) * 100).toFixed(1)}%)</span>
                <span className="text-sky-400">Validation (2014–2015): {valN.toLocaleString()} ({((valN / totalN) * 100).toFixed(1)}%)</span>
                <span className="text-amber-400">Test (2016): {testN.toLocaleString()} ({((testN / totalN) * 100).toFixed(1)}%)</span>
              </div>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 pt-1">
              {years.map((yr) => {
                const yrStr = String(yr);
                const hasGap = profile?.gaps.some((g) => g.start.startsWith(yrStr)) ?? false;
                const hasDup = profile?.exact_duplicate_dates.some((d) => d.startsWith(yrStr)) ?? false;
                const isFit = profile?.fit_year === yr;
                return (
                  <div
                    key={yr}
                    className={`rounded-md p-2 border text-center font-mono text-xs ${
                      isFit
                        ? 'bg-[#0B111C] border-teal-400/70'
                        : hasGap || hasDup
                        ? 'bg-[#0B111C] border-amber-500/40'
                        : 'bg-[#0B111C] border-slate-800'
                    }`}
                  >
                    <div className="font-semibold text-white">{yr}</div>
                    <div
                      className={`text-xs mt-0.5 ${
                        isFit
                          ? 'text-teal-400'
                          : hasGap || hasDup
                          ? 'text-amber-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {isFit ? 'Clean Fit' : hasGap && hasDup ? 'Gap + Dup' : hasGap ? 'Gap' : hasDup ? 'Dup' : 'Nominal'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Recorded Outage Spans & Clean Year Bounds */}
      {profile && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">Recorded Archive Gaps (&gt; 10 min)</h3>
            <div className="space-y-2">
              {profile.gaps.map((g, idx) => (
                <div
                  key={idx}
                  className="bg-[#0B111C] border border-slate-800/80 rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums"
                >
                  <span className="text-slate-200">
                    {g.start} → {g.end}
                  </span>
                  <span className="text-rose-400">
                    {g.minutes.toLocaleString()} min ({g.missing_steps} missing steps)
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">
              Clean Reference Year ({profile.fit_year}) Bounds
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3">
                <span className="text-slate-400 block">Temperature Range</span>
                <span className="font-mono tabular-nums text-sm font-semibold text-amber-400 mt-1 block">
                  {profile.fit_year_t_min.toFixed(1)} to {profile.fit_year_t_max.toFixed(1)} °C
                </span>
              </div>
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3">
                <span className="text-slate-400 block">Pressure Range</span>
                <span className="font-mono tabular-nums text-sm font-semibold text-sky-400 mt-1 block">
                  {profile.fit_year_p_min.toFixed(1)} to {profile.fit_year_p_max.toFixed(1)} mbar
                </span>
              </div>
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3">
                <span className="text-slate-400 block">Archive Gaps / Dups</span>
                <span className="font-mono tabular-nums text-sm font-semibold text-teal-400 mt-1 block">
                  {profile.fit_year_gaps} gaps · {profile.fit_year_dups} dups
                </span>
              </div>
              <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3">
                <span className="text-slate-400 block">100% RH Plateau Max</span>
                <span className="font-mono tabular-nums text-sm font-semibold text-emerald-400 mt-1 block">
                  {profile.pinned_rh_100_length} steps (40h)
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 8-Step Preprocessing Log */}
      <div className="bg-[#0F1624] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">
              8-Step Data Preparation &amp; Integrity Log
            </h3>
            <p className="text-xs text-slate-400">
              How raw archive packets are cleaned, checked, and split strictly by year
            </p>
          </div>
          {manifest && (() => {
            const sha = manifest.csv_sha256 ?? manifest.sha256 ?? manifest.zip_sha256 ?? '';
            const bytes = manifest.csv_bytes ?? manifest.size_bytes ?? manifest.zip_bytes ?? 0;
            return (
              <span className="text-xs font-mono text-slate-400">
                {manifest.csv_filename ? `${manifest.csv_filename} · ` : ''}
                SHA-256: {sha ? `${sha.slice(0, 16)}…` : '—'}
                {bytes > 0 ? ` · ${(bytes / 1e6).toFixed(2)} MB` : ''}
              </span>
            );
          })()}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#0B111C] border-b border-slate-800 text-xs font-semibold text-slate-400">
                <th className="py-2.5 px-4">Step</th>
                <th className="py-2.5 px-4">Stage</th>
                <th className="py-2.5 px-4">Recorded Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs font-mono">
              {cleaningLog.map((item) => {
                const details = Object.entries(item)
                  .filter(
                    ([k]) =>
                      ![
                        'step',
                        'name',
                        'timestamp_utc',
                        'path',
                        'parquet',
                        'sidecar',
                        'robust_scales_path',
                      ].includes(k)
                  )
                  .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
                  .join(' · ');
                return (
                  <tr key={item.step} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 tabular-nums text-cyan-400">0{item.step}</td>
                    <td className="py-2.5 px-4 font-sans font-medium text-slate-100 capitalize">
                      {item.name.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 px-4 text-slate-400">{details}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Plain-English Guarantees & Known Limits */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">How SkyGuard Stays Honest</h3>
          <ul className="space-y-2 text-xs text-slate-300 leading-relaxed list-disc pl-4">
            <li>
              No future peeking: every prediction at time t uses only weather readings from up to
              time t.
            </li>
            <li>
              Fair grading: faults only count as caught if an alert opens while the fault is
              happening.
            </li>
            <li>
              Three clear numbers: how unusual a reading is, the % chance it is a fault, and its
              urgency are kept separate.
            </li>
            <li>
              Protected baseline: when a sensor breaks, SkyGuard pauses learning on that sensor so
              bad values do not skew tomorrow&apos;s expected range.
            </li>
          </ul>
        </div>

        <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Known Limits</h3>
          <ul className="space-y-2 text-xs text-slate-300 leading-relaxed list-disc pl-4">
            <li>
              Trained on one German weather station (Jena); deploying to new climates or stations
              requires local calibration.
            </li>
            <li>
              Original archive lacks maintenance logs, so accuracy is measured using seeded faults
              plus verified historical events.
            </li>
            <li>
              Threshold settings tuned for 10-minute German sensors need recalibration for other
              hardware or reporting intervals.
            </li>
            <li>All timestamps follow a fixed CET (+01:00) station clock.</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
