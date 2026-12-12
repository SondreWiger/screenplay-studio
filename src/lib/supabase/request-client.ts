import { createClient } from '@supabase/supabase-js';
import type { NextRequest } from 'next/server';
import { createServerSupabaseClient } from './server';

/**
 * The web app is signed in with cookies; the iPhone, iPad and Android apps send
 * their access token as `Authorization: Bearer …`. Either identifies the user,
 * and row-level security applies as that user.
 */
export function supabaseForRequest(req: NextRequest) {
  const header = req.headers.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return { supabase: createServerSupabaseClient(), token: undefined };
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { supabase, token };
}
