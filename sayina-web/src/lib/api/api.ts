// API utility for Sayina
import { Signer, Field } from '@/lib/types/envelope';

// Define interfaces for API responses
export interface EnvelopeSigningData {
  envelope: {
    id: string;
    name: string;
    fileUrl: string;
    documentId?: string;
    documentName?: string;
    pageCount?: number;
    orgId: string;
  };
  signer: {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    status: string;
    compliance_given?: boolean;
  };
  fields: Array<Record<string, any>>;
  requiresOTP: boolean;
}

export interface SignedField {
  fieldId: string;
  value: any;
}

export interface SignEnvelopeResponse {
  success: boolean;
  message: string;
  data: {
    envelope_status: string;
    all_completed: boolean;
    signed_sha256_hash?: string | null;
  };
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1';

// Get the JWT token from localStorage
const getToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
};

const AUTH_STORAGE_KEYS = [
  'token',
  'refreshToken',
  'sayina_user_name',
  'sayina_user_email',
  'sayina_user_role',
];

export function clearAuthStorage(): void {
  if (typeof window === 'undefined') return;
  AUTH_STORAGE_KEYS.forEach((k) => localStorage.removeItem(k));
}

let inFlightRefresh: Promise<string | null> | null = null;

export async function tryRefreshAccessToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (inFlightRefresh) return inFlightRefresh;

  const refreshToken = localStorage.getItem('refreshToken');
  if (!refreshToken || refreshToken === 'undefined') return null;

  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      const nextToken = body?.data?.token || body?.token;
      const nextRefresh = body?.data?.refresh_token || body?.refresh_token;
      if (!nextToken) return null;
      localStorage.setItem('token', nextToken);
      if (nextRefresh) localStorage.setItem('refreshToken', nextRefresh);
      return nextToken;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export function handleExpiredSession(): void {
  if (typeof window === 'undefined') return;
  clearAuthStorage();
  const path = window.location.pathname || '';
  if (path.startsWith('/auth') || path.startsWith('/f/') || path.startsWith('/sign/')) {
    return;
  }
  const nextParam = encodeURIComponent(path + (window.location.search || ''));
  window.location.href = `/auth/login?expired=1&next=${nextParam}`;
}

// Base API request with authentication & silent refresh on 401
export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const isAuthEndpoint = endpoint.startsWith('/auth/login') || endpoint.startsWith('/auth/refresh');

  const performFetch = (authToken: string | null) =>
    fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    });

  let response = await performFetch(token);

  if (response.status === 401 && token && !isAuthEndpoint) {
    const refreshedToken = await tryRefreshAccessToken();
    if (refreshedToken) {
      response = await performFetch(refreshedToken);
    }
    if (response.status === 401) {
      handleExpiredSession();
      throw new Error('Session expired. Please sign in again.');
    }
  }

  if (!response.ok) {
    let message = `API error: ${response.status}`;
    try {
      const errorData = await response.json();
      if (errorData.message) message = errorData.message;
    } catch (_) {
      // keep default message if JSON can't be parsed
    }
    throw new Error(message);
  }

  // Return empty object for 204 No Content
  if (response.status === 204) {
    return {} as T;
  }

  return await response.json();
}

// Envelope API endpoints

/**
 * One-shot wizard: uploads file, adds signers & fields, sends envelope.
 * Replaces the old 4-call chain (createEnvelope → addSigners → addFields → sendEnvelope).
 */
export async function submitWizard(
  file: File,
  signers: Signer[],
  fields: Field[]
): Promise<{
  envelopeId: string;
  signingUrls?: Array<{
    signer_id: string;
    signer_email: string;
    signer_name: string;
    signing_url: string;
  }>;
}> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('signers', JSON.stringify(signers));
  formData.append('fields', JSON.stringify(fields));

  const response = await apiRequest<{
    success: boolean;
    data: {
      envelopeId: string;
      signingUrls?: Array<{
        signer_id: string;
        signer_email: string;
        signer_name: string;
        signing_url: string;
      }>;
    };
  }>('/envelopes/wizard', { method: 'POST', body: formData });
  return response.data;
}

