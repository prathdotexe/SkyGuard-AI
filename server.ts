import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';
const isVercel = Boolean(process.env.VERCEL);

const app = express();
app.use(express.json());

const publicSkyguardDir = path.resolve(process.cwd(), 'public', 'skyguard');

function readJsonFile(filename: string) {
  const filePath = path.join(publicSkyguardDir, filename);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

async function callPythonService<T>(
  pathname: string,
  init?: RequestInit
): Promise<{ ok: true; data: T } | { ok: false; reason: string }> {
  const baseUrl = process.env.SKYGUARD_AI_URL;
  if (!baseUrl) {
    return { ok: false, reason: 'SKYGUARD_AI_URL binding not set' };
  }
  try {
    const target = new URL(pathname.replace(/^\//, ''), baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
    const res = await fetch(target, init);
    if (!res.ok) {
      return { ok: false, reason: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Python service request failed',
    };
  }
}

app.get('/api/health', async (_req, res) => {
  const pyCheck = await callPythonService<Record<string, unknown>>('health');
  res.json({
    status: 'ok',
    service: 'skyguard-ai',
    pythonBinding: pyCheck.ok ? pyCheck.data : { connected: false, detail: pyCheck.reason },
  });
});

app.get('/api/results', async (_req, res) => {
  const local = readJsonFile('results.json');
  if (local) {
    res.json(local);
    return;
  }
  const remote = await callPythonService<unknown>('results');
  if (remote.ok) {
    res.json(remote.data);
    return;
  }
  res.status(404).json({ error: 'Evaluation results not found' });
});

app.get('/api/scenarios', (_req, res) => {
  const data = readJsonFile('scenarios.json');
  if (!data) {
    res.status(404).json({ error: 'Scenario datasets not found' });
    return;
  }
  res.json(data);
});

app.get('/api/models', (_req, res) => {
  const data = readJsonFile('models_bundle.json');
  if (!data) {
    res.status(404).json({ error: 'Model bundle not found' });
    return;
  }
  res.json(data);
});

app.get('/api/audit', (_req, res) => {
  const profile = readJsonFile('raw_profile.json');
  const cleaningLog = readJsonFile('cleaning_log.json');
  const manifest = readJsonFile('MANIFEST.json');
  if (!profile || !cleaningLog || !manifest) {
    res.status(404).json({ error: 'Dataset audit artifacts not found' });
    return;
  }
  res.json({ profile, cleaningLog, manifest });
});

app.get('/api/python/summary', async (_req, res) => {
  const py = await callPythonService<Record<string, unknown>>('summary');
  if (py.ok) {
    res.json({ source: 'skyguard-ai-binding', ...py.data });
    return;
  }
  const results = readJsonFile('results.json');
  const models = readJsonFile('models_bundle.json');
  if (!results) {
    res.status(404).json({ error: 'Summary unavailable' });
    return;
  }
  res.json({
    source: 'local-fallback',
    test_station_hours: results.test_station_hours,
    headline_budget_per_1000h: results.headline_budget_per_1000h,
    full_system: results.headline_results?.full_system ?? null,
    physical_ranges: models?.rules_thresholds?.physical_ranges ?? null,
  });
});

app.post('/api/python/score', async (req, res) => {
  const { channel, value } = req.body ?? {};
  if (
    channel !== 'temperature' &&
    channel !== 'pressure' &&
    channel !== 'humidity'
  ) {
    res.status(400).json({ error: 'Invalid channel' });
    return;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    res.status(400).json({ error: 'Numeric value required' });
    return;
  }

  const py = await callPythonService<Record<string, unknown>>('score', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel, value }),
  });
  if (py.ok) {
    res.json({ source: 'skyguard-ai-binding', ...py.data });
    return;
  }

  const models = readJsonFile('models_bundle.json');
  if (!models) {
    res.status(503).json({ error: 'Model scales unavailable' });
    return;
  }
  const scale = models.robust_scales[channel];
  const bounds = models.rules_thresholds.physical_ranges[channel];
  const z = (value - scale.median) / Math.max(scale.value_scale, 1e-6);
  res.json({
    source: 'local-fallback',
    channel,
    value,
    robust_z: Number(z.toFixed(4)),
    in_physical_range: value >= bounds[0] && value <= bounds[1],
    physical_bounds: bounds,
  });
});

async function startLocalServer() {
  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`SkyGuard AI server listening on http://${HOST}:${PORT}`);
  });
}

if (!isVercel) {
  startLocalServer().catch((err) => {
    console.error('Failed to start SkyGuard AI server:', err);
    process.exit(1);
  });
}

export default app;
