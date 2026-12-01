import 'dotenv/config';
import { createPool } from '../server/db.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL отсутствует в .env.');
const target = new URL(databaseUrl);
if (target.hostname !== 'aws-1-eu-west-1.pooler.supabase.com' ||
    target.username !== 'autocare_api.sizyfgzyhwgdazxevaaq' ||
    target.pathname !== '/postgres') {
  throw new Error('DATABASE_URL указывает не на ожидаемую учебную базу или роль.');
}

const pool = createPool(databaseUrl);
try {
  const { rows } = await pool.query(`
    SELECT current_user AS role_name, r.rolsuper, r.rolbypassrls,
           (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname IN ('app_users','cars','maintenance_tasks','expenses')
              AND c.relrowsecurity AND pg_get_userbyid(c.relowner) <> current_user) AS protected_tables
    FROM pg_roles r WHERE r.rolname = current_user
  `);
  const role = rows[0];
  if (!role || role.role_name !== 'autocare_api' || role.rolsuper || role.rolbypassrls || role.protected_tables !== 4) {
    throw new Error('Проверка роли или таблиц RLS не прошла; интеграционные тесты запускать нельзя.');
  }
  console.log('Подключение установлено: роль autocare_api, RLS включён на 4 таблицах, обход RLS отключён.');
} catch (error) {
  console.error(`Проверка подключения не прошла: ${error.code || error.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
