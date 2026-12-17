'use client';

import { useEffect } from 'react';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import { setConfirmHandler } from '@/lib/confirm';

/**
 * Mounted once in Providers. Lets any code call `askConfirm()` and get the
 * studio's own dialog (keyboard friendly, themed, not blocking the tab)
 * instead of the browser's grey confirm box.
 */
export function ConfirmHost() {
  const { confirm, ConfirmDialog } = useConfirmDialog();
  useEffect(() => {
    setConfirmHandler(confirm);
    return () => setConfirmHandler(null);
  }, [confirm]);
  return <ConfirmDialog />;
}
