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

interface SignatureFontOption {
  id: string;
  label: string;
  fontFamily: string;
  canvasFont: string;
  previewClass: string;
}

const SIGNATURE_FONTS: SignatureFontOption[] = [
  {
    id: 'dancing-script',
    label: 'Classic Cursive',
    fontFamily: '"Dancing Script", "Brush Script MT", cursive',
    canvasFont: '600 62px "Dancing Script", "Brush Script MT", cursive',
    previewClass: 'text-3xl',
  },
  {
    id: 'great-vibes',
    label: 'Executive',
    fontFamily: '"Great Vibes", "Segoe Script", cursive',
    canvasFont: '400 66px "Great Vibes", "Segoe Script", cursive',
    previewClass: 'text-3xl',
  },
  {
    id: 'allura',
    label: 'Formal Script',
    fontFamily: '"Allura", "Apple Chancery", cursive',
    canvasFont: '400 66px "Allura", "Apple Chancery", cursive',
    previewClass: 'text-3xl',
  },
  {
    id: 'caveat',
    label: 'Natural Pen',
    fontFamily: '"Caveat", "Segoe Script", cursive',
    canvasFont: '600 64px "Caveat", "Segoe Script", cursive',
    previewClass: 'text-3xl',
  },
  {
    id: 'sacramento',
    label: 'Modern Minimal',
    fontFamily: '"Sacramento", "Segoe Script", cursive',
    canvasFont: '400 66px "Sacramento", "Segoe Script", cursive',
    previewClass: 'text-3xl',
  },
  {
    id: 'pacifico',
    label: 'Bold Smooth',
    fontFamily: '"Pacifico", "Brush Script MT", cursive',
    canvasFont: '400 54px "Pacifico", "Brush Script MT", cursive',
    previewClass: 'text-2xl',
  },
];

const INK_COLORS = [
  { id: 'navy', label: 'Navy', hex: '#1e3a5f' },
  { id: 'black', label: 'Black', hex: '#111827' },
  { id: 'blue', label: 'Blue', hex: '#1d4ed8' },
];

/**
 * Render typed name in the chosen signature font & ink color onto an offscreen canvas.
 */
