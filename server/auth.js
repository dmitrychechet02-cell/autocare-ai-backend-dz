import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { withUserTransaction } from './db.js';

const TOKEN_TTL = '8h';

export function makeToken(user, jwtSecret) {
  return jwt.sign({ email: user.email }, jwtSecret, { subject: user.id, expiresIn: TOKEN_TTL });
}

export function requireAuth(jwtSecret) {
  return (request, response, next) => {
    const [, token] = (request.get('authorization') || '').match(/^Bearer\s+(.+)$/i) || [];
    if (!token) return response.status(401).json({ error: 'Требуется авторизация.' });
    try {
      const payload = jwt.verify(token, jwtSecret);
      if (typeof payload.sub !== 'string') throw new Error('No subject');
      request.user = { id: payload.sub, email: payload.email };
      return next();
    } catch (_) {
      return response.status(401).json({ error: 'Сессия истекла или недействительна. Войдите ещё раз.' });
    }
  };
}

export async function register(pool, credentials) {
  const hash = await bcrypt.hash(credentials.password, 12);
  const { rows } = await pool.query('SELECT * FROM auth_register_user($1, $2)', [credentials.email, hash]);
  return rows[0];
}

export async function login(pool, credentials) {
  const { rows } = await pool.query('SELECT * FROM auth_find_user($1)', [credentials.email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(credentials.password, user.password_hash))) return null;
  return { id: user.id, email: user.email };
}

export function currentUser(pool, userId) {
  return withUserTransaction(pool, userId, async client => {
    const { rows } = await client.query('SELECT id, email, created_at FROM app_users WHERE id = $1', [userId]);
    return rows[0] || null;
  });
}
