import { Html, Head, Main, NextScript } from 'next/document';

export default function Document() {
  return (
    <Html lang="en">
      <Head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="application-name" content="Sayina E-Signature" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Sayina" />
        <meta name="description" content="Legally compliant South African e-signature platform" />
        <meta name="theme-color" content="#D4A832" />

        <link rel="apple-touch-icon" href="/sayina-logo.png?v=2" />
        <link rel="icon" type="image/png" href="/sayina-logo.png?v=2" />

        {/* UI sans font (Inter) + handwriting & calligraphic signature fonts */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Allura&family=Caveat:wght@600&family=Dancing+Script:wght@600&family=Great+Vibes&family=Pacifico&family=Sacramento&display=swap"
          rel="stylesheet"
        />
      </Head>
      <body className="font-sans antialiased bg-gray-50 text-secondary-900">
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