// Create a new envelope with PDF upload (legacy – kept for backwards compat)
export async function createEnvelope(file: File): Promise<{ id: string }> {
  const formData = new FormData();
  formData.append('file', file);

  return apiRequest<{ id: string }>('/envelopes', {
    method: 'POST',
    body: formData,
  });
}

// Add signers to an envelope (legacy)
export async function addSignersToEnvelope(
  envelopeId: string,
  signers: Signer[]
): Promise<Array<{ id: string; order: number }>> {
  const res = await apiRequest<{
    success: boolean;
    data: { signers: Array<{ id: string; order: number }> };
  }>(`/envelopes/${envelopeId}/signers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signers }),
  });
  return res.data.signers;
}

// Add fields to an envelope (legacy)
export async function addFieldsToEnvelope(
  envelopeId: string,
  fields: Field[]
): Promise<void> {
  return apiRequest<void>(`/envelopes/${envelopeId}/fields`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
}

// Send an envelope to signers (legacy)
export async function sendEnvelope(envelopeId: string): Promise<void> {
  return apiRequest<void>(`/envelopes/${envelopeId}/send`, {
    method: 'POST',
  });
}

// Get envelope data (for resuming a draft)
export async function getEnvelope(envelopeId: string): Promise<any> {
  return apiRequest<any>(`/envelopes/${envelopeId}`, {
    method: 'GET',
  });
}

// Detect fields in a document using AI (legacy file endpoint)
export async function detectFields(file: File): Promise<Field[]> {
  const formData = new FormData();
  formData.append('file', file);

  return apiRequest<Field[]>('/ai/fields', {
    method: 'POST',
    body: formData,
  });
}

export interface DetectedField {
  type: 'text' | 'signature' | 'initials' | 'date' | 'checkbox';
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  page: number;
  required: boolean;
  group_name?: string | null;
}

// Detect blank fillable fields on a rendered PDF page using Gemini Vision AI
export async function detectPageFields(
  payload: {
    image_base64: string;
    mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
    page: number;
    page_width: number;
    page_height: number;
  },
  signal?: AbortSignal
): Promise<DetectedField[]> {
  const controller = new AbortController();
  let didTimeout = false;
  const timeoutId = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, 35_000);

  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      const abortErr = new Error('AI detection cancelled.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const res = await apiRequest<{ success: boolean; data: { page: number; fields: DetectedField[] } }>(
      '/ai/detect-fields',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }
    );
    return res?.data?.fields || [];
  } catch (err: any) {
    if (didTimeout) {
      throw new Error('AI detection timed out — please retry or place fields manually.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', forwardAbort);
    }
  }
}

// Get envelope data for signing (token-based public endpoint)
export async function getEnvelopeForSigning(token: string): Promise<EnvelopeSigningData> {
  return apiRequest<EnvelopeSigningData>(`/envelopes/${encodeURIComponent(token)}/signing`, {
    method: 'GET',
  });
}

// Send public signing OTP for verification
export async function sendSigningOTP(
  envelopeId: string,
  signerId: string | number,
  method: 'sms' | 'email' = 'email'
): Promise<void> {
  return apiRequest<void>('/otp/signing/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      envelope_id: envelopeId,
      signer_id: String(signerId),
      method,
    }),
  });
}

// Verify public signing OTP code
export async function verifySigningOTP(
  envelopeId: string,
  signerId: string | number,
  otpCode: string
): Promise<void> {
  return apiRequest<void>('/otp/signing/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      envelope_id: envelopeId,
      signer_id: String(signerId),
      otp: otpCode,
    }),
  });
}

// Backwards-compatible aliases
export const sendOTP = sendSigningOTP;
export const verifyOTP = verifySigningOTP;

// Submit signed fields using the external signer's token
export async function signEnvelope(
  token: string,
  fields: SignedField[],
  complianceGiven: boolean = true,
  complianceAt: string = ''
): Promise<SignEnvelopeResponse> {
  return apiRequest<SignEnvelopeResponse>(`/envelopes/${encodeURIComponent(token)}/sign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: fields.map((f) => ({ field_id: f.fieldId, value: f.value })),
      compliance_given: complianceGiven,
      compliance_at: complianceAt || new Date().toISOString(),
    }),
  });
}

