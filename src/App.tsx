import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Database,
  Download,
  FastForward,
  FileText,
  LayoutDashboard,
  Menu,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  StepForward,
  TrendingUp,
  Workflow,
  X,
} from 'lucide-react';
import { ComparisonPanel } from './components/ComparisonPanel';
import { DataAuditView } from './components/DataAuditView';
import { EvaluationView } from './components/EvaluationView';
import { EventInvestigationView } from './components/EventInvestigationView';
import { HistoricalTrendsView } from './components/HistoricalTrendsView';
import { IncidentInspector } from './components/IncidentInspector';
import { OverviewView } from './components/OverviewView';
import { PipelineActivityView } from './components/PipelineActivityView';
import { ReportsExportsView } from './components/ReportsExportsView';
import { TelemetryCharts } from './components/TelemetryCharts';
import { LiveSkyGuardEngineTS } from './skyguard/engine';
import { getEffectiveOutcome } from './skyguard/explainer';
import {
  CHANNELS,
  CHANNEL_LABELS,
  CHANNEL_UNITS,
  Channel,
  CleaningLogStep,
  EvalResults,
  Incident,
  LiveStepRecord,
  ManifestData,
  ModelsBundle,
  RawProfile,
  ScenarioData,
} from './skyguard/types';

export type ActivePage =
  | 'overview'
  | 'monitoring'
  | 'trends'
  | 'investigation'
  | 'quality'
  | 'evaluation'
  | 'reports'
  | 'pipeline';

type MonitorMode = 'full_system' | 'rules_only' | 'compare';
type ReplaySpeed = '1x' | '4x' | '12x' | '30x';

const PAGE_NAV = [
  { id: 'overview', num: '01', label: 'Overview', icon: LayoutDashboard },
  { id: 'monitoring', num: '02', label: 'Station Monitoring', icon: Activity },
  { id: 'trends', num: '03', label: 'Historical Trends', icon: TrendingUp },
  { id: 'investigation', num: '04', label: 'Event Investigation', icon: AlertTriangle },
  { id: 'quality', num: '05', label: 'Data Quality', icon: Database },
  { id: 'evaluation', num: '06', label: 'Model & Evaluation', icon: BarChart3 },
  { id: 'reports', num: '07', label: 'Reports & Exports', icon: FileText },
  { id: 'pipeline', num: '08', label: 'System & Pipeline', icon: Workflow },
] as const;

const SPEED_CONFIG: Record<ReplaySpeed, { steps: number; intervalMs: number }> = {
  '1x': { steps: 1, intervalMs: 450 },
  '4x': { steps: 2, intervalMs: 250 },
  '12x': { steps: 6, intervalMs: 200 },
  '30x': { steps: 15, intervalMs: 150 },
};

const FRIENDLY_SCENARIOS: Record<string, { label: string; summary: string }> = {
  test_injected_showcase_2016: {
    label: '2016 Test Week (5 Mixed Faults)',
    summary:
      'A 12-day stretch from 2016 containing 5 realistic sensor faults (repeated packets, slow drift, sudden spike, and stuck sensor) alongside normal weather.',
  },
  real_pressure_fault_2011: {
    label: '2011 Real Barometer Drop',
    summary:
      'Real historical weather station incident where station pressure suddenly dropped 55 mbar while temperature and humidity stayed normal.',
  },
  rh_saturation_plateau_2013: {
    label: '2013 Real 100% Humidity Fog',
    summary:
      'Genuine 40-hour wet weather plateau where humidity stayed at 100% — testing that real fog is not mistaken for a stuck sensor.',
  },
  convective_cooling_2015: {
    label: '2015 Summer Storm Cooling',
    summary:
      'A rapid summer thunderstorm cooling drop where temperature fell sharply alongside natural shifts in pressure and humidity.',
  },
  replay_packet_block_2014: {
    label: '2014 Repeated Logger Packets',
    summary:
      'Real archive incident where the station data logger re-sent an older block of timestamps and packets.',
  },
};

const BUDGET_PRESETS = [
  { key: '0.25', label: 'Strict' },
  { key: '0.5', label: 'Balanced' },
  { key: '1.0', label: 'Sensitive' },
] as const;

const SENSOR_STYLE: Record<Channel, { short: string; textCls: string; hex: string }> = {
  temperature: { short: 'Air Temperature', textCls: 'text-amber-400', hex: '#f59e0b' },
  pressure: { short: 'Station Pressure', textCls: 'text-sky-400', hex: '#38bdf8' },
  humidity: { short: 'Relative Humidity', textCls: 'text-emerald-400', hex: '#10b981' },
};

