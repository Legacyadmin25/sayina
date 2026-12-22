/**
 * Capacitor native runtime detection helpers.
 * Safe to call during SSR (returns false / 'web' when window is undefined).
 */

export type AppPlatform = 'ios' | 'android' | 'web';

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function getPlatform(): AppPlatform {
  if (typeof window === 'undefined') return 'web';
  const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor;
  const platform = cap?.getPlatform?.();
  if (platform === 'ios' || platform === 'android') return platform;
  return 'web';
}

let nativeShellInitialized = false;

/**
 * Configure native status bar, splash screen, Android hardware back button,
 * and universal/app-link deep linking inside Capacitor shells.
 * Safe no-op on web and during SSR.
 */
export async function initNativeShell(): Promise<void> {
  if (nativeShellInitialized || !isNativeApp()) return;
  nativeShellInitialized = true;

  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: Style.Dark });
    if (getPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#141414' });
    }
  } catch {
    // StatusBar plugin optional / unavailable
  }

  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch {
    // SplashScreen plugin optional / unavailable
  }

  try {
    const { App } = await import('@capacitor/app');
    await App.addListener('backButton', ({ canGoBack }) => {
      const path = window.location.pathname;
      if (canGoBack && path !== '/' && path !== '/dashboard') {
        window.history.back();
      } else {
        App.exitApp();
      }
    });

    await App.addListener('appUrlOpen', ({ url }) => {
      if (!url) return;
      try {
        const parsed = new URL(url);
        if (parsed.hostname === 'sayina.co.za' || parsed.hostname === 'www.sayina.co.za') {
          window.location.href = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        }
      } catch {
        // Ignore malformed deep link URLs
      }
    });
  } catch {
    // App plugin optional / unavailable
  }
}