// Template API endpoints

export interface Template {
  id: string;
  name: string;
  description: string | null;
  category: string;
  file_name: string;
  file_size: number;
  file_type: string;
  is_public: boolean;
  is_owner: boolean;
  field_count?: number;
  public_form_enabled?: boolean;
  public_slug?: string | null;
  public_form_title?: string | null;
  public_form_intro?: string | null;
  require_otp?: boolean;
  submission_count?: number;
  form_mode?: 'pdf' | 'builder';
  form_schema?: BuilderField[] | null;
  include_terms_text?: string | null;
  created_at: string;
  created_by: { id: string; name: string; email: string } | null;
}

export type BuilderFieldType =
  | 'section'
  | 'text'
  | 'textarea'
  | 'email'
  | 'phone'
  | 'number'
  | 'date'
  | 'dropdown'
  | 'radio'
  | 'checkbox'
  | 'file';

export interface BuilderFieldCondition {
  field_id: string;
  operator: 'equals' | 'not_equals' | 'contains';
  value: string;
}

export interface BuilderField {
  id: string;
  type: BuilderFieldType;
  label: string;
  placeholder?: string;
  required: boolean;
  options?: string[];
  condition?: BuilderFieldCondition | null;
}

export interface BuilderFormPayload {
  name: string;
  description?: string;
  slug?: string;
  title?: string;
  intro?: string;
  include_terms_text?: string;
  require_otp?: boolean;
  enabled?: boolean;
  fields: BuilderField[];
}

export interface SubmissionAttachment {
  id: string;
  label: string;
  file_name: string;
}

export interface PublicFormInfo {
  id: string;
  slug: string;
  title: string;
  intro: string | null;
  description: string | null;
  org_name: string;
  require_otp: boolean;
  field_count: number;
  file_name: string;
  form_mode?: 'pdf' | 'builder';
  form_schema?: BuilderField[];
  include_terms_text?: string | null;
}

export interface PublicFormSettingsPayload {
  enabled: boolean;
  slug?: string;
  title?: string;
  intro?: string;
  require_otp?: boolean;
}

export interface FormSubmission {
  envelope_id: string;
  status: string;
  created_at: string;
  completed_at: string | null;
  completed_sha256_hash: string | null;
  signer_name: string;
  signer_email: string;
  signer_phone: string;
  signer_status: string;
  fields: Array<{
    label: string;
    type: string;
    page: number;
    value: string;
  }>;
  attachments?: SubmissionAttachment[];
}

export interface TemplateDetail extends Template {
  fields: Array<{
    id: string;
    type: string;
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
    required: boolean;
    label?: string | null;
    group_name?: string | null;
    signer_role?: string;
  }>;
}

export async function getTemplates(): Promise<Template[]> {
  const res = await apiRequest<{ data: Template[] }>('/templates', { method: 'GET' });
  return res.data;
}

export async function getTemplateDetail(templateId: string): Promise<TemplateDetail> {
  const res = await apiRequest<{ data: TemplateDetail }>(`/templates/${templateId}`, { method: 'GET' });
  return res.data;
}

export async function fetchTemplateFileAsFile(templateId: string, filename: string = 'template.pdf'): Promise<File> {
  const token = getToken();
  const res = await fetch(`${API_BASE_URL}/templates/${templateId}/file`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error('Could not load template document file.');
  }
  const blob = await res.blob();
  return new File([blob], filename, { type: blob.type || 'application/pdf' });
}

export async function createTemplate(file: File, name: string, description?: string): Promise<Template> {
  const formData = new FormData();
  formData.append('template', file);
  formData.append('name', name);
  if (description) formData.append('description', description);
  const res = await apiRequest<{ data: Template }>('/templates', { method: 'POST', body: formData });
  return res.data;
}

