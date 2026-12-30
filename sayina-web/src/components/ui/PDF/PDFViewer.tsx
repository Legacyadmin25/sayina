import { useState, useEffect, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { toast } from 'react-hot-toast';
import axios from 'axios';
import FieldPlacer from './FieldPlacer';

// react-pdf uses browser-only APIs — must be loaded client-side only (no SSR)
const DocumentViewer = dynamic(() => import('./DocumentViewer'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center bg-secondary-50">
      <div className="flex items-center gap-2 text-secondary-400 text-sm">
        <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
        Loading document…
      </div>
    </div>
  ),
});
import FieldInteractor, { SignatureData } from './FieldInteractor';
import { Field, FieldType } from '@/lib/types/envelope';
import { Button } from '@/components/ui/Button';
import { useTranslation } from '@/hooks/useTranslation';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';

interface PDFViewerProps {
  file?: File | null;
  url?: string;
  mode: 'builder' | 'signer' | 'preview';
  fields: Field[];
  onFieldChange?: (fields: Field[]) => void;
  onSignSubmit?: (data: SignatureData[]) => void;
  onPageChange?: (page: number) => void;
  onDocumentLoad?: (numPages: number) => void;
  watermark?: string;
  signerId?: number | string;
  documentId?: string;
  isSubmitting?: boolean;
}

