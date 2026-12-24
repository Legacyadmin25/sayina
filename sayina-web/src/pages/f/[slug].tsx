import { useState, useEffect, FormEvent, ChangeEvent } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { getPublicForm, startPublicForm, PublicFormInfo, BuilderField } from '@/lib/api/api';

const SITE_URL = 'https://www.sayina.co.za';
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];

interface UploadedAttachment {
  filename: string;
  mime_type: string;
  data_base64: string;
  size: number;
}

function evaluateClientCondition(field: BuilderField, answers: Record<string, string>): boolean {
  const cond = field.condition;
  if (!cond || !cond.field_id) return true;
  const actual = String(answers[cond.field_id] ?? '').trim().toLowerCase();
  const expected = String(cond.value ?? '').trim().toLowerCase();
  if (cond.operator === 'equals') return actual === expected;
  if (cond.operator === 'not_equals') return actual !== expected;
  if (cond.operator === 'contains') return expected !== '' && actual.includes(expected);
  return true;
}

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
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<Record<string, UploadedAttachment>>({});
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

  const setAnswer = (fieldId: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [fieldId]: value }));
  };

  const handleFilePick = (field: BuilderField, e: ChangeEvent<HTMLInputElement>) => {
    setSubmitError(null);
    const file = e.target.files?.[0];
    if (!file) {
      setAttachments((prev) => {
        const next = { ...prev };
        delete next[field.id];
        return next;
      });
      return;
    }

    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      setSubmitError(`"${field.label}" accepts PDF, PNG, or JPG files only.`);
      e.target.value = '';
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setSubmitError(`"${field.label}" must be 5 MB or smaller.`);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setAttachments((prev) => ({
        ...prev,
        [field.id]: {
          filename: file.name,
          mime_type: file.type,
          data_base64: base64,
          size: file.size,
        },
      }));
    };
    reader.onerror = () => setSubmitError(`Could not read file for "${field.label}".`);
    reader.readAsDataURL(file);
  };

  const isBuilderMode = form?.form_mode === 'builder';
  const schemaFields = isBuilderMode ? form?.form_schema || [] : [];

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

    if (isBuilderMode) {
      for (const field of schemaFields) {
        if (!evaluateClientCondition(field, answers)) continue;
        if (field.type === 'section') continue;
        if (field.type === 'file') {
          if (field.required && !attachments[field.id]) {
            setSubmitError(`Please upload a file for: ${field.label}`);
            return;
          }
          continue;
        }
        const val = String(answers[field.id] ?? '').trim();
        if (field.required && !val) {
          setSubmitError(`Please complete required field: ${field.label}`);
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      const cleanAttachments: Record<string, { filename: string; mime_type: string; data_base64: string }> = {};
      for (const [k, v] of Object.entries(attachments)) {
        cleanAttachments[k] = {
          filename: v.filename,
          mime_type: v.mime_type,
          data_base64: v.data_base64,
        };
      }

      const result = await startPublicForm(slug, {
        name: trimmedName,
        email: trimmedEmail,
        phone: trimmedPhone || undefined,
        ...(isBuilderMode ? { answers, attachments: cleanAttachments } : {}),
      });

      const targetPath = `/sign/${result.signing_token}`;
      if (isEmbed && typeof window !== 'undefined' && window.top && window.top !== window.self) {
        try {
          window.top.location.href = `${window.location.origin}${targetPath}`;
          return;
        } catch {
          // Cross-origin iframe fallback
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

  const inputBaseClass =
    'w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4A832] focus:border-[#D4A832] bg-white';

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
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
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
        <main className={`flex-1 flex items-start justify-center ${isEmbed ? 'p-4' : 'px-4 py-10 sm:py-12'}`}>
          <div className="w-full max-w-2xl">
            {loading ? (
              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 animate-pulse space-y-4">
                <div className="h-4 w-32 bg-gray-200 rounded" />
                <div className="h-7 w-3/4 bg-gray-200 rounded" />
                <div className="h-4 w-full bg-gray-100 rounded" />
                <div className="pt-4 space-y-3">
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

                  {!isBuilderMode && (
                    <div className="mt-4 flex items-center gap-2 text-xs text-gray-500 bg-[#F9F8F5] border border-gray-200/80 rounded-lg px-3 py-2">
                      <svg className="w-4 h-4 text-[#D4A832] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      <span className="truncate">
                        Document: <strong className="text-gray-700 font-medium">{form.file_name}</strong>
                      </span>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="mt-6 space-y-5">
                    {/* Standard Signer Details */}
                    <div className="space-y-4">
                      {isBuilderMode && (
                        <div className="border-b border-[#D4A832]/40 pb-1.5 text-xs font-bold uppercase tracking-wider text-[#141414]">
                          Your Details
                        </div>
                      )}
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
                          className={inputBaseClass}
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                            className={inputBaseClass}
                          />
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
                            className={inputBaseClass}
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-gray-400 -mt-2">
                        Your signed PDF copy and Certificate of Completion will be emailed to you.
                      </p>
                    </div>

                    {/* Phase 2 Dynamic Builder Questions */}
                    {isBuilderMode && schemaFields.length > 0 && (
                      <div className="space-y-4 pt-2">
                        {schemaFields.map((field) => {
                          if (!evaluateClientCondition(field, answers)) return null;

                          if (field.type === 'section') {
                            return (
                              <div
                                key={field.id}
                                className="border-b border-[#D4A832]/40 pb-1.5 pt-3 text-xs font-bold uppercase tracking-wider text-[#141414]"
                              >
                                {field.label}
                              </div>
                            );
                          }

                          if (field.type === 'checkbox') {
                            return (
                              <label
                                key={field.id}
                                className="flex items-start gap-2.5 bg-[#F9F8F5] border border-gray-200 rounded-lg p-3 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={answers[field.id] === 'Yes'}
                                  onChange={(e) => setAnswer(field.id, e.target.checked ? 'Yes' : '')}
                                  className="mt-0.5 h-4 w-4 accent-[#D4A832]"
                                />
                                <span className="text-sm text-gray-800">
                                  {field.label} {field.required && <span className="text-red-500">*</span>}
                                </span>
                              </label>
                            );
                          }

                          if (field.type === 'radio') {
                            return (
                              <div key={field.id} className="space-y-1.5">
                                <div className="text-sm font-medium text-gray-800">
                                  {field.label} {field.required && <span className="text-red-500">*</span>}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {(field.options || []).map((opt) => {
                                    const selected = answers[field.id] === opt;
                                    return (
                                      <button
                                        key={opt}
                                        type="button"
                                        onClick={() => setAnswer(field.id, opt)}
                                        className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors ${
                                          selected
                                            ? 'bg-[#141414] text-[#D4A832] border-[#141414]'
                                            : 'bg-white text-gray-700 border-gray-300 hover:border-[#D4A832]'
                                        }`}
                                      >
                                        {opt}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          }

                          if (field.type === 'dropdown') {
                            return (
                              <div key={field.id}>
                                <label className="block text-sm font-medium text-gray-800 mb-1">
                                  {field.label} {field.required && <span className="text-red-500">*</span>}
                                </label>
                                <select
                                  value={answers[field.id] || ''}
                                  onChange={(e) => setAnswer(field.id, e.target.value)}
                                  required={field.required}
                                  className={inputBaseClass}
                                >
                                  <option value="">Select an option...</option>
                                  {(field.options || []).map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          }

                          if (field.type === 'textarea') {
                            return (
                              <div key={field.id}>
                                <label className="block text-sm font-medium text-gray-800 mb-1">
                                  {field.label} {field.required && <span className="text-red-500">*</span>}
                                </label>
                                <textarea
                                  rows={3}
                                  required={field.required}
                                  value={answers[field.id] || ''}
                                  onChange={(e) => setAnswer(field.id, e.target.value)}
                                  placeholder={field.placeholder || ''}
                                  className={inputBaseClass}
                                />
                              </div>
                            );
                          }

                          if (field.type === 'file') {
                            const uploaded = attachments[field.id];
                            return (
                              <div key={field.id}>
                                <label className="block text-sm font-medium text-gray-800 mb-1">
                                  {field.label} {field.required && <span className="text-red-500">*</span>}
                                </label>
                                <input
                                  type="file"
                                  accept=".pdf,.png,.jpg,.jpeg"
                                  onChange={(e) => handleFilePick(field, e)}
                                  className="block w-full text-xs text-gray-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#D4A832]/15 file:text-[#8A6D1B] hover:file:bg-[#D4A832]/25 cursor-pointer border border-gray-200 rounded-lg p-1.5"
                                />
                                <p className="text-[11px] text-gray-400 mt-1">
                                  {uploaded
                                    ? `Attached: ${uploaded.filename} (${Math.max(1, Math.round(uploaded.size / 1024))} KB)`
                                    : 'Accepted: PDF, JPG, PNG (max 5 MB)'}
                                </p>
                              </div>
                            );
                          }

                          const inputType =
                            field.type === 'phone'
                              ? 'tel'
                              : field.type === 'email'
                                ? 'email'
                                : field.type === 'number'
                                  ? 'number'
                                  : field.type === 'date'
                                    ? 'date'
                                    : 'text';

                          return (
                            <div key={field.id}>
                              <label className="block text-sm font-medium text-gray-800 mb-1">
                                {field.label} {field.required && <span className="text-red-500">*</span>}
                              </label>
                              <input
                                type={inputType}
                                required={field.required}
                                value={answers[field.id] || ''}
                                onChange={(e) => setAnswer(field.id, e.target.value)}
                                placeholder={field.placeholder || ''}
                                className={inputBaseClass}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Optional Terms / Declaration Box */}
                    {isBuilderMode && form.include_terms_text && (
                      <div className="bg-[#F9F8F5] border border-gray-200 rounded-xl p-4">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                          Terms, Declaration &amp; Consent
                        </div>
                        <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-line">
                          {form.include_terms_text}
                        </p>
                      </div>
                    )}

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
                          {isBuilderMode ? 'Generating your PDF document...' : 'Preparing your document...'}
                        </>
                      ) : isBuilderMode ? (
                        'Continue to Review & Sign →'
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
