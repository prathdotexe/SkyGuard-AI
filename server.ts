import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json());

  const publicSkyguardDir = path.resolve(__dirname, 'public', 'skyguard');
  const readJsonFile = (filename: string) => {
    const filePath = path.join(publicSkyguardDir, filename);
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  };

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'skyguard-ai' });
  });

  app.get('/api/results', (_req, res) => {
    const data = readJsonFile('results.json');
    if (!data) {
      res.status(404).json({ error: 'Evaluation results not found' });
      return;
    }
    res.json(data);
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

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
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

startServer().catch((err) => {
  console.error('Failed to start SkyGuard AI server:', err);
  process.exit(1);
});
