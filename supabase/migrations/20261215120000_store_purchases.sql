-- Screenplay Studio 4.0, rule 5: one account, one Pro.
--
-- Pro bought in the App Store or on Google Play is a normal subscriptions row
-- (payment_method 'app_store' / 'google_play'), so everything that already
-- reads Pro (profiles.is_pro, the expire-pro cron, sps_project_has_pro) works
-- for store purchases without knowing where they came from.
--
-- Only the server writes these rows, after it has verified the purchase with
-- Apple or Google itself. Nothing here is callable from the apps.

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS store_transaction_id text,
  ADD COLUMN IF NOT EXISTS store_product_id text,
  ADD COLUMN IF NOT EXISTS store_environment text;

-- One store purchase (Apple originalTransactionId, Google purchase token) is one row.
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_store_txn
  ON public.subscriptions (payment_method, store_transaction_id)
  WHERE store_transaction_id IS NOT NULL;

-- Store notifications are retried; each is applied once.
CREATE TABLE IF NOT EXISTS public.store_notifications (
  id text PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('app_store', 'google_play')),
  kind text,
  received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.store_notifications ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- Pro is on while any subscription is live. Never switches off Pro that came
-- from somewhere without a subscription row (projects, admin grants).
CREATE OR REPLACE FUNCTION public.sps_refresh_pro(p_user uuid, p_was_store boolean DEFAULT true)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_live boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM subscriptions WHERE user_id = p_user AND status = 'active' AND current_period_end > now())
    INTO v_live;
  IF v_live THEN
    UPDATE profiles SET is_pro = true, pro_since = COALESCE(pro_since, now()) WHERE id = p_user AND NOT COALESCE(is_pro, false);
  ELSIF p_was_store THEN
    UPDATE profiles SET is_pro = false WHERE id = p_user AND COALESCE(is_pro, false);
  END IF;
  RETURN v_live;
END $$;

-- Record a verified store purchase for a person and set their Pro.
-- A purchase belongs to the account that made it: the same Apple ID or Google
-- account cannot unlock a second Screenplay Studio account.
CREATE OR REPLACE FUNCTION public.sps_apply_store_purchase(
  p_user uuid, p_method text, p_transaction text, p_product text,
  p_period_end timestamptz, p_active boolean, p_environment text, p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row subscriptions%ROWTYPE;
  v_status text := CASE WHEN p_active AND p_period_end > now() THEN 'active' ELSE 'expired' END;
  v_cycle text := CASE WHEN p_product ILIKE '%month%' THEN 'monthly' ELSE 'yearly' END;
  v_pro boolean;
BEGIN
  IF p_method NOT IN ('app_store', 'google_play') THEN RAISE EXCEPTION 'unknown store'; END IF;
  IF p_transaction IS NULL OR p_transaction = '' THEN RAISE EXCEPTION 'missing transaction'; END IF;

  SELECT * INTO v_row FROM subscriptions WHERE payment_method = p_method AND store_transaction_id = p_transaction FOR UPDATE;
  IF FOUND AND v_row.user_id <> p_user THEN RAISE EXCEPTION 'purchase_owned_by_other' USING ERRCODE = '42501'; END IF;

  -- Notifications can arrive out of order: an older renewal never shortens a live period.
  IF FOUND AND p_active AND v_row.status = 'active' AND v_row.current_period_end > p_period_end THEN
    RETURN jsonb_build_object('pro', sps_refresh_pro(p_user, true), 'status', v_row.status, 'period_end', v_row.current_period_end, 'stale', true);
  END IF;

  IF FOUND THEN
    UPDATE subscriptions SET status = v_status, current_period_end = p_period_end, store_product_id = p_product,
      billing_cycle = v_cycle, store_environment = p_environment, cancel_at_period_end = COALESCE((p_metadata->>'will_renew')::boolean = false, false),
      metadata = COALESCE(metadata, '{}'::jsonb) || p_metadata, updated_at = now()
    WHERE id = v_row.id;
  ELSE
    INSERT INTO subscriptions (user_id, plan, status, billing_cycle, price_cents, current_period_start, current_period_end,
      payment_method, store_transaction_id, store_product_id, store_environment, cancel_at_period_end, metadata)
    VALUES (p_user, 'pro', v_status, v_cycle, 0, now(), p_period_end, p_method, p_transaction, p_product, p_environment,
      COALESCE((p_metadata->>'will_renew')::boolean = false, false), p_metadata);
  END IF;

  v_pro := sps_refresh_pro(p_user, true);
  RETURN jsonb_build_object('pro', v_pro, 'status', v_status, 'period_end', p_period_end);
END $$;

-- Who a store purchase belongs to, for notifications that don't say.
CREATE OR REPLACE FUNCTION public.sps_store_purchase_owner(p_method text, p_transaction text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT user_id FROM subscriptions WHERE payment_method = p_method AND store_transaction_id = p_transaction
$$;

REVOKE ALL ON FUNCTION public.sps_refresh_pro(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sps_apply_store_purchase(uuid, text, text, text, timestamptz, boolean, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sps_store_purchase_owner(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sps_refresh_pro(uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.sps_apply_store_purchase(uuid, text, text, text, timestamptz, boolean, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.sps_store_purchase_owner(text, text) TO service_role;
