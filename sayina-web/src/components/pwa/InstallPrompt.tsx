import React, { useState, useEffect } from 'react';
import { isNativeApp } from '@/lib/capacitor';
import { Card } from '@/components/ui/Card';

interface InstallPromptProps {
  className?: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * InstallPrompt shows a clean install banner ONLY when the user can actually
 * act on it:
 * - Desktop: only once the browser's `beforeinstallprompt` event is captured
 * - Android / Huawei: working "Install App" button when event captured,
 *   otherwise accurate browser menu fallback instructions
 * - iOS: accurate Safari Share -> "Add to Home Screen" instructions
 */
const InstallPrompt: React.FC<InstallPromptProps> = ({ className = '' }) => {
  const [showPrompt, setShowPrompt] = useState(false);
  const [platform, setPlatform] = useState<'ios' | 'android' | 'huawei' | 'desktop' | null>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  const dismissPrompt = () => {
    setShowPrompt(false);
    try {
      localStorage.setItem('pwaPromptDismissed', Date.now().toString());
    } catch (_) {}
  };

  const installPwa = async () => {
    if (!installEvent) return;
    try {
      await installEvent.prompt();
      const { outcome } = await installEvent.userChoice;
      if (outcome === 'accepted') {
        setShowPrompt(false);
        setInstallEvent(null);
      }
    } catch (_) {}
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Never show inside native Capacitor apps or already-installed PWAs
    if (isNativeApp()) return;
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isStandalone) return;

    // Respect 30-day dismissal window
    try {
      const lastDismissed = localStorage.getItem('pwaPromptDismissed');
      if (lastDismissed) {
        const thirtyDaysInMs = 30 * 24 * 60 * 60 * 1000;
        if (Date.now() - parseInt(lastDismissed, 10) < thirtyDaysInMs) {
          return;
        }
      }
    } catch (_) {}

    const userAgent = navigator.userAgent.toLowerCase();
    let detected: 'ios' | 'android' | 'huawei' | 'desktop' = 'desktop';
    if (/iphone|ipad|ipod/.test(userAgent)) {
      detected = 'ios';
    } else if (/huawei/.test(userAgent)) {
      detected = 'huawei';
    } else if (/android/.test(userAgent)) {
      detected = 'android';
    }
    setPlatform(detected);

    // Show immediately only on mobile platforms that have manual menu instructions
    if (detected === 'ios' || detected === 'android' || detected === 'huawei') {
      setShowPrompt(true);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
      setShowPrompt(true);
    };

    const handleAppInstalled = () => {
      setShowPrompt(false);
      setInstallEvent(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (!showPrompt || !platform) {
    return null;
  }

  return (
    <Card className={`p-4 relative border border-[#D4A832]/40 bg-white shadow-lg max-w-sm ${className}`}>
      <button
        type="button"
        className="absolute top-2 right-2 p-1 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
        onClick={dismissPrompt}
        aria-label="Close install prompt"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
          <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div className="flex items-start gap-3 pr-5">
        <img src="/sayina-logo.png" alt="Sayina" className="w-11 h-11 rounded-full shrink-0" />

        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-bold text-gray-900 mb-1">
            Install Sayina App
          </h4>

          {installEvent ? (
            <p className="text-xs text-gray-600 mb-3 leading-relaxed">
              Add Sayina to your {platform === 'desktop' ? 'desktop' : 'home screen'} for faster, app-like access.
            </p>
          ) : platform === 'ios' ? (
            <p className="text-xs text-gray-600 mb-2 leading-relaxed">
              Tap the <strong>Share</strong> icon in Safari, then choose <strong>Add to Home Screen</strong> for faster, app-like access.
            </p>
          ) : (
            <p className="text-xs text-gray-600 mb-2 leading-relaxed">
              Tap your browser menu (<strong>⋮</strong>) and choose <strong>Install app</strong> or <strong>Add to Home screen</strong> for faster, app-like access.
            </p>
          )}

          <div className="flex items-center gap-2">
            {installEvent && (
              <button
                type="button"
                onClick={installPwa}
                className="px-3 py-1.5 rounded-lg bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] text-xs font-bold transition-colors cursor-pointer"
              >
                Install App
              </button>
            )}
            <button
              type="button"
              onClick={dismissPrompt}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
};

export default InstallPrompt;
