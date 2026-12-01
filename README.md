# АвтоРитм — backend MVP

Учебный full-stack MVP личной сервисной книжки автомобиля. Пользователь создаёт аккаунт, сохраняет автомобиль, планирует обслуживание и фиксирует расходы. Данные принадлежат только авторизованному владельцу.

Исходный код: [GitHub](https://github.com/dmitrychechet02-cell/autocare-ai-backend-dz).

## Выполненное домашнее задание

- **Схема данных:** [architecture.md](architecture.md) описывает сущности `app_users`, `cars`, `maintenance_tasks`, `expenses`, их связи и инварианты. Миграции: [Supabase](db/supabase/001_schema.sql) и [Docker](db/init/001_schema.sql).
- **База и API:** API подключён к PostgreSQL в Supabase через отдельную роль и TLS. Для локального запуска также подготовлен `docker-compose.yml`. Контракт маршрутов записан в [API_SPEC.md](API_SPEC.md).
- **Auth и RLS:** регистрация/вход на bcrypt + JWT; все продуктовые таблицы защищены PostgreSQL RLS. Сервер передаёт проверенный `JWT.sub` в `SET LOCAL app.user_id` внутри транзакции.
- **CRUD и тесты:** тесты покрывают валидацию, создание автомобиля и работы, завершение работы и негативную проверку доступа другого пользователя. Сценарий завершения атомарно создаёт расход и переводит задачу в `completed`.
- **Фронтенд:** прежний mobile-first интерфейс теперь работает с `/api`, показывает серверные ошибки и поддерживает регистрацию, вход, выход и завершение работы. API и клиент отдаются с одного origin; дополнительный CORS разрешён только для `CORS_ORIGIN`.
- **MCP:** подключение `supabase-autocare` проверено запросом метаданных таблиц и RLS-политик. Подробнее — ниже и в [инструкции](MCP.md). Локальный Docker-пример использует роль API и не ограничен правами read-only.

AI-фича не включена: она была опциональной в задании; приложение не выдаёт неподтверждённые рекомендации по ТО за AI.

## Проверка Supabase MCP

1 декабря 2026 года запрос метаданных через `supabase-autocare` выполнен успешно. Проверены обычные и секционированные таблицы вне системных схем PostgreSQL и их RLS-политики; содержимое таблиц и секреты не запрашивались. Это снимок состояния на дату проверки, а не проверка фактических прав каждой роли или сценариев доступа.

Во всех четырёх таблицах схемы `public` RLS включена; политики разрешающие, применяются к роли `autocare_api`:

| Таблица | Политика | Операции | Условие |
| --- | --- | --- | --- |
| `app_users` | `own_profile` | SELECT | `id = app_current_user_id()` |
| `cars` | `own_cars` | ALL | `owner_id = app_current_user_id()` для `USING` и `WITH CHECK` |
| `expenses` | `own_expenses` | ALL | Связанный автомобиль принадлежит текущему пользователю; для `USING` и `WITH CHECK` |
| `maintenance_tasks` | `own_tasks` | ALL | Связанный автомобиль принадлежит текущему пользователю; для `USING` и `WITH CHECK` |

В служебных схемах обнаружены следующие таблицы; политик для них в каталоге не найдено:

- `auth`, RLS включена: `audit_log_entries`, `flow_state`, `identities`, `instances`, `mfa_amr_claims`, `mfa_challenges`, `mfa_factors`, `one_time_tokens`, `refresh_tokens`, `saml_providers`, `saml_relay_states`, `schema_migrations`, `sessions`, `sso_domains`, `sso_providers`, `users`.
- `auth`, RLS выключена: `custom_oauth_providers`, `mfa_recovery_code_sets`, `mfa_recovery_codes`, `oauth_authorizations`, `oauth_client_states`, `oauth_clients`, `oauth_consents`, `scim_tokens`, `scim_users`, `webauthn_challenges`, `webauthn_credentials`.
- `realtime`, RLS включена: `messages`; выключена: `schema_migrations`, `subscription`.
- `storage`, RLS включена: `bucket_lifecycle_states`, `buckets`, `buckets_analytics`, `buckets_vectors`, `lifecycle_abandoned_artifacts`, `migrations`, `objects`, `s3_multipart_uploads`, `s3_multipart_uploads_parts`, `vector_indexes`.
- `vault`, RLS выключена: `secrets`.

Для таблиц с включённой RLS и без политик применяется запрет по умолчанию для ролей, на которые распространяется RLS. Отсутствие RLS само по себе не означает открытый доступ: он также зависит от прав схемы и таблицы. Владельцы таблиц и роли с обходом RLS могут не подпадать под политики; принудительная RLS (`FORCE ROW LEVEL SECURITY`) не включена ни для одной из обнаруженных таблиц.

## Быстрый запуск

Существующий учебный проект Supabase: установите зависимости, настройте локальный `.env` через интерактивную команду и запустите API:

```powershell
npm ci
npm run setup:supabase
npm start
```

Команда настройки запросит пароль роли `autocare_api` без отображения и не перезапишет уже существующий `.env`. Подробности и ограничения — в [инструкции Supabase](db/supabase/README.md).

Альтернативно можно использовать Docker Desktop с включённым Compose:

```powershell
docker compose up --build
```

Откройте [http://localhost:3000](http://localhost:3000), создайте аккаунт с паролем от 8 символов и пройдите сценарий:

1. Сохраните паспорт автомобиля.
2. Добавьте плановую работу.
3. Нажмите «Выполнить», укажите сумму и дату.
4. Убедитесь, что задача исчезла из плана, запись появилась в истории, а итог пересчитался.

Остановка и очистка **только локального учебного volume**:

```powershell
docker compose down -v
```

> Миграция из `db/init` запускается PostgreSQL только на новом volume. Используйте команду выше перед повторной чистой инициализацией.

## Тесты

Быстрые unit-тесты без базы:

```powershell
npm ci
npm run check
npm test
```

Интеграционный тест с RLS требует работающий PostgreSQL. Для настроенного учебного Supabase:

```powershell
npm run test:supabase
```

В Docker тест запускается так:

```powershell
docker compose up -d db
docker compose run --rm api npm test
```

Интеграционный тест создаёт двух пользователей: у второго нет доступа к автомобилю и расходам первого, что проверяется и через HTTP, и напрямую ролью `autocare_api` в PostgreSQL. Тестовые записи остаются в выбранной базе. Не запускайте тест на чужих или рабочих данных.

Результат запуска 1 декабря 2026 года на учебном Supabase:

- `npm run check` — проверка синтаксиса выполнена успешно.
- `npm run test:supabase` — **4 теста прошли**, ошибок и пропусков нет; время выполнения — около 6,8 секунды.
- Интеграционный тест проверил создание данных, завершение работы и RLS-изоляцию другого пользователя; unit-тесты проверили валидацию и нормализацию данных автомобиля.

## Скрин работающего сценария

Сценарий регистрации → автомобиль → план → «Выполнить» → история расходов проверен в браузере с Supabase. На скриншоте показана сохранённая запись о завершённой работе и итог расходов.

![История обслуживания и расходов в приложении «АвтоРитм»](screenshot.png)

## Переменные окружения

Для запуска API вне Docker скопируйте `.env.example` в `.env`, задайте собственный `JWT_SECRET` длиной не менее 24 символов и выполните `npm start`. В production замените учебные пароли Docker, не храните строки подключения и JWT-секреты в репозитории, включите HTTPS и укажите фактический `CORS_ORIGIN`.
