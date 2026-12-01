import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentUser, login, makeToken, register, requireAuth } from './auth.js';
import { withUserTransaction } from './db.js';
import { ValidationError, validateCar, validateCredentials, validateExpense, validateTask } from './validation.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const carColumns = 'id, make, model, year, mileage, modification, region, created_at, updated_at';
const taskColumns = 'id, car_id, title, due_mileage AS "dueMileage", due_date::text AS "dueDate", status, completed_at AS "completedAt", created_at AS "createdAt"';
const expenseColumns = 'id, car_id AS "carId", task_id AS "taskId", title, amount, occurred_on::text AS date, mileage, created_at AS "createdAt"';

const asyncRoute = handler => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);

export function createApp({ pool, jwtSecret, corsOrigin }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({
    origin(origin, callback) {
      if (!origin || origin === corsOrigin) return callback(null, true);
      return callback(new Error('CORS origin is not allowed'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
  }));
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', asyncRoute(async (_request, response) => {
    await pool.query('SELECT 1');
    response.json({ status: 'ok' });
  }));

  app.post('/api/auth/register', asyncRoute(async (request, response) => {
    const credentials = validateCredentials(request.body || {});
    const user = await register(pool, credentials);
    response.status(201).json({ token: makeToken(user, jwtSecret), user });
  }));

  app.post('/api/auth/login', asyncRoute(async (request, response) => {
    const credentials = validateCredentials(request.body || {});
    const user = await login(pool, credentials);
    if (!user) return response.status(401).json({ error: 'Неверный email или пароль.' });
    return response.json({ token: makeToken(user, jwtSecret), user });
  }));

  app.get('/api/auth/me', requireAuth(jwtSecret), asyncRoute(async (request, response) => {
    const user = await currentUser(pool, request.user.id);
    if (!user) return response.status(401).json({ error: 'Пользователь не найден.' });
    return response.json({ user });
  }));

  const protectedApi = express.Router();
  protectedApi.use(requireAuth(jwtSecret));

  protectedApi.get('/dashboard', asyncRoute(async (request, response) => {
    const result = await withUserTransaction(pool, request.user.id, async client => {
      const car = (await client.query(`SELECT ${carColumns} FROM cars LIMIT 1`)).rows[0] || null;
      if (!car) return { car: null, tasks: [], expenses: [] };
      const [tasks, expenses] = await Promise.all([
        client.query(`SELECT ${taskColumns} FROM maintenance_tasks WHERE car_id = $1 AND status = 'planned' ORDER BY due_date NULLS LAST, due_mileage NULLS LAST`, [car.id]),
        client.query(`SELECT ${expenseColumns} FROM expenses WHERE car_id = $1 ORDER BY occurred_on DESC, created_at DESC`, [car.id])
      ]);
      return { car, tasks: tasks.rows, expenses: expenses.rows };
    });
    response.json(result);
  }));

  protectedApi.put('/cars/current', asyncRoute(async (request, response) => {
    const car = validateCar(request.body || {});
    const result = await withUserTransaction(pool, request.user.id, async client => {
      const { rows } = await client.query(
        `INSERT INTO cars (owner_id, make, model, year, mileage, modification, region)
         VALUES (app_current_user_id(), $1, $2, $3, $4, $5, $6)
         ON CONFLICT (owner_id) DO UPDATE SET
           make = EXCLUDED.make, model = EXCLUDED.model, year = EXCLUDED.year,
           mileage = EXCLUDED.mileage, modification = EXCLUDED.modification, region = EXCLUDED.region,
           updated_at = now()
         RETURNING ${carColumns}`,
        [car.make, car.model, car.year, car.mileage, car.modification, car.region]
      );
      return rows[0];
    });
    response.json({ car: result });
  }));

  protectedApi.post('/tasks', asyncRoute(async (request, response) => {
    const task = validateTask(request.body || {});
    const created = await withUserTransaction(pool, request.user.id, async client => {
      const car = (await client.query('SELECT id FROM cars LIMIT 1')).rows[0];
      if (!car) throw new ValidationError('Сначала сохраните автомобиль.');
      const { rows } = await client.query(
        `INSERT INTO maintenance_tasks (car_id, title, due_mileage, due_date)
         VALUES ($1, $2, $3, $4) RETURNING ${taskColumns}`,
        [car.id, task.title, task.dueMileage, task.dueDate]
      );
      return rows[0];
    });
    response.status(201).json({ task: created });
  }));

  protectedApi.delete('/tasks/:id', asyncRoute(async (request, response) => {
    const deleted = await withUserTransaction(pool, request.user.id, async client => {
      const { rows } = await client.query(
        "DELETE FROM maintenance_tasks WHERE id = $1 AND status = 'planned' RETURNING id",
        [request.params.id]
      );
      return rows[0];
    });
    if (!deleted) return response.status(404).json({ error: 'Запланированная работа не найдена.' });
    return response.status(204).end();
  }));

  protectedApi.post('/tasks/:id/complete', asyncRoute(async (request, response) => {
    const expense = validateExpense(request.body || {});
    const completed = await withUserTransaction(pool, request.user.id, async client => {
      const { rows: tasks } = await client.query(
        `SELECT ${taskColumns} FROM maintenance_tasks WHERE id = $1 AND status = 'planned' FOR UPDATE`,
        [request.params.id]
      );
      const task = tasks[0];
      if (!task) return null;
      await client.query("UPDATE maintenance_tasks SET status = 'completed', completed_at = now() WHERE id = $1", [task.id]);
      const { rows: expenses } = await client.query(
        `INSERT INTO expenses (car_id, task_id, title, amount, occurred_on, mileage)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${expenseColumns}`,
        [task.car_id, task.id, expense.title, expense.amount, expense.date, expense.mileage]
      );
      return { task: { ...task, status: 'completed' }, expense: expenses[0] };
    });
    if (!completed) return response.status(404).json({ error: 'Запланированная работа не найдена.' });
    return response.status(201).json(completed);
  }));

  protectedApi.post('/expenses', asyncRoute(async (request, response) => {
    const expense = validateExpense(request.body || {});
    const created = await withUserTransaction(pool, request.user.id, async client => {
      const car = (await client.query('SELECT id FROM cars LIMIT 1')).rows[0];
      if (!car) throw new ValidationError('Сначала сохраните автомобиль.');
      const { rows } = await client.query(
        `INSERT INTO expenses (car_id, title, amount, occurred_on, mileage)
         VALUES ($1, $2, $3, $4, $5) RETURNING ${expenseColumns}`,
        [car.id, expense.title, expense.amount, expense.date, expense.mileage]
      );
      return rows[0];
    });
    response.status(201).json({ expense: created });
  }));

  protectedApi.delete('/expenses/:id', asyncRoute(async (request, response) => {
    const deleted = await withUserTransaction(pool, request.user.id, async client => {
      const { rows } = await client.query('DELETE FROM expenses WHERE id = $1 RETURNING id', [request.params.id]);
      return rows[0];
    });
    if (!deleted) return response.status(404).json({ error: 'Запись расхода не найдена.' });
    return response.status(204).end();
  }));

  app.use('/api', protectedApi);
  app.use(express.static(rootDir, { extensions: ['html'] }));

  app.use((error, _request, response, _next) => {
    if (error instanceof ValidationError) return response.status(400).json({ error: error.message });
    if (error.code === '23505') return response.status(409).json({ error: 'Пользователь с таким email уже существует.' });
    if (error.message === 'CORS origin is not allowed') return response.status(403).json({ error: 'Этот источник не разрешён политикой CORS.' });
    console.error(error);
    return response.status(500).json({ error: 'Внутренняя ошибка сервера.' });
  });

  return app;
}
