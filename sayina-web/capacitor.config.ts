/**
 * Capacitor Hybrid App Configuration (Android & iOS)
 *
 * Wraps the production Sayina Next.js web app (sayina-web) as a native
 * Android (Google Play) and iOS (App Store) app.
 * See docs/CAPACITOR_STORE_LAUNCH.md for build and store submission steps.
 */

interface CapacitorConfigLocal {
  appId: string;
  appName: string;
  webDir: string;
  server?: {
    url?: string;
    cleartext?: boolean;
    androidScheme?: 'https' | 'http';
    allowNavigation?: string[];
  };
  ios?: {
    scheme?: string;
    contentInset?: 'automatic' | 'scrollableAxes' | 'never' | 'always';
  };
  android?: {
    allowMixedContent?: boolean;
    backgroundColor?: string;
  };
  plugins?: Record<string, Record<string, unknown>>;
}

const config: CapacitorConfigLocal = {
  appId: 'za.co.sayina.app',
  appName: 'Sayina',
  webDir: 'capacitor-web',
  server: {
    url: process.env.CAPACITOR_SERVER_URL || 'https://www.sayina.co.za',
    cleartext: false,
    androidScheme: 'https',
    allowNavigation: ['sayina.co.za', 'www.sayina.co.za', '*.sayina.co.za'],
  },
  ios: {
    scheme: 'Sayina',
    contentInset: 'automatic',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#141414',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#141414',
      androidSplashResourceName: 'splash',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#141414',
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
