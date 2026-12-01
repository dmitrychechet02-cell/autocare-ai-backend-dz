import pg from 'pg';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;

export function createPool(connectionString) {
  const url = new URL(connectionString);
  if (url.hostname === 'aws-1-eu-west-1.pooler.supabase.com' &&
      url.searchParams.get('sslmode') === 'verify-full' && !url.searchParams.has('sslrootcert')) {
    url.searchParams.set('sslrootcert', fileURLToPath(new URL('../db/supabase/prod-ca-2021.crt', import.meta.url)));
    connectionString = url.href;
  }
  return new Pool({ connectionString });
}

export async function withUserTransaction(pool, userId, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
