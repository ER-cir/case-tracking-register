import { ensureInitialized, isPostgres } from './db/database.js';
import { createApp } from './app.js';
import { startSlaChecker } from './services/slaService.js';
import { getVapidPublicKey } from './services/pushService.js';

const PORT = Number(process.env.PORT) || 3001;

async function main(): Promise<void> {
  await ensureInitialized();
  getVapidPublicKey(); // Ensure VAPID keys are loaded/generated on startup
  startSlaChecker(60_000);

  const app = createApp();

  app.listen(PORT, () => {
    console.log(
      `[server] Case Tracking Register API listening on http://localhost:${PORT} (db: ${
        isPostgres() ? 'postgres' : 'sqlite'
      })`
    );
  });
}

main().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
