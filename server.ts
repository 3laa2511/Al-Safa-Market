import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';

import { handleAdminCatalog } from './server/handlers/adminCatalogHandler';
import { handleAdminOrders } from './server/handlers/adminOrdersHandler';
import { handleAdminSession } from './server/handlers/adminSessionHandler';
import { handleAdminStorage } from './server/handlers/adminStorageHandler';
import { handleAdminTeam } from './server/handlers/adminTeamHandler';
import { handleHealth } from './server/handlers/healthHandler';
import {
  handleEmailStatus,
  handleEmailTest,
  handleOrderNotify,
} from './server/handlers/orderNotifyHandler';
import { handleOrderSubmit } from './server/handlers/orderSubmitHandler';
import { handleOrderTrack } from './server/handlers/orderTrackHandler';
import { handlePublicStore } from './server/handlers/publicStoreHandler';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();

  // Larger JSON cap only for base64 image uploads (up to 5 MB binary -> ~7 MB base64)
  app.all('/api/admin/storage', express.json({ limit: '8mb' }), (req, res) =>
    handleAdminStorage(req, res)
  );

  // Strict 64kb JSON cap on all other API routes
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (req, res) => handleHealth(req, res));
  app.all('/api/store/public', (req, res) => handlePublicStore(req, res));
  app.post('/api/orders/submit', (req, res) => handleOrderSubmit(req, res));
  app.post('/api/orders/track', (req, res) => handleOrderTrack(req, res));
  app.post('/api/orders/notify', (req, res) => handleOrderNotify(req, res));
  app.get('/api/email/status', (req, res) => handleEmailStatus(req, res));
  app.post('/api/email/test', (req, res) => handleEmailTest(req, res));

  app.get('/api/admin/session', (req, res) => handleAdminSession(req, res));
  app.all('/api/admin/catalog', (req, res) => handleAdminCatalog(req, res));
  app.patch('/api/admin/orders', (req, res) => handleAdminOrders(req, res));
  app.all('/api/admin/team', (req, res) => handleAdminTeam(req, res));

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Al Safa Market server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
