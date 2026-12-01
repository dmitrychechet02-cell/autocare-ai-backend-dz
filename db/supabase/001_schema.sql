-- Supabase migration for a NEW project. Run once as the project database owner.
-- The API role deliberately has no password and cannot log in until the owner
-- provisions a separate secret. Never use the administrative postgres role in
-- the application: it bypasses row-level security.
BEGIN;

CREATE ROLE autocare_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;

CREATE TABLE public.app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.cars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL UNIQUE REFERENCES public.app_users(id) ON DELETE CASCADE,
  make text NOT NULL CHECK (char_length(make) BETWEEN 1 AND 80),
  model text NOT NULL CHECK (char_length(model) BETWEEN 1 AND 80),
  year smallint NOT NULL CHECK (year BETWEEN 1950 AND 2100),
  mileage integer NOT NULL CHECK (mileage >= 0),
  modification text NOT NULL DEFAULT '' CHECK (char_length(modification) <= 120),
  region text NOT NULL DEFAULT '' CHECK (char_length(region) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.maintenance_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  car_id uuid NOT NULL REFERENCES public.cars(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  due_mileage integer CHECK (due_mileage >= 0),
  due_date date,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'completed')),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (due_mileage IS NOT NULL OR due_date IS NOT NULL),
  CHECK ((status = 'planned' AND completed_at IS NULL) OR (status = 'completed' AND completed_at IS NOT NULL))
);

CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  car_id uuid NOT NULL REFERENCES public.cars(id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.maintenance_tasks(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  occurred_on date NOT NULL,
  mileage integer CHECK (mileage >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX maintenance_tasks_car_status_idx ON public.maintenance_tasks (car_id, status, due_date, due_mileage);
CREATE INDEX expenses_car_created_idx ON public.expenses (car_id, created_at DESC);

CREATE FUNCTION public.app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE FUNCTION public.auth_register_user(p_email text, p_password_hash text)
RETURNS TABLE (id uuid, email text, created_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO public.app_users (email, password_hash)
  VALUES (lower(trim(p_email)), p_password_hash)
  RETURNING app_users.id, app_users.email, app_users.created_at
$$;

CREATE FUNCTION public.auth_find_user(p_email text)
RETURNS TABLE (id uuid, email text, password_hash text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT u.id, u.email, u.password_hash
  FROM public.app_users u
  WHERE u.email = lower(trim(p_email))
$$;

ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY own_profile ON public.app_users FOR SELECT TO autocare_api
  USING (id = public.app_current_user_id());
CREATE POLICY own_cars ON public.cars FOR ALL TO autocare_api
  USING (owner_id = public.app_current_user_id())
  WITH CHECK (owner_id = public.app_current_user_id());
CREATE POLICY own_tasks ON public.maintenance_tasks FOR ALL TO autocare_api
  USING (EXISTS (SELECT 1 FROM public.cars c WHERE c.id = car_id AND c.owner_id = public.app_current_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.cars c WHERE c.id = car_id AND c.owner_id = public.app_current_user_id()));
CREATE POLICY own_expenses ON public.expenses FOR ALL TO autocare_api
  USING (EXISTS (SELECT 1 FROM public.cars c WHERE c.id = car_id AND c.owner_id = public.app_current_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.cars c WHERE c.id = car_id AND c.owner_id = public.app_current_user_id()));

-- Supabase may grant public-schema objects to Data API roles by default.
REVOKE ALL ON public.app_users, public.cars, public.maintenance_tasks, public.expenses FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.app_current_user_id(), public.auth_register_user(text, text), public.auth_find_user(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO autocare_api;
GRANT SELECT ON public.app_users TO autocare_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cars, public.maintenance_tasks, public.expenses TO autocare_api;
GRANT EXECUTE ON FUNCTION public.app_current_user_id(), public.auth_register_user(text, text), public.auth_find_user(text) TO autocare_api;

COMMIT;
