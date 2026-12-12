-- Screenplay Studio 4.0, rule 1: the script never loses a word.
--
-- Every change to a script becomes an operation in an append-only log with a
-- per-script sequence number. Devices push operations through
-- /api/sync/scripts/[id] (the merge rules live in src/lib/sync/engine.ts) and
-- pull the log from the last number they have. See docs/sync.md.
--
-- Rollout: sync_mode 'legacy' (today's row writes) -> 'dual' (row writes are
-- also logged by the trigger below; log clients allowed) -> 'log'. Row writes
-- from older clients are logged in every mode, so the log is complete from the
-- moment this migration runs.

-- 1. Sort keys and revisions on elements ------------------------------------

-- Order-preserving key for the legacy sort_order (double precision: the old
-- editor uses midpoints like 3.5). Six base62 digits for the whole part, four
-- for the fraction. Same as legacySortKey() in src/lib/sync/keys.ts.
CREATE OR REPLACE FUNCTION public.sps_legacy_sort_key(p_order double precision)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  digits constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  x double precision := COALESCE(p_order, 0);
  n bigint := floor(x)::bigint + 916132832; -- 62^5
  f double precision := x - floor(x);
  d int;
  s text := '';
BEGIN
  IF n < 1 THEN n := 1; f := 0; END IF;
  FOR i IN 1..6 LOOP
    s := substr(digits, (n % 62)::int + 1, 1) || s;
    n := n / 62;
  END LOOP;
  FOR i IN 1..4 LOOP
    f := f * 62;
    d := floor(f)::int;
    s := s || substr(digits, d + 1, 1);
    f := f - d;
  END LOOP;
  s := rtrim(s, '0');
  RETURN CASE WHEN s = '' THEN '1' ELSE s END;
END $$;

ALTER TABLE public.scripts
  ADD COLUMN IF NOT EXISTS op_head bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sync_mode text NOT NULL DEFAULT 'legacy'
    CHECK (sync_mode IN ('legacy', 'dual', 'log'));

ALTER TABLE public.script_elements
  ADD COLUMN IF NOT EXISTS sort_key text COLLATE "C",
  ADD COLUMN IF NOT EXISTS rev bigint NOT NULL DEFAULT 0;

UPDATE public.script_elements SET sort_key = public.sps_legacy_sort_key(sort_order) WHERE sort_key IS NULL;

CREATE INDEX IF NOT EXISTS idx_script_elements_sort_key ON public.script_elements (script_id, sort_key, id);

-- 2. The log ----------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.script_ops (
  script_id uuid NOT NULL REFERENCES public.scripts(id) ON DELETE CASCADE,
  seq bigint NOT NULL,
  op_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('insert', 'edit', 'move', 'delete', 'conflict_copy', 'legacy_upsert', 'legacy_delete')),
  element_id uuid NOT NULL,
  client_id text,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied', 'merged', 'conflict')),
  -- The element after this op; null after a delete. Devices apply this.
  element jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (script_id, seq),
  UNIQUE (script_id, op_id)
);

CREATE INDEX IF NOT EXISTS idx_script_ops_element ON public.script_ops (script_id, element_id, seq DESC);

ALTER TABLE public.script_ops ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Script ops follow script access" ON public.script_ops;
CREATE POLICY "Script ops follow script access" ON public.script_ops
  FOR SELECT USING (public.has_script_access(script_id, auth.uid()));
-- No insert/update/delete policies: the log is written only by
-- sync_commit_ops() and the trigger below, and is never rewritten.

-- Deleted elements, so a late offline edit can bring the words back.
CREATE TABLE IF NOT EXISTS public.script_element_tombstones (
  element_id uuid PRIMARY KEY,
  script_id uuid NOT NULL REFERENCES public.scripts(id) ON DELETE CASCADE,
  rev bigint NOT NULL,
  sort_key text COLLATE "C" NOT NULL,
  fields jsonb NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tombstones_script ON public.script_element_tombstones (script_id);

ALTER TABLE public.script_element_tombstones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Tombstones follow script access" ON public.script_element_tombstones;
CREATE POLICY "Tombstones follow script access" ON public.script_element_tombstones
  FOR SELECT USING (public.has_script_access(script_id, auth.uid()));

-- The synced shape of an element, as devices see it in the log.
CREATE OR REPLACE FUNCTION public.sps_element_json(e public.script_elements)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
    'id', e.id, 'sort_key', e.sort_key, 'rev', e.rev,
    'element_type', e.element_type, 'content', e.content,
    'scene_number', e.scene_number, 'is_omitted', COALESCE(e.is_omitted, false),
    'is_revised', COALESCE(e.is_revised, false), 'revision_color', e.revision_color,
    'metadata', COALESCE(e.metadata, '{}'::jsonb))
