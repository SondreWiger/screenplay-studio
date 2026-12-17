'use client';

import { Suspense, useEffect } from 'react';
import { Toaster } from 'sonner';
import { ToastContainer } from '@/components/ui';
import { ServiceWorkerRegistration } from '@/components/ServiceWorkerRegistration';
import { CommandPaletteProvider } from '@/components/ui/CommandPalette';
import { TranslationProvider } from '@/components/TranslationProvider';
import { ThemeEditor } from '@/components/ThemeEditor';
import { ConnectionToast } from '@/components/ConnectionToast';
import { ElectronShell } from '@/components/ElectronShell';
import { GlobalPollPopup } from '@/components/GlobalPollPopup';
import { GlobalDonationPopup } from '@/components/GlobalDonationPopup';
import { useThemeStore } from '@/lib/stores';
import { ConfirmHost } from '@/components/ConfirmHost';

function ThemeLoader() {
  const loadSaved = useThemeStore((s) => s.loadSaved);
  useEffect(() => { 
    loadSaved(); 
    try {
      let accent = null;
      let uiTheme = null;
      if (typeof window !== 'undefined' && (window as any).electron?.getPreferenceSync) {
        accent = (window as any).electron.getPreferenceSync('ss-accent-color');
        uiTheme = (window as any).electron.getPreferenceSync('ss-ui-theme');
      }
      if (!accent) accent = localStorage.getItem('ss-accent-color');
      if (!uiTheme) uiTheme = localStorage.getItem('ss-ui-theme');
      
      if (accent) document.documentElement.setAttribute('data-accent', accent);
      if (uiTheme) document.documentElement.setAttribute('data-theme', uiTheme);
    } catch {}
  }, [loadSaved]);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ThemeLoader />
      {/* Defer Service Worker registration to not block initial render */}
      <Suspense fallback={null}>
        <ServiceWorkerRegistration />
      </Suspense>
      <Suspense fallback={null}>
        <ElectronShell />
      </Suspense>
      <TranslationProvider>
        <CommandPaletteProvider>
          {children}
        </CommandPaletteProvider>
      </TranslationProvider>
      {/* Defer heavy UI components to not block initial render */}
      <Suspense fallback={null}>
        <ThemeEditor />
      </Suspense>
      <Suspense fallback={null}>
        <ConnectionToast />
      </Suspense>
      <Suspense fallback={null}>
        <GlobalPollPopup />
      </Suspense>
      <Suspense fallback={null}>
        <GlobalDonationPopup />
      </Suspense>
      <ConfirmHost />
      <ToastContainer />
      <Toaster position="bottom-right" theme="dark" richColors />
    </>
  );
}
