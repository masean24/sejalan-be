import 'dotenv/config';
import { serve } from '@hono/node-server';
import aplikasiDefault from './app.js';
import { bacaEnv } from './basisdata/env.js';

const env = bacaEnv();

const server = serve(
  {
    fetch: aplikasiDefault.fetch,
    port: env.port,
  },
  (info) => {
    console.log(`Server Sejalan BE berjalan di http://localhost:${info.port}`);
  },
);

/** Batas tunggu permintaan yang sedang berjalan. Docker mematikan paksa 10 detik setelah SIGTERM. */
const BATAS_PENUTUPAN_MS = 8_000;
let sedangMenutup = false;

function tutupServer(sinyal: NodeJS.Signals): void {
  if (sedangMenutup) return;
  sedangMenutup = true;
  console.log(`${sinyal} diterima. Server berhenti setelah permintaan yang berjalan selesai.`);
  server.close(() => process.exit(0));
  if ('closeIdleConnections' in server && typeof server.closeIdleConnections === 'function') {
    server.closeIdleConnections();
  }
  setTimeout(() => process.exit(0), BATAS_PENUTUPAN_MS).unref();
}

process.once('SIGTERM', tutupServer);
process.once('SIGINT', tutupServer);