export async function createTemplateWithFields(
  file: File,
  name: string,
  description: string,
  fields: Field[]
): Promise<Template> {
  const formData = new FormData();
  formData.append('template', file);
  formData.append('name', name);
  if (description) formData.append('description', description);
  formData.append('fields', JSON.stringify(fields));
  const res = await apiRequest<{ data: Template }>('/templates', { method: 'POST', body: formData });
  return res.data;
}

export async function createTemplateFromEnvelope(
  envelopeId: string,
  name?: string,
  description?: string
): Promise<{ id: string; name: string; field_count: number }> {
  const res = await apiRequest<{ data: { id: string; name: string; field_count: number } }>(
    `/templates/from-envelope/${envelopeId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description }),
    }
  );
  return res.data;
}

export async function deleteTemplate(templateId: string): Promise<void> {
  return apiRequest<void>(`/templates/${templateId}`, { method: 'DELETE' });
}

export async function updateTemplateFields(
  templateId: string,
  payload: {
    name?: string;
    description?: string;
    fields: Array<{
      type: string;
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
      required?: boolean;
      label?: string;
      group_name?: string | null;
      signer_role?: string;
    }>;
  }
): Promise<TemplateDetail> {
  const res = await apiRequest<{ data: TemplateDetail }>(`/templates/${templateId}/fields`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function updatePublicFormSettings(
  templateId: string,
  payload: PublicFormSettingsPayload
): Promise<Template> {
  const res = await apiRequest<{ data: Template }>(`/forms/${templateId}/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function getFormSubmissions(
  templateId: string
): Promise<{
  template: { id: string; name: string; public_slug: string | null; submission_count: number };
  count: number;
  data: FormSubmission[];
}> {
  return apiRequest(`/forms/${templateId}/submissions`, { method: 'GET' });
}

export async function downloadFormSubmissionsCsv(
  templateId: string,
  filename: string = 'form-submissions.csv'
): Promise<void> {
  const token = getToken();
  const res = await fetch(`${API_BASE_URL}/forms/${templateId}/submissions/export`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error('Could not export submissions CSV.');
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export async function getPublicForm(slug: string): Promise<PublicFormInfo> {
  const res = await fetch(`${API_BASE_URL}/forms/public/${encodeURIComponent(slug)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.message || 'This form is not available.');
  }
  return body.data;
}

export async function startPublicForm(
  slug: string,
  payload: {
    name: string;
    email: string;
    phone?: string;
    answers?: Record<string, string>;
    attachments?: Record<string, { filename: string; mime_type: string; data_base64: string }>;
  }
): Promise<{ envelope_id: string; signing_token: string; signing_url: string }> {
  const res = await fetch(`${API_BASE_URL}/forms/public/${encodeURIComponent(slug)}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.message || 'Could not start signing session.');
  }
  return body.data;
}

export async function createBuilderForm(payload: BuilderFormPayload): Promise<Template> {
  const res = await apiRequest<{ data: Template }>('/forms/builder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function getBuilderForm(templateId: string): Promise<Template> {
  const res = await apiRequest<{ data: Template }>(`/forms/builder/${templateId}`, {
    method: 'GET',
  });
  return res.data;
}

export async function updateBuilderForm(
  templateId: string,
  payload: Partial<BuilderFormPayload>
): Promise<Template> {
  const res = await apiRequest<{ data: Template }>(`/forms/builder/${templateId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function downloadSubmissionAttachment(
  templateId: string,
  envelopeId: string,
  fieldId: string,
  filename: string
): Promise<void> {
  const token = getToken();
  const res = await fetch(
    `${API_BASE_URL}/forms/${templateId}/submissions/${envelopeId}/attachments/${fieldId}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }
  );
  if (!res.ok) {
    throw new Error('Could not download attachment.');
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

// Check if organization requires watermark (free tier)
export async function checkOrganizationRequiresWatermark(orgId: string): Promise<boolean> {
  try {
    const result = await apiRequest<{ requiresWatermark: boolean }>(`/organizations/${orgId}/watermark-check`, {
      method: 'GET',
    });
    return result.requiresWatermark;
  } catch (error) {
    console.error('Error checking watermark requirement:', error);
    // Default to showing watermark if there's an error
    return true;
  }
}
