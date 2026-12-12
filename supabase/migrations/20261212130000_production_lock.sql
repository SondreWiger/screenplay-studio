-- Screenplay Studio 4.0, rule 2: revisions work like a production office expects.
--
-- Locking freezes scene numbers and page breaks (the page starts computed by
-- the server pager, src/lib/pager/lock.ts). After that, changes are issued
-- as coloured revision sets: Blue, Pink, Yellow… then Double White.
-- Locking and revision sets are Pro (the production layer); writing is free.

ALTER TABLE public.scripts
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  -- [{label, elementId, offset, cue?}] from lockPages()
  ADD COLUMN IF NOT EXISTS locked_pages jsonb,
  -- The page layout the lock was computed with, so later pages use the same one.
  ADD COLUMN IF NOT EXISTS locked_layout jsonb,
  -- The revision set new changes belong to: 0 = white lock, 1 = blue…
  ADD COLUMN IF NOT EXISTS revision_set int NOT NULL DEFAULT 0;

-- The set that last changed this element (null before the lock or unchanged since).
ALTER TABLE public.script_elements ADD COLUMN IF NOT EXISTS revision_set int;

CREATE TABLE IF NOT EXISTS public.script_revision_sets (
  script_id uuid NOT NULL REFERENCES public.scripts(id) ON DELETE CASCADE,
  set_number int NOT NULL,
  color revision_color NOT NULL,
  pass int NOT NULL DEFAULT 1,
  label text NOT NULL,
  -- Pages printed for this set ("12", "12A", "13-14").
  changed_pages text[] NOT NULL DEFAULT '{}',
  -- The script at the moment of issue: {element_id: {type, text, sceneNumber}}. Next set diffs against it.
  issued_state jsonb NOT NULL DEFAULT '{}',
  notes text,
  issued_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (script_id, set_number)
);

ALTER TABLE public.script_revision_sets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Revision sets follow script access" ON public.script_revision_sets;
CREATE POLICY "Revision sets follow script access" ON public.script_revision_sets
  FOR SELECT USING (public.has_script_access(script_id, auth.uid()));
-- Written only by lock_script() and issue_revision_set().

-- Pro is the production layer: the project is Pro, or its owner is.
CREATE OR REPLACE FUNCTION public.sps_project_has_pro(p_project uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM projects p LEFT JOIN profiles o ON o.id = p.created_by
    WHERE p.id = p_project AND (COALESCE((to_jsonb(p)->>'pro_enabled')::boolean, false)
                                OR COALESCE((to_jsonb(o)->>'is_pro')::boolean, false))
  )
$$;

