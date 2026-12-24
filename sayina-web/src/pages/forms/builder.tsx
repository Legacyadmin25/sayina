import { useState, useEffect, DragEvent, ReactNode } from 'react';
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

const FIELD_TYPE_LABELS: Record<BuilderFieldType, string> = {
  section: 'Section',
  text: 'Short Text',
  textarea: 'Long Answer',
  email: 'Email',
  phone: 'Phone',
  number: 'Number',
  date: 'Date',
  dropdown: 'Dropdown',
  radio: 'Single Choice',
  checkbox: 'Checkbox',
  file: 'File Upload',
};

function FieldTypeIcon({ type, className = 'w-3.5 h-3.5' }: { type: BuilderFieldType; className?: string }) {
  const icons: Record<BuilderFieldType, ReactNode> = {
    section: <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h10M4 18h16" />,
    text: <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M12 7v11" />,
    textarea: <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 10h16M4 14h12M4 18h8" />,
    email: <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l9 6 9-6M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />,
    phone: <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h2.28a1 1 0 01.95.68l1.2 3.6a1 1 0 01-.5 1.2L7.6 9.15a11.04 11.04 0 007.25 7.25l.67-1.33a1 1 0 011.2-.5l3.6 1.2a1 1 0 01.68.95V19a2 2 0 01-2 2h-1C9.72 21 3 14.28 3 6V5z" />,
    number: <path strokeLinecap="round" strokeLinejoin="round" d="M7 20l4-16m2 16l4-16M6 9h14M4 15h14" />,
    date: <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />,
    dropdown: <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />,
    radio: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" /></>,
    checkbox: <><rect x="4" y="4" width="16" height="16" rx="3" /><path strokeLinecap="round" strokeLinejoin="round" d="M8.5 12.5l2.5 2.5 4.5-5" /></>,
    file: <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />,
  };
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      {icons[type]}
    </svg>
  );
}

function FieldMiniPreview({ field }: { field: BuilderField }) {
  if (field.type === 'section') {
    return <div className="h-0.5 w-full rounded-full bg-[#D4A832]/45 mt-2" />;
  }
  if (field.type === 'textarea') {
    return (
      <div className="mt-2.5 h-14 w-full rounded-lg border border-gray-200 bg-gray-50/70 px-3 py-2 text-xs text-gray-400">
        {field.placeholder || 'Long text answer...'}
      </div>
    );
  }
  if (field.type === 'dropdown') {
    return (
      <div className="mt-2.5 h-9 w-full rounded-lg border border-gray-200 bg-gray-50/70 px-3 flex items-center justify-between text-xs text-gray-400">
        <span className="truncate">{field.options?.[0] ? `Select: ${field.options.filter(Boolean).join(', ')}` : 'Select an option...'}</span>
        <svg className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </div>
    );
  }
  if (field.type === 'radio') {
    const opts = (field.options || []).filter(Boolean);
    return (
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {(opts.length > 0 ? opts : ['Option 1', 'Option 2']).slice(0, 5).map((opt, idx) => (
          <span
            key={idx}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-gray-200 bg-gray-50/70 text-xs text-gray-600"
          >
            <span className="w-2.5 h-2.5 rounded-full border border-gray-400" />
            {opt}
          </span>
        ))}
      </div>
    );
  }
  if (field.type === 'checkbox') {
    return (
      <div className="mt-2.5 flex items-center gap-2 text-xs text-gray-500">
        <span className="w-4 h-4 rounded border border-gray-300 bg-gray-50 flex-shrink-0" />
        <span>Yes / No confirmation</span>
      </div>
    );
  }
  if (field.type === 'file') {
    return (
      <div className="mt-2.5 rounded-lg border border-dashed border-gray-300 bg-gray-50/60 px-3 py-2.5 flex items-center gap-2 text-xs text-gray-500">
        <FieldTypeIcon type="file" className="w-4 h-4 text-[#B58C1E] flex-shrink-0" />
        <span>PDF, JPG, or PNG upload (max 5 MB)</span>
      </div>
    );
  }
  const placeholderFallback =
    field.type === 'date'
      ? 'DD / MM / YYYY'
      : field.type === 'email'
        ? 'name@company.co.za'
        : field.type === 'phone'
          ? '082 123 4567'
          : field.type === 'number'
            ? '0'
            : 'Short answer...';
  return (
    <div className="mt-2.5 h-9 w-full rounded-lg border border-gray-200 bg-gray-50/70 px-3 flex items-center justify-between text-xs text-gray-400">
      <span className="truncate">{field.placeholder || placeholderFallback}</span>
      {field.type === 'date' && <FieldTypeIcon type="date" className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />}
    </div>
  );
}

