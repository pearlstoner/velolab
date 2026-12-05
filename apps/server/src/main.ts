import { networkInterfaces } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildServer } from './server.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../../..');

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_PATH = process.env.VELOLAB_DB_PATH ?? resolve(REPO_ROOT, 'data/velolab.db');
const RAW_FITS_DIR =
  process.env.VELOLAB_RAW_FITS_DIR ?? resolve(REPO_ROOT, 'data/raw_fits');
const BACKUPS_DIR =
  process.env.VELOLAB_BACKUPS_DIR ?? resolve(REPO_ROOT, 'data/backups');
const WEB_DIST_DIR =
  process.env.VELOLAB_WEB_DIST ?? resolve(REPO_ROOT, 'apps/web/dist');

const { app } = await buildServer({
  dbPath: DB_PATH,
  rawFitsDir: RAW_FITS_DIR,
  backupsDir: BACKUPS_DIR,
  webDistDir: WEB_DIST_DIR,
  logger: true,
});

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`\nVeloLab is running!`);
  console.log(`  Local:   http://127.0.0.1:${PORT}`);
  if (HOST === '0.0.0.0') {
    const nets = networkInterfaces();
    for (const addrs of Object.values(nets)) {
      for (const addr of addrs ?? []) {
        if (addr.family === 'IPv4' && !addr.internal) {
          console.log(`  Network: http://${addr.address}:${PORT}  (open on your MacBook / iPad)`);
        }
      }
    }
  }
  console.log('');
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
