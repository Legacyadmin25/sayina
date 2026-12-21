import Head from 'next/head';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';

const API = process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1';
const PASSWORD_REGEX = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[!@#$%^&*]).{8,}$/;

export default function ResetPassword() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (typeof router.query.email === 'string') {
      setEmail(router.query.email);
    }
  }, [router.query.email]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!email.trim() || !otp.trim()) {
      setError('Email and 6-digit verification code are required.');
      return;
    }
    if (!PASSWORD_REGEX.test(password)) {
      setError('Password must be 8+ characters with uppercase, lowercase, a number, and a special character (!@#$%^&*).');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          otp: otp.trim(),
          password,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Invalid or expired reset code.');
        return;
      }
      toast.success('Password reset successfully! Please sign in.');
      router.push('/auth/login');
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Head>
        <title>Set New Password | Sayina</title>
      </Head>

      <div className="min-h-screen bg-gradient-to-b from-primary-50 to-white flex flex-col justify-center py-12 px-4 sm:px-6">
        <div className="flex justify-center mb-8">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/sayina-logo.png" alt="Sayina" width={48} height={48} className="rounded-full" />
            <span className="text-2xl font-bold text-secondary-900">Sayina</span>
          </Link>
        </div>

        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <h1 className="text-3xl font-bold text-center text-secondary-900 mb-1">Set a new password</h1>
          <p className="text-center text-sm text-secondary-600 mb-8">
            Enter the 6-digit code sent to your email and choose a strong password.
          </p>

          <div className="bg-white rounded-2xl shadow-lg border border-secondary-100 p-8">
            {error && (
              <div className="mb-5 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium text-secondary-700 mb-1">Email</label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full border border-secondary-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
                />
              </div>

              <div>
                <label htmlFor="reset-otp" className="block text-sm font-medium text-secondary-700 mb-1">6-Digit Code</label>
                <input
                  id="reset-otp"
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full border border-secondary-300 rounded-lg px-3 py-2.5 text-center font-mono tracking-widest text-base focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
                />
              </div>

              <div>
                <label htmlFor="reset-password" className="block text-sm font-medium text-secondary-700 mb-1">New Password</label>
                <input
                  id="reset-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full border border-secondary-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
                />
                <p className="text-xs text-secondary-400 mt-1">
                  Min 8 chars, uppercase, lowercase, number, and special character (!@#$%^&*).
                </p>
              </div>

              <div>
                <label htmlFor="reset-confirm" className="block text-sm font-medium text-secondary-700 mb-1">Confirm New Password</label>
                <input
                  id="reset-confirm"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full border border-secondary-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] py-3 rounded-lg font-semibold transition-colors disabled:opacity-60"
              >
                {loading ? 'Updating password...' : 'Reset Password'}
              </button>
            </form>

            <div className="mt-6 text-center text-sm text-secondary-500">
              <Link href="/auth/forgot-password" className="hover:underline">Request a new code</Link>
              {' · '}
              <Link href="/auth/login" className="hover:underline">Back to sign in</Link>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
