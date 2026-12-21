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

        <link rel="apple-touch-icon" href="/sayina-logo.png" />
        <link rel="icon" type="image/png" href="/sayina-logo.png" />
      </Head>
      <body className="bg-gray-50 text-secondary-900">
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
