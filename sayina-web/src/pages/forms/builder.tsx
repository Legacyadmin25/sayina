import { useState, useEffect, DragEvent } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import QRCode from 'qrcode';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import {
  BuilderField,
  BuilderFieldType,
  createBuilderForm,
  getBuilderForm,
  updateBuilderForm,
  Template,
} from '@/lib/api/api';
import { toast } from 'react-hot-toast';

const PUBLIC_SITE_URL = 'https://www.sayina.co.za';

const FIELD_PALETTE: Array<{ type: BuilderFieldType; label: string; hint: string }> = [
  { type: 'section', label: 'Section Heading', hint: 'Group related questions' },
  { type: 'text', label: 'Short Text', hint: 'Name, ID, company' },
  { type: 'textarea', label: 'Long Answer', hint: 'Address, notes' },
  { type: 'email', label: 'Email', hint: 'Email address' },
  { type: 'phone', label: 'SA Mobile / Phone', hint: '082 123 4567' },
  { type: 'number', label: 'Number', hint: 'Amounts, counts' },
  { type: 'date', label: 'Date', hint: 'Date picker' },
  { type: 'dropdown', label: 'Dropdown', hint: 'Select from list' },
  { type: 'radio', label: 'Single Choice', hint: 'Radio buttons' },
  { type: 'checkbox', label: 'Checkbox (Yes/No)', hint: 'Consent / toggle' },
  { type: 'file', label: 'File Upload', hint: 'ID copy / proof of address' },
];

const PRESETS: Record<
  string,
  { title: string; intro: string; terms: string; requireOtp: boolean; fields: BuilderField[] }
> = {
  fica: {
    title: 'Client Onboarding & FICA Form',
    intro: 'Please complete your client details and upload supporting FICA documents before signing.',
    terms:
      'I confirm that the information and supporting documents provided above are true, accurate, and up to date. I consent to the processing of my personal information in accordance with POPIA (Act 4 of 2013) for onboarding and regulatory compliance purposes.',
    requireOtp: true,
    fields: [
      { id: 'sec_1', type: 'section', label: 'Client Details', required: false },
      { id: 'fld_client_type', type: 'radio', label: 'Applicant Type', required: true, options: ['Individual', 'Company / Entity'] },
      { id: 'fld_id_num', type: 'text', label: 'SA ID / Passport Number', placeholder: 'e.g. 9001015009087', required: true, condition: { field_id: 'fld_client_type', operator: 'equals', value: 'Individual' } },
      { id: 'fld_company_name', type: 'text', label: 'Registered Company Name', placeholder: 'e.g. Acme Holdings (Pty) Ltd', required: true, condition: { field_id: 'fld_client_type', operator: 'equals', value: 'Company / Entity' } },
      { id: 'fld_reg_num', type: 'text', label: 'CIPC Registration Number', placeholder: 'e.g. 2020/123456/07', required: true, condition: { field_id: 'fld_client_type', operator: 'equals', value: 'Company / Entity' } },
      { id: 'fld_address', type: 'textarea', label: 'Physical Address', placeholder: 'Street address, suburb, city, postal code', required: true },
      { id: 'sec_2', type: 'section', label: 'Supporting Documents', required: false },
      { id: 'fld_id_doc', type: 'file', label: 'Copy of ID / Director ID (PDF/JPG/PNG)', required: true },
      { id: 'fld_poa', type: 'file', label: 'Proof of Address (not older than 3 months)', required: false },
    ],
  },
  popia: {
    title: 'POPIA Consent & Indemnity Form',
    intro: 'Please confirm your details, consent preferences, and sign electronically.',
    terms:
      'I hereby consent to the lawful collection, storage, and processing of my personal information in accordance with the Protection of Personal Information Act 4 of 2013 (POPIA). I understand I may request access to or correction of my personal information at any time.',
    requireOtp: false,
    fields: [
      { id: 'fld_org', type: 'text', label: 'Organization / Relationship', placeholder: 'e.g. Client, Parent, Contractor', required: false },
      { id: 'fld_marketing', type: 'radio', label: 'May we send you occasional updates or offers?', required: true, options: ['Yes', 'No'] },
      { id: 'fld_emergency_toggle', type: 'radio', label: 'Add an emergency contact?', required: true, options: ['Yes', 'No'] },
      { id: 'fld_emergency_name', type: 'text', label: 'Emergency Contact Name & Number', placeholder: 'e.g. Nomsa Dlamini - 083 555 1234', required: true, condition: { field_id: 'fld_emergency_toggle', operator: 'equals', value: 'Yes' } },
      { id: 'fld_confirm', type: 'checkbox', label: 'I have read and accept the POPIA & indemnity declaration', required: true },
    ],
  },
  joining: {
    title: 'Joining / Application Form',
    intro: 'Complete your application details below. Once submitted, you will sign and receive a copy via email.',
    terms:
      'I hereby apply to join and declare that all details supplied in this application are complete and correct. I agree to abide by the applicable terms and conditions.',
    requireOtp: false,
    fields: [
      { id: 'sec_info', type: 'section', label: 'Applicant Information', required: false },
      { id: 'fld_id', type: 'text', label: 'ID Number', required: true, placeholder: '13-digit SA ID number' },
      { id: 'fld_dob', type: 'date', label: 'Date of Birth', required: true },
      { id: 'fld_tier', type: 'dropdown', label: 'Selected Package / Option', required: true, options: ['Standard', 'Plus', 'Premium'] },
      { id: 'fld_address', type: 'textarea', label: 'Residential Address', required: true },
      { id: 'fld_doc', type: 'file', label: 'Supporting Document (Optional)', required: false },
    ],
  },
  visitor: {
    title: 'Visitor / Site Sign-In Register',
    intro: 'Scan, complete your visit details, and sign in seconds.',
    terms:
      'I agree to follow all site safety and security rules during my visit and acknowledge that this entry forms part of the site visitor register.',
    requireOtp: false,
    fields: [
      { id: 'fld_company', type: 'text', label: 'Company / Representing', placeholder: 'e.g. Visiting Guest', required: false },
      { id: 'fld_host', type: 'text', label: 'Person / Department Visiting', required: true },
      { id: 'fld_purpose', type: 'dropdown', label: 'Purpose of Visit', required: true, options: ['Meeting', 'Delivery', 'Maintenance', 'Interview', 'Other'] },
      { id: 'fld_vehicle', type: 'text', label: 'Vehicle Registration (if parked on site)', required: false },
      { id: 'fld_safety', type: 'checkbox', label: 'I acknowledge the site safety briefing rules', required: true },
    ],
  },
};

