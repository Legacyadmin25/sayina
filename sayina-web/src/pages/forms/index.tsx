import { useState, useEffect } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import {
  getTemplates,
  deleteTemplate,
  updatePublicFormSettings,
  getFormSubmissions,
  downloadFormSubmissionsCsv,
  downloadSubmissionAttachment,
  Template,
  FormSubmission,
} from '@/lib/api/api';
import { toast } from 'react-hot-toast';

const PUBLIC_SITE_URL = 'https://www.sayina.co.za';

const STARTER_BLUEPRINTS = [
  {
    preset: 'fica',
    title: 'Client Onboarding & FICA',
    desc: 'Capture company/individual details, ID upload, proof of address, and sign.',
  },
  {
    preset: 'popia',
    title: 'POPIA Consent & Indemnity',
    desc: 'Ready-made SA consent & indemnity clause with conditional emergency contact.',
  },
  {
    preset: 'joining',
    title: 'Joining / Application Form',
    desc: 'Multi-section membership or joining form with dropdowns & supporting docs.',
  },
  {
    preset: 'visitor',
    title: 'Visitor / Event Sign-In',
    desc: 'Fast QR code check-in form for offices, sites, schools, and clinics.',
  },
];

function getStatusBadgeClasses(status: string) {
  const s = String(status || '').toLowerCase();
  if (s === 'completed' || s === 'signed') return 'bg-green-50 text-green-700 border-green-200';
  if (s === 'sent' || s === 'in_progress' || s === 'current') return 'bg-amber-50 text-amber-700 border-amber-200';
  if (s === 'declined' || s === 'cancelled' || s === 'expired') return 'bg-red-50 text-red-700 border-red-200';
  return 'bg-gray-50 text-gray-600 border-gray-200';
}

