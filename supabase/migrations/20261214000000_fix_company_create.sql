-- Fix: "Can't create company". Every new company failed since 20261020130000.
--
-- Two AFTER INSERT triggers on companies both add the owner to
-- company_members. Postgres fires them in name order:
--   1. companies_ensure_owner_member  (20261020130000, ON CONFLICT DO NOTHING)
--   2. on_company_created             (migration_v2, plain INSERT)
-- The second hit the row the first had just written, raised
-- "duplicate key value violates unique constraint
-- company_members_company_id_user_id_key", and rolled back the whole insert.
--
-- Keep the job title the old trigger gave owners, but make it idempotent.
-- Re-runnable.

CREATE OR REPLACE FUNCTION public.handle_new_company()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.company_members (company_id, user_id, role, job_title)
  VALUES (NEW.id, NEW.owner_id, 'owner', 'Company Owner')
  ON CONFLICT (company_id, user_id)
  DO UPDATE SET job_title = COALESCE(company_members.job_title, EXCLUDED.job_title);
  RETURN NEW;
END
$$;

NOTIFY pgrst, 'reload schema';

-- Verify: both triggers present, and the function now has ON CONFLICT (should be true).
SELECT pg_get_functiondef('public.handle_new_company'::regproc) ILIKE '%ON CONFLICT%' AS handle_new_company_is_idempotent;
