import assert from 'node:assert/strict';
import test from 'node:test';

const databaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

if (!databaseUrl) {
  test('API integration requires PostgreSQL', { skip: 'Set TEST_DATABASE_URL or run it with Docker Compose.' }, () => {});
} else {
  const [{ createApp }, { createPool, withUserTransaction }] = await Promise.all([
    import('../server/app.js'),
    import('../server/db.js')
  ]);
  const pool = createPool(databaseUrl);
  const app = createApp({ pool, jwtSecret: 'test-secret-that-is-long-enough-for-jwt', corsOrigin: 'http://localhost:3000' });
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const call = async (path, { method = 'GET', token, body } = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  };

  test('CRUD, завершение работы и RLS-изоляция другого пользователя', async t => {
    t.after(async () => { await new Promise(resolve => server.close(resolve)); await pool.end(); });
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const password = 'safe-test-password';
    const alice = await call('/auth/register', { method: 'POST', body: { email: `alice-${suffix}@example.test`, password } });
    assert.equal(alice.status, 201);
    const aliceToken = alice.body.token;

    const car = await call('/cars/current', {
      method: 'PUT', token: aliceToken,
      body: { make: 'Lada', model: 'Vesta', year: 2020, mileage: 85000, modification: '', region: 'Москва' }
    });
    assert.equal(car.status, 200);

    const task = await call('/tasks', {
      method: 'POST', token: aliceToken,
      body: { title: 'Замена масла', dueMileage: 90000, dueDate: '2027-01-15' }
    });
    assert.equal(task.status, 201);
    assert.equal(task.body.task.dueDate, '2027-01-15');

    const rejectedCompletion = await call(`/tasks/${task.body.task.id}/complete`, {
      method: 'POST', token: aliceToken,
      body: { title: 'Замена масла', amount: 0, date: '2026-11-22', mileage: 85000 }
    });
    assert.equal(rejectedCompletion.status, 400);
    assert.equal((await call('/dashboard', { token: aliceToken })).body.tasks.length, 1, 'failed completion does not close the task');

    const completion = await call(`/tasks/${task.body.task.id}/complete`, {
      method: 'POST', token: aliceToken,
      body: { title: 'Замена масла', amount: 8500, date: '2026-11-22', mileage: 85000 }
    });
    assert.equal(completion.status, 201);
    assert.equal(completion.body.expense.date, '2026-11-22');
    const aliceDashboard = await call('/dashboard', { token: aliceToken });
    assert.equal(aliceDashboard.body.tasks.length, 0);
    assert.equal(aliceDashboard.body.expenses.length, 1);
    assert.equal(aliceDashboard.body.expenses[0].date, '2026-11-22');

    const bob = await call('/auth/register', { method: 'POST', body: { email: `bob-${suffix}@example.test`, password } });
    const bobToken = bob.body.token;
    const bobDashboard = await call('/dashboard', { token: bobToken });
    assert.deepEqual(bobDashboard.body, { car: null, tasks: [], expenses: [] }, 'Bob cannot read Alice data through API');
    const forbiddenDelete = await call(`/expenses/${completion.body.expense.id}`, { method: 'DELETE', token: bobToken });
    assert.equal(forbiddenDelete.status, 404, 'Bob cannot delete Alice expense');

    const rlsRows = await withUserTransaction(pool, bob.body.user.id, client =>
      client.query('SELECT id FROM cars WHERE id = $1', [car.body.car.id])
    );
    assert.equal(rlsRows.rows.length, 0, 'RLS hides Alice car even for the database application role');
  });
}
