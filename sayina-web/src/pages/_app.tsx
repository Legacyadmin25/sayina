import '@/app/globals.css';
import type { AppProps } from 'next/app';
import Head from 'next/head';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import ToastProvider from '@/components/ui/ToastProvider';
import OfflineIndicator from '@/components/pwa/OfflineIndicator';
import InstallPrompt from '@/components/pwa/InstallPrompt';
import { initSyncListener } from '@/utils/syncManager';
import { initNativeShell } from '@/lib/capacitor';

export default function App({ Component, pageProps }: AppProps) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000, // 1 minute
        retry: 1,
      },
    },
  }));

  // Initialize sync listener for offline operations
  useEffect(() => {
    // Only run in browser environment
    if (typeof window !== 'undefined') {
      // Initialize the sync listener to handle background sync operations
      initSyncListener();
      // Configure native Capacitor shell (status bar, splash, back button, deep links)
      void initNativeShell();
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <Head>
        <meta key="og:type" property="og:type" content="website" />
        <meta key="og:site_name" property="og:site_name" content="Sayina" />
        <meta key="og:url" property="og:url" content="https://www.sayina.co.za" />
        <meta key="og:title" property="og:title" content="Sayina — South African E-Signature Platform" />
        <meta
          key="og:description"
          property="og:description"
          content="Get documents signed in minutes, not days. ECT Act & POPIA compliant e-signatures billed in Rands via PayFast, with WhatsApp sharing & SMS OTP."
        />
        <meta key="og:image" property="og:image" content="https://www.sayina.co.za/og-image.png" />
        <meta key="og:image:secure_url" property="og:image:secure_url" content="https://www.sayina.co.za/og-image.png" />
        <meta key="og:image:type" property="og:image:type" content="image/png" />
        <meta key="og:image:width" property="og:image:width" content="1200" />
        <meta key="og:image:height" property="og:image:height" content="630" />
        <meta key="og:image:alt" property="og:image:alt" content="Sayina — Proudly South African E-Signature Platform" />
        <meta key="twitter:card" name="twitter:card" content="summary_large_image" />
        <meta key="twitter:title" name="twitter:title" content="Sayina — South African E-Signature Platform" />
        <meta
          key="twitter:description"
          name="twitter:description"
          content="Get documents signed in minutes, not days. ECT Act & POPIA compliant e-signatures billed in Rands via PayFast."
        />
        <meta key="twitter:image" name="twitter:image" content="https://www.sayina.co.za/og-image.png" />
      </Head>
      <div className="relative">
        {/* Fixed position container for offline indicator */}
        <div className="fixed top-2 right-2 z-50">
          <OfflineIndicator />
        </div>
        
        {/* Install prompt will show conditionally based on internal logic */}
        <div className="fixed bottom-4 left-4 right-4 z-50 max-w-md mx-auto">
          <InstallPrompt />
        </div>
        
        <ToastProvider />
        <Component {...pageProps} />
      </div>
    </QueryClientProvider>
  );
}
