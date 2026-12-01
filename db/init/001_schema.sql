-- АвтоРитм: a small multi-tenant schema.  Each request supplies the verified
-- JWT subject through `app.user_id`; RLS makes a different user's rows invisible.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  CREATE ROLE autocare_api LOGIN PASSWORD 'autocare_dev_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
EXCEPTION WHEN duplicate_object THEN NULL;
END
$$;

CREATE TABLE app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL UNIQUE REFERENCES app_users(id) ON DELETE CASCADE,
  make text NOT NULL CHECK (char_length(make) BETWEEN 1 AND 80),
  model text NOT NULL CHECK (char_length(model) BETWEEN 1 AND 80),
  year smallint NOT NULL CHECK (year BETWEEN 1950 AND 2100),
  mileage integer NOT NULL CHECK (mileage >= 0),
  modification text NOT NULL DEFAULT '' CHECK (char_length(modification) <= 120),
  region text NOT NULL DEFAULT '' CHECK (char_length(region) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE maintenance_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  car_id uuid NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  due_mileage integer CHECK (due_mileage >= 0),
  due_date date,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'completed')),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (due_mileage IS NOT NULL OR due_date IS NOT NULL),
  CHECK ((status = 'planned' AND completed_at IS NULL) OR (status = 'completed' AND completed_at IS NOT NULL))
);

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  car_id uuid NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  task_id uuid REFERENCES maintenance_tasks(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  occurred_on date NOT NULL,
  mileage integer CHECK (mileage >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX maintenance_tasks_car_status_idx ON maintenance_tasks (car_id, status, due_date, due_mileage);
CREATE INDEX expenses_car_created_idx ON expenses (car_id, created_at DESC);

CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION auth_register_user(p_email text, p_password_hash text)
RETURNS TABLE (id uuid, email text, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  INSERT INTO app_users (email, password_hash)
  VALUES (lower(trim(p_email)), p_password_hash)
  RETURNING app_users.id, app_users.email, app_users.created_at;
END;
$$;

CREATE OR REPLACE FUNCTION auth_find_user(p_email text)
RETURNS TABLE (id uuid, email text, password_hash text)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.email, u.password_hash
  FROM app_users u
  WHERE u.email = lower(trim(p_email));
$$;

ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE cars ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY own_profile ON app_users FOR SELECT TO autocare_api
  USING (id = app_current_user_id());

CREATE POLICY own_cars ON cars FOR ALL TO autocare_api
  USING (owner_id = app_current_user_id())
  WITH CHECK (owner_id = app_current_user_id());

CREATE POLICY own_tasks ON maintenance_tasks FOR ALL TO autocare_api
  USING (EXISTS (SELECT 1 FROM cars c WHERE c.id = car_id AND c.owner_id = app_current_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM cars c WHERE c.id = car_id AND c.owner_id = app_current_user_id()));

CREATE POLICY own_expenses ON expenses FOR ALL TO autocare_api
  USING (EXISTS (SELECT 1 FROM cars c WHERE c.id = car_id AND c.owner_id = app_current_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM cars c WHERE c.id = car_id AND c.owner_id = app_current_user_id()));

GRANT USAGE ON SCHEMA public TO autocare_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON cars, maintenance_tasks, expenses TO autocare_api;
GRANT SELECT ON app_users TO autocare_api;
GRANT EXECUTE ON FUNCTION app_current_user_id(), auth_register_user(text, text), auth_find_user(text) TO autocare_api;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON DATABASE autocare FROM PUBLIC;
GRANT CONNECT ON DATABASE autocare TO autocare_api;
REVOKE ALL ON FUNCTION auth_register_user(text, text), auth_find_user(text) FROM PUBLIC;
REVOKE ALL ON app_users, cars, maintenance_tasks, expenses FROM PUBLIC;
