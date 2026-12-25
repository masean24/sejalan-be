import 'dotenv/config';
import { serve } from '@hono/node-server';
import { buatAplikasi } from './app.js';
import { bacaEnv } from './basisdata/env.js';

const env = bacaEnv();
const app = buatAplikasi();

const server = serve(
  {
    fetch: app.fetch,
    port: env.port,
  },
  (info) => {
    console.log(`Server Sejalan BE berjalan di http://localhost:${info.port}`);
  },
);

/** Batas tunggu permintaan yang sedang berjalan. Docker mematikan paksa 10 detik setelah SIGTERM. */
const BATAS_PENUTUPAN_MS = 8_000;

function tutupServer(sinyal: NodeJS.Signals): void {
  console.log(`${sinyal} diterima. Server berhenti setelah permintaan yang berjalan selesai.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), BATAS_PENUTUPAN_MS).unref();
}

process.once('SIGTERM', tutupServer);
process.once('SIGINT', tutupServer);