$$;

-- 3. Dual-write: log row writes that don't come through sync_commit_ops -----

CREATE OR REPLACE FUNCTION public.sps_log_row_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  h bigint;
  sid uuid := COALESCE(NEW.script_id, OLD.script_id);
BEGIN
  IF current_setting('sps.sync_commit', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    UPDATE scripts SET op_head = op_head + 1 WHERE id = sid RETURNING op_head INTO h;
    IF h IS NULL THEN RETURN OLD; END IF; -- script itself is being deleted
    INSERT INTO script_ops (script_id, seq, op_id, kind, element_id, user_id, element)
    VALUES (sid, h, 'row:' || h, 'legacy_delete', OLD.id, auth.uid(), NULL);
    INSERT INTO script_element_tombstones (element_id, script_id, rev, sort_key, fields)
    VALUES (OLD.id, sid, h, COALESCE(OLD.sort_key, sps_legacy_sort_key(OLD.sort_order)),
            sps_element_json(OLD) - 'id' - 'sort_key' - 'rev')
    ON CONFLICT (element_id) DO UPDATE SET rev = EXCLUDED.rev, sort_key = EXCLUDED.sort_key, fields = EXCLUDED.fields, deleted_at = now();
    RETURN OLD;
  END IF;

  -- Keys and revisions belong to the server; old clients echo stale ones back.
  IF TG_OP = 'INSERT' THEN
    -- An upsert of an existing row fires this before its UPDATE; let the UPDATE log it.
    IF EXISTS (SELECT 1 FROM script_elements WHERE id = NEW.id) THEN RETURN NEW; END IF;
    NEW.sort_key := COALESCE(NEW.sort_key, sps_legacy_sort_key(NEW.sort_order));
  ELSE
    IF NEW.element_type = OLD.element_type AND NEW.content = OLD.content
       AND NEW.scene_number IS NOT DISTINCT FROM OLD.scene_number
       AND NEW.is_omitted IS NOT DISTINCT FROM OLD.is_omitted
       AND NEW.is_revised IS NOT DISTINCT FROM OLD.is_revised
       AND NEW.revision_color IS NOT DISTINCT FROM OLD.revision_color
       AND NEW.metadata IS NOT DISTINCT FROM OLD.metadata THEN
      IF NEW.sort_order IS NOT DISTINCT FROM OLD.sort_order THEN
        NEW.sort_key := OLD.sort_key;
        NEW.rev := OLD.rev; -- nothing that syncs changed
        RETURN NEW;
      END IF;
      -- Only the order changed: a reorder.
      NEW.sort_key := sps_legacy_sort_key(NEW.sort_order);
    ELSE
      -- A content edit. Old clients send the whole row, sort_order included,
      -- and theirs may be stale since sync_commit_ops renumbers. Keep the order.
      NEW.sort_order := OLD.sort_order;
      NEW.sort_key := OLD.sort_key;
    END IF;
  END IF;

  UPDATE scripts SET op_head = op_head + 1 WHERE id = NEW.script_id RETURNING op_head INTO h;
  NEW.rev := h;
  INSERT INTO script_ops (script_id, seq, op_id, kind, element_id, user_id, element)
  VALUES (NEW.script_id, h, 'row:' || h, 'legacy_upsert', NEW.id, auth.uid(), sps_element_json(NEW));
  DELETE FROM script_element_tombstones WHERE element_id = NEW.id;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS sps_log_row_write ON public.script_elements;
CREATE TRIGGER sps_log_row_write
  BEFORE INSERT OR UPDATE ON public.script_elements
  FOR EACH ROW EXECUTE FUNCTION public.sps_log_row_write();
DROP TRIGGER IF EXISTS sps_log_row_delete ON public.script_elements;
CREATE TRIGGER sps_log_row_delete
  AFTER DELETE ON public.script_elements
  FOR EACH ROW EXECUTE FUNCTION public.sps_log_row_write();

-- 4. Commit a batch of operations -------------------------------------------
--
-- The route applies the ops with the engine against the state it read at
-- p_expected_head and sends the result here. If anyone wrote in between, this
-- raises 'stale_head' and the route re-reads and retries. One script is
-- serialised by the row lock on scripts.

CREATE OR REPLACE FUNCTION public.sync_commit_ops(
  p_script_id uuid,
  p_expected_head bigint,
  p_client_id text,
  p_logged jsonb,   -- [{seq, op_id, kind, element_id, status, element}]
  p_upserts jsonb,  -- [element json]
  p_deletes jsonb   -- [{id, rev, sort_key, fields}]
) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_project uuid;
  v_head bigint;
  v_count int := jsonb_array_length(COALESCE(p_logged, '[]'::jsonb));
  r jsonb;
  i int := 0;
BEGIN
  SELECT project_id, op_head INTO v_project, v_head FROM scripts WHERE id = p_script_id FOR UPDATE;
  IF v_project IS NULL THEN RAISE EXCEPTION 'script not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT has_project_write_access(v_project, auth.uid()) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF v_head <> p_expected_head THEN
    RAISE EXCEPTION 'stale_head' USING ERRCODE = '40001', DETAIL = v_head::text;
  END IF;
  IF v_count = 0 THEN RETURN v_head; END IF;

  PERFORM set_config('sps.sync_commit', 'on', true);

  FOR r IN SELECT * FROM jsonb_array_elements(p_logged) LOOP
    i := i + 1;
    IF (r->>'seq')::bigint <> v_head + i THEN RAISE EXCEPTION 'sequence gap'; END IF;
    INSERT INTO script_ops (script_id, seq, op_id, kind, element_id, client_id, user_id, status, element)
    VALUES (p_script_id, v_head + i, r->>'op_id', r->>'kind', (r->>'element_id')::uuid,
            left(p_client_id, 100), auth.uid(), r->>'status', NULLIF(r->'element', 'null'::jsonb));
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(p_deletes, '[]'::jsonb)) LOOP
    DELETE FROM script_elements WHERE id = (r->>'id')::uuid AND script_id = p_script_id;
    INSERT INTO script_element_tombstones (element_id, script_id, rev, sort_key, fields)
    VALUES ((r->>'id')::uuid, p_script_id, (r->>'rev')::bigint, r->>'sort_key', r->'fields')
    ON CONFLICT (element_id) DO UPDATE SET rev = EXCLUDED.rev, sort_key = EXCLUDED.sort_key, fields = EXCLUDED.fields, deleted_at = now();
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(p_upserts, '[]'::jsonb)) LOOP
    INSERT INTO script_elements AS e (id, script_id, element_type, content, sort_order, sort_key, rev,
      scene_number, is_omitted, is_revised, revision_color, metadata, created_by, last_edited_by, updated_at)
    VALUES ((r->>'id')::uuid, p_script_id, (r->>'element_type')::script_element_type, COALESCE(r->>'content', ''), 0,
      r->>'sort_key', (r->>'rev')::bigint, r->>'scene_number', COALESCE((r->>'is_omitted')::boolean, false),
      COALESCE((r->>'is_revised')::boolean, false), COALESCE((r->>'revision_color')::revision_color, 'white'),
      COALESCE(r->'metadata', '{}'::jsonb), auth.uid(), auth.uid(), now())
    ON CONFLICT (id) DO UPDATE SET
      element_type = EXCLUDED.element_type, content = EXCLUDED.content, sort_key = EXCLUDED.sort_key,
      rev = EXCLUDED.rev, scene_number = EXCLUDED.scene_number, is_omitted = EXCLUDED.is_omitted,
      is_revised = EXCLUDED.is_revised, revision_color = EXCLUDED.revision_color, metadata = EXCLUDED.metadata,
      last_edited_by = auth.uid(), updated_at = now()
    WHERE e.script_id = p_script_id;
    DELETE FROM script_element_tombstones WHERE element_id = (r->>'id')::uuid;
  END LOOP;

  -- Other triggers may have stamped the rows (revision marks in a locked
  -- script): the log carries each element as it was actually stored.
  UPDATE script_ops o SET element = sps_element_json(e)
  FROM script_elements e
  WHERE o.script_id = p_script_id AND o.seq > v_head AND o.element IS NOT NULL AND e.id = o.element_id
    AND o.seq = (SELECT max(x.seq) FROM script_ops x WHERE x.script_id = p_script_id AND x.element_id = o.element_id);

  -- Keep the integer sort_order in step for every reader that still uses it.
  UPDATE script_elements e SET sort_order = o.rn
  FROM (SELECT id, (row_number() OVER (ORDER BY sort_key, id))::int AS rn
        FROM script_elements WHERE script_id = p_script_id) o
  WHERE e.id = o.id AND e.sort_order IS DISTINCT FROM o.rn;

  UPDATE scripts SET op_head = v_head + v_count, updated_at = now() WHERE id = p_script_id;
  PERFORM set_config('sps.sync_commit', 'off', true);
  RETURN v_head + v_count;
END $$;

REVOKE ALL ON FUNCTION public.sync_commit_ops(uuid, bigint, text, jsonb, jsonb, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.sync_commit_ops(uuid, bigint, text, jsonb, jsonb, jsonb) TO authenticated;
