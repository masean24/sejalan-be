import 'dotenv/config';
import { serve } from '@hono/node-server';
import { buatAplikasi } from './app.js';
import { bacaEnv } from './basisdata/env.js';

const env = bacaEnv();
const app = buatAplikasi();

serve(
  {
    fetch: app.fetch,
    port: env.port,
  },
  (info) => {
    console.log(`Server Sejalan BE berjalan di http://localhost:${info.port}`);
  },
);
