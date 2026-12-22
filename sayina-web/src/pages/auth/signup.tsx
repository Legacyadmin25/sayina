import Head from 'next/head';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/router';

function normalizeSaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('27') && digits.length === 11) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) return digits.slice(1);
  return digits;
}

export default function Signup() {
  const router = useRouter();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    organization: '',
    phone: '',
    promoCode: '',
    acceptTerms: false,
    marketingConsent: false,
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const passwordChecks = {
    length: form.password.length >= 8,
    upper: /[A-Z]/.test(form.password),
    lower: /[a-z]/.test(form.password),
    numSym: /\d/.test(form.password) && /[!@#$%^&*]/.test(form.password),
  };
  const passwordValid =
    passwordChecks.length &&
    passwordChecks.upper &&
    passwordChecks.lower &&
    passwordChecks.numSym;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type, checked } = e.target;
    setForm((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.fullName.trim()) e.fullName = 'Full name is required';
    if (!form.email.trim()) e.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(form.email)) e.email = 'Enter a valid email address';
    if (!passwordValid) e.password = 'Please meet all password requirements below';

    const localPhone = normalizeSaPhone(form.phone);
    if (!localPhone) e.phone = 'Cell number is required';
    else if (localPhone.length !== 9) e.phone = 'Enter a valid SA cell number (e.g. 078 980 9050)';

    if (!form.acceptTerms) e.acceptTerms = 'You must accept the terms to continue';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setIsLoading(true);

    const normalizedPhone = normalizeSaPhone(form.phone);

    try {
      const res = await fetch('/api/v1/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.fullName.trim(),
          email: form.email.trim(),
          password: form.password,
          organization: form.organization.trim(),
          phone: normalizedPhone,
          marketing_consent: form.marketingConsent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Signup failed');

      if (typeof window !== 'undefined') {
        localStorage.setItem('sayina_user_name', form.fullName.trim());
        localStorage.setItem('sayina_user_email', form.email.trim());
        if (data.data?.token) localStorage.setItem('sayina_temp_token', data.data.token);
        if (form.promoCode.trim()) {
          localStorage.setItem('sayina_pending_promo', form.promoCode.trim().toUpperCase());
        }
      }
      router.push(
        '/auth/verify-otp?email=' +
          encodeURIComponent(form.email.trim()) +
          '&name=' +
          encodeURIComponent(form.fullName.trim())
      );
    } catch (err: any) {
      setErrors((prev) => ({ ...prev, form: err.message || 'Something went wrong. Please try again.' }));
    } finally {
      setIsLoading(false);
    }
  };

  const inputClass = (field: string) =>
    `w-full border rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832] focus:border-transparent ${
      errors[field] ? 'border-red-400' : 'border-secondary-300'
    }`;

  return (
    <>
      <Head>
        <title>Create Free Account | Sayina</title>
        <meta name="description" content="Create your free Sayina e-signature account — 5 free documents per month." />
      </Head>

      <div className="min-h-screen bg-[#141414] py-10 px-4 sm:px-6 flex flex-col justify-center">
        {/* Logo */}
        <div className="flex justify-center mb-5">
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/sayina-logo.png" alt="Sayina" width={44} height={44} className="rounded-full" />
            <span className="text-2xl font-bold text-white tracking-wide">Sayina</span>
          </Link>
        </div>

        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <h1 className="text-3xl font-bold text-center text-white mb-1">Start signing free</h1>
          <p className="text-center text-sm text-gray-400 mb-5">
            Already have an account?{' '}
            <Link href="/auth/login" className="font-semibold text-[#D4A832] hover:underline">
              Sign in
            </Link>
          </p>

          <div className="bg-white rounded-2xl shadow-2xl border border-[#D4A832]/30 p-7 sm:p-8">
            <div className="mb-5 text-center">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEF8E2] border border-[#D4A832]/40 text-[#6B5416] text-xs font-semibold">
                5 Free Documents / Month · No Credit Card Needed
              </span>
            </div>

            {errors.form && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
                {errors.form}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {/* Full Name */}
              <div>
                <label htmlFor="fullName" className="block text-sm font-medium text-secondary-700 mb-1">
                  Full Name
                </label>
                <input
                  id="fullName"
                  name="fullName"
                  type="text"
                  value={form.fullName}
                  onChange={handleChange}
                  placeholder="Thabo Mokoena"
                  autoComplete="name"
                  className={inputClass('fullName')}
                />
                {errors.fullName && <p className="mt-1 text-xs text-red-500">{errors.fullName}</p>}
              </div>

              {/* Email */}
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-secondary-700 mb-1">
                  Email Address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={handleChange}
                  placeholder="you@company.co.za"
                  autoComplete="email"
                  className={inputClass('email')}
                />
                {errors.email && <p className="mt-1 text-xs text-red-500">{errors.email}</p>}
              </div>

              {/* Phone (accepts 078..., 78..., +27...) */}
              <div>
                <label htmlFor="phone" className="block text-sm font-medium text-secondary-700 mb-1">
                  SA Cell Number
                </label>
                <div className="flex">
                  <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-secondary-300 bg-secondary-50 text-secondary-600 text-sm select-none">
                    +27
                  </span>
                  <input
                    id="phone"
                    name="phone"
                    type="tel"
                    value={form.phone}
                    onChange={handleChange}
                    placeholder="078 980 9050"
                    autoComplete="tel"
                    className={`flex-1 border rounded-r-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832] focus:border-transparent ${
                      errors.phone ? 'border-red-400' : 'border-secondary-300'
                    }`}
                  />
                </div>
                {errors.phone && <p className="mt-1 text-xs text-red-500">{errors.phone}</p>}
              </div>

              {/* Organisation (optional) */}
              <div>
                <label htmlFor="organization" className="block text-sm font-medium text-secondary-700 mb-1">
                  Company Name <span className="text-secondary-400 font-normal">(optional)</span>
                </label>
                <input
                  id="organization"
                  name="organization"
                  type="text"
                  value={form.organization}
                  onChange={handleChange}
                  placeholder="Acme (Pty) Ltd"
                  autoComplete="organization"
                  className={inputClass('organization')}
                />
              </div>

              {/* Password with show/hide toggle & live checklist */}
              <div>
                <label htmlFor="password" className="block text-sm font-medium text-secondary-700 mb-1">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    value={form.password}
                    onChange={handleChange}
                    placeholder="Create a strong password"
                    autoComplete="new-password"
                    className={`${inputClass('password')} pr-16`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-500 hover:text-gray-800 cursor-pointer"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                {errors.password && <p className="mt-1 text-xs text-red-500">{errors.password}</p>}
                <div className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
                  <span className={passwordChecks.length ? 'text-green-600 font-medium' : 'text-gray-400'}>
                    {passwordChecks.length ? '✓' : '○'} 8+ characters
                  </span>
                  <span className={passwordChecks.upper ? 'text-green-600 font-medium' : 'text-gray-400'}>
                    {passwordChecks.upper ? '✓' : '○'} Uppercase letter
                  </span>
                  <span className={passwordChecks.lower ? 'text-green-600 font-medium' : 'text-gray-400'}>
                    {passwordChecks.lower ? '✓' : '○'} Lowercase letter
                  </span>
                  <span className={passwordChecks.numSym ? 'text-green-600 font-medium' : 'text-gray-400'}>
                    {passwordChecks.numSym ? '✓' : '○'} Number &amp; symbol (!@#$%)
                  </span>
                </div>
              </div>

              {/* Promo Code (optional) */}
              <div>
                <label htmlFor="promoCode" className="block text-sm font-medium text-secondary-700 mb-1">
                  Promo Code <span className="text-secondary-400 font-normal">(optional)</span>
                </label>
                <input
                  id="promoCode"
                  name="promoCode"
                  type="text"
                  value={form.promoCode}
                  onChange={handleChange}
                  placeholder="e.g. SAYINA2026"
                  autoComplete="off"
                  className={`${inputClass('promoCode')} uppercase tracking-widest`}
                />
              </div>

              {/* Checkboxes */}
              <div className="space-y-2.5 pt-1">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    id="acceptTerms"
                    name="acceptTerms"
                    type="checkbox"
                    checked={form.acceptTerms}
                    onChange={handleChange}
                    className="h-4 w-4 mt-0.5 accent-[#D4A832] border-secondary-300 rounded"
                  />
                  <span className="text-xs text-secondary-600 leading-relaxed">
                    I accept the{' '}
                    <Link href="/legal" className="text-[#8A6D1B] font-semibold hover:underline">
                      Terms of Service
                    </Link>{' '}
                    and{' '}
                    <Link href="/privacy" className="text-[#8A6D1B] font-semibold hover:underline">
                      Privacy Policy
                    </Link>
                  </span>
                </label>
                {errors.acceptTerms && <p className="text-xs text-red-500 ml-6">{errors.acceptTerms}</p>}

                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    id="marketingConsent"
                    name="marketingConsent"
                    type="checkbox"
                    checked={form.marketingConsent}
                    onChange={handleChange}
                    className="h-4 w-4 mt-0.5 accent-[#D4A832] border-secondary-300 rounded"
                  />
                  <span className="text-xs text-secondary-600">Send me occasional product updates</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] py-3 rounded-lg font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-2 cursor-pointer"
              >
                {isLoading ? 'Creating account...' : 'Create Free Account'}
              </button>
            </form>
          </div>

          <p className="mt-5 text-center text-xs text-gray-500">
            ECT Act Compliant · POPIA Compliant · 🇿🇦 Proudly South African
          </p>
        </div>
      </div>
    </>
  );
}
