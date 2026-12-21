import Head from 'next/head';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch(`${API}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Something went wrong. Please try again.');
      } else {
        setSubmitted(true);
      }
    } catch {
      setError('Network error. Please try again or email info@sayina.co.za');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Head>
        <title>Forgot Password | Sayina</title>
        <meta name="description" content="Reset your Sayina account password." />
      </Head>

      <div className="min-h-screen bg-gradient-to-b from-primary-50 to-white flex flex-col justify-center py-12 px-4 sm:px-6">
        <div className="flex justify-center mb-8">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/sayina-logo.png" alt="Sayina" width={48} height={48} className="rounded-full" />
            <span className="text-2xl font-bold text-secondary-900">Sayina</span>
          </Link>
        </div>

        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <h1 className="text-3xl font-bold text-center text-secondary-900 mb-1">Reset your password</h1>
          <p className="text-center text-sm text-secondary-600 mb-8">
            Enter your email and we will send you a 6-digit verification code.
          </p>

          <div className="bg-white rounded-2xl shadow-lg border border-secondary-100 p-8">
            {submitted ? (
              <div className="text-center py-4 space-y-4">
                <div className="w-14 h-14 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto">
                  <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                </div>
                <div className="text-green-700 font-semibold text-lg">Check your email</div>
                <p className="text-secondary-600 text-sm">
                  If <strong>{email}</strong> is registered, a 6-digit password reset code has been sent to your inbox.
                </p>
                <Link
                  href={`/auth/reset-password?email=${encodeURIComponent(email.trim())}`}
                  className="inline-block w-full bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] py-2.5 rounded-lg font-semibold text-sm transition-colors"
                >
                  Enter Reset Code
                </Link>
                <div>
                  <Link href="/auth/login" className="text-sm text-secondary-500 hover:underline">
                    Back to sign in
                  </Link>
                </div>
              </div>
            ) : (
              <>
                {error && (
                  <div className="mb-5 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
                    {error}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-5">
                  <div>
                    <label htmlFor="email" className="block text-sm font-medium text-secondary-700 mb-1">
                      Email address
                    </label>
                    <input
                      id="email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.co.za"
                      className="w-full border border-secondary-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832] focus:border-transparent"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] py-3 rounded-lg font-semibold transition-colors disabled:opacity-60"
                  >
                    {loading ? 'Sending code...' : 'Send Reset Code'}
                  </button>
                </form>

                <div className="mt-6 text-center">
                  <Link href="/auth/login" className="text-sm text-secondary-500 hover:text-secondary-700">
                    &larr; Back to sign in
                  </Link>
                </div>
              </>
            )}
          </div>

          <p className="mt-6 text-center text-xs text-secondary-400">
            ECT Act Compliant · POPIA Compliant · South African e-signature platform
          </p>
        </div>
      </div>
    </>
  );
}
