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
