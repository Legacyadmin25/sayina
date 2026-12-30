import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import { toast } from 'react-hot-toast';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Field, FieldType } from '@/lib/types/envelope';
import {
  EnvelopeSigningData,
  getEnvelopeForSigning,
  sendSigningOTP,
  verifySigningOTP,
  signEnvelope,
  checkOrganizationRequiresWatermark,
} from '@/lib/api/api';
import { SignatureData } from '@/components/ui/PDF/FieldInteractor';
import ComplianceConsent from '@/components/compliance/ComplianceConsent';
import Watermark from '@/components/compliance/Watermark';

const PDFViewer = dynamic(() => import('@/components/ui/PDF/PDFViewer'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-96 flex items-center justify-center bg-gray-100">
      <div className="text-center">
        <div className="inline-block animate-spin rounded-full h-10 w-10 border-4 border-[#D4A832] border-t-transparent mb-3" />
        <p className="text-sm text-gray-500">Loading PDF viewer...</p>
      </div>
    </div>
  ),
});

const API_ORIGIN = (process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1').replace(/\/api\/v1\/?$/, '');

export default function SignEnvelope() {
  const router = useRouter();
  const { envelopeId: tokenParam } = router.query;
  const signingToken = typeof tokenParam === 'string' ? tokenParam : '';

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signingData, setSigningData] = useState<EnvelopeSigningData | null>(null);

  const [complianceInfo, setComplianceInfo] = useState<{ complianceGiven: boolean; complianceAt: string } | null>(null);
  const [showComplianceConsent, setShowComplianceConsent] = useState(false);

  const [otpVerified, setOtpVerified] = useState(false);
  const [showOTPModal, setShowOTPModal] = useState(false);
  const [otpMethod, setOtpMethod] = useState<'sms' | 'email'>('email');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isVerifyingOTP, setIsVerifyingOTP] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [completionInfo, setCompletionInfo] = useState<{ allCompleted: boolean; hash?: string | null }>({
    allCompleted: false,
  });
  const [showWatermark, setShowWatermark] = useState(false);

  useEffect(() => {
    async function load() {
      if (!signingToken) return;
      try {
        setIsLoading(true);
        setError(null);
        const data = await getEnvelopeForSigning(signingToken);
        setSigningData(data);
        setOtpMethod(data.signer.phone ? 'sms' : 'email');
        if (!data.requiresOTP) {
          setOtpVerified(true);
        }
        if (data.envelope.orgId) {
          try {
            const rw = await checkOrganizationRequiresWatermark(data.envelope.orgId);
            setShowWatermark(rw);
          } catch (_) {
            setShowWatermark(false);
          }
        }
        setShowComplianceConsent(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load document';
        setError(msg);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [signingToken]);

  const normalizedFields: Field[] = useMemo(() => {
    if (!signingData?.fields) return [];
    return signingData.fields.map((raw) => {
      const rawType = String(raw.type || 'text').toLowerCase();
      const mappedType: FieldType =
        rawType === 'initial' ? 'initials' : (rawType as FieldType);
      let options: string[] | undefined;
      if (Array.isArray(raw.options)) {
        options = raw.options;
      } else if (typeof raw.options === 'string') {
        try {
          options = JSON.parse(raw.options);
        } catch (_) {}
      }
      return {
        id: String(raw.id),
        type: mappedType,
        page: Number(raw.page) || 1,
        x: Number(raw.x ?? raw.x_position ?? 40),
        y: Number(raw.y ?? raw.y_position ?? 40),
        width: Number(raw.width) || 150,
        height: Number(raw.height) || 40,
        signerId: 0,
        label: raw.label || undefined,
        required: raw.required !== false,
        groupName: raw.group_name || raw.groupName || undefined,
        options,
      };
    });
  }, [signingData]);

  const pdfUrl = useMemo(() => {
    const rawUrl = signingData?.envelope?.fileUrl;
    if (!rawUrl) return '';
    if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
    if (rawUrl.startsWith('/api/v1/')) {
      const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1';
      return `${apiBase}${rawUrl.slice('/api/v1'.length)}`;
    }
    return `${API_ORIGIN}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
  }, [signingData]);

  const handleComplianceConsent = (consent: { complianceGiven: boolean; complianceAt: string }) => {
    setComplianceInfo(consent);
    setShowComplianceConsent(false);
    if (signingData?.requiresOTP && !otpVerified) {
      setShowOTPModal(true);
    }
  };

  const handleSendOTP = async () => {
    if (!signingData) return;
    try {
      setIsVerifyingOTP(true);
      setOtpError(null);
      await sendSigningOTP(signingData.envelope.id, signingData.signer.id, otpMethod);
      setOtpSent(true);
      toast.success(`Verification code sent via ${otpMethod.toUpperCase()}!`);
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Failed to send verification code');
    } finally {
      setIsVerifyingOTP(false);
    }
  };

  const handleVerifyOTP = async () => {
    if (!signingData || !otpCode.trim()) return;
    try {
      setIsVerifyingOTP(true);
      setOtpError(null);
      await verifySigningOTP(signingData.envelope.id, signingData.signer.id, otpCode.trim());
      setOtpVerified(true);
      setShowOTPModal(false);
      toast.success('Identity verified! You can now sign the document.');
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Invalid or expired code');
    } finally {
      setIsVerifyingOTP(false);
    }
  };

  const handleSignSubmit = async (data: SignatureData[]) => {
    if (!signingToken || !signingData) return;
    try {
      setIsSubmitting(true);
      const res = await signEnvelope(
        signingToken,
        data.map((d) => ({ fieldId: d.fieldId, value: d.value })),
        complianceInfo?.complianceGiven ?? true,
        complianceInfo?.complianceAt ?? new Date().toISOString()
      );
      setCompletionInfo({
        allCompleted: Boolean(res?.data?.all_completed),
        hash: res?.data?.signed_sha256_hash || null,
      });
      setShowSuccess(true);
      toast.success('Document signed successfully!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to submit signature';
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const signingMetaHead = (
    <Head>
      <title>Document Ready for Your Signature — Sayina</title>
      <meta
        name="description"
        content="Tap to review and sign your document securely. ECT Act 25 of 2002 & POPIA compliant e-signature."
      />
      <meta key="og:title" property="og:title" content="Document Ready for Your Signature — Sayina" />
      <meta
        key="og:description"
        property="og:description"
        content="Tap to review and sign your document securely. ECT Act 25 of 2002 & POPIA compliant e-signature."
      />
      <meta key="twitter:title" name="twitter:title" content="Document Ready for Your Signature — Sayina" />
      <meta
        key="twitter:description"
        name="twitter:description"
        content="Tap to review and sign your document securely. ECT Act 25 of 2002 & POPIA compliant e-signature."
      />
    </Head>
  );

  if (isLoading) {
    return (
      <>
        {signingMetaHead}
        <div className="min-h-screen flex items-center justify-center bg-gray-50">
          <div className="text-center">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-4 border-[#D4A832] border-t-transparent mb-4" />
            <h2 className="text-lg font-semibold text-gray-800">Loading document...</h2>
          </div>
        </div>
      </>
    );
  }

  if (error) {
    return (
      <>
        {signingMetaHead}
        <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
          <Card className="max-w-md w-full border-t-4 border-t-[#D4A832]">
            <CardHeader>
              <CardTitle className="text-red-600">Unable to Open Signing Link</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-gray-600 mb-4">{error}</p>
              <Button onClick={() => router.push('/')}>Return to Homepage</Button>
            </CardContent>
          </Card>
        </div>
      </>
    );
  }

  if (!signingData) return null;

  if (showComplianceConsent) {
    return (
      <>
        {signingMetaHead}
        <div className="min-h-screen bg-gray-50">
          <header className="bg-[#1a1a1a] text-white px-6 py-4 flex items-center gap-3">
            <span className="font-bold text-[#D4A832] text-xl tracking-tight">SAYINA</span>
            <span className="text-gray-500">|</span>
            <span className="text-sm text-gray-200 truncate">{signingData.envelope.name}</span>
          </header>
          <div className="max-w-4xl mx-auto py-8">
            <ComplianceConsent
              onContinue={handleComplianceConsent}
              envelopeId={signingData.envelope.id}
              signerId={signingData.signer.id}
            />
          </div>
        </div>
      </>
    );
  }

  const canInteract = !signingData.requiresOTP || otpVerified;

  return (
    <>
      <Head>
        <title>Sign: {signingData.envelope.name} | Sayina</title>
        <meta name="description" content="Sign your document securely with Sayina" />
        <meta key="og:title" property="og:title" content="Document Ready for Your Signature — Sayina" />
        <meta
          key="og:description"
          property="og:description"
          content="Tap to review and sign your document securely. ECT Act 25 of 2002 & POPIA compliant e-signature."
        />
        <meta key="twitter:title" name="twitter:title" content="Document Ready for Your Signature — Sayina" />
        <meta
          key="twitter:description"
          name="twitter:description"
          content="Tap to review and sign your document securely. ECT Act 25 of 2002 & POPIA compliant e-signature."
        />
      </Head>
      {showWatermark && <Watermark show={true} />}

      {/* Mandatory Identity Verification OTP Modal (cannot dismiss via Esc/backdrop) */}
      <Modal
        isOpen={showOTPModal}
        onClose={() => {}}
        title="Identity Verification Required"
        size="sm"
        closeOnEsc={false}
        closeOnOverlayClick={false}
      >
        <div className="py-2 space-y-4" data-cy="otp-modal">
          <p className="text-sm text-gray-600">
            For your security under the ECT Act, please verify your identity before signing{' '}
            <strong>{signingData.envelope.name}</strong>.
          </p>

          <div className="space-y-2">
            <p className="text-xs font-medium text-gray-500">
              Choose how to receive your 6-digit verification code:
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              {signingData.signer.phone && (
                <button
                  type="button"
                  onClick={() => { setOtpMethod('sms'); setOtpSent(false); setOtpError(null); }}
                  className={`flex-1 flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium border cursor-pointer transition-colors ${
                    otpMethod === 'sms'
                      ? 'border-[#D4A832] bg-[#FEF8E2] text-[#1a1a1a] ring-1 ring-[#D4A832]'
                      : 'border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full border shrink-0 ${
                      otpMethod === 'sms' ? 'border-[#D4A832] bg-[#D4A832]' : 'border-gray-400 bg-white'
                    }`}
                  />
                  <span className="truncate">SMS ({signingData.signer.phone})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => { setOtpMethod('email'); setOtpSent(false); setOtpError(null); }}
                className={`flex-1 flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium border cursor-pointer transition-colors ${
                  otpMethod === 'email'
                    ? 'border-[#D4A832] bg-[#FEF8E2] text-[#1a1a1a] ring-1 ring-[#D4A832]'
                    : 'border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-gray-50'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full border shrink-0 ${
                    otpMethod === 'email' ? 'border-[#D4A832] bg-[#D4A832]' : 'border-gray-400 bg-white'
                  }`}
                />
                <span className="truncate">Email ({signingData.signer.email})</span>
              </button>
            </div>
          </div>

          {!otpSent ? (
            <Button
              onClick={handleSendOTP}
              disabled={isVerifyingOTP}
              className="w-full bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] font-semibold"
            >
              {isVerifyingOTP ? 'Sending code...' : `Send Code via ${otpMethod.toUpperCase()}`}
            </Button>
          ) : (
            <>
              <input
                type="text"
                inputMode="numeric"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit code"
                className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-center tracking-widest text-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
                maxLength={6}
              />
              <div className="flex gap-2">
                <Button variant="outline" onClick={handleSendOTP} disabled={isVerifyingOTP} className="flex-1">
                  Resend
                </Button>
                <Button
                  onClick={handleVerifyOTP}
                  disabled={isVerifyingOTP || otpCode.length < 4}
                  className="flex-1 bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] font-semibold"
                >
                  {isVerifyingOTP ? 'Verifying...' : 'Verify Code'}
                </Button>
              </div>
            </>
          )}

          {otpError && (
            <div className="space-y-2">
              <p className="text-red-600 text-sm">{otpError}</p>
              {otpMethod === 'sms' && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setOtpMethod('email');
                    setOtpError(null);
                    setOtpSent(false);
                  }}
                  className="w-full text-sm border-[#D4A832] text-[#1a1a1a] hover:bg-[#FEF8E2]"
                >
                  Switch to Email ({signingData.signer.email})
                </Button>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Completion Success Modal */}
      <Modal
        isOpen={showSuccess}
        onClose={() => router.push('/')}
        title="Document Signed!"
        size="sm"
        closeOnEsc={false}
        closeOnOverlayClick={false}
      >
        <div className="py-4 text-center space-y-3">
          <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h3 className="text-xl font-semibold text-gray-900">Thank You!</h3>
          <p className="text-sm text-gray-600">
            {completionInfo.allCompleted
              ? 'All parties have signed! A copy of the signed PDF and Certificate of Completion has been emailed to you.'
              : 'Your signature has been recorded securely. You will receive the completed copy once all remaining signers finish.'}
          </p>
          {completionInfo.hash && (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 text-left">
              <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">SHA-256 Verification Hash</p>
              <p className="text-xs font-mono text-gray-800 break-all mt-1">{completionInfo.hash}</p>
            </div>
          )}
          <div className="pt-2">
            <Button onClick={() => router.push('/')} className="bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] font-semibold">
              Done
            </Button>
          </div>

          {/* Viral growth loop CTA */}
          <div className="mt-4 pt-4 border-t border-gray-200">
            <div className="bg-[#141414] text-white rounded-xl p-4 text-center space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#D4A832]">
                Signed with Sayina
              </p>
              <p className="text-xs text-gray-300 leading-relaxed">
                Need to get your own documents signed fast? Start free with 5 documents/month, AI auto-detect &amp; WhatsApp sharing.
              </p>
              <a
                href="/auth/signup?ref=signed"
                className="inline-block mt-1 px-4 py-2 rounded-lg bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] text-xs font-bold transition-colors"
              >
                Create Free Account →
              </a>
            </div>
          </div>
        </div>
      </Modal>

      <div className="min-h-screen flex flex-col bg-gray-100 pb-20">
        <header className="bg-[#1a1a1a] text-white px-4 sm:px-6 py-3 flex items-center justify-between shadow">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-bold text-[#D4A832] text-xl tracking-tight shrink-0">SAYINA</span>
            <span className="text-gray-600">|</span>
            <span className="text-sm text-gray-100 truncate">{signingData.envelope.name}</span>
          </div>
          <div className="text-xs text-gray-400 hidden sm:block shrink-0">
            Signing as <span className="text-white font-medium">{signingData.signer.name}</span>
          </div>
        </header>

        <div className="bg-[#FEF8E2] border-b border-[#D4A832]/30 px-4 py-2 text-xs sm:text-sm text-[#6B5416] text-center">
          ECT Act 25 of 2002 (s13) &amp; POPIA Compliant — Your electronic signature and audit trail are securely recorded
        </div>

        <main className="flex-1 flex flex-col max-w-6xl w-full mx-auto p-2 sm:p-4">
          {canInteract ? (
            <div
              className="bg-white rounded-lg shadow border border-gray-200 overflow-hidden flex-1 flex flex-col"
              style={{ minHeight: 'calc(100vh - 200px)' }}
            >
              <PDFViewer
                url={pdfUrl}
                mode="signer"
                fields={normalizedFields}
                signerId="all"
                onSignSubmit={handleSignSubmit}
                watermark={showWatermark ? 'SAYINA FREE' : undefined}
                isSubmitting={isSubmitting}
              />
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8">
              <Card className="max-w-md w-full text-center">
                <CardContent className="py-8">
                  <p className="text-gray-700 mb-4">Please complete identity verification to view and sign this document.</p>
                  <Button
                    onClick={() => setShowOTPModal(true)}
                    className="bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] font-semibold"
                  >
                    Verify Identity
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}
        </main>
      </div>
    </>
  );
}
