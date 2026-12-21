'use client';
import { useState, useRef, useEffect } from 'react';
import SignatureCanvas from 'react-signature-canvas';
import { toast } from 'react-hot-toast';
import { Field } from '@/lib/types/envelope';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

export interface SignatureData {
  fieldId: string;
  value: string | boolean;
}

interface FieldInteractorProps {
  fields: Field[];
  onSubmit: (data: SignatureData[]) => void;
  currentPage: number;
  scale: number;
  signerId?: number | string;
  isSubmitting?: boolean;
}

const isSignatureType = (type: string) =>
  type === 'signature' || type === 'initials' || type === 'initial';

const isFieldCompleted = (field: Field, value: any): boolean => {
  if (field.type === 'checkbox') {
    return value === true;
  }
  if (value === undefined || value === null) return false;
  return String(value).trim().length > 0;
};

/**
 * Render typed name in a clean cursive signature style onto an offscreen canvas.
 */
const renderTypedSignatureDataUrl = (text: string): string => {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 140;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#1e3a5f';
  ctx.font = 'italic 54px "Brush Script MT", "Segoe Script", "Apple Chancery", Georgia, serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text.trim(), canvas.width / 2, canvas.height / 2, canvas.width - 32);
  return canvas.toDataURL('image/png');
};