export default function PDFViewer({
  file,
  url,
  mode,
  fields,
  onFieldChange,
  onSignSubmit,
  onPageChange,
  onDocumentLoad,
  watermark,
  signerId = 0,
  documentId,
  isSubmitting = false,
}: PDFViewerProps) {
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [activeTool, setActiveTool] = useState<FieldType>('text');
  const [isPlacing, setIsPlacing] = useState(false);
  const [keepPlacing, setKeepPlacing] = useState(true);
  const [activeSignerId, setActiveSignerId] = useState<number>(typeof signerId === 'number' ? signerId : 0);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translatedUrl, setTranslatedUrl] = useState<string | null>(null);
  const [showTranslated, setShowTranslated] = useState(false);
  const [translateProgress, setTranslateProgress] = useState(0);
  const historyRef = useRef<Field[][]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);

  // Clear selection if selected field no longer exists (e.g. deleted or undo)
  useEffect(() => {
    if (selectedFieldId && !fields.some((f) => f.id === selectedFieldId)) {
      setSelectedFieldId(null);
    }
  }, [fields, selectedFieldId]);

  // Keep activeSignerId synced whenever parent changes signerId prop
  useEffect(() => {
    if (typeof signerId === 'number') {
      setActiveSignerId(signerId);
    }
  }, [signerId]);

  // Default desktop zoom so A4 forms fill the workspace cleanly without SSR mismatch
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setScale(1.25);
    }
  }, []);

  // Notify parent on page changes
  useEffect(() => {
    if (onPageChange) {
      onPageChange(currentPage);
    }
  }, [currentPage, onPageChange]);

  const { t, getAvailableLanguages, currentLanguage } = useTranslation();

  // Determine the source for the PDF (file or URL)
  const pdfSource = file || url;

  // Handle document load success
  const handleDocumentLoadSuccess = (pages: number) => {
    setNumPages(pages);
    if (onDocumentLoad) {
      onDocumentLoad(pages);
    }
  };

  // Navigation functions
  const goToPrevPage = () => {
    setCurrentPage((prev) => Math.max(prev - 1, 1));
  };

  const goToNextPage = () => {
    setCurrentPage((prev) => Math.min(prev + 1, numPages));
  };

  // Zoom functions
  const zoomIn = () => setScale((prev) => Math.min(prev + 0.1, 3.0));
  const zoomOut = () => setScale((prev) => Math.max(prev - 0.1, 0.5));
  const resetZoom = () => setScale(1.0);

  // Push history & update fields
  const handleFieldChange = useCallback(
    (updatedFields: Field[]) => {
      try {
        if (mode === 'builder') {
          historyRef.current = [...historyRef.current.slice(-24), fields];
          setCanUndo(true);
        }
        if (onFieldChange) {
          onFieldChange(updatedFields);
        }
      } catch (error) {
        toast.error('Failed to update fields');
        console.error('Error updating fields:', error);
      }
    },
    [mode, fields, onFieldChange]
  );

  const handleUndo = useCallback(() => {
    if (historyRef.current.length === 0 || !onFieldChange) return;
    const prev = historyRef.current[historyRef.current.length - 1];
    historyRef.current = historyRef.current.slice(0, -1);
    setCanUndo(historyRef.current.length > 0);
    onFieldChange(prev);
  }, [onFieldChange]);

  const handleClearPage = () => {
    const pageFields = fields.filter((f) => f.page === currentPage);
    if (pageFields.length === 0) return;
    handleFieldChange(fields.filter((f) => f.page !== currentPage));
    toast.success(`Cleared ${pageFields.length} field(s) from page ${currentPage}`);
  };

  // Handle signature submission (parent handles async request & success/error toasts)
  const handleSignSubmit = (data: SignatureData[]) => {
    if (onSignSubmit) {
      onSignSubmit(data);
    }
  };

  // Handle tool selection — clicking the active tool again toggles back to Select/Move
  const handleToolSelect = (tool: FieldType) => {
    if (isPlacing && activeTool === tool) {
      setIsPlacing(false);
    } else {
      setActiveTool(tool);
      setIsPlacing(true);
    }
  };

  // Keyboard shortcuts for blazing-fast form tagging in builder mode
  useEffect(() => {
    if (mode !== 'builder') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'escape' || key === 'v') {
        setIsPlacing(false);
      } else if (key === 't') {
        setActiveTool('text');
        setIsPlacing(true);
      } else if (key === 's') {
        setActiveTool('signature');
        setIsPlacing(true);
      } else if (key === 'i') {
        setActiveTool('initials');
        setIsPlacing(true);
      } else if (key === 'd') {
        setActiveTool('date');
        setIsPlacing(true);
      } else if (key === 'c') {
        setActiveTool('checkbox');
        setIsPlacing(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, handleUndo]);

  // Handle document translation
  const translateDocument = async (targetLanguage: string) => {
    if (!documentId) {
      toast.error(t('document_id_required'));
      return;
    }

    setIsTranslating(true);
    setTranslateProgress(10);

    try {
      const response = await axios.post(`/api/v1/documents/${documentId}/translate`, {
        targetLanguage,
      });

      setTranslateProgress(100);

      if (response.data.success) {
        setTranslatedUrl(response.data.data.translatedPdfUrl);
        setShowTranslated(true);
        toast.success(t('document_translated_success'));
      } else {
        toast.error(t('document_translation_failed'));
      }
    } catch (error) {
      console.error('Translation error:', error);
      toast.error(t('document_translation_failed'));
    } finally {
      setIsTranslating(false);
    }
  };

  if (!pdfSource) {
    return (
      <div className="flex items-center justify-center h-full bg-secondary-50">
        <p className="text-secondary-500">No document to display</p>
      </div>
    );
  }

  const currentPageFieldCount = fields.filter((f) => f.page === currentPage).length;
  const selectedField = selectedFieldId ? fields.find((f) => f.id === selectedFieldId) || null : null;
  const requiredCount = fields.filter((f) => f.required !== false).length;
  const optionalCount = fields.length - requiredCount;

  const existingCheckboxGroups = Array.from(
    new Set(
      fields
        .filter((f) => f.type === 'checkbox' && f.groupName && f.groupName.trim())
        .map((f) => f.groupName!.trim())
    )
  ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const getNextSuggestedGroupName = () => {
    const used = new Set(existingCheckboxGroups.map((g) => g.toLowerCase()));
    let n = 1;
    while (used.has(`q${n}`)) n += 1;
    return `Q${n}`;
  };

  const handleToggleSelectedRequired = () => {
    if (!selectedField) return;
    const nextRequired = selectedField.required === false;
    const groupKey =
      selectedField.type === 'checkbox' && selectedField.groupName?.trim()
        ? selectedField.groupName.trim().toLowerCase()
        : '';
    handleFieldChange(
      fields.map((f) => {
        if (groupKey && f.type === 'checkbox' && f.groupName?.trim().toLowerCase() === groupKey) {
          return { ...f, required: nextRequired };
        }
        return f.id === selectedField.id ? { ...f, required: nextRequired } : f;
      })
    );
  };

  const handleUpdateSelectedGroup = (rawValue: string) => {
    if (!selectedField || selectedField.type !== 'checkbox') return;
    const trimmed = rawValue.trim().slice(0, 64);
    const matchingExisting = trimmed
      ? fields.find(
          (f) =>
            f.id !== selectedField.id &&
            f.type === 'checkbox' &&
            f.groupName?.trim().toLowerCase() === trimmed.toLowerCase()
        )
      : undefined;

    handleFieldChange(
      fields.map((f) => {
        if (f.id !== selectedField.id) return f;
        if (!trimmed) {
          return { ...f, groupName: undefined };
        }
        return {
          ...f,
          groupName: trimmed,
          required: matchingExisting ? matchingExisting.required !== false : true,
        };
      })
    );
  };

  const handleUpdateSelectedLabel = (label: string) => {
    if (!selectedField) return;
    handleFieldChange(
      fields.map((f) => (f.id === selectedField.id ? { ...f, label } : f))
    );
  };

  const handleDeleteSelected = () => {
    if (!selectedField) return;
    handleFieldChange(fields.filter((f) => f.id !== selectedField.id));
    setSelectedFieldId(null);
  };

  const handleSetAllRequired = (required: boolean) => {
    if (fields.length === 0) return;
    handleFieldChange(fields.map((f) => ({ ...f, required })));
    toast.success(
      required
        ? `All ${fields.length} field(s) marked Mandatory *`
        : `All ${fields.length} field(s) marked Optional`
    );
  };

  return (
    <div className="flex flex-col h-full rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="bg-white border-b border-secondary-200 p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2">
          <Button variant="secondary" size="sm" onClick={goToPrevPage} disabled={currentPage <= 1}>
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" />
            </svg>
          </Button>
          <span className="text-sm font-medium whitespace-nowrap">
            {currentPage} / {numPages || '?'}
          </span>
          <Button variant="secondary" size="sm" onClick={goToNextPage} disabled={!numPages || currentPage >= numPages}>
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
            </svg>
          </Button>
        </div>

        <div className="flex items-center space-x-2">
          <Button variant="secondary" size="sm" onClick={zoomOut} disabled={scale <= 0.5}>
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M5 10a1 1 0 011-1h8a1 1 0 110 2H6a1 1 0 01-1-1z" clipRule="evenodd" />
            </svg>
          </Button>
          <span className="text-sm">{Math.round(scale * 100)}%</span>
          <Button variant="secondary" size="sm" onClick={zoomIn} disabled={scale >= 3}>
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 01-1 1h-1a1 1 0 110-2h1v-3a1 1 0 01-1-1z" clipRule="evenodd" />
            </svg>
          </Button>
          <Button variant="secondary" size="sm" onClick={resetZoom}>
            Reset
          </Button>

          {/* Translation Button */}
          {documentId && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="default" size="sm" disabled={isTranslating} className="ml-2">
                  {isTranslating ? `${t('translating')} (${translateProgress}%)` : t('translate')}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-56 p-2">
                <div className="space-y-2">
                  <h3 className="font-medium text-sm">{t('select_language')}</h3>
                  <Select onValueChange={(value) => translateDocument(value)} defaultValue={currentLanguage}>
                    <SelectTrigger>
                      <SelectValue placeholder={t('select_language')} />
                    </SelectTrigger>
                    <SelectContent>
                      {getAvailableLanguages().map((lang) => (
                        <SelectItem key={lang.code} value={lang.code}>
                          {lang.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </PopoverContent>
            </Popover>
          )}

          {translatedUrl && (
            <Button variant="secondary" size="sm" onClick={() => setShowTranslated(!showTranslated)} className="ml-2">
              {showTranslated ? t('view_original') : t('view_translated')}
            </Button>
          )}
        </div>

        {mode === 'builder' && (
          <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto">
            {/* Select / Move Mode */}
            <button
              type="button"
              onClick={() => setIsPlacing(false)}
              title="Select & Move fields (Esc / V)"
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium border transition-colors ${
                !isPlacing
                  ? 'bg-[#1a1a1a] text-[#D4A832] border-[#1a1a1a]'
                  : 'bg-white text-secondary-700 border-secondary-200 hover:bg-secondary-50'
              }`}
            >
              <span>↖</span>
              <span>Select</span>
            </button>

            {([
              { key: 'signature', label: 'Signature', icon: '✍️', shortcut: 'S' },
              { key: 'initials',  label: 'Initials',  icon: '🔤', shortcut: 'I' },
              { key: 'text',      label: 'Text',      icon: '𝐓',  shortcut: 'T' },
              { key: 'date',      label: 'Date',      icon: '📅', shortcut: 'D' },
              { key: 'checkbox',  label: 'Checkbox',  icon: '☑️', shortcut: 'C' },
              { key: 'dropdown',  label: 'Dropdown',  icon: '▾',  shortcut: ''  },
              { key: 'stamp',     label: 'Stamp',     icon: '🔴', shortcut: ''  },
            ] as { key: FieldType; label: string; icon: string; shortcut: string }[]).map(({ key, label, icon, shortcut }) => {
              const selected = isPlacing && activeTool === key;
              return (
                <button
                  type="button"
                  key={key}
                  onClick={() => handleToolSelect(key)}
                  title={shortcut ? `${label} (Shortcut: ${shortcut})` : label}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium border transition-colors ${
                    selected
                      ? 'bg-primary-500 text-white border-primary-500 shadow-sm'
                      : 'bg-white text-secondary-700 border-secondary-200 hover:bg-secondary-50'
                  }`}
                >
                  <span>{icon}</span>
                  <span>{label}</span>
                </button>
              );
            })}

            {/* Multi-place toggle */}
            <button
              type="button"
              onClick={() => setKeepPlacing((v) => !v)}
              title="Keep selected tool active after each click so you can place many fields rapidly"
              className={`flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium border transition-colors ${
                keepPlacing
                  ? 'bg-[#FEF8E2] text-[#6B5416] border-[#D4A832]'
                  : 'bg-white text-secondary-500 border-secondary-200 hover:bg-secondary-50'
              }`}
            >
              <span>📌</span>
              <span>Multi</span>
            </button>

            {/* Undo & Clear Page */}
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              className="px-2 py-1.5 rounded text-xs font-medium border border-secondary-200 bg-white text-secondary-700 hover:bg-secondary-50 disabled:opacity-40"
            >
              ↩ Undo
            </button>
            <button
              type="button"
              onClick={handleClearPage}
              disabled={currentPageFieldCount === 0}
              title="Remove all fields on this page"
              className="px-2 py-1.5 rounded text-xs font-medium border border-red-200 bg-white text-red-600 hover:bg-red-50 disabled:opacity-40"
            >
              Clear Page ({currentPageFieldCount})
            </button>
          </div>
        )}
      </div>

      {/* Field Properties & Mandatory Bar (builder mode) */}
      {mode === 'builder' && (
        <div className="bg-gray-50 border-b border-secondary-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          {selectedField ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-white border border-gray-200 font-semibold uppercase tracking-wider text-[10px] text-gray-600">
                {selectedField.type}
              </span>
              <label className="inline-flex items-center gap-1.5 text-gray-600">
                <span className="font-medium">Label:</span>
                <input
                  type="text"
                  value={selectedField.label ?? ''}
                  onChange={(e) => handleUpdateSelectedLabel(e.target.value)}
                  placeholder="Field label"
                  className="bg-white border border-gray-300 rounded px-2 py-1 text-xs text-gray-900 w-40 sm:w-52 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50 focus:border-[#D4A832]"
                />
              </label>
              <button
                type="button"
                onClick={handleToggleSelectedRequired}
                title="Toggle whether signers must fill this field before submitting"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold border transition-colors cursor-pointer ${
                  selectedField.required !== false
                    ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                    : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-100'
                }`}
              >
                {selectedField.required !== false ? '* Mandatory' : 'Optional'}
              </button>
              {selectedField.type === 'checkbox' && (
                <div className="inline-flex items-center gap-1.5 pl-1 border-l border-gray-300">
                  <span className="font-medium text-gray-600 whitespace-nowrap">Choice Group:</span>
                  <input
                    type="text"
                    list="sayina-checkbox-groups"
                    value={selectedField.groupName ?? ''}
                    onChange={(e) => handleUpdateSelectedGroup(e.target.value)}
                    placeholder="e.g. Q1"
                    title="Give both Yes/No checkboxes the same group name so signers pick exactly 1"
                    className="bg-white border border-gray-300 rounded px-2 py-1 text-xs text-gray-900 w-24 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50 focus:border-[#D4A832]"
                  />
                  <datalist id="sayina-checkbox-groups">
                    {existingCheckboxGroups.map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                  {!selectedField.groupName?.trim() && (
                    <button
                      type="button"
                      onClick={() => handleUpdateSelectedGroup(getNextSuggestedGroupName())}
                      className="px-2 py-1 rounded-md bg-[#FEF8E2] hover:bg-[#fcf1c3] border border-[#D4A832] text-[#6B5416] font-semibold whitespace-nowrap cursor-pointer"
                      title="Create a new Yes/No choice group and mark it mandatory"
                    >
                      + Pair ({getNextSuggestedGroupName()})
                    </button>
                  )}
                  {selectedField.groupName?.trim() && selectedField.required !== false && (
                    <span className="text-[11px] font-semibold text-amber-700 whitespace-nowrap">
                      (Pick 1 required)
                    </span>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="px-2 py-1 rounded-md text-red-600 hover:bg-red-50 font-medium transition-colors cursor-pointer"
                title="Delete selected field"
              >
                Delete
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-gray-600">
              <span className="font-semibold text-gray-800">{fields.length} field(s)</span>
              <span>·</span>
              <span className="text-red-700 font-medium">{requiredCount} mandatory</span>
              <span>·</span>
              <span className={optionalCount > 0 ? 'text-amber-700 font-semibold' : 'text-gray-500'}>
                {optionalCount} optional
              </span>
              {fields.length > 0 && (
                <span className="hidden sm:inline text-gray-400">
                  — click any field box to rename or toggle Mandatory / Optional
                </span>
              )}
            </div>
          )}

          {fields.length > 0 && (
            <div className="flex items-center gap-2">
              {optionalCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleSetAllRequired(true)}
                  className="px-2.5 py-1 rounded-md bg-[#141414] hover:bg-black text-[#D4A832] font-semibold transition-colors cursor-pointer"
                >
                  Make All Mandatory
                </button>
              )}
              {requiredCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleSetAllRequired(false)}
                  className="px-2 py-1 rounded-md text-gray-500 hover:text-gray-800 hover:bg-gray-200/70 font-medium transition-colors cursor-pointer"
                >
                  Mark All Optional
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Active multi-place indicator bar */}
      {mode === 'builder' && isPlacing && (
        <div className="bg-[#FEF8E2] border-b border-[#D4A832]/30 px-3 py-1 text-xs text-[#6B5416] flex items-center justify-between">
          <span>
            <strong>Placing {activeTool.toUpperCase()}</strong>
            {keepPlacing
              ? ' — click empty space to add • drag any existing box to move or resize'
              : ' — click empty space to place • drag any existing box to move or resize'}
          </span>
          <button
            type="button"
            onClick={() => setIsPlacing(false)}
            className="underline font-semibold hover:text-[#1a1a1a]"
          >
            Done (Esc)
          </button>
        </div>
      )}

      {/* PDF Viewer + field overlay — centered paper sheet on grey workspace */}
      <div className="flex-1 overflow-auto bg-gray-200/80 p-4 sm:p-6">
        <div className="min-w-fit flex justify-center">
          <div className="relative inline-block bg-white shadow-lg ring-1 ring-black/10">
            <DocumentViewer
              file={showTranslated && translatedUrl ? translatedUrl : (pdfSource as File | string)}
              onLoadSuccess={handleDocumentLoadSuccess}
              currentPage={currentPage}
              scale={scale}
              watermark={watermark}
            />

            {mode === 'builder' ? (
              <FieldPlacer
                currentPage={currentPage}
                scale={scale}
                activeTool={activeTool}
                isPlacing={isPlacing}
                keepPlacing={keepPlacing}
                setIsPlacing={setIsPlacing}
                activeSignerId={activeSignerId}
                fields={fields}
                onChange={handleFieldChange}
                selectedFieldId={selectedFieldId}
                onSelectField={setSelectedFieldId}
              />
            ) : mode === 'preview' ? (
              <div className="absolute inset-0 z-10 pointer-events-none">
                {fields
                  .filter((f) => f.page === currentPage)
                  .map((field) => (
                    <div
                      key={field.id}
                      className="absolute border-2 border-dashed border-[#D4A832] bg-[#D4A832]/15 rounded flex items-center justify-center"
                      style={{
                        left: field.x * scale,
                        top: field.y * scale,
                        width: field.width * scale,
                        height: field.height * scale,
                      }}
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#8A6D1B]">
                        {field.label || field.type}
                      </span>
                    </div>
                  ))}
              </div>
            ) : (
              <FieldInteractor
                currentPage={currentPage}
                scale={scale}
                fields={fields}
                signerId={signerId}
                onSubmit={handleSignSubmit}
                isSubmitting={isSubmitting}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
