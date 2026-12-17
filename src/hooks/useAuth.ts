'use client';

import { useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { isLocalMode, getLocalUser, createLocalUser, isElectronMode, setLocalMode } from '@/lib/supabase/electron-client';
import { syncLocalProjectsToCloud } from '@/lib/sync-to-cloud';
import { useAuthStore } from '@/lib/stores';
import logger from '@/lib/logger';
import type { Profile } from '@/lib/types';

// Safety timeout — if auth init takes longer than this, force loading to false
// to prevent infinite loading screens.
const AUTH_INIT_TIMEOUT_MS = 8_000;

// Helper: race a promise against a timeout. Rejects on timeout.
// Accepts PromiseLike (e.g. Supabase PostgrestBuilder) as well as native Promises.
function withTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) =>
      timer = setTimeout(() => reject(new Error(`Timeout: ${label} took longer than ${ms}ms`)), ms)
    ),
  ]).finally(() => clearTimeout(timer));
}

export function useAuth() {
  const { user, loading, setUser, setLoading, setInitialized } = useAuthStore();

  useEffect(() => {
    // Use the store's `initialized` flag so that multiple components calling useAuth()
    // don't each run initAuth() independently (avoids race conditions & duplicate listeners).
    if (useAuthStore.getState().initialized) return;
    setInitialized(true);

    // ── Local mode (browser or Electron "use without account") ──
    if (isLocalMode()) {
      const localUser = getLocalUser() || createLocalUser();
      setUser(localUser);
      setLoading(false);
      return;
    }

    // ── Online / cloud mode ────────────────────────────────────
    const supabase = createClient();

    // Global safety timeout: force-clear loading if init hasn't completed.
    // This prevents permanent loading screens from hung network requests.
    const safetyTimer = setTimeout(() => {
      if (useAuthStore.getState().loading) {
        logger.warn('useAuth', 'Safety timeout reached — forcing loading to false');
        setLoading(false);
      }
    }, AUTH_INIT_TIMEOUT_MS);

    // If offline, skip all network calls — use session flag to keep user state
    if (!navigator.onLine) {
      const hasSession = sessionStorage.getItem('ss_session_active') === '1';
      if (hasSession) {
        // Restore cached profile so pages don't redirect to /auth/login
        try {
          const cached = sessionStorage.getItem('ss_cached_profile');
          if (cached) {
            const profile = JSON.parse(cached) as Profile;
            setUser(profile);
            // Apply accent color
            if (typeof document !== 'undefined' && profile.accent_color) {
              document.documentElement.setAttribute('data-accent', profile.accent_color);
            }
            if (typeof document !== 'undefined' && profile.ui_theme) {
              document.documentElement.setAttribute('data-theme', profile.ui_theme);
            }
          }
        } catch {}
      } else {
        setUser(null);
      }
      setLoading(false);
      clearTimeout(safetyTimer);
      return;
    }

    // A slow network is not a signed-out user. When a request times out but this
    // tab had a session, keep the cached profile instead of kicking to login.
    const restoreCachedProfile = (): boolean => {
      try {
        if (sessionStorage.getItem('ss_session_active') !== '1') return false;
        const cached = sessionStorage.getItem('ss_cached_profile');
        if (!cached) return false;
        setUser(JSON.parse(cached) as Profile);
        return true;
      } catch { return false; }
    };

    const initAuth = async () => {
      let hasSessionFlag = false;
      try {
        try { hasSessionFlag = !!sessionStorage.getItem('ss_session_active'); } catch {}

        // Always ask Supabase for the current user — auth cookies set by email
        // verification, OAuth callbacks, and magic links are valid even when
        // ss_session_active isn't yet in sessionStorage (the flag is only written
        // after the form-login or after onAuthStateChange fires, which hasn't
        // happened yet on the landing page after a callback redirect).
        // The stored session (read locally, no network) tells us who should be
        // signed in, so ask for their profile while Supabase confirms the
        // session instead of after: one round trip less before the app shows.
        // RLS means an invalid session simply gets no profile back.
        let localId: string | undefined;
        try { localId = (await supabase.auth.getSession()).data.session?.user?.id; } catch {}
        const earlyProfile = localId
          ? withTimeout(
              supabase.from('profiles').select('*').eq('id', localId).single() as PromiseLike<{ data: Profile | null; error: null }>,
              5_000,
              'fetchProfile'
            ).catch(() => null)
          : null;

        const { data: { user: authUser }, error: authError } = await withTimeout(
          supabase.auth.getUser() as PromiseLike<{ data: { user: { id: string; email?: string; user_metadata: Record<string, unknown> } | null }; error: { message: string } | null }>,
          6_000,
          'getUser'
        ).catch(() => ({ data: { user: null as null }, error: new Error('timeout') }));

        if (authError?.message === 'timeout' && restoreCachedProfile()) {
          return;
        }

        if (authError || !authUser) {
          // Truly no valid session — clean up any stale flag
          if (hasSessionFlag) {
            try { sessionStorage.removeItem('ss_session_active'); } catch {}
          }
          setUser(null);
          setLoading(false);
          return;
        }

        // Valid Supabase session — keep the flag in sync for future page loads
        try { sessionStorage.setItem('ss_session_active', '1'); } catch {}

        // Auth user exists — fetch profile (with timeout)
        const early = earlyProfile && localId === authUser.id ? await earlyProfile : null;
        const { data: profile } = early ?? await withTimeout(
          supabase.from('profiles').select('*').eq('id', authUser.id).single() as PromiseLike<{ data: Profile | null; error: null }>,
          5_000,
          'fetchProfile'
        );

        if (profile) {
          // last_seen is maintained by the middleware (throttled), not per page load.
          // Email lives in the auth account (profiles.email is private and may be empty)
          (profile as Profile).email = (profile as Profile).email || authUser.email || '';
          setUser(profile as Profile);
          // Cache profile in sessionStorage so offline reloads can restore it
          try { sessionStorage.setItem('ss_cached_profile', JSON.stringify(profile)); } catch {}
          // Apply global accent color from profile
          if (typeof document !== 'undefined' && (profile as Profile).accent_color) {
            document.documentElement.setAttribute('data-accent', (profile as Profile).accent_color!);
          }
          // Apply UI theme (soft pastels)
          if (typeof document !== 'undefined' && (profile as Profile).ui_theme) {
            document.documentElement.setAttribute('data-theme', (profile as Profile).ui_theme!);
          }

          // Sync any local-only projects to cloud (fire-and-forget)
          if (isElectronMode() || isLocalMode()) {
            syncLocalProjectsToCloud().then((count) => {
              if (count > 0) logger.info('useAuth', `Synced ${count} local projects to cloud`);
            }).catch((err) => logger.error('useAuth', 'Failed to sync local projects:', err));
            
            if (isElectronMode()) {
              import('@/lib/sync-to-cloud').then(m => m.syncDiskProjectsToCloud())
                .then((count) => {
                  if (count > 0) logger.info('useAuth', `Synced ${count} disk projects to cloud`);
                }).catch((err) => logger.error('useAuth', 'Failed to sync disk projects:', err));
            }
          }
        } else {
          // Profile missing — create minimal one from auth data
          const meta = authUser.user_metadata || {};
          const minimalProfile: Profile = {
            id: authUser.id,
            email: authUser.email || '',
            full_name: meta.full_name || meta.name || '',
            avatar_url: meta.avatar_url || meta.picture || '',
          } as Profile;

          // Try to insert the missing profile (fire-and-forget)
          Promise.resolve(supabase.from('profiles').upsert({
            id: authUser.id,
            email: authUser.email || '',
            full_name: minimalProfile.full_name,
            avatar_url: minimalProfile.avatar_url,
          })).catch((err) => logger.error('useAuth', 'Failed to create profile:', err));

          setUser(minimalProfile);
        }
      } catch (err) {
        logger.error('useAuth', 'Auth initialization error:', err);
        if (!restoreCachedProfile()) setUser(null);
      } finally {
        setLoading(false);
        clearTimeout(safetyTimer);
      }
    };

    initAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event: string, session: { user: { id: string; user_metadata: Record<string, unknown>; email?: string } } | null) => {
        if (event === 'INITIAL_SESSION') return; // Already handled above

        // When offline, Supabase token refresh fails and fires SIGNED_OUT.
        // Ignore it — the session cookies are still valid; we just can't
        // verify them right now.  The initAuth() above already handles the
        // offline case via navigator.onLine.
        if (event === 'SIGNED_OUT' && !navigator.onLine) {
          return;
        }

        if (event === 'SIGNED_OUT') {
          try { sessionStorage.removeItem('ss_session_active'); } catch {}
          setUser(null);
          setLoading(false);
          return;
        }

        // Supabase re-emits SIGNED_IN on every tab refocus and TOKEN_REFRESHED
        // hourly. For the user we already have loaded there is nothing new to
        // fetch — refetching here used to replace the profile object and make
        // open projects reload (and bounce to the dashboard on any hiccup).
        const current = useAuthStore.getState().user;
        if (
          session?.user && current?.id === session.user.id &&
          (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')
        ) {
          if (useAuthStore.getState().loading) setLoading(false);
          return;
        }

        if (session?.user) {
          if (isElectronMode()) {
            setLocalMode(false);
            localStorage.setItem('ss-cloud-connected', '1');
          }
          // Mark session active (covers email verification, OAuth callbacks)
          try { sessionStorage.setItem('ss_session_active', '1'); } catch {}
          try {
            const { data: profile } = await withTimeout(
              supabase.from('profiles').select('*').eq('id', session.user.id).single() as PromiseLike<{ data: Profile | null; error: null }>,
              5_000,
              'onAuthChange:fetchProfile'
            );
            if (profile) {
              (profile as Profile).email = (profile as Profile).email || session.user.email || '';
              setUser(profile as Profile);
              try { sessionStorage.setItem('ss_cached_profile', JSON.stringify(profile)); } catch {}
              if (typeof document !== 'undefined' && (profile as Profile).accent_color) {
                document.documentElement.setAttribute('data-accent', (profile as Profile).accent_color!);
              }
            } else {
              // OAuth user with no profile yet — create one
              const meta = session.user.user_metadata || {};
              const newProfile: Profile = {
                id: session.user.id,
                email: session.user.email || '',
                full_name: meta.full_name || meta.name || '',
                avatar_url: meta.avatar_url || meta.picture || '',
              } as Profile;
              Promise.resolve(supabase.from('profiles').upsert({
                id: session.user.id,
                email: session.user.email || '',
                full_name: newProfile.full_name,
                avatar_url: newProfile.avatar_url,
              })).catch((err) => logger.error('useAuth', 'Failed to create profile:', err));
              setUser(newProfile);
            }
          } catch {
            // Keep existing user state on error
          }
          // Always ensure loading is cleared after handling auth state change
          setLoading(false);
        }
      }
    );

    return () => {
      subscription.unsubscribe();
      clearTimeout(safetyTimer);
    };
  }, []);

  return { user, loading };
}
