# API contract — АвтоРитм

Base URL: `http://localhost:3000/api`. JSON in/out. Ошибки имеют вид `{ "error": "сообщение" }`.

| Method / route | Auth | Результат |
| --- | --- | --- |
| `POST /auth/register` | no | `{email,password}` → `{token,user}` |
| `POST /auth/login` | no | `{email,password}` → `{token,user}` |
| `GET /auth/me` | JWT | текущий пользователь |
| `GET /dashboard` | JWT | `{car,tasks,expenses}` только владельца |
| `PUT /cars/current` | JWT | upsert автомобиля владельца |
| `POST /tasks` | JWT | создаёт запланированную работу |
| `DELETE /tasks/:id` | JWT | удаляет только свою невыполненную работу |
| `POST /tasks/:id/complete` | JWT | транзакционно завершает работу и создаёт расход |
| `POST /expenses` | JWT | создаёт отдельный расход |
| `DELETE /expenses/:id` | JWT | удаляет только свой расход |

Все защищённые операции требуют `Authorization: Bearer <token>`. Клиентские ошибки валидации — `400`, отсутствие/неверный токен — `401`, пересечение с чужими данными — `404`, дубликат email — `409`.
