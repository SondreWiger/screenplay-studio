-- A production lock freezes scene numbers and pages, not the writing: after the
-- lock, changes are what become Blue, Pink, Yellow pages. 20261212130000 also
-- set the old "freeze editing" flag (scripts.locked), which made every editor
-- read-only the moment a script was locked. The two are separate again:
--   locked_at  = production lock (lock_script / unlock_script, Pro)
--   locked     = freeze editing (the editor's toggle, anyone owner/admin)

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
  UPDATE script_elements e SET scene_number = n.value #>> '{}'
  FROM jsonb_each(COALESCE(p_scene_numbers, '{}'::jsonb)) n
  WHERE e.script_id = p_script_id AND e.id = n.key::uuid AND e.element_type = 'scene_heading';
  UPDATE script_elements SET revision_set = NULL, is_revised = false, revision_color = 'white' WHERE script_id = p_script_id;
  UPDATE scripts SET locked_at = now(), locked_pages = p_pages,
    locked_layout = p_layout, revision_set = 1, revision_color = 'white' WHERE id = p_script_id;
  INSERT INTO script_revision_sets (script_id, set_number, color, pass, label, issued_state, issued_by)
  VALUES (p_script_id, 0, 'white', 1, 'White (locked)', sps_issued_state(p_script_id), auth.uid());
  PERFORM set_config('sps.lock_commit', 'off', true);
END $$;

CREATE OR REPLACE FUNCTION public.unlock_script(p_script_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_project uuid;
BEGIN
  SELECT project_id INTO v_project FROM scripts WHERE id = p_script_id FOR UPDATE;
  IF v_project IS NULL OR NOT is_project_owner_or_admin(v_project, auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE scripts SET locked_at = NULL, locked_pages = NULL WHERE id = p_script_id;
END $$;

-- Scripts production-locked before this fix were frozen for editing by it, not by a person.
UPDATE scripts SET locked = false, locked_by = NULL WHERE locked_at IS NOT NULL AND locked;