function evaluatePreviewCondition(field: BuilderField, answers: Record<string, string>): boolean {
  const cond = field.condition;
  if (!cond || !cond.field_id) return true;
  const actual = String(answers[cond.field_id] ?? '').trim().toLowerCase();
  const expected = String(cond.value ?? '').trim().toLowerCase();
  if (cond.operator === 'equals') return actual === expected;
  if (cond.operator === 'not_equals') return actual !== expected;
  if (cond.operator === 'contains') return expected !== '' && actual.includes(expected);
  return true;
}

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

  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, string>>({});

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
      setFields(
        p.fields.map((f) => ({
          ...f,
          options: f.options ? [...f.options] : undefined,
          condition: f.condition ? { ...f.condition } : null,
        }))
      );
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
    setMode('edit');
  };

  const updateField = (id: string, patch: Partial<BuilderField>) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeField = (id: string) => {
    setFields((prev) => {
      const next = prev
        .filter((f) => f.id !== id)
        .map((f) => (f.condition?.field_id === id ? { ...f, condition: null } : f));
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
  const earlierConditionSources =
    selectedIndex > 0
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

  const labelClass = 'block text-[13px] font-medium text-gray-700 mb-1.5';
  const inputClass =
    'w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/40 focus:border-[#D4A832] transition-shadow';

  return (
    <DashboardLayout title={editId ? 'Edit Form Builder' : 'Form Builder'} activePage="forms">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/forms"
            className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900 whitespace-nowrap"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
            Back to Forms
          </Link>
          <span className="text-gray-300 hidden sm:inline">|</span>
          <p className="text-xs text-gray-500 hidden sm:block truncate">
            No PDF needed — Sayina auto-generates a branded signed A4 PDF for every submission.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Edit / Preview Segmented Toggle */}
          <div className="inline-flex rounded-lg bg-gray-100 p-0.5 border border-gray-200">
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                mode === 'edit' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => setMode('preview')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                mode === 'preview' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              Preview
            </button>
          </div>

          <button
            onClick={handleSave}
            disabled={saving || loadingExisting}
            className="bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-semibold px-5 py-2 rounded-lg text-sm transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {saving ? 'Saving...' : editId ? 'Save Changes' : enabled ? 'Publish Form Live' : 'Save Draft'}
          </button>
        </div>
      </div>

      {loadingExisting ? (
        <div className="bg-white rounded-xl p-12 text-center shadow-sm border border-gray-100">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-[#D4A832] border-t-transparent mb-2" />
          <p className="text-sm text-gray-400">Loading form builder...</p>
        </div>
      ) : mode === 'preview' ? (
        /* Live Interactive Preview Mode */
        <div className="max-w-2xl mx-auto">
          <div className="mb-3 flex items-center justify-between text-xs text-gray-500">
            <span>Live respondent preview (conditional logic works here)</span>
            <button
              type="button"
              onClick={() => setPreviewAnswers({})}
              className="text-[#8A6D1B] font-medium hover:underline"
            >
              Reset preview answers
            </button>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="h-1.5 bg-gradient-to-r from-[#141414] via-[#D4A832] to-[#141414]" />
            <div className="p-6 sm:p-8 space-y-5">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight text-[#141414]">
                  {title.trim() || 'Untitled Signable Form'}
                </h2>
                {intro.trim() && (
                  <p className="text-sm text-gray-600 mt-1.5 leading-relaxed whitespace-pre-line">{intro}</p>
                )}
              </div>

              <div className="space-y-3.5 pt-2">
                <div className="border-b border-[#D4A832]/40 pb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-700">
                  Your Details
                </div>
                <div>
                  <label className={labelClass}>Full Name <span className="text-red-500">*</span></label>
                  <input type="text" disabled placeholder="e.g. Thabo Mokoena" className={inputClass + ' bg-gray-50/60'} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className={labelClass}>Email Address <span className="text-red-500">*</span></label>
                    <input type="email" disabled placeholder="e.g. thabo@company.co.za" className={inputClass + ' bg-gray-50/60'} />
                  </div>
                  <div>
                    <label className={labelClass}>
                      Mobile Number {requireOtp ? <span className="text-red-500">*</span> : <span className="text-gray-400 font-normal">(optional)</span>}
                    </label>
                    <input type="tel" disabled placeholder="e.g. 082 123 4567" className={inputClass + ' bg-gray-50/60'} />
                  </div>
                </div>
              </div>

              {fields.map((field) => {
                if (!evaluatePreviewCondition(field, previewAnswers)) return null;
                if (field.type === 'section') {
                  return (
                    <div
                      key={field.id}
                      className="border-b border-[#D4A832]/40 pb-1.5 pt-2 text-xs font-semibold uppercase tracking-wider text-gray-700"
                    >
                      {field.label}
                    </div>
                  );
                }
                if (field.type === 'checkbox') {
                  return (
                    <label key={field.id} className="flex items-start gap-2.5 bg-[#F9F8F5] border border-gray-200 rounded-lg p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={previewAnswers[field.id] === 'Yes'}
                        onChange={(e) => setPreviewAnswers((p) => ({ ...p, [field.id]: e.target.checked ? 'Yes' : '' }))}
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
                    <div key={field.id}>
                      <div className={labelClass}>{field.label} {field.required && <span className="text-red-500">*</span>}</div>
                      <div className="flex flex-wrap gap-2">
                        {(field.options || []).filter(Boolean).map((opt) => {
                          const active = previewAnswers[field.id] === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setPreviewAnswers((p) => ({ ...p, [field.id]: opt }))}
                              className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors ${
                                active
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
                      <label className={labelClass}>{field.label} {field.required && <span className="text-red-500">*</span>}</label>
                      <select
                        value={previewAnswers[field.id] || ''}
                        onChange={(e) => setPreviewAnswers((p) => ({ ...p, [field.id]: e.target.value }))}
                        className={inputClass}
                      >
                        <option value="">Select an option...</option>
                        {(field.options || []).filter(Boolean).map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </div>
                  );
                }
                if (field.type === 'textarea') {
                  return (
                    <div key={field.id}>
                      <label className={labelClass}>{field.label} {field.required && <span className="text-red-500">*</span>}</label>
                      <textarea
                        rows={3}
                        value={previewAnswers[field.id] || ''}
                        onChange={(e) => setPreviewAnswers((p) => ({ ...p, [field.id]: e.target.value }))}
                        placeholder={field.placeholder || ''}
                        className={inputClass}
                      />
                    </div>
                  );
                }
                if (field.type === 'file') {
                  return (
                    <div key={field.id}>
                      <label className={labelClass}>{field.label} {field.required && <span className="text-red-500">*</span>}</label>
                      <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50/60 px-4 py-4 text-center text-xs text-gray-500">
                        Upload PDF, JPG, or PNG (max 5 MB)
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={field.id}>
                    <label className={labelClass}>{field.label} {field.required && <span className="text-red-500">*</span>}</label>
                    <input
                      type={field.type === 'phone' ? 'tel' : field.type === 'email' ? 'email' : field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                      value={previewAnswers[field.id] || ''}
                      onChange={(e) => setPreviewAnswers((p) => ({ ...p, [field.id]: e.target.value }))}
                      placeholder={field.placeholder || ''}
                      className={inputClass}
                    />
                  </div>
                );
              })}

              {termsText.trim() && (
                <div className="bg-[#F9F8F5] border border-gray-200 rounded-xl p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-600 mb-1">
                    Terms, Declaration &amp; Consent
                  </div>
                  <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-line">{termsText}</p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setMode('edit')}
                className="w-full bg-[#D4A832] text-[#141414] font-semibold py-3 rounded-xl text-sm shadow-sm"
              >
                Continue to Review &amp; Sign → (Preview Only)
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Edit Studio (3-Column Responsive) */
        <div className="grid grid-cols-1 lg:grid-cols-[205px_minmax(0,1fr)_268px] xl:grid-cols-[232px_minmax(0,1fr)_300px] gap-5 items-start">
          {/* LEFT: Field Palette */}
          <aside className="bg-white rounded-xl border border-gray-200 p-3.5 shadow-sm lg:sticky lg:top-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 px-1 mb-2.5">
              Add Field
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
              {FIELD_PALETTE.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => addField(item.type)}
                  className="group flex items-start gap-2.5 text-left px-2.5 py-2 rounded-lg border border-transparent hover:border-[#D4A832]/50 hover:bg-[#FEF8E2]/50 transition-colors"
                >
                  <span className="mt-0.5 w-6 h-6 rounded-md bg-gray-100 group-hover:bg-[#D4A832]/20 text-gray-600 group-hover:text-[#8A6D1B] flex items-center justify-center flex-shrink-0 transition-colors">
                    <FieldTypeIcon type={item.type} className="w-3.5 h-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-gray-800 leading-tight">{item.label}</span>
                    <span className="block text-[11px] text-gray-400 truncate mt-0.5">{item.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </aside>

          {/* CENTER: Form Canvas */}
          <section className="space-y-4 min-w-0">
            {/* Header & Settings Card */}
            <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
              <div className="h-1 bg-gradient-to-r from-[#141414] via-[#D4A832] to-[#141414] rounded-full" />

              <div>
                <label className={labelClass}>
                  Form Title <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Client Onboarding & FICA Form"
                  className={`${inputClass} font-medium`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label className={labelClass}>Custom URL Slug</label>
                  <div className="flex items-center rounded-lg border border-gray-200 overflow-hidden focus-within:ring-2 focus-within:ring-[#D4A832]/40 focus-within:border-[#D4A832]">
                    <span className="bg-gray-50 text-gray-500 text-xs px-3 py-2.5 border-r border-gray-200">/f/</span>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                      placeholder="auto-generated"
                      className="flex-1 min-w-0 px-3 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-5 pb-2.5">
                  <label className="inline-flex items-center gap-2 text-[13px] font-medium text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[#D4A832]"
                    />
                    Publish Live
                  </label>
                  <label className="inline-flex items-center gap-2 text-[13px] font-medium text-gray-700 cursor-pointer">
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
                <label className={labelClass}>
                  Intro Message <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  value={intro}
                  onChange={(e) => setIntro(e.target.value)}
                  placeholder="Shown at the top of the public form and PDF..."
                  className={`${inputClass} resize-none`}
                />
              </div>

              <div className="flex items-start gap-2.5 text-xs text-gray-600 bg-[#F9F8F5] border border-gray-200/80 rounded-lg px-3.5 py-2.5 leading-relaxed">
                <svg className="w-4 h-4 text-[#B58C1E] flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>
                  <span className="font-semibold text-gray-800">Always included automatically:</span> Full Name, Email Address, Mobile Number, plus a legally binding <span className="font-semibold text-gray-800">Signature &amp; Date Signed</span> block on the generated PDF.
                </span>
              </div>
            </div>

            {/* Draggable Field Cards with Live Mini Previews */}
            <div className="space-y-3">
              {fields.length === 0 ? (
                <div className="bg-white rounded-xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-400">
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
                      className={`bg-white rounded-xl border p-4 cursor-pointer transition-all ${
                        isSelected
                          ? 'border-[#D4A832] ring-2 ring-[#D4A832]/15 shadow-sm'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap mb-1.5">
                            <span
                              className="text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing"
                              title="Drag to reorder"
                            >
                              <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor">
                                <circle cx="5" cy="4" r="1.3" />
                                <circle cx="11" cy="4" r="1.3" />
                                <circle cx="5" cy="8" r="1.3" />
                                <circle cx="11" cy="8" r="1.3" />
                                <circle cx="5" cy="12" r="1.3" />
                                <circle cx="11" cy="12" r="1.3" />
                              </svg>
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-gray-100 text-gray-600">
                              <FieldTypeIcon type={field.type} className="w-3 h-3" />
                              {FIELD_TYPE_LABELS[field.type]}
                            </span>
                            {field.required && (
                              <span className="text-[11px] font-medium text-red-600 bg-red-50 px-2 py-0.5 rounded-md">
                                Required
                              </span>
                            )}
                            {field.condition?.field_id && (
                              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#FEF8E2] text-[#8A6D1B]">
                                Conditional
                              </span>
                            )}
                          </div>

                          <div
                            className={`truncate ${
                              field.type === 'section'
                                ? 'text-[15px] font-semibold text-gray-900'
                                : 'text-sm font-medium text-gray-900'
                            }`}
                          >
                            {field.label}
                          </div>
                        </div>

                        <div
                          className="flex items-center gap-0.5 flex-shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => moveField(index, -1)}
                            disabled={index === 0}
                            className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                            title="Move up"
                            aria-label="Move field up"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={() => moveField(index, 1)}
                            disabled={index === fields.length - 1}
                            className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                            title="Move down"
                            aria-label="Move field down"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateField(field)}
                            className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                            title="Duplicate field"
                            aria-label="Duplicate field"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeField(field.id)}
                            className="p-1.5 rounded-md text-red-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Remove field"
                            aria-label="Remove field"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3m-9 0h10" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      <FieldMiniPreview field={field} />
                    </div>
                  );
                })
              )}
            </div>

            {/* Agreement / Indemnity / POPIA Clause */}
            <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
              <label className={labelClass}>
                Agreement / Indemnity / POPIA Consent Clause{' '}
                <span className="text-gray-400 font-normal">(optional)</span>
              </label>
              <p className="text-xs text-gray-500 mb-2.5">
                Printed directly above the Signature &amp; Date block on every auto-generated PDF.
              </p>
              <textarea
                rows={3}
                value={termsText}
                onChange={(e) => setTermsText(e.target.value)}
                placeholder="e.g. I confirm that all information provided above is true and consent to processing under POPIA..."
                className={`${inputClass} resize-y`}
              />
            </div>
          </section>

          {/* RIGHT: Field Inspector */}
          <aside className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:sticky lg:top-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-3">
              Field Settings
            </h3>

            {!selectedField ? (
              <p className="text-xs text-gray-400">Select a field in the center canvas to edit its properties.</p>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1.5">Label</label>
                  <input
                    type="text"
                    value={selectedField.label}
                    onChange={(e) => updateField(selectedField.id, { label: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/40 focus:border-[#D4A832]"
                  />
                </div>

                {selectedField.type !== 'section' && selectedField.type !== 'checkbox' && selectedField.type !== 'file' && (
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1.5">Placeholder</label>
                    <input
                      type="text"
                      value={selectedField.placeholder || ''}
                      onChange={(e) => updateField(selectedField.id, { placeholder: e.target.value })}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/40 focus:border-[#D4A832]"
                    />
                  </div>
                )}

                {selectedField.type !== 'section' && (
                  <label className="flex items-center gap-2 text-[13px] font-medium text-gray-700 cursor-pointer">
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
                    <label className="block text-xs font-medium text-gray-700 mb-1.5">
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
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/40 focus:border-[#D4A832]"
                    />
                  </div>
                )}

                {/* Conditional Logic */}
                {selectedField.type !== 'section' && (
                  <div className="border-t border-gray-100 pt-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-gray-700">Conditional Logic</div>
                    {earlierConditionSources.length === 0 ? (
                      <p className="text-xs text-gray-400 leading-relaxed">
                        Add another question above this one to show it conditionally.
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
                          className="w-full rounded-lg border border-gray-200 px-2.5 py-2 text-xs text-gray-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#D4A832]/40"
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
                              className="w-full rounded-lg border border-gray-200 px-2.5 py-2 text-xs text-gray-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#D4A832]/40"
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
                              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/40"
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
                <h2 className="text-base font-semibold text-white">
                  {savedForm.public_form_enabled ? 'Your Form Is Live!' : 'Form Saved as Draft'}
                </h2>
                <p className="text-xs text-gray-400">
                  One link &amp; QR code works for unlimited client submissions.
                </p>
              </div>
              <button
                onClick={() => setSavedForm(null)}
                className="text-gray-400 hover:text-white text-xl leading-none px-2"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="p-6 space-y-4">
              {savedForm.public_form_enabled && savedForm.public_slug && (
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
                        className="text-xs font-medium bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-lg"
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
                        className="px-3 py-1.5 rounded-lg bg-[#141414] text-white text-xs font-medium"
                      >
                        Copy Link
                      </button>
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(
                          `Please complete and sign "${savedForm.public_form_title || savedForm.name}": ${publicFormBaseUrl}/f/${savedForm.public_slug}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-[#25D366] text-white text-xs font-medium"
                      >
                        WhatsApp
                      </a>
                      <a
                        href={`/f/${encodeURIComponent(savedForm.public_slug)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-700"
                      >
                        Open Form ↗
                      </a>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  onClick={() => setSavedForm(null)}
                  className="px-4 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700"
                >
                  Keep Editing
                </button>
                <Link
                  href="/forms"
                  className="px-4 py-2 rounded-lg bg-[#D4A832] text-[#141414] text-xs font-semibold"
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