export default function App() {
  const [activePage, setActivePage] = useState<ActivePage>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [results, setResults] = useState<EvalResults | null>(null);
  const [scenarios, setScenarios] = useState<Record<string, ScenarioData>>({});
  const [models, setModels] = useState<ModelsBundle | null>(null);
  const [profile, setProfile] = useState<RawProfile | null>(null);
  const [cleaningLog, setCleaningLog] = useState<CleaningLogStep[]>([]);
  const [manifest, setManifest] = useState<ManifestData | null>(null);

  const [scenarioKey, setScenarioKey] = useState<string>('test_injected_showcase_2016');
  const [monitorMode, setMonitorMode] = useState<MonitorMode>('full_system');
  const [budgetKey, setBudgetKey] = useState<string>('0.5');
  const [speed, setSpeed] = useState<ReplaySpeed>('12x');
  const [isPlaying, setIsPlaying] = useState(false);

  const [showFaultTester, setShowFaultTester] = useState(false);
  const [injectChannel, setInjectChannel] = useState<Channel>('pressure');
  const [injectionNotice, setInjectionNotice] = useState<string | null>(null);

  const aiEngineRef = useRef<LiveSkyGuardEngineTS | null>(null);
  const rulesEngineRef = useRef<LiveSkyGuardEngineTS | null>(null);

  const [cursor, setCursor] = useState(0);
  const [aiRecords, setAiRecords] = useState<LiveStepRecord[]>([]);
  const [aiIncidents, setAiIncidents] = useState<Incident[]>([]);
  const [aiFrozen, setAiFrozen] = useState<Record<Channel, boolean>>({
    temperature: false,
    pressure: false,
    humidity: false,
  });
  const [aiThreshold, setAiThreshold] = useState(0.98476);

  const [rulesRecords, setRulesRecords] = useState<LiveStepRecord[]>([]);
  const [rulesIncidents, setRulesIncidents] = useState<Incident[]>([]);
  const [rulesThreshold, setRulesThreshold] = useState(0.99951);

  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const fetchWithFallback = async <T,>(primary: string, fallback: string): Promise<T> => {
        const res = await fetch(primary);
        if (res.ok) return (await res.json()) as T;
        const fbRes = await fetch(fallback);
        if (!fbRes.ok) throw new Error(`HTTP ${res.status} fetching ${primary}`);
        return (await fbRes.json()) as T;
      };

      const [resData, scenRaw, modData] = await Promise.all([
        fetchWithFallback<EvalResults>('/api/results', '/skyguard/results.json'),
        fetchWithFallback<ScenarioData[] | Record<string, ScenarioData>>(
          '/api/scenarios',
          '/skyguard/scenarios.json'
        ),
        fetchWithFallback<ModelsBundle>('/api/models', '/skyguard/models_bundle.json'),
      ]);

      const scenMap: Record<string, ScenarioData> = Array.isArray(scenRaw)
        ? Object.fromEntries(scenRaw.map((sc) => [sc.key, sc]))
        : scenRaw;

      let auditData: {
        profile: RawProfile;
        cleaningLog: CleaningLogStep[];
        manifest: ManifestData;
      };
      const auditRes = await fetch('/api/audit');
      if (auditRes.ok) {
        auditData = await auditRes.json();
      } else {
        const [p, c, m] = await Promise.all([
          fetch('/skyguard/raw_profile.json').then((r) => r.json()),
          fetch('/skyguard/cleaning_log.json').then((r) => r.json()),
          fetch('/skyguard/MANIFEST.json').then((r) => r.json()),
        ]);
        auditData = { profile: p, cleaningLog: c, manifest: m };
      }

      setResults(resData);
      setScenarios(scenMap);
      setModels(modData);
      setProfile(auditData.profile);
      setCleaningLog(auditData.cleaningLog);
      setManifest(auditData.manifest);

      if (!scenMap.test_injected_showcase_2016) {
        const firstKey = Object.keys(scenMap)[0];
        if (firstKey) setScenarioKey(firstKey);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load SkyGuard telemetry artifacts'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const scenarioKeys = useMemo(() => {
    const preferredOrder = [
      'test_injected_showcase_2016',
      'real_pressure_fault_2011',
      'rh_saturation_plateau_2013',
      'convective_cooling_2015',
      'replay_packet_block_2014',
    ];
    const keys = Object.keys(scenarios);
    return [
      ...preferredOrder.filter((k) => keys.includes(k)),
      ...keys.filter((k) => !preferredOrder.includes(k)),
    ];
  }, [scenarios]);

  const currentScenario = scenarios[scenarioKey] ?? null;

  const syncFromEngines = useCallback(
    (nextCursor: number, activeModeOverride?: MonitorMode) => {
      const aiEng = aiEngineRef.current;
      const rulesEng = rulesEngineRef.current;
      if (!aiEng || !rulesEng) return;

      const nextAiIncs = [...aiEng.getIncidents()];
      const nextRulesIncs = [...rulesEng.getIncidents()];

      setAiRecords([...aiEng.records]);
      setAiIncidents(nextAiIncs);
      setAiFrozen(aiEng.getFrozenState());
      setAiThreshold(aiEng.threshold);

      setRulesRecords([...rulesEng.records]);
      setRulesIncidents(nextRulesIncs);
      setRulesThreshold(rulesEng.threshold);

      setCursor(nextCursor);

      const effectiveMode = activeModeOverride ?? monitorMode;
      const primaryList = effectiveMode === 'rules_only' ? nextRulesIncs : nextAiIncs;
      const allList =
        effectiveMode === 'compare' ? [...nextAiIncs, ...nextRulesIncs] : primaryList;

      setSelectedIncidentId((prev) => {
        if (prev) {
          const bare = prev.replace(/^(ai|rules)::/, '');
          if (effectiveMode === 'compare') {
            if (prev.startsWith('ai::') && nextAiIncs.some((i) => i.id === bare)) return prev;
            if (prev.startsWith('rules::') && nextRulesIncs.some((i) => i.id === bare)) return prev;
          } else if (primaryList.some((i) => i.id === bare)) {
            return bare;
          }
        }
        if (primaryList.length > 0) {
          const lastId = primaryList[primaryList.length - 1].id;
          return effectiveMode === 'compare' ? `ai::${lastId}` : lastId;
        }
        if (allList.length > 0) {
          const last = allList[allList.length - 1];
          if (effectiveMode === 'compare') {
            return nextAiIncs.includes(last) ? `ai::${last.id}` : `rules::${last.id}`;
          }
          return last.id;
        }
        return null;
      });
    },
    [monitorMode]
  );

  const initEngines = useCallback(
    (sKey: string, nextBudget: string, advanceSteps: number, modeOverride?: MonitorMode) => {
      if (!models) return;
      const sc = scenarios[sKey];
      if (!sc) return;

      setIsPlaying(false);
      setInjectionNotice(null);

      const aiEng = new LiveSkyGuardEngineTS(models, 'full_system', nextBudget);
      const rulesEng = new LiveSkyGuardEngineTS(models, 'rules_only', nextBudget);
      aiEngineRef.current = aiEng;
      rulesEngineRef.current = rulesEng;

      const count = Math.min(advanceSteps, sc.rows.length);
      for (let i = 0; i < count; i++) {
        const row = sc.rows[i];
        aiEng.step(row);
        rulesEng.step(row);
      }

      syncFromEngines(count, modeOverride);
    },
    [models, scenarios, syncFromEngines]
  );

  useEffect(() => {
    if (!models || !currentScenario) return;
    if (!aiEngineRef.current || !rulesEngineRef.current) {
      initEngines(scenarioKey, budgetKey, 90);
    }
  }, [models, currentScenario, scenarioKey, budgetKey, initEngines]);

  const advanceBy = useCallback(
    (steps: number) => {
      const aiEng = aiEngineRef.current;
      const rulesEng = rulesEngineRef.current;
      if (!aiEng || !rulesEng || !currentScenario) return;

      const remaining = currentScenario.rows.length - cursor;
      if (remaining <= 0) {
        setIsPlaying(false);
        return;
      }
      const take = Math.min(steps, remaining);
      for (let i = 0; i < take; i++) {
        const row = currentScenario.rows[cursor + i];
        aiEng.step(row);
        rulesEng.step(row);
      }
      const nextCursor = cursor + take;
      if (nextCursor >= currentScenario.rows.length) {
        setIsPlaying(false);
      }
      syncFromEngines(nextCursor);
    },
    [currentScenario, cursor, syncFromEngines]
  );

  useEffect(() => {
    if (!isPlaying || !currentScenario) return;
    if (cursor >= currentScenario.rows.length) {
      setIsPlaying(false);
      return;
    }
    const cfg = SPEED_CONFIG[speed];
    const timer = window.setInterval(() => {
      advanceBy(cfg.steps);
    }, cfg.intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, currentScenario, cursor, speed, advanceBy]);

  const handleScenarioChange = (nextKey: string) => {
    setScenarioKey(nextKey);
    initEngines(nextKey, budgetKey, 90);
  };

  const handleModeChange = (nextMode: MonitorMode) => {
    setMonitorMode(nextMode);
    if (nextMode === 'compare') {
      if (aiIncidents.length > 0) {
        setSelectedIncidentId(`ai::${aiIncidents[aiIncidents.length - 1].id}`);
      } else if (rulesIncidents.length > 0) {
        setSelectedIncidentId(`rules::${rulesIncidents[rulesIncidents.length - 1].id}`);
      } else {
        setSelectedIncidentId(null);
      }
    } else {
      const list = nextMode === 'rules_only' ? rulesIncidents : aiIncidents;
      setSelectedIncidentId((prev) => {
        const bare = prev ? prev.replace(/^(ai|rules)::/, '') : null;
        if (bare && list.some((i) => i.id === bare)) return bare;
        return list.length > 0 ? list[list.length - 1].id : null;
      });
    }
  };

  const handleBudgetChange = (nextBudget: string) => {
    setBudgetKey(nextBudget);
    initEngines(scenarioKey, nextBudget, Math.max(cursor, 90));
  };

  const handleInject = (kind: 'spike' | 'freeze' | 'drift' | 'gap' | 'replay') => {
    const aiEng = aiEngineRef.current;
    const rulesEng = rulesEngineRef.current;
    if (!aiEng || !rulesEng) return;

    const chName = CHANNEL_LABELS[injectChannel];
    if (kind === 'spike') {
      aiEng.scheduleSpike(injectChannel);
      rulesEng.scheduleSpike(injectChannel);
      setInjectionNotice(`Added a sudden 30-minute spike to ${chName}.`);
    } else if (kind === 'freeze') {
      aiEng.scheduleFreeze(injectChannel);
      rulesEng.scheduleFreeze(injectChannel);
      setInjectionNotice(`Froze ${chName} readings for 3 hours.`);
    } else if (kind === 'drift') {
      aiEng.scheduleDrift(injectChannel);
      rulesEng.scheduleDrift(injectChannel);
      setInjectionNotice(`Started a gradual sensor drift on ${chName}.`);
    } else if (kind === 'gap') {
      aiEng.scheduleGap(injectChannel);
      rulesEng.scheduleGap(injectChannel);
      setInjectionNotice(`Simulated a 1-hour missing data outage on ${chName}.`);
    } else {
      aiEng.scheduleReplay(injectChannel);
      rulesEng.scheduleReplay(injectChannel);
      setInjectionNotice(`Injected repeated data packets on ${chName}.`);
    }

    if (!isPlaying && currentScenario && cursor < currentScenario.rows.length) {
      advanceBy(1);
    }
  };

  const handleInspectNaturalScenario = (targetKey: string) => {
    const targetSc = scenarios[targetKey];
    if (!targetSc) return;
    setActivePage('monitoring');
    setScenarioKey(targetKey);
    setMonitorMode('compare');
    setBudgetKey('0.5');
    initEngines(targetKey, '0.5', targetSc.rows.length, 'compare');
  };

  const handleExportReport = () => {
    if (!results) return;
    const blob = new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'skyguard_results.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const activeRecords = monitorMode === 'rules_only' ? rulesRecords : aiRecords;
  const activeIncidents = monitorMode === 'rules_only' ? rulesIncidents : aiIncidents;
  const activeThreshold = monitorMode === 'rules_only' ? rulesThreshold : aiThreshold;
  const activeFrozen =
    monitorMode === 'rules_only'
      ? { temperature: false, pressure: false, humidity: false }
      : aiFrozen;

  const confirmedCount = useMemo(
    () => activeIncidents.filter((i) => getEffectiveOutcome(i) === 'CONFIRMED_FAULT').length,
    [activeIncidents]
  );
  const reclassifiedCount = useMemo(
    () => activeIncidents.filter((i) => getEffectiveOutcome(i) === 'RECLASSIFIED_WEATHER').length,
    [activeIncidents]
  );
  const provisionalCount = useMemo(
    () => activeIncidents.filter((i) => getEffectiveOutcome(i) === 'OPEN_PROVISIONAL').length,
    [activeIncidents]
  );
  const frozenChannels = useMemo(() => CHANNELS.filter((ch) => activeFrozen[ch]), [activeFrozen]);

  const latestRecord = activeRecords.length > 0 ? activeRecords[activeRecords.length - 1] : null;
  const totalRows = currentScenario?.rows.length ?? 0;
  const progressPct = totalRows > 0 ? Math.round((cursor / totalRows) * 100) : 0;

  const friendlyMeta = FRIENDLY_SCENARIOS[scenarioKey];
  const currentNavMeta = PAGE_NAV.find((n) => n.id === activePage) ?? PAGE_NAV[0];

  // Recent 24-slot telemetry availability grid for Page 02 Station Focus sidebar
  const availabilitySlots = useMemo(() => {
    const tail = aiRecords.slice(-24);
    return tail.map((rec) => {
      const anyNull = CHANNELS.some((c) => rec.values[c] === null);
      const anyHigh = CHANNELS.some((c) => rec.anomaly_score[c] >= aiThreshold);
      return anyNull ? 'missing' : anyHigh ? 'alert' : 'ok';
    });
  }, [aiRecords, aiThreshold]);

  // Mini channel comparison summaries for Page 02 bottom row
  const channelMiniStats = useMemo(() => {
    const tail = activeRecords.slice(-48);
    return CHANNELS.map((ch) => {
      const vals = tail.map((r) => r.values[ch]).filter((v): v is number => v !== null);
      const min = vals.length > 0 ? Math.min(...vals) : 0;
      const max = vals.length > 0 ? Math.max(...vals) : 1;
      const span = Math.max(max - min, 1e-4);
      const pts = vals
        .map((v, i) => {
          const x = (i / Math.max(vals.length - 1, 1)) * 180;
          const y = 34 - ((v - min) / span) * 28;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
      const incCount = activeIncidents.filter((i) => i.channel === ch).length;
      const ruleCount = rulesIncidents.filter((i) => i.channel === ch).length;
      return {
        ch,
        latest: vals.length > 0 ? vals[vals.length - 1] : null,
        pts,
        incCount,
        ruleCount,
      };
    });
  }, [activeRecords, activeIncidents, rulesIncidents]);

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex">
      {/* Persistent Left Navigation Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[272px] bg-[#0B111C] border-r border-slate-800 flex flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Activity className="w-6 h-6 text-cyan-400" aria-hidden="true" />
            <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap">
              SkyGuard AI
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto" aria-label="Dashboard Pages">
          {PAGE_NAV.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActivePage(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-800/90 text-white border border-slate-700/80'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/60 border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-400' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
                <span className="font-mono text-xs text-slate-500">{item.num}</span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-3.5 border-t border-slate-800 text-xs text-slate-500 space-y-0.5">
          <div className="font-medium text-slate-300">Jena Climate Benchmark</div>
          <div className="font-mono">2009–2016 · 10-Min Archive</div>
        </div>
      </aside>

      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 bg-[#0B111C]/95 backdrop-blur border-b border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-slate-300 bg-[#0F1624] border border-slate-700 rounded cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-white truncate">
              {currentNavMeta.num}. {currentNavMeta.label}
            </h1>
            <span className="hidden md:inline text-xs text-slate-400 whitespace-nowrap">
              · {friendlyMeta?.label ?? scenarioKey}
            </span>
          </div>

          <button
            type="button"
            onClick={handleExportReport}
            disabled={!results}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Export Report
          </button>
        </header>

        <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5">
          {loading ? (
            <div className="bg-[#0F1624] border border-slate-800 rounded-lg p-12 text-center text-sm text-slate-400">
              Loading weather station scenarios and test benchmarks…
            </div>
          ) : loadError ? (
            <div className="bg-[#0F1624] border border-rose-500/40 rounded-lg p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-rose-400">
                Unable to load weather station data
              </p>
              <p className="text-xs font-mono text-slate-400">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadData()}
                className="px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : activePage === 'overview' ? (
            <OverviewView
              scenarioKey={scenarioKey}
              scenarios={scenarios}
              friendlyScenarios={FRIENDLY_SCENARIOS}
              records={aiRecords}
              rulesRecords={rulesRecords}
              incidents={aiIncidents}
              rulesIncidents={rulesIncidents}
              results={results}
              profile={profile}
              cursor={cursor}
              totalRows={totalRows}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onReset={() => {
                setIsPlaying(false);
                initEngines(scenarioKey, budgetKey, 90);
              }}
              onScenarioChange={handleScenarioChange}
              onNavigate={setActivePage}
              onSelectIncident={setSelectedIncidentId}
            />
          ) : activePage === 'monitoring' ? (
            <div className="space-y-4">
              {/* Top Station Monitor Control Card */}
              <section className="bg-[#0F1624] border border-slate-800 rounded-lg p-4 sm:p-5 space-y-4">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <label
                        htmlFor="scenario-select"
                        className="text-xs font-medium text-slate-400 whitespace-nowrap"
                      >
                        Weather Episode
                      </label>
                      <select
                        id="scenario-select"
                        value={scenarioKey}
                        onChange={(e) => handleScenarioChange(e.target.value)}
                        className="px-3 py-1.5 text-sm font-medium text-slate-100 bg-[#0B111C] border border-slate-700 rounded-md focus:outline-none focus:border-cyan-400 min-w-[260px]"
                      >
                        {scenarioKeys.map((key) => (
                          <option key={key} value={key}>
                            {FRIENDLY_SCENARIOS[key]?.label ?? scenarios[key].name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {currentScenario && (
                      <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">
                        {friendlyMeta?.summary ?? currentScenario.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsPlaying((p) => !p)}
                      disabled={cursor >= totalRows}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                        isPlaying
                          ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                          : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                      }`}
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          Play Replay
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        advanceBy(1);
                      }}
                      disabled={cursor >= totalRows}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B111C] border border-slate-700 hover:border-slate-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <StepForward className="w-3.5 h-3.5" aria-hidden="true" />
                      +10m
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        advanceBy(18);
                      }}
                      disabled={cursor >= totalRows}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B111C] border border-slate-700 hover:border-slate-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
                      +3h
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        advanceBy(totalRows - cursor);
                      }}
                      disabled={cursor >= totalRows}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B111C] border border-slate-700 hover:border-slate-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                      Run All
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        initEngines(scenarioKey, budgetKey, 90);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-300 bg-slate-800/80 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      Reset
                    </button>

                    <div className="flex items-center gap-0.5 p-1 bg-[#0B111C] border border-slate-800 rounded-md ml-1">
                      {(['1x', '4x', '12x', '30x'] as const).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setSpeed(sp)}
                          className={`px-2 py-1 text-xs font-mono font-medium rounded transition-colors cursor-pointer ${
                            speed === sp
                              ? 'bg-slate-800 text-cyan-300'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {sp}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-400">View Mode:</span>
                      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-md">
                        <button
                          type="button"
                          onClick={() => handleModeChange('full_system')}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                            monitorMode === 'full_system'
                              ? 'bg-slate-800 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Smart AI + Rules
                        </button>
                        <button
                          type="button"
                          onClick={() => handleModeChange('rules_only')}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                            monitorMode === 'rules_only'
                              ? 'bg-slate-800 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Simple Rules Only
                        </button>
                        <button
                          type="button"
                          onClick={() => handleModeChange('compare')}
                          className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                            monitorMode === 'compare'
                              ? 'bg-cyan-400 text-slate-950'
                              : 'text-cyan-400 hover:text-cyan-300'
                          }`}
                        >
                          Compare Side-by-Side
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-400">Alert Sensitivity:</span>
                      <div className="flex items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-md">
                        {BUDGET_PRESETS.map((b) => (
                          <button
                            key={b.key}
                            type="button"
                            onClick={() => handleBudgetChange(b.key)}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                              budgetKey === b.key
                                ? 'bg-slate-800 text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowFaultTester((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      showFaultTester
                        ? 'bg-cyan-400 text-slate-950 border-cyan-400 font-semibold'
                        : 'bg-[#0B111C] text-slate-300 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    {showFaultTester ? 'Hide Fault Simulator' : 'Test a Sensor Fault'}
                  </button>
                </div>

                {showFaultTester && (
                  <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-xs font-medium text-slate-400">
                        Pick a sensor to test:
                      </span>
                      <div className="flex items-center gap-1 p-1 bg-[#0B111C] border border-slate-800 rounded-md">
                        {CHANNELS.map((ch) => (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => setInjectChannel(ch)}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                              injectChannel === ch
                                ? 'bg-slate-800 text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {CHANNEL_LABELS[ch]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { id: 'spike', label: 'Sudden Spike' },
                          { id: 'freeze', label: 'Stuck Sensor' },
                          { id: 'drift', label: 'Slow Drift' },
                          { id: 'gap', label: 'Missing Data' },
                          { id: 'replay', label: 'Repeated Packet' },
                        ] as const
                      ).map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => handleInject(btn.id)}
                          disabled={cursor >= totalRows}
                          className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#0B111C] border border-slate-700 hover:border-cyan-400 hover:text-cyan-300 disabled:opacity-50 rounded-md whitespace-nowrap cursor-pointer transition-colors"
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>

                    {injectionNotice && (
                      <div className="w-full text-xs text-cyan-400 font-medium">
                        {injectionNotice}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Page 02 Asymmetric Split: Station Focus Column + Stacked Traces */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <aside className="lg:col-span-4 xl:col-span-3 bg-[#0F1624] border border-slate-800 rounded-lg p-4 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Station Focus
                    </span>
                    <span className="text-xs font-mono text-slate-500">Jena Roof</span>
                  </div>

                  <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-1">
                    <span className="text-xs uppercase tracking-wider text-slate-500 block">
                      {monitorMode === 'compare' ? 'Comparison Mode' : 'Station Health'}
                    </span>
                    <div
                      className={`text-sm font-semibold ${
                        confirmedCount > 0
                          ? 'text-rose-400'
                          : provisionalCount > 0
                          ? 'text-amber-400'
                          : 'text-teal-400'
                      }`}
                    >
                      {monitorMode === 'compare'
                        ? '● Both Detectors Synced'
                        : confirmedCount > 0
                        ? '✖ Sensor Fault Detected'
                        : provisionalCount > 0
                        ? '◆ Checking Unusual Reading'
                        : '● Normal Monitoring'}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {frozenChannels.length > 0
                        ? `Baseline learning paused on ${frozenChannels.join(', ')}`
                        : monitorMode === 'compare'
                        ? 'Same stream & fault tests applied to both'
                        : 'Expected weather baseline active'}
                    </p>
                  </div>

                  <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">Station Time (CET)</span>
                      <span className="font-mono tabular-nums text-slate-400">
                        {cursor} / {totalRows} ({progressPct}%)
                      </span>
                    </div>
                    <div className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                      {latestRecord ? latestRecord.t.slice(0, 16).replace('T', ' ') : '—'}
                    </div>
                    <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-cyan-400 transition-all duration-150"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs uppercase tracking-wider text-slate-500 block">
                      Current Sensor Readouts
                    </span>
                    {CHANNELS.map((ch) => {
                      const val = latestRecord ? latestRecord.values[ch] : null;
                      const lo = latestRecord ? latestRecord.forecast_low[ch] : null;
                      const hi = latestRecord ? latestRecord.forecast_high[ch] : null;
                      const meta = SENSOR_STYLE[ch];
                      return (
                        <div
                          key={ch}
                          className="bg-[#0B111C] border border-slate-800/80 rounded-md px-3 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-300 truncate">
                              {meta.short}
                            </div>
                            <div className="text-xs font-mono tabular-nums text-slate-500">
                              {lo !== null && hi !== null
                                ? `Exp ${lo.toFixed(1)}–${hi.toFixed(1)}`
                                : 'Waiting'}
                            </div>
                          </div>
                          <div
                            className={`text-base font-mono font-semibold tabular-nums shrink-0 ${
                              val === null ? 'text-rose-400' : meta.textCls
                            }`}
                          >
                            {val !== null ? `${val.toFixed(1)} ${CHANNEL_UNITS[ch]}` : 'MISSING'}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Telemetry Cadence Availability Strip */}
                  <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="uppercase tracking-wider text-slate-500">
                        Recent Cadence (4h)
                      </span>
                      <span className="font-mono text-slate-400">24 × 10m</span>
                    </div>
                    <div className="grid grid-cols-8 gap-1">
                      {availabilitySlots.map((st, idx) => (
                        <div
                          key={idx}
                          className={`h-3 rounded-[2px] ${
                            st === 'missing'
                              ? 'bg-rose-500'
                              : st === 'alert'
                              ? 'bg-amber-400'
                              : 'bg-teal-400/80'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                    <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-1">
                      <span className="text-xs text-slate-400 block leading-tight">
                        {monitorMode === 'compare' ? 'Smart AI Faults' : 'Real Faults'}
                      </span>
                      <div className="text-2xl font-mono font-semibold tabular-nums text-rose-400">
                        {confirmedCount}
                      </div>
                    </div>

                    <div className="bg-[#0B111C] border border-slate-800/80 rounded-md p-3 space-y-1">
                      <span className="text-xs text-slate-400 block leading-tight">
                        {monitorMode === 'compare' ? 'Rules Alerts' : 'Weather Kept'}
                      </span>
                      <div
                        className={`text-2xl font-mono font-semibold tabular-nums ${
                          monitorMode === 'compare' ? 'text-indigo-400' : 'text-teal-400'
                        }`}
                      >
                        {monitorMode === 'compare' ? rulesIncidents.length : reclassifiedCount}
                      </div>
                    </div>
                  </div>
                </aside>

                <div className="lg:col-span-8 xl:col-span-9 min-w-0 space-y-4">
                  <TelemetryCharts
                    records={activeRecords}
                    incidents={activeIncidents}
                    threshold={activeThreshold}
                    selectedIncidentId={selectedIncidentId}
                    onSelectIncident={setSelectedIncidentId}
                    compare={
                      monitorMode === 'compare'
                        ? {
                            records: rulesRecords,
                            incidents: rulesIncidents,
                            threshold: rulesThreshold,
                          }
                        : null
                    }
                  />

                  {/* Page 02 Bottom 3-Column Channel Comparison Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {channelMiniStats.map((item) => {
                      const st = SENSOR_STYLE[item.ch];
                      return (
                        <div
                          key={item.ch}
                          className="bg-[#0F1624] border border-slate-800 rounded-lg p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-white">{st.short}</span>
                            <span className={`font-mono font-semibold tabular-nums ${st.textCls}`}>
                              {item.latest !== null
                                ? `${item.latest.toFixed(1)} ${CHANNEL_UNITS[item.ch]}`
                                : 'MISSING'}
                            </span>
                          </div>
                          <div className="bg-[#0B111C] border border-slate-800/80 rounded p-1.5">
                            <svg viewBox="0 0 180 38" className="w-full h-[38px]">
                              {item.pts && (
                                <polyline
                                  fill="none"
                                  stroke={st.hex}
                                  strokeWidth={1.75}
                                  points={item.pts}
                                />
                              )}
                            </svg>
                          </div>
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-400">
                            <span>AI Events: {item.incCount}</span>
                            <span>Rules Events: {item.ruleCount}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {monitorMode === 'compare' ? (
                <ComparisonPanel
                  aiIncidents={aiIncidents}
                  rulesIncidents={rulesIncidents}
                  aiFrozen={aiFrozen}
                  aiThreshold={aiThreshold}
                  rulesThreshold={rulesThreshold}
                  selectedIncidentId={selectedIncidentId}
                  onSelectIncident={setSelectedIncidentId}
                />
              ) : (
                <IncidentInspector
                  incidents={activeIncidents}
                  selectedId={selectedIncidentId}
                  onSelect={setSelectedIncidentId}
                />
              )}
            </div>
          ) : activePage === 'trends' ? (
            <HistoricalTrendsView
              scenarioKey={scenarioKey}
              scenarios={scenarios}
              friendlyScenarios={FRIENDLY_SCENARIOS}
              onScenarioChange={handleScenarioChange}
              records={aiRecords}
            />
          ) : activePage === 'investigation' ? (
            <EventInvestigationView
              aiIncidents={aiIncidents}
              rulesIncidents={rulesIncidents}
              aiRecords={aiRecords}
              rulesRecords={rulesRecords}
              selectedId={selectedIncidentId}
              onSelect={setSelectedIncidentId}
              results={results}
              onInspectNaturalScenario={handleInspectNaturalScenario}
            />
          ) : activePage === 'quality' ? (
            <DataAuditView profile={profile} cleaningLog={cleaningLog} manifest={manifest} />
          ) : activePage === 'evaluation' ? (
            results ? (
              <EvaluationView results={results} />
            ) : null
          ) : activePage === 'reports' ? (
            <ReportsExportsView
              results={results}
              profile={profile}
              cleaningLog={cleaningLog}
              manifest={manifest}
              aiIncidents={aiIncidents}
              rulesIncidents={rulesIncidents}
              scenarioKey={scenarioKey}
            />
          ) : (
            <PipelineActivityView
              models={models}
              cleaningLog={cleaningLog}
              results={results}
              aiIncidents={aiIncidents}
              rulesIncidents={rulesIncidents}
              cursor={cursor}
              totalRows={totalRows}
            />
          )}
        </main>
      </div>
    </div>
  );
}
