import 'dotenv/config';
import { createApp } from './app.js';
import { createPool } from './db.js';

const port = Number(process.env.PORT || 3000);
const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.JWT_SECRET;
const corsOrigin = process.env.CORS_ORIGIN || `http://localhost:${port}`;

if (!databaseUrl) throw new Error('DATABASE_URL is required. Copy .env.example to .env or use Docker Compose.');
if (!jwtSecret || jwtSecret.length < 24) throw new Error('JWT_SECRET must contain at least 24 characters.');

const pool = createPool(databaseUrl);
const app = createApp({ pool, jwtSecret, corsOrigin });
const server = app.listen(port, () => console.log(`АвтоРитм API: http://localhost:${port}`));

async function shutdown() {
  server.close();
  await pool.end();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
