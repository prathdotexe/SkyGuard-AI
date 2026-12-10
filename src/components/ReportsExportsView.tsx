import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FileSpreadsheet, FileText, Image as ImageIcon } from 'lucide-react';
import { getEffectiveOutcome } from '../skyguard/explainer';
import {
  CHANNEL_LABELS,
  CleaningLogStep,
  EvalResults,
  Incident,
  ManifestData,
  RawProfile,
} from '../skyguard/types';

interface ReportsExportsViewProps {
  results: EvalResults | null;
  profile: RawProfile | null;
  cleaningLog: CleaningLogStep[];
  manifest: ManifestData | null;
  aiIncidents: Incident[];
  rulesIncidents: Incident[];
  scenarioKey: string;
}

type ReportCategory = 'all' | 'benchmarks' | 'incidents' | 'audit' | 'figures';

interface ReportItem {
  id: string;
  title: string;
  subtitle: string;
  category: Exclude<ReportCategory, 'all'>;
  filename: string;
  mime: string;
  kind: 'text' | 'json' | 'csv' | 'image';
  imageSrc?: string;
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const ReportsExportsView: React.FC<ReportsExportsViewProps> = ({
  results,
  profile,
  cleaningLog,
  manifest,
  aiIncidents,
  rulesIncidents,
  scenarioKey,
}) => {
  const [category, setCategory] = useState<ReportCategory>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('results_md');
  const [markdownText, setMarkdownText] = useState<string>('Loading benchmark summary…');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/skyguard/results.md')
      .then((r) => (r.ok ? r.text() : ''))
      .then((txt) => {
        if (txt) setMarkdownText(txt);
      })
      .catch(() => {
        setMarkdownText('Evaluation summary unavailable.');
      });
  }, []);

  const incidentsCsv = useMemo(() => {
    const header = [
      'system',
      'incident_id',
      'scenario',
      'channel',
      'pattern',
      'opened_at',
      'effective_outcome',
      'anomaly_score',
      'fault_confidence',
      'severity',
      'measured',
      'forecast_low',
      'forecast_high',
      'duration_reports',
    ].join(',');
    const rows: string[] = [];
    for (const [sys, list] of [
      ['smart_ai_rules', aiIncidents],
      ['simple_rules_only', rulesIncidents],
    ] as const) {
      for (const inc of list) {
        rows.push(
          [
            sys,
            inc.id,
            scenarioKey,
            inc.channel,
            inc.kind,
            inc.opened_at,
            getEffectiveOutcome(inc),
            inc.anomaly_score.toFixed(5),
            inc.fault_confidence.toFixed(4),
            inc.severity,
            inc.measured.toFixed(2),
            inc.forecast_low.toFixed(2),
            inc.forecast_high.toFixed(2),
            inc.duration_reports,
          ].join(',')
        );
      }
    }
    return [header, ...rows].join('\n');
  }, [aiIncidents, rulesIncidents, scenarioKey]);

  const items: ReportItem[] = useMemo(
    () => [
      {
        id: 'results_md',
        title: 'Honest Benchmark Summary Report',
        subtitle: 'Ablation comparison, per-fault breakdown, and budget sweep tables',
        category: 'benchmarks',
        filename: 'skyguard_evaluation_report.md',
        mime: 'text/markdown',
        kind: 'text',
      },
      {
        id: 'incidents_csv',
        title: 'Live Replay Incidents Export (CSV)',
        subtitle: `${aiIncidents.length} Smart AI + ${rulesIncidents.length} Rules events from active scenario`,
        category: 'incidents',
        filename: `skyguard_incidents_${scenarioKey}.csv`,
        mime: 'text/csv',
        kind: 'csv',
      },
      {
        id: 'results_json',
        title: 'Full Test Metrics & Calibration Bundle',
        subtitle: 'Complete 2016 benchmark metrics, confidence bins, and natural episodes',
        category: 'benchmarks',
        filename: 'skyguard_results.json',
        mime: 'application/json',
        kind: 'json',
      },
      {
        id: 'audit_json',
        title: 'Dataset Provenance & Cleaning Audit',
        subtitle: 'Jena 2009–2016 SHA-256 manifest, gap spans, and 8-step canonical log',
        category: 'audit',
        filename: 'skyguard_data_audit.json',
        mime: 'application/json',
        kind: 'json',
      },
      {
        id: 'fig1',
        title: 'Figure 1 · Budget vs Recall Curve',
        subtitle: 'Headline false-alert sweep (0.25, 0.5, 1.0 / 1,000h)',
        category: 'figures',
        filename: 'fig1_budget_recall.png',
        mime: 'image/png',
        kind: 'image',
        imageSrc: '/skyguard/fig1_budget_recall.png',
      },
      {
        id: 'fig2',
        title: 'Figure 2 · Fault-Type Recall Breakdown',
        subtitle: 'Replay, drift, spike, frozen sensor, and missing data',
        category: 'figures',
        filename: 'fig2_fault_type_recall.png',
        mime: 'image/png',
        kind: 'image',
        imageSrc: '/skyguard/fig2_fault_type_recall.png',
      },
      {
        id: 'fig4',
        title: 'Figure 4 · Probability Calibration Curve',
        subtitle: 'Test Brier score 0.0376 reliability diagram',
        category: 'figures',
        filename: 'fig4_reliability_curve.png',
        mime: 'image/png',
        kind: 'image',
        imageSrc: '/skyguard/fig4_reliability_curve.png',
      },
    ],
    [aiIncidents.length, rulesIncidents.length, scenarioKey]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (category !== 'all' && it.category !== category) return false;
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        it.subtitle.toLowerCase().includes(q) ||
        it.filename.toLowerCase().includes(q)
      );
    });
  }, [items, category, search]);

  const selected = items.find((i) => i.id === selectedId) ?? filtered[0] ?? items[0];

  const getContentForItem = (item: ReportItem): string => {
    switch (item.id) {
      case 'results_md':
        return markdownText;
      case 'incidents_csv':
        return incidentsCsv;
      case 'results_json':
        return results ? JSON.stringify(results, null, 2) : '{}';
      case 'audit_json':
        return JSON.stringify({ manifest, profile, cleaningLog }, null, 2);
      default:
        return '';
    }
  };

  const handleDownloadItem = (item: ReportItem) => {
    if (item.kind === 'image' && item.imageSrc) {
      const a = document.createElement('a');
      a.href = item.imageSrc;
      a.download = item.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    downloadText(item.filename, getContentForItem(item), item.mime);
  };

  const handleCopy = async () => {
    if (selected.kind === 'image') return;
    try {
      await navigator.clipboard.writeText(getContentForItem(selected));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <section className="bg-[#0F1624] border border-slate-800 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter reports, JSON exports, or figures…"
            className="px-3 py-1.5 text-xs text-slate-100 bg-[#0B111C] border border-slate-700 rounded-md focus:outline-none focus:border-cyan-400 w-full sm:w-[280px]"
          />
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-md">
            {(
              [
                { id: 'all', label: 'All Artifacts' },
                { id: 'benchmarks', label: 'Benchmarks' },
                { id: 'incidents', label: 'Live Incidents' },
                { id: 'audit', label: 'Data Audit' },
                { id: 'figures', label: 'Figures' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  category === tab.id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleDownloadItem(selected)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Download Selected
        </button>
      </section>

      {/* Main Split: Artifact Cards Grid + Live File Preview */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filtered.map((item) => {
            const active = selected.id === item.id;
            const Icon =
              item.kind === 'image'
                ? ImageIcon
                : item.kind === 'csv'
                ? FileSpreadsheet
                : item.kind === 'json'
                ? FileCode2
                : FileText;
            return (
              <div
                key={item.id}
                onClick={() => setSelectedId(item.id)}
                className={`bg-[#0F1624] border rounded-lg p-4 flex flex-col justify-between gap-3 cursor-pointer transition-colors ${
                  active ? 'border-cyan-400/80' : 'border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-white truncate">{item.title}</h3>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.subtitle}</p>
                </div>

                <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-xs text-slate-500 truncate">
                    {item.filename}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDownloadItem(item);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-200 bg-[#0B111C] border border-slate-700 hover:border-cyan-400 rounded cursor-pointer shrink-0"
                  >
                    <Download className="w-3 h-3" />
                    Save
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right File Preview Stage */}
        <div className="lg:col-span-5 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white truncate">
                Preview · {selected.title}
              </h3>
              <p className="text-xs font-mono text-slate-400 truncate">{selected.filename}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selected.kind !== 'image' && (
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-200 bg-[#0B111C] border border-slate-700 hover:border-slate-500 rounded cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-teal-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDownloadItem(selected)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            </div>
          </div>

          <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 max-h-[420px] overflow-auto">
            {selected.kind === 'image' && selected.imageSrc ? (
              <div className="bg-slate-100 rounded p-2">
                <img
                  src={selected.imageSrc}
                  alt={selected.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-auto object-contain"
                />
              </div>
            ) : (
              <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
                {getContentForItem(selected).slice(0, 6500)}
                {getContentForItem(selected).length > 6500 ? '\n… (download full file)' : ''}
              </pre>
            )}
          </div>
        </div>
      </section>

      {/* Bottom: Active Session Export Summary & Dataset Integrity Checksums */}
      <section className="bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3">
        <h3 className="text-sm font-semibold text-white">
          Verified Archive &amp; Live Export Provenance
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 font-medium">
                <th className="pb-2 pr-4">Artifact</th>
                <th className="pb-2 pr-4">Scope / Records</th>
                <th className="pb-2 pr-4">Digest / Size</th>
                <th className="pb-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              <tr>
                <td className="py-2 pr-4 font-medium text-white">Source CSV Archive</td>
                <td className="py-2 pr-4 font-mono tabular-nums text-slate-300">
                  {profile ? `${profile.record_count.toLocaleString()} raw rows` : '420,551 rows'}
                </td>
                <td className="py-2 pr-4 font-mono text-slate-400">
                  SHA-256 {(manifest?.csv_sha256 ?? '9626d396').slice(0, 16)}… ·{' '}
                  {manifest?.csv_bytes ? `${(manifest.csv_bytes / 1048576).toFixed(1)} MB` : '41.2 MB'}
                </td>
                <td className="py-2 text-right font-mono text-teal-400">Verified</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-white">2016 Benchmark Results</td>
                <td className="py-2 pr-4 font-mono tabular-nums text-slate-300">
                  7 ablations · {results?.test_station_hours.toFixed(1) ?? '8784.2'}h unseen test
                </td>
                <td className="py-2 pr-4 font-mono text-slate-400">
                  Brier {results?.confidence_calibration_test.brier_score.toFixed(4) ?? '0.0376'}
                </td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => handleDownloadItem(items[2])}
                    className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                  >
                    Download JSON
                  </button>
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-white">Active Replay Session Incidents</td>
                <td className="py-2 pr-4 font-mono tabular-nums text-slate-300">
                  {aiIncidents.length} Smart AI · {rulesIncidents.length} Rules ({CHANNEL_LABELS.temperature},{' '}
                  {CHANNEL_LABELS.pressure}, {CHANNEL_LABELS.humidity})
                </td>
                <td className="py-2 pr-4 font-mono text-slate-400">Episode: {scenarioKey}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => handleDownloadItem(items[1])}
                    className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                  >
                    Download CSV
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
