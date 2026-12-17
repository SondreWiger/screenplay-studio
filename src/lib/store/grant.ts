// Server only.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StoreGrant } from './apple';

export type StoreMethod = 'app_store' | 'google_play';

export class PurchaseOwnedError extends Error {}

/** Writes a verified purchase for a person and returns whether they now have Pro. */
export async function applyGrant(admin: SupabaseClient, userId: string, method: StoreMethod, g: StoreGrant) {
  const { data, error } = await admin.rpc('sps_apply_store_purchase', {
    p_user: userId, p_method: method, p_transaction: g.transaction, p_product: g.product,
    p_period_end: g.periodEnd.toISOString(), p_active: g.active, p_environment: g.environment, p_metadata: g.metadata,
  });
  if (error) {
    if (/purchase_owned_by_other/.test(error.message)) throw new PurchaseOwnedError('This purchase belongs to another Screenplay Studio account');
    throw new Error(error.message);
  }
  return data as { pro: boolean; status: string; period_end: string };
}

/** Who owns a purchase we've seen before (for notifications that don't name the account). */
export async function purchaseOwner(admin: SupabaseClient, method: StoreMethod, transaction: string): Promise<string | null> {
  const { data } = await admin.rpc('sps_store_purchase_owner', { p_method: method, p_transaction: transaction });
  return (data as string | null) ?? null;
}

/** Store notifications are retried. Seen ones are skipped; one is marked only once it has been applied. */
export async function alreadyHandled(admin: SupabaseClient, id: string): Promise<boolean> {
  const { data } = await admin.from('store_notifications').select('id').eq('id', id).maybeSingle();
  return !!data;
}

export async function markHandled(admin: SupabaseClient, id: string, source: StoreMethod, kind: string) {
  const { error } = await admin.from('store_notifications').insert({ id, source, kind });
  if (error && error.code !== '23505') throw new Error(error.message);
}
