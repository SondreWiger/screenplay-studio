-- Screenplay Studio 4.0: sides sent to the crew's phones.
-- A sides issue names a shoot day's scenes and the pages they fall on. The
-- PDF is printed on request from the script as it stands, so the phone always
-- shows current pages with the current revision colour.
CREATE TABLE IF NOT EXISTS public.sides_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  script_id uuid NOT NULL REFERENCES public.scripts(id) ON DELETE CASCADE,
  shoot_day_id uuid, -- shoot_days (Day Pack); no FK so sides outlive a deleted day
  shoot_date date,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  scene_element_ids uuid[] NOT NULL CHECK (cardinality(scene_element_ids) BETWEEN 1 AND 200),
  scene_numbers text[] NOT NULL DEFAULT '{}',
  page_labels text[] NOT NULL DEFAULT '{}',
  revision_set int,
  notes text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sides_issues_project ON public.sides_issues (project_id, shoot_date DESC, created_at DESC);

ALTER TABLE public.sides_issues ENABLE ROW LEVEL SECURITY;

-- Everyone on the project reads them (that is the point); writes go through
-- issue_sides(), deletes are for the owner or an admin.
DROP POLICY IF EXISTS "sides readable by project" ON public.sides_issues;
CREATE POLICY "sides readable by project" ON public.sides_issues FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.created_by = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members m WHERE m.project_id = sides_issues.project_id AND m.user_id = auth.uid()));
DROP POLICY IF EXISTS "sides removable by owner or admin" ON public.sides_issues;
CREATE POLICY "sides removable by owner or admin" ON public.sides_issues FOR DELETE TO authenticated
  USING (public.is_project_owner_or_admin(project_id, auth.uid()));

-- Sending sides is part of Pro (the production layer); previewing them is not.
CREATE OR REPLACE FUNCTION public.issue_sides(
  p_script_id uuid, p_label text, p_scene_element_ids uuid[], p_scene_numbers text[], p_page_labels text[],
  p_shoot_date date, p_shoot_day_id uuid, p_revision_set int, p_notes text)
RETURNS public.sides_issues LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_project uuid; v_row sides_issues;
BEGIN
  SELECT project_id INTO v_project FROM scripts WHERE id = p_script_id;
  IF v_project IS NULL THEN RAISE EXCEPTION 'script not found'; END IF;
  IF NOT is_project_owner_or_admin(v_project, auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT sps_project_has_pro(v_project) THEN RAISE EXCEPTION 'pro_required' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_scene_element_ids) x(id)
             WHERE NOT EXISTS (SELECT 1 FROM script_elements e WHERE e.id = x.id AND e.script_id = p_script_id AND e.element_type = 'scene_heading')) THEN
    RAISE EXCEPTION 'scene not in script';
  END IF;
  INSERT INTO sides_issues (project_id, script_id, shoot_day_id, shoot_date, label, scene_element_ids, scene_numbers, page_labels, revision_set, notes, created_by)
  VALUES (v_project, p_script_id, p_shoot_day_id, p_shoot_date, p_label, p_scene_element_ids,
          COALESCE(p_scene_numbers, '{}'), COALESCE(p_page_labels, '{}'), p_revision_set, NULLIF(p_notes, ''), auth.uid())
  RETURNING * INTO v_row;
  RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION public.issue_sides(uuid, text, uuid[], text[], text[], date, uuid, int, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.issue_sides(uuid, text, uuid[], text[], text[], date, uuid, int, text) TO authenticated;
GRANT SELECT, DELETE ON public.sides_issues TO authenticated;

-- Phones listen for new sides.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sides_issues;
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