function makeFieldId() {
  return `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export default function FormBuilderPage() {
  const router = useRouter();
  const editId = typeof router.query.id === 'string' ? router.query.id : '';
  const presetKey = typeof router.query.preset === 'string' ? router.query.preset : '';

  const [loadingExisting, setLoadingExisting] = useState(false);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [intro, setIntro] = useState('');
  const [termsText, setTermsText] = useState('');
  const [requireOtp, setRequireOtp] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [fields, setFields] = useState<BuilderField[]>([
    { id: 'fld_company', type: 'text', label: 'Company / Organization', placeholder: 'Optional', required: false },
    { id: 'fld_notes', type: 'textarea', label: 'Additional Details', placeholder: 'Enter details...', required: true },
  ]);
  const [selectedId, setSelectedId] = useState<string>('fld_company');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // Success modal after publishing
  const [savedForm, setSavedForm] = useState<Template | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const publicFormBaseUrl =
    typeof window !== 'undefined' && window.location.hostname === 'localhost'
      ? window.location.origin
      : PUBLIC_SITE_URL;

  useEffect(() => {
    if (!router.isReady) return;

    if (editId) {
      setLoadingExisting(true);
      getBuilderForm(editId)
        .then((tpl) => {
          setTitle(tpl.public_form_title || tpl.name);
          setSlug(tpl.public_slug || '');
          setIntro(tpl.public_form_intro || tpl.description || '');
          setTermsText(tpl.include_terms_text || '');
          setRequireOtp(Boolean(tpl.require_otp));
          setEnabled(Boolean(tpl.public_form_enabled));
          const loaded = Array.isArray(tpl.form_schema) ? tpl.form_schema : [];
          setFields(loaded);
          if (loaded[0]) setSelectedId(loaded[0].id);
        })
        .catch((err: any) => toast.error(err.message || 'Could not load form'))
        .finally(() => setLoadingExisting(false));
      return;
    }

    if (presetKey && PRESETS[presetKey]) {
      const p = PRESETS[presetKey];
      setTitle(p.title);
      setIntro(p.intro);
      setTermsText(p.terms);
      setRequireOtp(p.requireOtp);
      setFields(p.fields.map((f) => ({ ...f, options: f.options ? [...f.options] : undefined, condition: f.condition ? { ...f.condition } : null })));
      if (p.fields[0]) setSelectedId(p.fields[0].id);
    }
  }, [router.isReady, editId, presetKey]);

  useEffect(() => {
    let cancelled = false;
    if (!savedForm?.public_slug || !savedForm.public_form_enabled) {
      setQrDataUrl(null);
      return;
    }
    const url = `${publicFormBaseUrl}/f/${encodeURIComponent(savedForm.public_slug)}`;
    QRCode.toDataURL(url, { width: 512, margin: 2, color: { dark: '#141414', light: '#FFFFFF' } })
      .then((d) => {
        if (!cancelled) setQrDataUrl(d);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [savedForm, publicFormBaseUrl]);

  const addField = (type: BuilderFieldType) => {
    const labelMap: Record<BuilderFieldType, string> = {
      section: 'New Section',
      text: 'Short Text Question',
      textarea: 'Long Answer',
      email: 'Email Address',
      phone: 'Mobile Number',
      number: 'Number',
      date: 'Date',
      dropdown: 'Select an Option',
      radio: 'Choose One',
      checkbox: 'I confirm / agree',
      file: 'Upload Supporting Document',
    };
    const next: BuilderField = {
      id: makeFieldId(),
      type,
      label: labelMap[type],
      placeholder: '',
      required: type !== 'section',
      options: type === 'dropdown' || type === 'radio' ? ['Option 1', 'Option 2'] : undefined,
      condition: null,
    };
    setFields((prev) => [...prev, next]);
    setSelectedId(next.id);
  };

  const updateField = (id: string, patch: Partial<BuilderField>) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeField = (id: string) => {
    setFields((prev) => {
      const next = prev.filter((f) => f.id !== id).map((f) =>
        f.condition?.field_id === id ? { ...f, condition: null } : f
      );
      if (selectedId === id) setSelectedId(next[0]?.id || '');
      return next;
    });
  };

  const duplicateField = (field: BuilderField) => {
    const copy: BuilderField = {
      ...field,
      id: makeFieldId(),
      label: `${field.label} (Copy)`,
      options: field.options ? [...field.options] : undefined,
      condition: field.condition ? { ...field.condition } : null,
    };
    setFields((prev) => {
      const idx = prev.findIndex((f) => f.id === field.id);
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedId(copy.id);
  };

  const moveField = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    setFields((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleDragStart = (index: number) => setDragIndex(index);
  const handleDrop = (e: DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (dragIndex === null || dragIndex === targetIndex) {
      setDragIndex(null);
      return;
    }
    setFields((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
    setDragIndex(null);
  };

  const handleSave = async () => {
    if (title.trim().length < 2) {
      toast.error('Please enter a form title');
      return;
    }
    const inputCount = fields.filter((f) => f.type !== 'section').length;
    if (inputCount === 0) {
      toast.error('Please add at least one input question');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: title.trim(),
        title: title.trim(),
        slug: slug.trim() || undefined,
        intro: intro.trim(),
        include_terms_text: termsText.trim(),
        require_otp: requireOtp,
        enabled,
        fields,
      };
      const result = editId
        ? await updateBuilderForm(editId, payload)
        : await createBuilderForm(payload);

      setSavedForm(result);
      setSlug(result.public_slug || '');
      toast.success(editId ? 'Form updated!' : 'Form published!');
    } catch (err: any) {
      toast.error(err.message || 'Could not save form');
    } finally {
      setSaving(false);
    }
  };

  const selectedIndex = fields.findIndex((f) => f.id === selectedId);
  const selectedField = selectedIndex >= 0 ? fields[selectedIndex] : null;
  const earlierConditionSources = selectedIndex > 0
    ? fields.slice(0, selectedIndex).filter((f) => f.type !== 'section' && f.type !== 'file')
    : [];

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error(`Could not copy ${label.toLowerCase()}`);
    }
  };

  const downloadQr = () => {
    if (!qrDataUrl || !savedForm?.public_slug) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${savedForm.public_slug}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <DashboardLayout title={editId ? 'Edit Form Builder' : 'Form Builder'} activePage="forms">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <Link href="/forms" className="text-xs font-semibold text-gray-500 hover:text-gray-900">
            ← Back to Forms
          </Link>
          <span className="text-gray-300">|</span>
          <p className="text-xs text-gray-500">
            No PDF needed — Sayina auto-generates a branded signed A4 PDF for every submission.
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving || loadingExisting}
          className="bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold px-5 py-2 rounded-lg text-sm transition-colors disabled:opacity-60"
        >
          {saving ? 'Saving...' : editId ? 'Save Changes' : enabled ? 'Publish Form Live' : 'Save Draft'}
        </button>
      </div>

      {loadingExisting ? (
        <div className="bg-white rounded-xl p-12 text-center shadow-sm">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-[#D4A832] border-t-transparent mb-2" />
          <p className="text-sm text-gray-400">Loading form builder...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr_290px] gap-4 items-start">
          {/* LEFT: Field Palette */}
          <aside className="bg-white rounded-xl border border-gray-200 p-3 shadow-sm lg:sticky lg:top-4">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 px-1 mb-2">
              Add Field
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
              {FIELD_PALETTE.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => addField(item.type)}
                  className="text-left px-2.5 py-2 rounded-lg border border-gray-100 hover:border-[#D4A832] hover:bg-[#FEF8E2]/40 transition-colors"
                >
                  <div className="text-xs font-semibold text-gray-800">+ {item.label}</div>
                  <div className="text-[10px] text-gray-400 truncate">{item.hint}</div>
                </button>
              ))}
            </div>
          </aside>

          {/* CENTER: Form Canvas */}
          <section className="space-y-4 min-w-0">
            {/* Header & Settings Card */}
            <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-3">
              <div className="h-1 bg-gradient-to-r from-[#141414] via-[#D4A832] to-[#141414] rounded-full mb-1" />
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Form Title <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Client Onboarding & FICA Form"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Custom URL Slug</label>
                  <div className="flex items-center rounded-lg border border-gray-200 overflow-hidden">
                    <span className="bg-gray-50 text-gray-500 text-[11px] px-2.5 py-2 border-r border-gray-200">/f/</span>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                      placeholder="auto-generated"
                      className="flex-1 min-w-0 px-2.5 py-2 text-xs text-gray-800 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-end gap-4 pb-1.5">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[#D4A832]"
                    />
                    Publish Live
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requireOtp}
                      onChange={(e) => setRequireOtp(e.target.checked)}
                      className="h-4 w-4 accent-[#D4A832]"
                    />
                    Require OTP
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Intro Message <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  value={intro}
                  onChange={(e) => setIntro(e.target.value)}
                  placeholder="Shown at the top of the public form and PDF..."
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50 resize-none"
                />
              </div>

              <div className="text-[11px] text-gray-500 bg-[#F9F8F5] border border-gray-200/80 rounded-lg px-3 py-2">
                <strong>Always included automatically:</strong> Full Name, Email Address, Mobile Number, plus a legally binding{' '}
                <strong>Signature &amp; Date Signed</strong> block on the generated PDF.
              </div>
            </div>

            {/* Draggable Field List */}
            <div className="space-y-2">
              {fields.length === 0 ? (
                <div className="bg-white rounded-xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-400">
                  Click any field type on the left to start building your form.
                </div>
              ) : (
                fields.map((field, index) => {
                  const isSelected = field.id === selectedId;
                  return (
                    <div
                      key={field.id}
                      draggable
                      onDragStart={() => handleDragStart(index)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => handleDrop(e, index)}
                      onClick={() => setSelectedId(field.id)}
                      className={`bg-white rounded-xl border p-3.5 cursor-pointer transition-all flex items-center justify-between gap-3 ${
                        isSelected
                          ? 'border-[#D4A832] ring-2 ring-[#D4A832]/20 shadow-sm'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          <span className="text-gray-300 cursor-grab select-none text-xs">⋮⋮</span>
                          <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                            {field.type}
                          </span>
                          {field.required && (
                            <span className="text-[10px] font-bold text-red-500">Required</span>
                          )}
                          {field.condition?.field_id && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#FEF8E2] text-[#8A6D1B]">
                              Conditional
                            </span>
                          )}
                        </div>
                        <div
                          className={`truncate ${
                            field.type === 'section'
                              ? 'text-sm font-bold text-[#141414]'
                              : 'text-sm font-medium text-gray-800'
                          }`}
                        >
                          {field.label}
                        </div>
                        {field.options && field.options.length > 0 && (
                          <div className="text-[10px] text-gray-400 truncate mt-0.5">
                            Options: {field.options.join(', ')}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => moveField(index, -1)}
                          disabled={index === 0}
                          className="p-1 text-gray-400 hover:text-gray-800 disabled:opacity-30 text-xs"
                          title="Move up"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => moveField(index, 1)}
                          disabled={index === fields.length - 1}
                          className="p-1 text-gray-400 hover:text-gray-800 disabled:opacity-30 text-xs"
                          title="Move down"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateField(field)}
                          className="p-1 text-gray-400 hover:text-gray-800 text-xs"
                          title="Duplicate"
                        >
                          ⧉
                        </button>
                        <button
                          type="button"
                          onClick={() => removeField(field.id)}
                          className="p-1 text-red-400 hover:text-red-600 text-xs"
                          title="Remove"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Agreement / Indemnity / POPIA Clause */}
            <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
              <label className="block text-xs font-bold text-gray-800 mb-1">
                Agreement / Indemnity / POPIA Consent Clause{' '}
                <span className="text-gray-400 font-normal">(optional)</span>
              </label>
              <p className="text-[11px] text-gray-500 mb-2">
                Printed directly above the Signature &amp; Date block on every auto-generated PDF.
              </p>
              <textarea
                rows={3}
                value={termsText}
                onChange={(e) => setTermsText(e.target.value)}
                placeholder="e.g. I confirm that all information provided above is true and consent to processing under POPIA..."
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50 resize-y"
              />
            </div>
          </section>

          {/* RIGHT: Field Inspector */}
          <aside className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:sticky lg:top-4">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-3">
              Field Settings
            </h3>

            {!selectedField ? (
              <p className="text-xs text-gray-400">Select a field in the center canvas to edit its properties.</p>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">Label</label>
                  <input
                    type="text"
                    value={selectedField.label}
                    onChange={(e) => updateField(selectedField.id, { label: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50"
                  />
                </div>

                {selectedField.type !== 'section' && selectedField.type !== 'checkbox' && selectedField.type !== 'file' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-700 mb-1">Placeholder</label>
                    <input
                      type="text"
                      value={selectedField.placeholder || ''}
                      onChange={(e) => updateField(selectedField.id, { placeholder: e.target.value })}
                      className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50"
                    />
                  </div>
                )}

                {selectedField.type !== 'section' && (
                  <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={selectedField.required}
                      onChange={(e) => updateField(selectedField.id, { required: e.target.checked })}
                      className="h-4 w-4 accent-[#D4A832]"
                    />
                    Required field
                  </label>
                )}

                {(selectedField.type === 'dropdown' || selectedField.type === 'radio') && (
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                      Options (one per line)
                    </label>
                    <textarea
                      rows={4}
                      value={(selectedField.options || []).join('\n')}
                      onChange={(e) =>
                        updateField(selectedField.id, {
                          options: e.target.value.split('\n'),
                        })
                      }
                      className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50"
                    />
                  </div>
                )}

                {/* Conditional Logic */}
                {selectedField.type !== 'section' && (
                  <div className="border-t border-gray-100 pt-3 space-y-2">
                    <div className="text-[11px] font-bold text-gray-700">Conditional Logic</div>
                    {earlierConditionSources.length === 0 ? (
                      <p className="text-[10px] text-gray-400">
                        Add another question above this one to make it appear conditionally.
                      </p>
                    ) : (
                      <>
                        <select
                          value={selectedField.condition?.field_id || ''}
                          onChange={(e) => {
                            const refId = e.target.value;
                            if (!refId) {
                              updateField(selectedField.id, { condition: null });
                            } else {
                              updateField(selectedField.id, {
                                condition: {
                                  field_id: refId,
                                  operator: selectedField.condition?.operator || 'equals',
                                  value: selectedField.condition?.value || '',
                                },
                              });
                            }
                          }}
                          className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs bg-white"
                        >
                          <option value="">Always show this field</option>
                          {earlierConditionSources.map((src) => (
                            <option key={src.id} value={src.id}>
                              Show when &quot;{src.label}&quot;...
                            </option>
                          ))}
                        </select>

                        {selectedField.condition?.field_id && (
                          <div className="space-y-2">
                            <select
                              value={selectedField.condition.operator}
                              onChange={(e) =>
                                updateField(selectedField.id, {
                                  condition: {
                                    ...selectedField.condition!,
                                    operator: e.target.value as 'equals' | 'not_equals' | 'contains',
                                  },
                                })
                              }
                              className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs bg-white"
                            >
                              <option value="equals">equals</option>
                              <option value="not_equals">does not equal</option>
                              <option value="contains">contains</option>
                            </select>
                            <input
                              type="text"
                              value={selectedField.condition.value}
                              onChange={(e) =>
                                updateField(selectedField.id, {
                                  condition: {
                                    ...selectedField.condition!,
                                    value: e.target.value,
                                  },
                                })
                              }
                              placeholder="Match value (e.g. Yes)"
                              className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Published / Saved Modal */}
      {savedForm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="bg-[#141414] px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  {savedForm.public_form_enabled ? 'Your Form Is Live!' : 'Form Saved as Draft'}
                </h2>
                <p className="text-xs text-gray-400">
                  One link &amp; QR code works for unlimited client submissions.
                </p>
              </div>
              <button
                onClick={() => setSavedForm(null)}
                className="text-gray-400 hover:text-white text-xl leading-none px-2"
              >
                ×
              </button>
            </div>

            <div className="p-6 space-y-4">
              {savedForm.public_form_enabled && savedForm.public_slug && (
                <>
                  <div className="flex flex-col sm:flex-row gap-4 items-center">
                    {qrDataUrl && (
                      <div className="flex flex-col items-center gap-2 flex-shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={qrDataUrl}
                          alt="Form QR Code"
                          className="w-32 h-32 rounded-xl border border-gray-200 p-1"
                        />
                        <button
                          onClick={downloadQr}
                          className="text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 px-2.5 py-1 rounded-lg"
                        >
                          Download QR PNG
                        </button>
                      </div>
                    )}
                    <div className="space-y-2.5 flex-1 min-w-0 w-full">
                      <input
                        type="text"
                        readOnly
                        value={`${publicFormBaseUrl}/f/${savedForm.public_slug}`}
                        className="w-full text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-gray-700"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => copyText(`${publicFormBaseUrl}/f/${savedForm.public_slug}`, 'Link')}
                          className="px-3 py-1.5 rounded-lg bg-[#141414] text-white text-xs font-semibold"
                        >
                          Copy Link
                        </button>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(
                            `Please complete and sign "${savedForm.public_form_title || savedForm.name}": ${publicFormBaseUrl}/f/${savedForm.public_slug}`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-[#25D366] text-white text-xs font-semibold"
                        >
                          WhatsApp
                        </a>
                        <a
                          href={`/f/${encodeURIComponent(savedForm.public_slug)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700"
                        >
                          Open Form ↗
                        </a>
                      </div>
                    </div>
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  onClick={() => setSavedForm(null)}
                  className="px-4 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700"
                >
                  Keep Editing
                </button>
                <Link
                  href="/forms"
                  className="px-4 py-2 rounded-lg bg-[#D4A832] text-[#141414] text-xs font-bold"
                >
                  Go to My Forms →
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
