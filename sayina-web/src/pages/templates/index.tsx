import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import {
  getTemplates,
  createTemplate,
  deleteTemplate,
  updatePublicFormSettings,
  getFormSubmissions,
  downloadFormSubmissionsCsv,
  Template,
  FormSubmission,
} from '@/lib/api/api';
import { toast } from 'react-hot-toast';

const PUBLIC_SITE_URL = 'https://www.sayina.co.za';

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getStatusBadgeClasses(status: string) {
  const s = String(status || '').toLowerCase();
  if (s === 'completed' || s === 'signed') return 'bg-green-50 text-green-700 border-green-200';
  if (s === 'sent' || s === 'in_progress' || s === 'current') return 'bg-amber-50 text-amber-700 border-amber-200';
  if (s === 'declined' || s === 'cancelled' || s === 'expired') return 'bg-red-50 text-red-700 border-red-200';
  return 'bg-gray-50 text-gray-600 border-gray-200';
}

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showUpload, setShowUpload] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Public Form & QR modal state
  const [activeFormTpl, setActiveFormTpl] = useState<Template | null>(null);
  const [formEnabled, setFormEnabled] = useState(false);
  const [formSlug, setFormSlug] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formIntro, setFormIntro] = useState('');
  const [formRequireOtp, setFormRequireOtp] = useState(false);
  const [savingFormSettings, setSavingFormSettings] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Submissions modal state
  const [submissionsTpl, setSubmissionsTpl] = useState<Template | null>(null);
  const [submissions, setSubmissions] = useState<FormSubmission[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  useEffect(() => {
    loadTemplates();
  }, []);

  const publicFormBaseUrl =
    typeof window !== 'undefined' && window.location.hostname === 'localhost'
      ? window.location.origin
      : PUBLIC_SITE_URL;

  const activePublicUrl =
    activeFormTpl && formEnabled && formSlug.trim()
      ? `${publicFormBaseUrl}/f/${encodeURIComponent(formSlug.trim())}`
      : '';

  const embedIframeCode = activePublicUrl
    ? `<iframe src="${activePublicUrl}?embed=1" width="100%" height="760" style="border:0;border-radius:12px;" allow="camera"></iframe>`
    : '';

  useEffect(() => {
    let cancelled = false;
    if (!activeFormTpl || !activeFormTpl.public_form_enabled || !activeFormTpl.public_slug) {
      setQrDataUrl(null);
      return;
    }
    const url = `${publicFormBaseUrl}/f/${encodeURIComponent(activeFormTpl.public_slug)}`;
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
  }, [activeFormTpl, publicFormBaseUrl]);

  const loadTemplates = async () => {
    setIsLoading(true);
    try {
      const data = await getTemplates();
      setTemplates(data);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load templates');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    if (file && !templateName) {
      setTemplateName(file.name.replace(/\.[^/.]+$/, ''));
    }
  };

  const handleSave = async () => {
    if (!selectedFile) { toast.error('Please select a file'); return; }
    if (!templateName.trim()) { toast.error('Please enter a template name'); return; }
    setIsSaving(true);
    try {
      const tpl = await createTemplate(selectedFile, templateName.trim(), templateDesc.trim() || undefined);
      setTemplates(prev => [{ ...tpl, is_owner: true }, ...prev]);
      toast.success('Template saved');
      setShowUpload(false);
      setTemplateName('');
      setTemplateDesc('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err: any) {
      toast.error(err.message || 'Failed to save template');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Delete template "${name}"? This cannot be undone.`)) return;
    setDeletingId(id);
    try {
      await deleteTemplate(id);
      setTemplates(prev => prev.filter(t => t.id !== id));
      toast.success('Template deleted');
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete template');
    } finally {
      setDeletingId(null);
    }
  };

  const openPublicFormModal = (tpl: Template) => {
    setActiveFormTpl(tpl);
    setFormEnabled(Boolean(tpl.public_form_enabled));
    setFormSlug(tpl.public_slug || '');
    setFormTitle(tpl.public_form_title || tpl.name);
    setFormIntro(tpl.public_form_intro || tpl.description || '');
    setFormRequireOtp(Boolean(tpl.require_otp));
  };

  const handleSaveFormSettings = async () => {
    if (!activeFormTpl) return;
    setSavingFormSettings(true);
    try {
      const updated = await updatePublicFormSettings(activeFormTpl.id, {
        enabled: formEnabled,
        slug: formSlug.trim() || undefined,
        title: formTitle.trim() || undefined,
        intro: formIntro.trim(),
        require_otp: formRequireOtp,
      });

      const merged: Template = {
        ...activeFormTpl,
        ...updated,
        is_owner: true,
        field_count: activeFormTpl.field_count,
        created_by: activeFormTpl.created_by,
      };

      setTemplates((prev) => prev.map((t) => (t.id === merged.id ? merged : t)));
      setActiveFormTpl(merged);
      setFormEnabled(Boolean(merged.public_form_enabled));
      setFormSlug(merged.public_slug || '');
      toast.success(merged.public_form_enabled ? 'Public Signable Form is live!' : 'Public form settings saved');
    } catch (err: any) {
      toast.error(err.message || 'Could not update public form settings');
    } finally {
      setSavingFormSettings(false);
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
    if (!qrDataUrl || !activeFormTpl?.public_slug) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${activeFormTpl.public_slug}-qr.png`;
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
      toast.error(err.message || 'Failed to load form submissions');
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

  return (
    <DashboardLayout title="Templates" activePage="templates">
      <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
        <p className="text-gray-500 text-sm">
          Reusable document templates — send manually or publish as a public QR / website signable form.
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/forms/builder"
            className="border border-gray-200 bg-white hover:bg-gray-50 text-gray-800 font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
          >
            + Build Form from Scratch
          </Link>
          <button
            onClick={() => setShowUpload(true)}
            className="bg-[#D4A832] hover:bg-[#c49a28] text-black font-semibold px-4 py-2 rounded-lg text-sm transition-colors flex items-center gap-2"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clipRule="evenodd" />
            </svg>
            New Template
          </button>
        </div>
      </div>

      {/* Upload modal */}
      {showUpload && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h2 className="text-lg font-bold text-gray-900 mb-4">Save New Template</h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Document File <span className="text-red-500">*</span></label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                  onChange={handleFileChange}
                  className="block w-full text-sm text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-[#D4A832]/10 file:text-[#D4A832] hover:file:bg-[#D4A832]/20 cursor-pointer"
                />
                {selectedFile && (
                  <p className="mt-1 text-xs text-gray-400">{selectedFile.name} ({formatFileSize(selectedFile.size)})</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Template Name <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={templateName}
                  onChange={e => setTemplateName(e.target.value)}
                  placeholder="e.g. NDA Agreement"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description <span className="text-gray-400 font-normal">(optional)</span></label>
                <textarea
                  value={templateDesc}
                  onChange={e => setTemplateDesc(e.target.value)}
                  placeholder="Brief description of this template..."
                  rows={2}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50 resize-none"
                />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => { setShowUpload(false); setSelectedFile(null); setTemplateName(''); setTemplateDesc(''); }}
                className="flex-1 border border-gray-200 text-gray-600 font-medium py-2 rounded-lg text-sm hover:bg-gray-50 transition-colors"
                disabled={isSaving}
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="flex-1 bg-[#D4A832] hover:bg-[#c49a28] text-black font-semibold py-2 rounded-lg text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {isSaving ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-2 border-black border-t-transparent" />
                    Saving...
                  </>
                ) : 'Save Template'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Public Form & QR modal */}
      {activeFormTpl && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-8">
            <div className="bg-[#141414] px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">Public Signable Form &amp; QR Code</h2>
                <p className="text-xs text-gray-400 truncate max-w-md">{activeFormTpl.name}</p>
              </div>
              <button
                onClick={() => setActiveFormTpl(null)}
                className="text-gray-400 hover:text-white text-xl leading-none px-2"
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Toggle Enable */}
              <div className="flex items-center justify-between gap-4 bg-[#F9F8F5] border border-gray-200 rounded-xl p-4">
                <div>
                  <div className="text-sm font-semibold text-gray-900">Enable Public Form Link</div>
                  <div className="text-xs text-gray-500">
                    Anyone with the link, QR code, or website embed can fill and sign immediately.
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

              {/* Form Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Custom Link Slug</label>
                  <div className="flex items-center rounded-lg border border-gray-200 overflow-hidden focus-within:ring-2 focus-within:ring-[#D4A832]/50">
                    <span className="bg-gray-50 text-gray-500 text-xs px-3 py-2 border-r border-gray-200 whitespace-nowrap">
                      sayina.co.za/f/
                    </span>
                    <input
                      type="text"
                      value={formSlug}
                      onChange={(e) => setFormSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                      placeholder="auto-generated-from-name"
                      className="flex-1 px-3 py-2 text-sm text-gray-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Public Form Title</label>
                  <input
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g. Client Onboarding & Indemnity Form"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Intro Message <span className="text-gray-400 font-normal">(optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={formIntro}
                    onChange={(e) => setFormIntro(e.target.value)}
                    placeholder="Short instructions displayed above the signer details..."
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50 resize-none"
                  />
                </div>

                <div className="sm:col-span-2 flex items-center justify-between gap-4 border border-gray-200 rounded-xl px-4 py-3">
                  <div>
                    <div className="text-xs font-semibold text-gray-900">Require OTP Verification</div>
                    <div className="text-[11px] text-gray-500">
                      Makes mobile number mandatory and requires an SMS/Email OTP before signing.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={formRequireOtp}
                    onChange={(e) => setFormRequireOtp(e.target.checked)}
                    className="h-4 w-4 accent-[#D4A832] cursor-pointer"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <button
                  onClick={handleSaveFormSettings}
                  disabled={savingFormSettings}
                  className="bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold px-5 py-2 rounded-lg text-sm transition-colors disabled:opacity-60 flex items-center gap-2"
                >
                  {savingFormSettings ? 'Saving...' : 'Save Settings'}
                </button>
              </div>

              {/* Share, QR & Embed Section */}
              {activeFormTpl.public_form_enabled && activeFormTpl.public_slug && (
                <div className="border-t border-gray-200 pt-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-5 items-center">
                    <div className="flex flex-col items-center gap-2">
                      {qrDataUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={qrDataUrl}
                          alt="Public Form QR Code"
                          className="w-36 h-36 rounded-xl border border-gray-200 p-1 bg-white"
                        />
                      ) : (
                        <div className="w-36 h-36 rounded-xl border border-gray-200 bg-gray-50 animate-pulse" />
                      )}
                      <button
                        onClick={downloadQrPng}
                        disabled={!qrDataUrl}
                        className="text-xs font-semibold text-[#141414] bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-lg transition-colors w-full"
                      >
                        Download QR (PNG)
                      </button>
                    </div>

                    <div className="space-y-3 min-w-0">
                      <div>
                        <div className="text-xs font-semibold text-gray-700 mb-1">Shareable Public Link</div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            readOnly
                            value={`${publicFormBaseUrl}/f/${activeFormTpl.public_slug}`}
                            className="flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-700"
                          />
                          <button
                            onClick={() => copyText(`${publicFormBaseUrl}/f/${activeFormTpl.public_slug}`, 'Link')}
                            className="px-3 py-2 rounded-lg bg-[#141414] text-white text-xs font-semibold hover:bg-black transition-colors whitespace-nowrap"
                          >
                            Copy Link
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(
                            `Please complete and sign "${activeFormTpl.public_form_title || activeFormTpl.name}": ${publicFormBaseUrl}/f/${activeFormTpl.public_slug}`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white text-xs font-semibold transition-colors"
                        >
                          Share on WhatsApp
                        </a>
                        <a
                          href={`/f/${encodeURIComponent(activeFormTpl.public_slug)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-semibold transition-colors"
                        >
                          Open Form ↗
                        </a>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-gray-700">Embed on Website (iframe)</span>
                      <button
                        onClick={() =>
                          copyText(
                            embedIframeCode ||
                              `<iframe src="${publicFormBaseUrl}/f/${activeFormTpl.public_slug}?embed=1" width="100%" height="760" style="border:0;border-radius:12px;" allow="camera"></iframe>`,
                            'Embed code'
                          )
                        }
                        className="text-xs font-semibold text-[#8A6D1B] hover:underline"
                      >
                        Copy Embed Code
                      </button>
                    </div>
                    <textarea
                      readOnly
                      rows={2}
                      value={
                        embedIframeCode ||
                        `<iframe src="${publicFormBaseUrl}/f/${activeFormTpl.public_slug}?embed=1" width="100%" height="760" style="border:0;border-radius:12px;" allow="camera"></iframe>`
                      }
                      className="w-full font-mono text-[11px] bg-gray-50 border border-gray-200 rounded-lg p-2.5 text-gray-700 resize-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Submissions modal */}
      {submissionsTpl && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden my-8">
            <div className="bg-[#141414] px-6 py-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white truncate">Form Submissions</h2>
                <p className="text-xs text-gray-400 truncate">{submissionsTpl.name}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportCsv}
                  disabled={exportingCsv || submissions.length === 0}
                  className="bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold px-3 py-1.5 rounded-lg text-xs transition-colors disabled:opacity-50"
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
                    Share your Public Form link or QR code to start collecting signed submissions.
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
                        <th className="py-2.5 pr-4">Filled Fields</th>
                        <th className="py-2.5 text-right">Document</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {submissions.map((sub) => {
                        const previewFields = sub.fields.filter((f) => f.value).slice(0, 3);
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
                            <td className="py-3 pr-4 align-top text-gray-600 max-w-xs">
                              {previewFields.length === 0 ? (
                                <span className="text-gray-300">—</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {previewFields.map((f, idx) => (
                                    <div key={idx} className="truncate">
                                      <span className="text-gray-400">{f.label}:</span> {f.value}
                                    </div>
                                  ))}
                                </div>
                              )}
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

      {/* Template list */}
      {isLoading ? (
        <div className="bg-white rounded-xl shadow-sm p-10 text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-[#D4A832] border-t-transparent mb-3" />
          <p className="text-gray-400 text-sm">Loading templates...</p>
        </div>
      ) : templates.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-10 text-center">
          <div className="w-16 h-16 bg-[#D4A832]/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-[#D4A832]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          </div>
          <h3 className="text-gray-900 font-bold text-lg mb-2">No templates yet</h3>
          <p className="text-gray-500 text-sm max-w-sm mx-auto mb-5">
            Save your most-used documents as reusable templates — upload once, send many times or publish as a public form.
          </p>
          <button
            onClick={() => setShowUpload(true)}
            className="bg-[#D4A832] hover:bg-[#c49a28] text-black font-semibold px-6 py-2.5 rounded-lg text-sm transition-colors"
          >
            Upload Your First Template
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates.map(tpl => (
            <div key={tpl.id} className="bg-white rounded-xl shadow-sm p-5 flex flex-col gap-3 hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between gap-2">
                <div className="w-9 h-9 bg-[#D4A832]/10 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-[#D4A832]" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2 6a1 1 0 011-1h6a1 1 0 110 2H7a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H7z" clipRule="evenodd" />
                  </svg>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-semibold text-gray-800 text-sm truncate">{tpl.name}</h4>
                  </div>
                  {tpl.description && (
                    <p className="text-xs text-gray-400 mt-0.5 line-clamp-2">{tpl.description}</p>
                  )}
                </div>
              </div>

              <div className="text-xs text-gray-400 space-y-1.5">
                <div className="truncate">{tpl.file_name}</div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span>{formatFileSize(tpl.file_size)} · {new Date(tpl.created_at).toLocaleDateString()}</span>
                  {(tpl.field_count ?? 0) > 0 && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FEF8E2] text-[#8A6D1B] font-semibold text-[10px]">
                      {tpl.field_count} saved field{tpl.field_count !== 1 ? 's' : ''}
                    </span>
                  )}
                  {tpl.public_form_enabled && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200 font-semibold text-[10px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
                      Public Form Live
                    </span>
                  )}
                  {(tpl.public_form_enabled || (tpl.submission_count ?? 0) > 0) && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-semibold text-[10px]">
                      {tpl.submission_count ?? 0} submission{(tpl.submission_count ?? 0) !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-2 border-t border-gray-100 mt-auto">
                <div className="flex items-center justify-between gap-2">
                  {tpl.form_mode === 'builder' ? (
                    <Link
                      href={`/forms/builder?id=${tpl.id}`}
                      className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-[#141414] hover:bg-black text-[#D4A832] text-xs font-bold transition-colors"
                    >
                      Edit Builder →
                    </Link>
                  ) : (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Link
                        href={`/envelopes/create?templateId=${tpl.id}`}
                        className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] text-xs font-bold transition-colors"
                      >
                        Use Template →
                      </Link>
                      {tpl.is_owner && (
                        <Link
                          href={`/templates/${tpl.id}/edit`}
                          className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg bg-[#141414] hover:bg-black text-[#D4A832] text-xs font-bold transition-colors"
                        >
                          Edit Fields
                        </Link>
                      )}
                    </div>
                  )}
                  {tpl.is_owner && (
                    <button
                      onClick={() => handleDelete(tpl.id, tpl.name)}
                      disabled={deletingId === tpl.id}
                      className="text-xs text-red-400 hover:text-red-600 transition-colors disabled:opacity-50"
                    >
                      {deletingId === tpl.id ? 'Deleting...' : 'Delete'}
                    </button>
                  )}
                </div>

                {tpl.is_owner && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openPublicFormModal(tpl)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700 text-[11px] font-semibold transition-colors"
                    >
                      Public Form &amp; QR
                    </button>
                    <button
                      onClick={() => openSubmissionsModal(tpl)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700 text-[11px] font-semibold transition-colors"
                    >
                      Submissions ({tpl.submission_count ?? 0})
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
}
