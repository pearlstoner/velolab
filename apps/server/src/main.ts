import { resolve } from 'node:path';
import { buildServer } from './server.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_PATH = process.env.VELOLAB_DB_PATH ?? resolve(process.cwd(), '../../data/velolab.db');
const RAW_FITS_DIR =
  process.env.VELOLAB_RAW_FITS_DIR ?? resolve(process.cwd(), '../../data/raw_fits');

const { app } = await buildServer({
  dbPath: DB_PATH,
  rawFitsDir: RAW_FITS_DIR,
  logger: true,
});

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`VeloLab API listening on http://${HOST}:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
