import { randomBytes } from 'node:crypto';
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import dotenv from 'dotenv';

const target = resolve(process.cwd(), '.env');

async function readPassword() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Запустите команду в интерактивном терминале.');
  }
  process.stdout.write('Пароль роли autocare_api (ввод скрыт): ');
  process.stdin.setEncoding('utf8');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolvePassword, reject) => {
    let value = '';
    const cleanup = () => {
      process.stdin.removeListener('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
    };
    function onData(chunk) {
      for (const character of chunk) {
        if (character === '\u0003') {
          cleanup();
          reject(new Error('Настройка отменена.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          resolvePassword(value);
          return;
        }
        if (character === '\u007f' || character === '\b') value = Array.from(value).slice(0, -1).join('');
        else if (character >= ' ') value += character;
      }
    }
    process.stdin.on('data', onData);
  });
}

try {
  const updatePassword = process.argv.includes('--update-password');
  if (process.argv.slice(2).some(arg => arg !== '--update-password')) throw new Error('Неизвестный параметр.');
  let existing;
  let dbUrl;
  if (updatePassword) {
    const info = await lstat(target);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('.env должен быть обычным файлом.');
    existing = await readFile(target, 'utf8');
    const entries = [...existing.matchAll(/^DATABASE_URL=.*$/gm)];
    if (entries.length !== 1) throw new Error('В .env должна быть ровно одна строка DATABASE_URL.');
    dbUrl = new URL(dotenv.parse(existing).DATABASE_URL);
    if (dbUrl.hostname !== 'aws-1-eu-west-1.pooler.supabase.com' ||
        dbUrl.username !== 'autocare_api.sizyfgzyhwgdazxevaaq' || dbUrl.pathname !== '/postgres') {
      throw new Error('DATABASE_URL не соответствует ожидаемой базе и роли; файл не изменён.');
    }
  } else {
    dbUrl = new URL('postgresql://autocare_api.sizyfgzyhwgdazxevaaq@aws-1-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full');
  }
  const password = await readPassword();
  if (!password) throw new Error('Пароль не может быть пустым.');
  if (updatePassword) {
    process.stdout.write('Повторите пароль для проверки.\n');
    if (await readPassword() !== password) throw new Error('Пароли не совпали; файл не изменён.');
  }
  dbUrl.password = password;
  if (updatePassword) {
    const updated = existing.replace(/^DATABASE_URL=.*$/m, () => `DATABASE_URL=${dbUrl.href}`);
    const temporary = `${target}.tmp-${randomBytes(8).toString('hex')}`;
    let created = false;
    try {
      await writeFile(temporary, updated, { flag: 'wx', mode: 0o600 });
      created = true;
      await rename(temporary, target);
      created = false;
    } finally {
      if (created) await unlink(temporary);
    }
    console.log('Пароль подключения в .env обновлён. Остальные настройки сохранены.');
  } else {
    const secret = randomBytes(32).toString('hex');
    await writeFile(target, `PORT=3000\nDATABASE_URL=${dbUrl.href}\nJWT_SECRET=${secret}\nCORS_ORIGIN=http://localhost:3000\n`, { flag: 'wx', mode: 0o600 });
    console.log('Создан .env. Пароль не выводился на экран.');
  }
} catch (error) {
  console.error(error.code === 'EEXIST' ? 'Файл .env уже существует; он не изменён.' : `Настройка не выполнена: ${error.message}`);
  process.exitCode = 1;
}