CREATE OR REPLACE FUNCTION public.sps_issued_state(p_script uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(jsonb_object_agg(id, jsonb_build_object('type', element_type, 'text', content,
           'sceneNumber', scene_number, 'omitted', COALESCE(is_omitted, false))), '{}'::jsonb)
  FROM script_elements WHERE script_id = p_script
$$;

-- Lock: freeze numbers and pages. Owner or admin, Pro.
CREATE OR REPLACE FUNCTION public.lock_script(p_script_id uuid, p_pages jsonb, p_layout jsonb, p_scene_numbers jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_project uuid; v_locked timestamptz;
BEGIN
  SELECT project_id, locked_at INTO v_project, v_locked FROM scripts WHERE id = p_script_id FOR UPDATE;
  IF v_project IS NULL THEN RAISE EXCEPTION 'script not found'; END IF;
  IF NOT is_project_owner_or_admin(v_project, auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT sps_project_has_pro(v_project) THEN RAISE EXCEPTION 'pro_required' USING ERRCODE = '42501'; END IF;
  IF v_locked IS NOT NULL THEN RAISE EXCEPTION 'already locked'; END IF;
  IF jsonb_typeof(p_pages) <> 'array' OR jsonb_array_length(p_pages) = 0 THEN RAISE EXCEPTION 'pages missing'; END IF;

  PERFORM set_config('sps.lock_commit', 'on', true);
  -- Scene numbers from the server's numbering ({element_id: "12"}).
  UPDATE script_elements e SET scene_number = n.value #>> '{}'
  FROM jsonb_each(COALESCE(p_scene_numbers, '{}'::jsonb)) n
  WHERE e.script_id = p_script_id AND e.id = n.key::uuid AND e.element_type = 'scene_heading';
  UPDATE script_elements SET revision_set = NULL, is_revised = false, revision_color = 'white' WHERE script_id = p_script_id;
  UPDATE scripts SET locked_at = now(), locked = true, locked_by = auth.uid(), locked_pages = p_pages,
    locked_layout = p_layout, revision_set = 1, revision_color = 'white' WHERE id = p_script_id;
  INSERT INTO script_revision_sets (script_id, set_number, color, pass, label, issued_state, issued_by)
  VALUES (p_script_id, 0, 'white', 1, 'White (locked)', sps_issued_state(p_script_id), auth.uid());
  PERFORM set_config('sps.lock_commit', 'off', true);
END $$;

-- Issue the current set (e.g. Blue pages) and open the next one.
CREATE OR REPLACE FUNCTION public.issue_revision_set(p_script_id uuid, p_color revision_color, p_pass int, p_label text, p_changed_pages text[], p_notes text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_project uuid; v_locked timestamptz; v_set int;
BEGIN
  SELECT project_id, locked_at, revision_set INTO v_project, v_locked, v_set FROM scripts WHERE id = p_script_id FOR UPDATE;
  IF v_project IS NULL THEN RAISE EXCEPTION 'script not found'; END IF;
  IF NOT is_project_owner_or_admin(v_project, auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT sps_project_has_pro(v_project) THEN RAISE EXCEPTION 'pro_required' USING ERRCODE = '42501'; END IF;
  IF v_locked IS NULL THEN RAISE EXCEPTION 'not locked'; END IF;
  INSERT INTO script_revision_sets (script_id, set_number, color, pass, label, changed_pages, issued_state, notes, issued_by)
  VALUES (p_script_id, v_set, p_color, GREATEST(p_pass, 1), left(p_label, 60), COALESCE(p_changed_pages, '{}'), sps_issued_state(p_script_id), left(p_notes, 2000), auth.uid());
  UPDATE scripts SET revision_set = v_set + 1, revision_color = p_color WHERE id = p_script_id;
  RETURN v_set;
END $$;

-- Unlock: back to a writing draft. Owner or admin. History is kept.
CREATE OR REPLACE FUNCTION public.unlock_script(p_script_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_project uuid;
BEGIN
  SELECT project_id INTO v_project FROM scripts WHERE id = p_script_id FOR UPDATE;
  IF v_project IS NULL OR NOT is_project_owner_or_admin(v_project, auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE scripts SET locked_at = NULL, locked = false, locked_by = NULL, locked_pages = NULL WHERE id = p_script_id;
END $$;

REVOKE ALL ON FUNCTION public.lock_script(uuid, jsonb, jsonb, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.issue_revision_set(uuid, revision_color, int, text, text[], text) FROM public, anon;
REVOKE ALL ON FUNCTION public.unlock_script(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.lock_script(uuid, jsonb, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_revision_set(uuid, revision_color, int, text, text[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unlock_script(uuid) TO authenticated;

-- Lock state can't be changed around the functions above: those run as the
-- function owner, a direct update from the app runs as `authenticated`.
CREATE OR REPLACE FUNCTION public.sps_guard_script_lock()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (NEW.locked_at, NEW.locked_pages, NEW.locked_layout, NEW.revision_set)
         IS DISTINCT FROM (OLD.locked_at, OLD.locked_pages, OLD.locked_layout, OLD.revision_set) THEN
    RAISE EXCEPTION 'Use lock_script, issue_revision_set or unlock_script' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS sps_guard_script_lock ON public.scripts;
CREATE TRIGGER sps_guard_script_lock BEFORE UPDATE ON public.scripts
  FOR EACH ROW EXECUTE FUNCTION public.sps_guard_script_lock();

-- In a locked script: scene numbers stay put, and every change is stamped
-- with the open revision set and its colour. Works for row writes and the op log alike.
CREATE OR REPLACE FUNCTION public.sps_stamp_locked_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; v_color revision_color;
BEGIN
  IF COALESCE(current_setting('sps.lock_commit', true), '') = 'on' THEN RETURN NEW; END IF;
  SELECT locked_at, revision_set INTO s FROM scripts WHERE id = NEW.script_id;
  IF s.locked_at IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.element_type = 'scene_heading' AND OLD.scene_number IS NOT NULL THEN
      NEW.scene_number := OLD.scene_number; -- frozen
    END IF;
    IF NEW.content = OLD.content AND NEW.element_type = OLD.element_type
       AND NEW.is_omitted IS NOT DISTINCT FROM OLD.is_omitted THEN
      RETURN NEW; -- order or metadata only: not a revision
    END IF;
  END IF;
  v_color := (ARRAY['white','blue','pink','yellow','green','goldenrod','buff','salmon','cherry'])[(s.revision_set % 9) + 1]::revision_color;
  NEW.revision_set := s.revision_set;
  NEW.is_revised := true;
  NEW.revision_color := v_color;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS sps_a_stamp_locked_change ON public.script_elements;
-- Named to run before sps_log_row_write (triggers fire in name order), so the log carries the stamp.
CREATE TRIGGER sps_a_stamp_locked_change BEFORE INSERT OR UPDATE ON public.script_elements
  FOR EACH ROW EXECUTE FUNCTION public.sps_stamp_locked_change();
