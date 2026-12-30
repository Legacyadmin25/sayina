import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import {
  submitWizard,
  getEnvelope,
  getTemplateDetail,
  fetchTemplateFileAsFile,
  apiRequest,
} from '@/lib/api/api';
import { EnvelopeState, Signer, Field, FieldType } from '@/lib/types/envelope';

import Step1Upload from '@/components/envelopes/steps/Step1Upload';
import Step2Signers from '@/components/envelopes/steps/Step2Signers';
import Step3Fields from '@/components/envelopes/steps/Step3Fields';
import Step4Review from '@/components/envelopes/steps/Step4Review';

export default function CreateEnvelope() {
  const router = useRouter();
  const { id: existingEnvelopeId, templateId, mode } = router.query;
  const isSelfSign = mode === 'self';

  const [step, setStep] = useState(1);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const [envelope, setEnvelope] = useState<EnvelopeState>({
    id: null,
    file: null,
    signers: [],
    fields: [],
    isLoading: false,
    error: null,
  });

  // Load current user details for "Sign It Myself" mode
  useEffect(() => {
    if (!isSelfSign || typeof window === 'undefined') return;
    const storedName = localStorage.getItem('sayina_user_name') || 'Me';
    const storedEmail = localStorage.getItem('sayina_user_email') || '';

    const setSelfSigner = (name: string, email: string, phone: string) => {
      if (!email) return;
      setEnvelope((prev) => ({
        ...prev,
        signers: [{ name: name || 'Me', email, phone: phone || '', role: 'signer' }],
      }));
    };

    if (storedEmail) {
      setSelfSigner(storedName, storedEmail, '');
    }
    apiRequest<{ data?: { user?: { first_name?: string; last_name?: string; email?: string; phone?: string } } }>('/auth/profile')
      .then((res) => {
        const u = res?.data?.user;
        if (u?.email) {
          const fullName = `${u.first_name || ''} ${u.last_name || ''}`.trim() || storedName;
          setSelfSigner(fullName, u.email, u.phone || '');
        }
      })
      .catch(() => {});
  }, [isSelfSign]);

  // Load template PDF + saved fields when ?templateId=... is provided
  useEffect(() => {
    if (!templateId || typeof templateId !== 'string') return;
    let active = true;

    const loadTemplate = async () => {
      try {
        setEnvelope((prev) => ({ ...prev, isLoading: true, error: null }));
        const detail = await getTemplateDetail(templateId);
        const file = await fetchTemplateFileAsFile(templateId, detail.file_name || `${detail.name}.pdf`);
        if (!active) return;

        const mappedFields: Field[] = (detail.fields || []).map((f) => ({
          id: `field-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          type: (f.type === 'initial' ? 'initials' : f.type) as FieldType,
          x: Number(f.x) || 0,
          y: Number(f.y) || 0,
          width: Number(f.width) || 140,
          height: Number(f.height) || 26,
          page: Number(f.page) || 1,
          signerId: 0,
          label: f.label || f.type,
          required: f.required !== false,
          groupName: f.group_name || undefined,
        }));

        setEnvelope((prev) => ({
          ...prev,
          file,
          fields: mappedFields,
          isLoading: false,
        }));
        setTemplateNotice(`Loaded template "${detail.name}" with ${mappedFields.length} saved field(s).`);
        setStep(isSelfSign ? 3 : 2);
      } catch (err: any) {
        if (!active) return;
        toast.error(err?.message || 'Could not load template');
        setEnvelope((prev) => ({ ...prev, isLoading: false }));
      }
    };

    loadTemplate();
    return () => {
      active = false;
    };
  }, [templateId, isSelfSign]);

  // Load existing draft envelope if ID provided in URL
  useEffect(() => {
    if (!existingEnvelopeId || typeof existingEnvelopeId !== 'string') return;

    const loadEnvelope = async () => {
      try {
        setEnvelope((prev) => ({ ...prev, isLoading: true, error: null }));
        const data = await getEnvelope(existingEnvelopeId);
        setEnvelope({
          id: existingEnvelopeId,
          file: data.file,
          signers: data.signers || [],
          fields: data.fields || [],
          isLoading: false,
          error: null,
        });
        if (data.fields?.length > 0) setStep(3);
        else if (data.signers?.length > 0) setStep(2);
      } catch {
        setEnvelope((prev) => ({ ...prev, isLoading: false }));
      }
    };

    loadEnvelope();
  }, [existingEnvelopeId]);

  const steps = ['Upload', 'Signers', 'Fields', 'Review'];

  return (
    <div className="min-h-screen bg-secondary-50">
      {/* Top nav bar */}
      <div className="bg-white border-b border-secondary-200 px-4 py-3 flex items-center justify-between">
        <Link
          href="/envelopes"
          className="flex items-center gap-2 text-sm text-secondary-500 hover:text-secondary-800 transition-colors"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
          </svg>
          Back to Documents
        </Link>
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-secondary-700">
            {isSelfSign ? 'Sign It Myself' : 'New Document'}
          </span>
          {isSelfSign && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#FEF8E2] text-[#8A6D1B] border border-[#D4A832]/40">
              Self-Sign
            </span>
          )}
        </div>
        <div className="w-32" />
      </div>

      <div className="py-8">
        <div className={`mx-auto px-4 ${step === 3 ? 'max-w-6xl' : 'max-w-3xl'}`}>
          {templateNotice && (
            <div className="mb-4 bg-[#FEF8E2] border border-[#D4A832]/50 text-[#6B5416] text-xs font-medium px-4 py-2.5 rounded-lg flex items-center justify-between">
              <span>✨ {templateNotice}</span>
              <button type="button" onClick={() => setTemplateNotice(null)} className="underline ml-3">Dismiss</button>
            </div>
          )}

          {/* Progress bar */}
          <div className="mb-8">
            <div className="flex items-center justify-between">
              {steps.map((label, i) => {
                const num = i + 1;
                const isComplete = step > num;
                const isCurrent = step === num;
                return (
                  <div key={label} className="flex items-center flex-1">
                    <div className="flex flex-col items-center">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold ${
                          isComplete
                            ? 'bg-primary-500 text-white'
                            : isCurrent
                              ? 'bg-primary-500 text-white ring-4 ring-primary-100'
                              : 'bg-secondary-200 text-secondary-500'
                        }`}
                      >
                        {isComplete ? (
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                          </svg>
                        ) : (
                          num
                        )}
                      </div>
                      <span className={`mt-1 text-xs font-medium ${isCurrent ? 'text-primary-600' : 'text-secondary-400'}`}>
                        {label}
                      </span>
                    </div>
                    {i < steps.length - 1 && (
                      <div className={`flex-1 h-0.5 mx-2 mb-4 ${step > num ? 'bg-primary-500' : 'bg-secondary-200'}`} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {envelope.isLoading && (
            <div className="bg-white shadow rounded-lg p-8 text-center">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-primary-500 border-t-transparent mb-4" />
              <p className="text-secondary-600">Loading document&hellip;</p>
            </div>
          )}

          {!envelope.isLoading && step === 1 && (
            <Step1Upload
              data={envelope}
              onNext={(file: File) => {
                setEnvelope((prev) => ({ ...prev, file }));
                // In Self-Sign mode, skip Step 2 if signer is already populated
                if (isSelfSign && envelope.signers.length > 0) {
                  setStep(3);
                } else {
                  setStep(2);
                }
              }}
            />
          )}

          {!envelope.isLoading && step === 2 && (
            <Step2Signers
              data={envelope}
              onBack={() => setStep(1)}
              onNext={(signers: Signer[]) => {
                setEnvelope((prev) => ({ ...prev, signers }));
                setStep(3);
              }}
            />
          )}

          {!envelope.isLoading && step === 3 && (
            <Step3Fields
              data={envelope}
              onBack={() => setStep(isSelfSign ? 1 : 2)}
              onNext={(fields: Field[]) => {
                setEnvelope((prev) => ({ ...prev, fields }));
                setStep(4);
              }}
            />
          )}

          {!envelope.isLoading && step === 4 && (
            <Step4Review
              data={envelope}
              onBack={() => setStep(3)}
              onSubmit={async () => {
                const file = envelope.file;
                if (!file) {
                  throw new Error('No document uploaded. Please go back to Step 1.');
                }
                const result = await submitWizard(file, envelope.signers, envelope.fields);
                if (isSelfSign && result.signingUrls?.[0]?.signing_url) {
                  const token = result.signingUrls[0].signing_url.split('/sign/')[1];
                  if (token) {
                    toast.success('Ready! Opening your document to sign...');
                    router.push(`/sign/${token}`);
                    return;
                  }
                }
                if (result.envelopeId) {
                  toast.success('Document sent! Share links via WhatsApp or copy them below.');
                  router.push(`/envelopes/${result.envelopeId}?justSent=1`);
                }
              }}
            />
          )}

          {envelope.error && (
            <div className="mt-4 bg-red-50 border border-red-200 text-red-700 p-4 rounded-lg flex items-start gap-3">
              <div>
                <p className="font-medium">Could not send document</p>
                <p className="text-sm mt-1">{envelope.error}</p>
                <button
                  className="text-sm underline mt-2"
                  onClick={() => setEnvelope((prev) => ({ ...prev, error: null }))}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