const renderTypedSignatureDataUrl = async (
  text: string,
  font: SignatureFontOption,
  inkColor: string
): Promise<string> => {
  const safeText = text.trim();
  if (!safeText) return '';

  // Wait briefly for the Google Font to load so canvas stamps the exact chosen style
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await Promise.race([
        document.fonts.load(font.canvasFont, safeText),
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]);
    } catch (_) {}
  }

  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = inkColor;
  ctx.font = font.canvasFont;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(safeText, canvas.width / 2, canvas.height / 2, canvas.width - 40);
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
  const [selectedFontId, setSelectedFontId] = useState<string>(SIGNATURE_FONTS[0].id);
  const [selectedInkColor, setSelectedInkColor] = useState<string>(INK_COLORS[0].hex);
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [adoptedSignature, setAdoptedSignature] = useState<string | null>(null);
  const [adoptedInitials, setAdoptedInitials] = useState<string | null>(null);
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
    const targetField = relevantFields.find((f) => f.id === fieldId);
    const groupKey =
      targetField?.type === 'checkbox' && targetField.groupName?.trim()
        ? targetField.groupName.trim().toLowerCase()
        : '';

    setFieldValues((prev) => {
      const next: Record<string, any> = { ...prev, [fieldId]: value };
      // Mutually exclusive radio behavior for grouped checkboxes (e.g. Yes / No pairs)
      if (groupKey && value === true) {
        for (const f of relevantFields) {
          if (
            f.id !== fieldId &&
            f.type === 'checkbox' &&
            f.groupName?.trim().toLowerCase() === groupKey
          ) {
            next[f.id] = false;
          }
        }
      }
      return next;
    });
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

  const handleAdoptSignature = async () => {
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
      const chosenFont =
        SIGNATURE_FONTS.find((f) => f.id === selectedFontId) || SIGNATURE_FONTS[0];
      dataUrl = await renderTypedSignatureDataUrl(typedSignature, chosenFont, selectedInkColor);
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
    } else if (activeSigField.type === 'initials' || (activeSigField.type as string) === 'initial') {
      setAdoptedInitials(dataUrl);
    }
    setActiveSigField(null);
  };

  const handleApplyAdopted = (fieldId: string, dataUrl: string | null) => {
    if (!dataUrl) return;
    handleFieldChange(fieldId, dataUrl);
  };

  // Partition required items: ungrouped fields + unique required checkbox choice groups
  const checkboxGroupMap = new Map<string, { key: string; label: string; required: boolean; fields: Field[] }>();
  const ungroupedRequiredFields: Field[] = [];

  for (const f of relevantFields) {
    const rawGroup = f.type === 'checkbox' && f.groupName?.trim() ? f.groupName.trim() : '';
    if (rawGroup) {
      const key = rawGroup.toLowerCase();
      const existing = checkboxGroupMap.get(key) || { key, label: rawGroup, required: false, fields: [] };
      if (f.required !== false) existing.required = true;
      existing.fields.push(f);
      checkboxGroupMap.set(key, existing);
    } else if (f.required !== false) {
      ungroupedRequiredFields.push(f);
    }
  }

  const requiredGroups = Array.from(checkboxGroupMap.values()).filter((g) => g.required);
  const satisfiedGroupKeys = new Set(
    Array.from(checkboxGroupMap.values())
      .filter((g) => g.fields.some((f) => fieldValues[f.id] === true))
      .map((g) => g.key)
  );

  const totalRequiredCount = ungroupedRequiredFields.length + requiredGroups.length;
  const completedRequiredCount =
    ungroupedRequiredFields.filter((f) => isFieldCompleted(f, fieldValues[f.id])).length +
    requiredGroups.filter((g) => satisfiedGroupKeys.has(g.key)).length;

  const handleSubmit = () => {
    const missingGroup = requiredGroups.find((g) => !satisfiedGroupKeys.has(g.key));
    if (missingGroup) {
      toast.error(
        `Please select an option for "${missingGroup.label}" (${completedRequiredCount}/${totalRequiredCount} required items done).`
      );
      return;
    }

    const missing = ungroupedRequiredFields.filter((f) => !isFieldCompleted(f, fieldValues[f.id]));
    if (missing.length > 0) {
      toast.error(
        `Please complete all required fields (${completedRequiredCount}/${totalRequiredCount} done).`
      );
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
          const groupKey =
            field.type === 'checkbox' && field.groupName?.trim()
              ? field.groupName.trim().toLowerCase()
              : '';
          const groupIsSatisfied = Boolean(groupKey && satisfiedGroupKeys.has(groupKey));
          const groupIsRequired = Boolean(groupKey && checkboxGroupMap.get(groupKey)?.required);
          const fieldIsOptional = groupKey ? !groupIsRequired : field.required === false;

          let boxBorderClass = 'border-2 border-[#D4A832] bg-[#FFFDF5]/95 hover:bg-[#FEF8E2]';
          if (done) {
            boxBorderClass = 'border-2 border-green-500 bg-white/95';
          } else if (groupIsSatisfied || fieldIsOptional) {
            boxBorderClass = 'border border-gray-300 bg-white/85 hover:border-[#D4A832]';
          }

          return (
            <div
              key={field.id}
              data-cy={isSig ? 'signature-field' : `field-${field.type}`}
              className={`absolute pointer-events-auto rounded transition-colors ${boxBorderClass}`}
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
                            handleApplyAdopted(field.id, adoptedSignature);
                          }}
                          className="absolute -bottom-6 left-0 bg-[#1a1a1a] text-[#D4A832] text-[10px] px-2 py-0.5 rounded shadow whitespace-nowrap hover:bg-black"
                        >
                          Reuse Signature
                        </button>
                      )}
                      {adoptedInitials && (field.type === 'initials' || (field.type as string) === 'initial') && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApplyAdopted(field.id, adoptedInitials);
                          }}
                          className="absolute -bottom-6 left-0 bg-[#1a1a1a] text-[#D4A832] text-[10px] px-2 py-0.5 rounded shadow whitespace-nowrap hover:bg-black"
                        >
                          Reuse Initials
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
                  penColor={selectedInkColor}
                  canvasProps={{
                    width: 440,
                    height: 160,
                    className: 'w-full h-40 cursor-crosshair',
                  }}
                />
              </div>
              <div className="flex justify-between items-center text-xs text-gray-500">
                <div className="flex items-center gap-2">
                  <span>Ink:</span>
                  {INK_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedInkColor(c.hex)}
                      title={c.label}
                      className={`h-5 w-5 rounded-full border-2 cursor-pointer transition-transform ${
                        selectedInkColor === c.hex ? 'border-[#D4A832] scale-110' : 'border-gray-300'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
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
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  type="text"
                  value={typedSignature}
                  onChange={(e) => setTypedSignature(e.target.value)}
                  placeholder={activeSigField?.type === 'signature' ? 'Type your full name' : 'Type your initials'}
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-gray-500">Ink:</span>
                  {INK_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedInkColor(c.hex)}
                      title={c.label}
                      className={`h-6 w-6 rounded-full border-2 cursor-pointer transition-transform ${
                        selectedInkColor === c.hex ? 'border-[#D4A832] scale-110' : 'border-gray-300'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </div>

              <p className="text-xs text-gray-500">Select a signature style:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-0.5">
                {SIGNATURE_FONTS.map((font) => {
                  const isSelected = selectedFontId === font.id;
                  const displayText =
                    typedSignature.trim() ||
                    (activeSigField?.type === 'signature' ? 'Your Signature' : 'JS');
                  return (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => setSelectedFontId(font.id)}
                      className={`text-left rounded-lg border-2 px-3 py-2.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#D4A832] bg-[#FEF8E2]'
                          : 'border-gray-200 bg-gray-50 hover:border-gray-300'
                      }`}
                    >
                      <div
                        className={`${font.previewClass} leading-tight truncate select-none min-h-[38px] flex items-center`}
                        style={{
                          fontFamily: font.fontFamily,
                          color: typedSignature.trim() ? selectedInkColor : '#9ca3af',
                        }}
                      >
                        {displayText}
                      </div>
                      <div className="mt-1 flex items-center justify-between">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                          {font.label}
                        </span>
                        {isSelected && (
                          <span className="text-[10px] font-bold text-[#8A6D1B]">Selected</span>
                        )}
                      </div>
                    </button>
                  );
                })}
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
              className="bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] font-semibold"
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
                {completedRequiredCount} of {totalRequiredCount}
              </span>{' '}
              required field{totalRequiredCount !== 1 ? 's' : ''} completed
              {completedRequiredCount < totalRequiredCount && (
                <span className="text-gray-400 ml-2 hidden sm:inline">
                  — click highlighted boxes on each page to sign
                </span>
              )}
            </div>
            <button
              type="button"
              data-cy="submit-signature"
              onClick={handleSubmit}
              disabled={isSubmitting || completedRequiredCount < totalRequiredCount}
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