export default function FieldInteractor({
  fields,
  onSubmit,
  currentPage,
  scale,
  signerId,
  isSubmitting = false,
}: FieldInteractorProps) {
  const [fieldValues, setFieldValues] = useState<Record<string, any>>({});
  const [activeSigField, setActiveSigField] = useState<Field | null>(null);
  const [sigTab, setSigTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [typedSignature, setTypedSignature] = useState('');
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [adoptedSignature, setAdoptedSignature] = useState<string | null>(null);
  const modalCanvasRef = useRef<SignatureCanvas | null>(null);

  // Filter fields for this signer (when signerId === 'all' or undefined, show all passed fields)
  const relevantFields =
    signerId === undefined || signerId === 'all' || signerId === ''
      ? fields
      : fields.filter((f) => String(f.signerId) === String(signerId));

  // Auto-initialize sensible defaults (date, dropdown) so untouched defaults submit properly
  useEffect(() => {
    const today = new Date().toISOString().split('T')[0];
    setFieldValues((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const f of relevantFields) {
        if (next[f.id] !== undefined) continue;
        if (f.type === 'date') {
          next[f.id] = today;
          changed = true;
        } else if (f.type === 'dropdown' && Array.isArray(f.options) && f.options.length > 0) {
          next[f.id] = f.options[0];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields.length]);

  const handleFieldChange = (fieldId: string, value: any) => {
    setFieldValues((prev) => ({ ...prev, [fieldId]: value }));
  };

  const openSignatureModal = (field: Field) => {
    setActiveSigField(field);
    setSigTab('draw');
    setTypedSignature('');
    setUploadedPreview(null);
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) {
      toast.error('Please upload a PNG or JPG image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Image must be 2 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAdoptSignature = () => {
    if (!activeSigField) return;
    let dataUrl = '';

    if (sigTab === 'draw') {
      if (!modalCanvasRef.current || modalCanvasRef.current.isEmpty()) {
        toast.error('Please draw your signature first.');
        return;
      }
      dataUrl = modalCanvasRef.current.toDataURL('image/png');
    } else if (sigTab === 'type') {
      if (!typedSignature.trim()) {
        toast.error('Please type your name to create a signature.');
        return;
      }
      dataUrl = renderTypedSignatureDataUrl(typedSignature);
    } else if (sigTab === 'upload') {
      if (!uploadedPreview) {
        toast.error('Please choose a signature image file.');
        return;
      }
      dataUrl = uploadedPreview;
    }

    if (!dataUrl) {
      toast.error('Could not capture signature. Please try again.');
      return;
    }

    handleFieldChange(activeSigField.id, dataUrl);
    if (activeSigField.type === 'signature') {
      setAdoptedSignature(dataUrl);
    }
    setActiveSigField(null);
  };

  const handleApplyAdopted = (fieldId: string) => {
    if (!adoptedSignature) return;
    handleFieldChange(fieldId, adoptedSignature);
  };

  const requiredFields = relevantFields.filter((f) => f.required !== false);
  const completedRequired = requiredFields.filter((f) => isFieldCompleted(f, fieldValues[f.id]));

  const handleSubmit = () => {
    const missing = requiredFields.filter((f) => !isFieldCompleted(f, fieldValues[f.id]));
    if (missing.length > 0) {
      toast.error(`Please complete all required fields (${completedRequired.length}/${requiredFields.length} done).`);
      return;
    }

    const payload: SignatureData[] = relevantFields
      .filter((f) => fieldValues[f.id] !== undefined)
      .map((f) => ({
        fieldId: f.id,
        value: fieldValues[f.id],
      }));

    onSubmit(payload);
  };

  const currentFields = relevantFields.filter((field) => field.page === currentPage);

  return (
    <>
      <div className="absolute inset-0 z-10 pointer-events-none">
        {currentFields.map((field) => {
          const val = fieldValues[field.id];
          const done = isFieldCompleted(field, val);
          const isSig = isSignatureType(field.type);

          return (
            <div
              key={field.id}
              data-cy={isSig ? 'signature-field' : `field-${field.type}`}
              className={`absolute pointer-events-auto rounded transition-colors ${
                done
                  ? 'border-2 border-green-500 bg-white/95'
                  : 'border-2 border-[#D4A832] bg-[#FFFDF5]/95 hover:bg-[#FEF8E2]'
              }`}
              style={{
                left: field.x * scale,
                top: field.y * scale,
                width: field.width * scale,
                height: field.height * scale,
                transformOrigin: 'top left',
              }}
            >
              {isSig ? (
                <div className="w-full h-full relative flex items-center justify-center">
                  {val ? (
                    <button
                      type="button"
                      onClick={() => openSignatureModal(field)}
                      className="w-full h-full p-1 flex items-center justify-center cursor-pointer"
                      title="Click to change signature"
                    >
                      <img src={val} alt="Signature" className="max-w-full max-h-full object-contain" />
                    </button>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-0.5 px-1">
                      <button
                        type="button"
                        onClick={() => openSignatureModal(field)}
                        className="w-full h-full flex items-center justify-center text-xs font-semibold text-[#8A6D1B] cursor-pointer"
                      >
                        {field.type === 'signature' ? 'Click to Sign' : 'Click to Initial'}
                      </button>
                      {adoptedSignature && field.type === 'signature' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApplyAdopted(field.id);
                          }}
                          className="absolute -bottom-6 left-0 bg-[#1a1a1a] text-[#D4A832] text-[10px] px-2 py-0.5 rounded shadow whitespace-nowrap hover:bg-black"
                        >
                          Reuse Signature
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : field.type === 'date' ? (
                <input
                  type="date"
                  className="w-full h-full px-1.5 text-xs bg-transparent focus:outline-none"
                  value={val || ''}
                  onChange={(e) => handleFieldChange(field.id, e.target.value)}
                />
              ) : field.type === 'checkbox' ? (
                <div className="w-full h-full flex items-center justify-center">
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-[#D4A832] cursor-pointer"
                    checked={Boolean(val)}
                    onChange={(e) => handleFieldChange(field.id, e.target.checked)}
                  />
                </div>
              ) : field.type === 'dropdown' ? (
                <select
                  className="w-full h-full px-1 text-xs bg-transparent border-0 focus:outline-none"
                  value={val || ''}
                  onChange={(e) => handleFieldChange(field.id, e.target.value)}
                >
                  {(field.options || []).map((opt, i) => (
                    <option key={i} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  className="w-full h-full px-1.5 text-xs bg-transparent focus:outline-none"
                  placeholder={field.label || 'Enter text...'}
                  value={val || ''}
                  onChange={(e) => handleFieldChange(field.id, e.target.value)}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Signature Adoption Modal (Draw / Type / Upload) */}
      <Modal
        isOpen={Boolean(activeSigField)}
        onClose={() => setActiveSigField(null)}
        title={activeSigField?.type === 'signature' ? 'Adopt Your Signature' : 'Adopt Your Initials'}
        size="md"
      >
        <div className="space-y-4">
          <div className="flex border-b border-gray-200">
            {([
              { id: 'draw', label: 'Draw' },
              { id: 'type', label: 'Type' },
              { id: 'upload', label: 'Upload' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSigTab(tab.id)}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                  sigTab === tab.id
                    ? 'border-[#D4A832] text-[#1a1a1a]'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {sigTab === 'draw' && (
            <div className="space-y-2">
              <div className="border-2 border-dashed border-gray-300 rounded-lg bg-gray-50 overflow-hidden">
                <SignatureCanvas
                  ref={modalCanvasRef}
                  penColor="#1e3a5f"
                  canvasProps={{
                    width: 440,
                    height: 160,
                    className: 'w-full h-40 cursor-crosshair',
                  }}
                />
              </div>
              <div className="flex justify-between items-center text-xs text-gray-500">
                <span>Sign above using your mouse or finger</span>
                <button
                  type="button"
                  onClick={() => modalCanvasRef.current?.clear()}
                  className="text-red-600 hover:underline font-medium"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {sigTab === 'type' && (
            <div className="space-y-3">
              <input
                type="text"
                value={typedSignature}
                onChange={(e) => setTypedSignature(e.target.value)}
                placeholder={activeSigField?.type === 'signature' ? 'Type your full name' : 'Type your initials'}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
              />
              <div className="border-2 border-dashed border-gray-300 rounded-lg bg-gray-50 h-28 flex items-center justify-center px-4 overflow-hidden">
                {typedSignature.trim() ? (
                  <span
                    className="text-4xl text-[#1e3a5f] italic select-none truncate"
                    style={{ fontFamily: '"Brush Script MT", "Segoe Script", Georgia, serif' }}
                  >
                    {typedSignature}
                  </span>
                ) : (
                  <span className="text-sm text-gray-400">Preview will appear here</span>
                )}
              </div>
            </div>
          )}

          {sigTab === 'upload' && (
            <div className="space-y-3">
              <label className="block border-2 border-dashed border-gray-300 rounded-lg bg-gray-50 p-6 text-center cursor-pointer hover:border-[#D4A832]">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/jpg"
                  className="hidden"
                  onChange={handleUploadFile}
                />
                {uploadedPreview ? (
                  <img src={uploadedPreview} alt="Uploaded signature" className="max-h-28 mx-auto object-contain" />
                ) : (
                  <div>
                    <p className="text-sm font-medium text-gray-700">Click to choose PNG or JPG image</p>
                    <p className="text-xs text-gray-400 mt-1">Maximum file size: 2 MB</p>
                  </div>
                )}
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <Button variant="outline" onClick={() => setActiveSigField(null)}>
              Cancel
            </Button>
            <Button
              onClick={handleAdoptSignature}
              className="bg-[#D4A832] hover:bg-[#c49a28] text-white"
            >
              Adopt &amp; Apply
            </Button>
          </div>
        </div>
      </Modal>

      {/* Sticky Bottom Signing Bar */}
      {relevantFields.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-[#1a1a1a] border-t border-[#D4A832]/40 px-4 py-3 shadow-lg">
          <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-sm text-gray-200">
              <span className="font-semibold text-[#D4A832]">
                {completedRequired.length} of {requiredFields.length}
              </span>{' '}
              required field{requiredFields.length !== 1 ? 's' : ''} completed
              {completedRequired.length < requiredFields.length && (
                <span className="text-gray-400 ml-2 hidden sm:inline">
                  — click highlighted boxes on each page to sign
                </span>
              )}
            </div>
            <button
              type="button"
              data-cy="submit-signature"
              onClick={handleSubmit}
              disabled={isSubmitting || completedRequired.length < requiredFields.length}
              className="w-full sm:w-auto px-6 py-2.5 rounded-lg font-semibold text-sm bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {isSubmitting ? 'Submitting & Sealing PDF...' : 'Finish & Sign Document'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
