import React, { useState } from 'react';
import { WifiOff, DownloadCloud, X } from 'lucide-react';
import { usePWA } from '../../hooks/usePWA';

const INSTALL_DISMISSED_KEY = 'moa-ats:install-banner-dismissed';

export const OfflineBanner: React.FC = () => {
  const { isOnline, isInstallable, installPWA } = usePWA();
  // Closed once, the install offer stays closed on this device (the browser menu can still install the app)
  const [installHidden, setInstallHidden] = useState(() => {
    try {
      return localStorage.getItem(INSTALL_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const hideInstall = () => {
    setInstallHidden(true);
    try {
      localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    } catch {
      /* private mode: hidden until the page reloads */
    }
  };

  return (
    <>
      {!isOnline && (
        <div className="bg-amber-600/90 text-amber-50 px-4 py-2 text-xs md:text-sm font-medium flex items-center justify-center gap-2 shadow-inner">
          <WifiOff className="w-4 h-4 animate-pulse" />
          <span>You are currently <strong>Offline</strong>. MoA-ATS PWA is serving cached asset records.</span>
        </div>
      )}

      {isInstallable && !installHidden && (
        <div className="bg-moa-green-deep text-emerald-50 px-4 py-1.5 text-xs md:text-[13px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <DownloadCloud className="w-4 h-4 shrink-0 text-emerald-200" />
            <span className="truncate sm:whitespace-normal">Install MoA-ATS on this device to use it offline in the field</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={installPWA}
              className="px-3 py-1 bg-white hover:bg-emerald-50 text-moa-green-deep font-semibold rounded-[3px] text-xs transition-colors cursor-pointer"
            >
              Install
            </button>
            <button
              type="button"
              onClick={hideInstall}
              aria-label="Close the install offer"
              title="Don't show this again"
              className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] text-emerald-100 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