export default function FormsDashboardPage() {
  const [forms, setForms] = useState<Template[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Share / QR modal
  const [shareTpl, setShareTpl] = useState<Template | null>(null);
  const [formEnabled, setFormEnabled] = useState(false);
  const [formSlug, setFormSlug] = useState('');
  const [formRequireOtp, setFormRequireOtp] = useState(false);
  const [savingShare, setSavingShare] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Submissions modal
  const [submissionsTpl, setSubmissionsTpl] = useState<Template | null>(null);
  const [submissions, setSubmissions] = useState<FormSubmission[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const publicFormBaseUrl =
    typeof window !== 'undefined' && window.location.hostname === 'localhost'
      ? window.location.origin
      : PUBLIC_SITE_URL;

  useEffect(() => {
    loadForms();
  }, []);

  const loadForms = async () => {
    setIsLoading(true);
    try {
      const all = await getTemplates();
      const filtered = all.filter(
        (t) => t.is_owner && (t.form_mode === 'builder' || t.public_form_enabled || (t.submission_count ?? 0) > 0)
      );
      setForms(filtered);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load forms');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!shareTpl || !shareTpl.public_form_enabled || !shareTpl.public_slug) {
      setQrDataUrl(null);
      return;
    }
    const url = `${publicFormBaseUrl}/f/${encodeURIComponent(shareTpl.public_slug)}`;
    QRCode.toDataURL(url, {
      width: 512,
      margin: 2,
      color: { dark: '#141414', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [shareTpl, publicFormBaseUrl]);

  const openShareModal = (tpl: Template) => {
    setShareTpl(tpl);
    setFormEnabled(Boolean(tpl.public_form_enabled));
    setFormSlug(tpl.public_slug || '');
    setFormRequireOtp(Boolean(tpl.require_otp));
  };

  const handleSaveShare = async () => {
    if (!shareTpl) return;
    setSavingShare(true);
    try {
      const updated = await updatePublicFormSettings(shareTpl.id, {
        enabled: formEnabled,
        slug: formSlug.trim() || undefined,
        require_otp: formRequireOtp,
      });
      const merged: Template = { ...shareTpl, ...updated, is_owner: true };
      setForms((prev) => prev.map((f) => (f.id === merged.id ? merged : f)));
      setShareTpl(merged);
      setFormSlug(merged.public_slug || '');
      toast.success(merged.public_form_enabled ? 'Form link is live!' : 'Form disabled');
    } catch (err: any) {
      toast.error(err.message || 'Could not save settings');
    } finally {
      setSavingShare(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error(`Could not copy ${label.toLowerCase()}`);
    }
  };

  const downloadQrPng = () => {
    if (!qrDataUrl || !shareTpl?.public_slug) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${shareTpl.public_slug}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast.success('QR code PNG downloaded');
  };

  const openSubmissionsModal = async (tpl: Template) => {
    setSubmissionsTpl(tpl);
    setSubmissions([]);
    setLoadingSubmissions(true);
    try {
      const res = await getFormSubmissions(tpl.id);
      setSubmissions(res.data || []);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load submissions');
    } finally {
      setLoadingSubmissions(false);
    }
  };

  const handleExportCsv = async () => {
    if (!submissionsTpl) return;
    setExportingCsv(true);
    try {
      const safeName = (submissionsTpl.public_slug || submissionsTpl.name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      await downloadFormSubmissionsCsv(submissionsTpl.id, `${safeName || 'form'}-submissions.csv`);
      toast.success('CSV exported');
    } catch (err: any) {
      toast.error(err.message || 'Failed to export CSV');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Delete form "${name}"? Existing signed documents stay safe, but the QR/link will stop working.`)) return;
    setDeletingId(id);
    try {
      await deleteTemplate(id);
      setForms((prev) => prev.filter((f) => f.id !== id));
      toast.success('Form deleted');
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete form');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <DashboardLayout title="Signable Forms" activePage="forms">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <p className="text-gray-500 text-sm">
            Build ONE form, print ONE QR code or share ONE link — collect unlimited signed submissions automatically.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/templates"
            className="border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
          >
            PDF Templates
          </Link>
          <Link
            href="/forms/builder"
            className="bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold px-4 py-2 rounded-lg text-sm transition-colors inline-flex items-center gap-1.5"
          >
            <span>+ Build Form from Scratch</span>
          </Link>
        </div>
      </div>

      {/* Quick-Start South African Blueprints */}
      <div className="mb-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Quick-Start South African Form Blueprints
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {STARTER_BLUEPRINTS.map((bp) => (
            <Link
              key={bp.preset}
              href={`/forms/builder?preset=${bp.preset}`}
              className="group bg-white border border-gray-200 hover:border-[#D4A832] rounded-xl p-4 transition-all hover:shadow-sm flex flex-col gap-1.5"
            >
              <div className="text-sm font-semibold text-gray-900 group-hover:text-[#8A6D1B] transition-colors">
                {bp.title}
              </div>
              <p className="text-xs text-gray-500 leading-relaxed">{bp.desc}</p>
              <span className="text-xs font-medium text-[#8A6D1B] mt-auto pt-1">
                Use Blueprint →
              </span>
            </Link>
          ))}
        </div>
      </div>

      {/* Forms Grid */}
      {isLoading ? (
        <div className="bg-white rounded-xl shadow-sm p-10 text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-[#D4A832] border-t-transparent mb-3" />
          <p className="text-gray-400 text-sm">Loading your forms...</p>
        </div>
      ) : forms.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-10 text-center">
          <div className="w-16 h-16 bg-[#D4A832]/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-[#D4A832]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          </div>
          <h3 className="text-gray-900 font-bold text-lg mb-2">No signable forms yet</h3>
          <p className="text-gray-500 text-sm max-w-md mx-auto mb-5">
            Create a custom form from scratch — Sayina automatically turns every submission into a branded signed PDF with a Certificate of Completion.
          </p>
          <Link
            href="/forms/builder"
            className="inline-flex items-center justify-center bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold px-6 py-2.5 rounded-lg text-sm transition-colors"
          >
            + Build Your First Form
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {forms.map((form) => {
            const isBuilder = form.form_mode === 'builder';
            return (
              <div
                key={form.id}
                className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 flex flex-col gap-3 hover:shadow-md transition-shadow"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isBuilder
                            ? 'bg-[#FEF8E2] text-[#8A6D1B]'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isBuilder ? 'Form Builder' : 'PDF Form'}
                      </span>
                      {form.public_form_enabled ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200 font-semibold text-[10px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
                          Live
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 font-semibold text-[10px]">
                          Draft
                        </span>
                      )}
                    </div>
                    <h3 className="font-semibold text-gray-900 text-sm truncate">{form.public_form_title || form.name}</h3>
                    {form.public_slug && (
                      <p className="text-xs text-gray-400 truncate mt-0.5">
                        /f/{form.public_slug}
                      </p>
                    )}
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="text-xl font-semibold tabular-nums text-[#141414] leading-none">
                      {form.submission_count ?? 0}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-0.5">submissions</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-gray-100 mt-auto flex-wrap">
                  {isBuilder ? (
                    <Link
                      href={`/forms/builder?id=${form.id}`}
                      className="px-2.5 py-1.5 rounded-lg bg-[#141414] hover:bg-black text-white text-[11px] font-semibold transition-colors"
                    >
                      Edit Form
                    </Link>
                  ) : (
                    <Link
                      href={`/templates/${form.id}/edit`}
                      className="px-2.5 py-1.5 rounded-lg bg-[#141414] hover:bg-black text-[#D4A832] text-[11px] font-semibold transition-colors"
                    >
                      Edit Fields
                    </Link>
                  )}
                  <button
                    onClick={() => openShareModal(form)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] text-[11px] font-bold transition-colors"
                  >
                    Link, QR &amp; Embed
                  </button>
                  <button
                    onClick={() => openSubmissionsModal(form)}
                    className="px-2.5 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700 text-[11px] font-semibold transition-colors"
                  >
                    Submissions
                  </button>
                  <button
                    onClick={() => handleDelete(form.id, form.name)}
                    disabled={deletingId === form.id}
                    className="ml-auto text-[11px] text-red-400 hover:text-red-600 transition-colors disabled:opacity-50"
                  >
                    {deletingId === form.id ? '...' : 'Delete'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Share / QR / Embed Modal */}
      {shareTpl && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-8">
            <div className="bg-[#141414] px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">Share Form, QR Code &amp; Website Embed</h2>
                <p className="text-xs text-gray-400 truncate max-w-md">{shareTpl.public_form_title || shareTpl.name}</p>
              </div>
              <button
                onClick={() => setShareTpl(null)}
                className="text-gray-400 hover:text-white text-xl leading-none px-2"
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              <div className="flex items-center justify-between gap-4 bg-[#F9F8F5] border border-gray-200 rounded-xl p-4">
                <div>
                  <div className="text-sm font-semibold text-gray-900">Reusable Live Form</div>
                  <div className="text-xs text-gray-500">
                    One QR code / link accepts unlimited separate client submissions.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={formEnabled}
                  onClick={() => setFormEnabled((v) => !v)}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${
                    formEnabled ? 'bg-[#D4A832]' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      formEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Custom Link Slug</label>
                  <div className="flex items-center rounded-lg border border-gray-200 overflow-hidden">
                    <span className="bg-gray-50 text-gray-500 text-xs px-3 py-2 border-r border-gray-200">
                      sayina.co.za/f/
                    </span>
                    <input
                      type="text"
                      value={formSlug}
                      onChange={(e) => setFormSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                      className="flex-1 px-3 py-2 text-sm text-gray-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2 flex items-center justify-between border border-gray-200 rounded-xl px-4 py-2.5">
                  <div>
                    <div className="text-xs font-semibold text-gray-900">Require OTP Verification</div>
                    <div className="text-[11px] text-gray-500">Verify signers via SMS/Email OTP before signing.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={formRequireOtp}
                    onChange={(e) => setFormRequireOtp(e.target.checked)}
                    className="h-4 w-4 accent-[#D4A832]"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={handleSaveShare}
                  disabled={savingShare}
                  className="bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold px-5 py-2 rounded-lg text-sm transition-colors disabled:opacity-60"
                >
                  {savingShare ? 'Saving...' : 'Save Settings'}
                </button>
              </div>

              {shareTpl.public_form_enabled && shareTpl.public_slug && (
                <div className="border-t border-gray-200 pt-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-4 items-center">
                    <div className="flex flex-col items-center gap-2">
                      {qrDataUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={qrDataUrl}
                          alt="Form QR Code"
                          className="w-36 h-36 rounded-xl border border-gray-200 p-1 bg-white"
                        />
                      ) : (
                        <div className="w-36 h-36 rounded-xl bg-gray-100 animate-pulse" />
                      )}
                      <button
                        onClick={downloadQrPng}
                        disabled={!qrDataUrl}
                        className="text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-[#141414] px-3 py-1.5 rounded-lg w-full"
                      >
                        Download QR (PNG)
                      </button>
                    </div>
                    <div className="space-y-3 min-w-0">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={`${publicFormBaseUrl}/f/${shareTpl.public_slug}`}
                          className="flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-700"
                        />
                        <button
                          onClick={() => copyText(`${publicFormBaseUrl}/f/${shareTpl.public_slug}`, 'Link')}
                          className="px-3 py-2 rounded-lg bg-[#141414] text-white text-xs font-semibold whitespace-nowrap"
                        >
                          Copy Link
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(
                            `Please complete and sign "${shareTpl.public_form_title || shareTpl.name}": ${publicFormBaseUrl}/f/${shareTpl.public_slug}`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white text-xs font-semibold"
                        >
                          Share on WhatsApp
                        </a>
                        <a
                          href={`/f/${encodeURIComponent(shareTpl.public_slug)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-semibold"
                        >
                          Open Live Form ↗
                        </a>
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] font-semibold text-gray-600">Embed on Website</span>
                          <button
                            onClick={() =>
                              copyText(
                                `<iframe src="${publicFormBaseUrl}/f/${shareTpl.public_slug}?embed=1" width="100%" height="760" style="border:0;border-radius:12px;" allow="camera"></iframe>`,
                                'Embed code'
                              )
                            }
                            className="text-[11px] font-semibold text-[#8A6D1B] hover:underline"
                          >
                            Copy Embed Code
                          </button>
                        </div>
                        <textarea
                          readOnly
                          rows={2}
                          value={`<iframe src="${publicFormBaseUrl}/f/${shareTpl.public_slug}?embed=1" width="100%" height="760" style="border:0;border-radius:12px;" allow="camera"></iframe>`}
                          className="w-full font-mono text-[10px] bg-gray-50 border border-gray-200 rounded-lg p-2 text-gray-700 resize-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Submissions Modal */}
      {submissionsTpl && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden my-8">
            <div className="bg-[#141414] px-6 py-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white truncate">Form Submissions</h2>
                <p className="text-xs text-gray-400 truncate">{submissionsTpl.public_form_title || submissionsTpl.name}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportCsv}
                  disabled={exportingCsv || submissions.length === 0}
                  className="bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold px-3 py-1.5 rounded-lg text-xs disabled:opacity-50"
                >
                  {exportingCsv ? 'Exporting...' : 'Export CSV (Excel)'}
                </button>
                <button
                  onClick={() => setSubmissionsTpl(null)}
                  className="text-gray-400 hover:text-white text-xl leading-none px-2"
                  aria-label="Close modal"
                >
                  ×
                </button>
              </div>
            </div>

            <div className="p-6 max-h-[75vh] overflow-y-auto">
              {loadingSubmissions ? (
                <div className="py-12 text-center">
                  <div className="inline-block animate-spin rounded-full h-7 w-7 border-4 border-[#D4A832] border-t-transparent mb-2" />
                  <p className="text-xs text-gray-400">Loading submissions...</p>
                </div>
              ) : submissions.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm font-semibold text-gray-700 mb-1">No submissions yet</p>
                  <p className="text-xs text-gray-400">
                    Share your link or QR code to start receiving signed submissions.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 text-gray-500 uppercase tracking-wide text-[10px]">
                        <th className="py-2.5 pr-4">Signer</th>
                        <th className="py-2.5 pr-4">Status</th>
                        <th className="py-2.5 pr-4">Date</th>
                        <th className="py-2.5 pr-4">Answers &amp; Attachments</th>
                        <th className="py-2.5 text-right">PDF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {submissions.map((sub) => {
                        const previewFields = sub.fields.filter((f) => f.value && f.type !== 'file').slice(0, 3);
                        return (
                          <tr key={sub.envelope_id} className="hover:bg-gray-50/60">
                            <td className="py-3 pr-4 align-top">
                              <div className="font-semibold text-gray-900">{sub.signer_name}</div>
                              <div className="text-gray-500">{sub.signer_email}</div>
                              {sub.signer_phone && <div className="text-gray-400">{sub.signer_phone}</div>}
                            </td>
                            <td className="py-3 pr-4 align-top">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold capitalize ${getStatusBadgeClasses(
                                  sub.status
                                )}`}
                              >
                                {sub.status.replace('_', ' ')}
                              </span>
                            </td>
                            <td className="py-3 pr-4 align-top text-gray-500 whitespace-nowrap">
                              {new Date(sub.created_at).toLocaleDateString()}
                            </td>
                            <td className="py-3 pr-4 align-top text-gray-600 max-w-xs space-y-1">
                              {previewFields.map((f, idx) => (
                                <div key={idx} className="truncate">
                                  <span className="text-gray-400">{f.label}:</span> {f.value}
                                </div>
                              ))}
                              {(sub.attachments || []).map((att) => (
                                <button
                                  key={att.id}
                                  onClick={() =>
                                    downloadSubmissionAttachment(
                                      submissionsTpl.id,
                                      sub.envelope_id,
                                      att.id,
                                      att.file_name
                                    ).catch((e) => toast.error(e.message || 'Download failed'))
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A6D1B] bg-[#FEF8E2] hover:bg-[#faeeb9] px-2 py-0.5 rounded mr-1"
                                >
                                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                                  </svg>
                                  {att.file_name}
                                </button>
                              ))}
                            </td>
                            <td className="py-3 align-top text-right whitespace-nowrap">
                              <Link
                                href={`/envelopes/${sub.envelope_id}`}
                                className="text-[#8A6D1B] font-semibold hover:underline"
                              >
                                View →
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
