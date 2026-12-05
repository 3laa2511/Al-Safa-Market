import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';

export const OfflineIndicator: React.FC = () => {
  const { t } = usePreferences();
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      data-testid="offline-indicator"
      className="fixed bottom-20 start-4 z-40 max-w-sm px-3.5 py-2.5 rounded-xl bg-[#14181E] text-white border border-amber-500/40 shadow-xl flex items-center gap-2.5 text-xs font-semibold"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>{t.pwa.offlineBanner}</span>
    </div>
  );
};
