-- Northem Suite: "Continue with Northem".
--
-- A company on the Northem portal (portal.northem.group) is where a studio
-- keeps its people. Signing in here through the portal links the person's
-- portal account to a Screenplay Studio account (their existing one when the
-- portal has confirmed the same address) and makes the studio's company here,
-- owned by a company account so it outlives whoever opened it first. Their
-- company role follows their portal role on every sign-in. See
-- src/lib/northem-suite.ts.
--
-- Additive and re-runnable.

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS northem_org_id uuid;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS northem_org_slug text;
CREATE UNIQUE INDEX IF NOT EXISTS companies_northem_org_id_key
  ON public.companies (northem_org_id) WHERE northem_org_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS companies_northem_org_slug_key
  ON public.companies (northem_org_slug) WHERE northem_org_slug IS NOT NULL;

-- Which Screenplay Studio account belongs to which portal user (or company
-- account, external_id 'org:<id>'). Server-only: RLS on, no policies.
CREATE TABLE IF NOT EXISTS public.northem_accounts (
  external_id text PRIMARY KEY,
  user_id     uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'person' CHECK (kind IN ('person', 'workspace')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.northem_accounts ENABLE ROW LEVEL SECURITY;

-- Verify: two columns and one table.
SELECT column_name FROM information_schema.columns
WHERE table_name = 'companies' AND column_name IN ('northem_org_id', 'northem_org_slug');
SELECT relname, relrowsecurity FROM pg_class WHERE relname = 'northem_accounts';
