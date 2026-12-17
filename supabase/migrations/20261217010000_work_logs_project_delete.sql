-- Fix: deleting a project failed with
--   duplicate key value violates unique constraint "work_logs_user_date_project_idx".
--
-- work_logs.project_id is ON DELETE SET NULL, and the unique index treats NULL as
-- one "no project" bucket per user per day. When a user had logged work on the
-- deleted project and also without a project on the same day, the SET NULL
-- produced a second "no project" row for that day and the delete was rolled back.
--
-- Before a project is deleted, fold its work logs into the user's "no project"
-- row for the same day (adding the totals), so the stats survive and SET NULL
-- has nothing left to collide with. Security definer because collaborators'
-- logs on the project are hidden from the deleting user by RLS.

CREATE OR REPLACE FUNCTION public.merge_work_logs_before_project_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Add the project's totals into an existing "no project" row for the same user and day.
  UPDATE work_logs n SET
    pages_written   = n.pages_written   + p.pages_written,
    scenes_created  = n.scenes_created  + p.scenes_created,
    words_written   = n.words_written   + p.words_written,
    session_minutes = n.session_minutes + p.session_minutes,
    manual_note     = COALESCE(n.manual_note, p.manual_note),
    is_manual       = n.is_manual OR p.is_manual
  FROM work_logs p
  WHERE p.project_id = OLD.id
    AND n.project_id IS NULL
    AND n.user_id = p.user_id
    AND n.log_date = p.log_date;

  -- Point feed posts at the surviving row before the merged rows go.
  UPDATE accountability_feed f SET work_log_id = n.id
  FROM work_logs p
  JOIN work_logs n ON n.project_id IS NULL AND n.user_id = p.user_id AND n.log_date = p.log_date
  WHERE p.project_id = OLD.id AND f.work_log_id = p.id;

  DELETE FROM work_logs p
  WHERE p.project_id = OLD.id
    AND EXISTS (
      SELECT 1 FROM work_logs n
      WHERE n.project_id IS NULL AND n.user_id = p.user_id AND n.log_date = p.log_date
    );

  -- Rows left (no clash) are set to NULL by the foreign key as before.
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_projects_merge_work_logs ON public.projects;
CREATE TRIGGER trg_projects_merge_work_logs
  BEFORE DELETE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.merge_work_logs_before_project_delete();
