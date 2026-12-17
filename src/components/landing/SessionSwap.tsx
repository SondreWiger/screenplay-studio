'use client';

import { useEffect, useState, type ReactNode } from 'react';

// The landing page is static (cached at the edge), so it can't ask Supabase who
// is signed in. The server HTML is the signed-out version, which is what search
// engines and new visitors get; after load, a browser holding a Supabase
// session cookie swaps in the signed-in version. No network call either way.
function hasSession() {
  return document.cookie.split(';').some((c) => /^\s*sb-[^=]*-auth-token(\.\d+)?=/.test(c));
}

export function SessionSwap({ signedIn, signedOut }: { signedIn: ReactNode; signedOut: ReactNode }) {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(hasSession()), []);
  return <>{on ? signedIn : signedOut}</>;
}
