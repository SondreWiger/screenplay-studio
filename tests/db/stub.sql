-- Just enough of the Supabase schema for the 4.0 migrations to run in PGlite.
-- auth.uid() reads a session setting so tests can act as different users.
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
DO $$ BEGIN
  CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TYPE revision_color AS ENUM ('white', 'blue', 'pink', 'yellow', 'green', 'goldenrod', 'buff', 'salmon', 'cherry', 'tan');
CREATE TYPE script_element_type AS ENUM ('scene_heading', 'action', 'character', 'dialogue', 'parenthetical',
  'transition', 'shot', 'note', 'page_break', 'title_page', 'centered', 'lyrics', 'synopsis', 'section');

CREATE TABLE profiles (id uuid PRIMARY KEY, full_name text);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, created_by uuid REFERENCES profiles(id), project_type text DEFAULT 'film');
CREATE TABLE project_members (project_id uuid REFERENCES projects(id) ON DELETE CASCADE, user_id uuid REFERENCES profiles(id), role text, PRIMARY KEY (project_id, user_id));
CREATE TABLE scripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Untitled Script',
  version int DEFAULT 1,
  revision_color revision_color DEFAULT 'white',
  is_active boolean DEFAULT true,
  locked boolean DEFAULT false,
  locked_by uuid REFERENCES profiles(id),
  title_page_data jsonb DEFAULT '{}',
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now());
CREATE TABLE script_elements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  script_id uuid NOT NULL REFERENCES scripts(id) ON DELETE CASCADE,
  element_type script_element_type NOT NULL,
  content text NOT NULL DEFAULT '',
  sort_order double precision NOT NULL DEFAULT 0,
  scene_number text,
  revision_color revision_color DEFAULT 'white',
  is_revised boolean DEFAULT false,
  is_omitted boolean DEFAULT false,
  metadata jsonb DEFAULT '{}',
  created_by uuid REFERENCES profiles(id),
  last_edited_by uuid REFERENCES profiles(id),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now());

CREATE OR REPLACE FUNCTION public.has_project_write_access(p_project_id uuid, p_user_id uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM projects WHERE id = p_project_id AND created_by = p_user_id)
  OR EXISTS (SELECT 1 FROM project_members WHERE project_id = p_project_id AND user_id = p_user_id AND role IN ('owner', 'admin', 'writer', 'editor'));
$$ LANGUAGE sql SECURITY DEFINER STABLE;
CREATE OR REPLACE FUNCTION public.is_project_owner_or_admin(p_project_id uuid, p_user_id uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM projects WHERE id = p_project_id AND created_by = p_user_id)
  OR EXISTS (SELECT 1 FROM project_members WHERE project_id = p_project_id AND user_id = p_user_id AND role IN ('owner', 'admin'));
$$ LANGUAGE sql SECURITY DEFINER STABLE;
CREATE OR REPLACE FUNCTION public.has_script_access(p_script_id uuid, p_user_id uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM scripts s JOIN projects p ON s.project_id = p.id WHERE s.id = p_script_id AND p.created_by = p_user_id)
  OR EXISTS (SELECT 1 FROM scripts s JOIN project_members pm ON s.project_id = pm.project_id WHERE s.id = p_script_id AND pm.user_id = p_user_id);
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Fixtures
INSERT INTO profiles (id, full_name) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'Owner'),
  ('00000000-0000-0000-0000-00000000000b', 'Writer'),
  ('00000000-0000-0000-0000-00000000000c', 'Viewer'),
  ('00000000-0000-0000-0000-00000000000d', 'Stranger');
INSERT INTO projects (id, title, created_by) VALUES ('10000000-0000-0000-0000-000000000001', 'Erotomania', '00000000-0000-0000-0000-00000000000a');
INSERT INTO project_members VALUES
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'writer'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'viewer');
INSERT INTO scripts (id, project_id, created_by) VALUES ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a');
INSERT INTO script_elements (id, script_id, element_type, content, sort_order) VALUES
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'scene_heading', 'INT. CAFE - DAY', 0),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'action', 'Mai walks in.', 1),
  ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'action', 'She orders tea.', 2);

ALTER TABLE projects ADD COLUMN pro_enabled boolean DEFAULT false;
ALTER TABLE profiles ADD COLUMN is_pro boolean DEFAULT false;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;

-- Pro (rule 5): the parts of profiles and subscriptions that store purchases touch.
DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE profiles ADD COLUMN pro_since timestamptz;
CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'pro',
  status text NOT NULL DEFAULT 'active',
  billing_cycle text NOT NULL DEFAULT 'yearly',
  price_cents integer NOT NULL DEFAULT 20000,
  currency text NOT NULL DEFAULT 'usd',
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz NOT NULL DEFAULT (now() + interval '1 year'),
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  payment_method text DEFAULT 'dev_bypass',
  metadata jsonb DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
