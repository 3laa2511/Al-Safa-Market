import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const PWAInstallButton: React.FC = () => {
  const { t, dir } = usePreferences();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent;
    const iosDevice = /iphone|ipad|ipod/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
    setIsIOS(iosDevice && !standalone);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setIosGuideOpen(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (isInstalled || (!deferredPrompt && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return;
    }
    if (isIOS) {
      setIosGuideOpen(true);
    }
  };

  const label = deferredPrompt ? t.pwa.installBtn : t.pwa.installIosBtn;

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={handleClick}
        aria-label={label}
        title={label}
        className="h-9 sm:h-10 px-2 sm:px-3 rounded-xl border border-black/10 dark:border-white/15 bg-[#F6F7F4] dark:bg-[#1C222B] text-[#14171A] dark:text-[#F4F5F7] hover:border-[#F97316] text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        {isIOS && !deferredPrompt ? (
          <Share className="w-4 h-4 shrink-0 text-[#F97316]" />
        ) : (
          <Download className="w-4 h-4 shrink-0 text-[#F97316]" />
        )}
        <span className="hidden md:inline">{label}</span>
      </button>

      {iosGuideOpen && (
        <div
          dir={dir}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-ios-guide-title"
          onClick={() => setIosGuideOpen(false)}
        >
          <div
            className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-black/10 dark:border-white/10 max-w-sm w-full rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-black/10 dark:border-white/10">
              <h3 id="pwa-ios-guide-title" className="font-display font-bold text-base">
                {t.pwa.iosModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setIosGuideOpen(false)}
                aria-label={t.common.close}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#687078] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm leading-relaxed text-[#687078] dark:text-[#9CA3AF]">
              <p className="text-[#14171A] dark:text-[#F4F5F7] font-medium">{t.pwa.iosStep1}</p>
              <p className="text-[#14171A] dark:text-[#F4F5F7] font-medium">{t.pwa.iosStep2}</p>
            </div>
            <button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              className="w-full min-h-[42px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold cursor-pointer"
            >
              {t.common.close}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
