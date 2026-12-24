import { useState, useEffect, FormEvent } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { getPublicForm, startPublicForm, PublicFormInfo } from '@/lib/api/api';

const SITE_URL = 'https://www.sayina.co.za';

export default function PublicFormPage() {
  const router = useRouter();
  const slug = typeof router.query.slug === 'string' ? router.query.slug : '';
  const isEmbed = router.query.embed === '1';

  const [form, setForm] = useState<PublicFormInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!router.isReady || !slug) return;
    let active = true;
    setLoading(true);
    setError(null);

    getPublicForm(slug)
      .then((data) => {
        if (active) setForm(data);
      })
      .catch((err: any) => {
        if (active) setError(err?.message || 'This form is not available or has been disabled.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router.isReady, slug]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();

    if (trimmedName.length < 2) {
      setSubmitError('Please enter your full name.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setSubmitError('Please enter a valid email address.');
      return;
    }
    if (form?.require_otp && !trimmedPhone) {
      setSubmitError('A mobile number is required for OTP verification on this form.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await startPublicForm(slug, {
        name: trimmedName,
        email: trimmedEmail,
        phone: trimmedPhone || undefined,
      });

      const targetPath = `/sign/${result.signing_token}`;
      if (isEmbed && typeof window !== 'undefined' && window.top && window.top !== window.self) {
        try {
          window.top.location.href = `${window.location.origin}${targetPath}`;
          return;
        } catch {
          // Cross-origin iframe fallback: navigate within frame
        }
      }
      await router.push(targetPath);
    } catch (err: any) {
      setSubmitError(err?.message || 'Could not start signing session. Please try again.');
      setSubmitting(false);
    }
  };

  const pageTitle = form ? `${form.title} | Sayina` : 'Signable Form | Sayina';
  const pageDesc =
    form?.intro ||
    form?.description ||
    'Complete and sign this secure South African electronic document with Sayina — ECT Act & POPIA compliant.';
  const canonicalUrl = slug ? `${SITE_URL}/f/${encodeURIComponent(slug)}` : SITE_URL;

  return (
    <>
      <Head>
        <title>{pageTitle}</title>
        <meta name="description" content={pageDesc} />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={canonicalUrl} />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={pageDesc} />
        <meta property="og:image" content={`${SITE_URL}/og-image.png`} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={pageTitle} />
        <meta name="twitter:description" content={pageDesc} />
        <meta name="twitter:image" content={`${SITE_URL}/og-image.png`} />
      </Head>

      <div className={`min-h-screen flex flex-col ${isEmbed ? 'bg-white' : 'bg-[#F6F5F1]'}`}>
        {/* Top Charcoal & Gold Brand Header */}
        <header className={`bg-[#141414] border-b border-[#D4A832]/30 ${isEmbed ? 'px-4 py-3' : 'px-6 py-4'}`}>
          <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
            <Link href={isEmbed ? '#' : '/'} className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/sayina-logo.png"
                alt="Sayina"
                className={isEmbed ? 'h-7 w-7 rounded' : 'h-8 w-8 rounded'}
              />
              <span className="text-white font-bold tracking-tight text-base">Sayina</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#D4A832] bg-[#D4A832]/10 border border-[#D4A832]/25 px-2.5 py-1 rounded-full">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              ECT Act &amp; POPIA
            </span>
          </div>
        </header>

        {/* Main Content */}
        <main className={`flex-1 flex items-start justify-center ${isEmbed ? 'p-4' : 'px-4 py-10 sm:py-14'}`}>
          <div className="w-full max-w-xl">
            {loading ? (
              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 animate-pulse space-y-4">
                <div className="h-4 w-32 bg-gray-200 rounded" />
                <div className="h-7 w-3/4 bg-gray-200 rounded" />
                <div className="h-4 w-full bg-gray-100 rounded" />
                <div className="pt-4 space-y-3">
                  <div className="h-10 w-full bg-gray-100 rounded-lg" />
                  <div className="h-10 w-full bg-gray-100 rounded-lg" />
                  <div className="h-10 w-full bg-gray-100 rounded-lg" />
                  <div className="h-12 w-full bg-gray-200 rounded-lg mt-2" />
                </div>
              </div>
            ) : error || !form ? (
              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 text-center">
                <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
                  <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <h1 className="text-xl font-bold text-[#141414] mb-2">Form Unavailable</h1>
                <p className="text-sm text-gray-500 max-w-sm mx-auto mb-6">
                  {error || 'This signable form link is no longer active or does not exist.'}
                </p>
                {!isEmbed && (
                  <Link
                    href="/"
                    className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-[#141414] text-white text-sm font-semibold hover:bg-black transition-colors"
                  >
                    Go to Sayina
                  </Link>
                )}
              </div>
            ) : (
              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
                <div className="h-1.5 bg-gradient-to-r from-[#141414] via-[#D4A832] to-[#141414]" />

                <div className="p-6 sm:p-8">
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#F6F5F1] text-[#141414] text-xs font-semibold border border-gray-200">
                      Published by {form.org_name}
                    </span>
                    {form.require_otp && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 text-xs font-semibold border border-amber-200">
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                        OTP Verification Required
                      </span>
                    )}
                  </div>

                  <h1 className="text-2xl font-bold text-[#141414] leading-snug">{form.title}</h1>
                  {(form.intro || form.description) && (
                    <p className="text-sm text-gray-600 mt-2 leading-relaxed whitespace-pre-line">
                      {form.intro || form.description}
                    </p>
                  )}

                  <div className="mt-4 flex items-center gap-2 text-xs text-gray-500 bg-[#F9F8F5] border border-gray-200/80 rounded-lg px-3 py-2">
                    <svg className="w-4 h-4 text-[#D4A832] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <span className="truncate">
                      Document: <strong className="text-gray-700 font-medium">{form.file_name}</strong>
                    </span>
                  </div>

                  <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                    <div>
                      <label htmlFor="public-form-name" className="block text-sm font-medium text-gray-800 mb-1">
                        Full Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="public-form-name"
                        type="text"
                        required
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Thabo Mokoena"
                        className="w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4A832] focus:border-[#D4A832]"
                      />
                    </div>

                    <div>
                      <label htmlFor="public-form-email" className="block text-sm font-medium text-gray-800 mb-1">
                        Email Address <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="public-form-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="e.g. thabo@company.co.za"
                        className="w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4A832] focus:border-[#D4A832]"
                      />
                      <p className="text-[11px] text-gray-400 mt-1">
                        Your signed PDF copy and Certificate of Completion will be sent here.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="public-form-phone" className="block text-sm font-medium text-gray-800 mb-1">
                        Mobile Number{' '}
                        {form.require_otp ? (
                          <span className="text-red-500">*</span>
                        ) : (
                          <span className="text-gray-400 font-normal">(optional)</span>
                        )}
                      </label>
                      <input
                        id="public-form-phone"
                        type="tel"
                        required={form.require_otp}
                        autoComplete="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="e.g. 082 123 4567"
                        className="w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4A832] focus:border-[#D4A832]"
                      />
                    </div>

                    {submitError && (
                      <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                        {submitError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold py-3 px-4 rounded-xl text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2 shadow-sm"
                    >
                      {submitting ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-2 border-[#141414] border-t-transparent" />
                          Preparing your document...
                        </>
                      ) : (
                        'Continue to Fill & Sign →'
                      )}
                    </button>

                    <p className="text-[11px] text-gray-400 text-center leading-relaxed pt-1">
                      By continuing, you agree to complete and sign this document electronically in accordance with
                      South Africa&apos;s ECT Act 25 of 2002. No account is required.
                    </p>
                  </form>
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Subtle viral footer */}
        <footer className="py-5 px-4 text-center text-xs text-gray-500">
          <a
            href={SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 hover:text-[#141414] transition-colors"
          >
            <span>Powered by</span>
            <strong className="text-[#141414] font-bold">Sayina</strong>
            <span>— Create your own signable forms</span>
          </a>
        </footer>
      </div>
    </>
  );
}
