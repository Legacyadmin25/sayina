import { useState, useRef } from 'react';
import { toast } from 'react-hot-toast';
import { detectPageFields, createTemplateWithFields } from '@/lib/api/api';
import { renderPdfPageToImage, openPdfForRendering, RenderedPdfPage } from '@/lib/pdfPageRenderer';
import { Step3Props, Field } from '@/lib/types/envelope';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import PDFViewer from '@/components/ui/PDF/PDFViewer';

const MAX_AUTO_SCAN_PAGES = 15;

export default function Step3Fields({ data, onBack, onNext }: Step3Props) {
  const [fields, setFields] = useState<Field[]>(data.fields);
  const [activeSignerId, setActiveSignerId] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [numPages, setNumPages] = useState(1);
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectStatus, setDetectStatus] = useState('');
  const [lastAiBatchIds, setLastAiBatchIds] = useState<string[]>([]);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const cancelScanRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleSaveTemplate = async () => {
    if (!data.file) return;
    const defaultName = data.file.name.replace(/\.[^/.]+$/, '');
    const chosenName = typeof window !== 'undefined' ? window.prompt('Save as reusable template — enter name:', defaultName) : defaultName;
    if (!chosenName || !chosenName.trim()) return;
    setIsSavingTemplate(true);
    try {
      await createTemplateWithFields(data.file, chosenName.trim(), '', fields);
      toast.success(`Saved "${chosenName.trim()}" (${fields.length} field(s)) to Templates!`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save template.');
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const mapDetectedToFields = (detected: Awaited<ReturnType<typeof detectPageFields>>, pageNum: number): Field[] =>
    detected.map((field) => ({
      id: `field-ai-${field.type}-${pageNum}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: field.type,
      label: field.label,
      x: field.x,
      y: field.y,
      width: field.width,
      height: field.height,
      page: pageNum,
      signerId: activeSignerId,
      required: field.required,
      ...(field.group_name ? { groupName: field.group_name } : {}),
    }));

  const scanRenderedPage = async (rendered: RenderedPdfPage, pageNum: number, signal?: AbortSignal): Promise<Field[]> => {
    const detected = await detectPageFields(
      {
        image_base64: rendered.imageBase64,
        mime_type: rendered.mimeType,
        page: pageNum,
        page_width: rendered.pageWidth,
        page_height: rendered.pageHeight,
      },
      signal
    );
    return mapDetectedToFields(detected, pageNum);
  };

  const handleStopScan = () => {
    cancelScanRef.current = true;
    abortControllerRef.current?.abort();
  };

  const handleDetectCurrentPage = async () => {
    if (!data.file || isDetecting) return;
    cancelScanRef.current = false;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsDetecting(true);
    setDetectStatus(`Scanning page ${currentPage}...`);
    try {
      const rendered = await renderPdfPageToImage(data.file, currentPage);
      if (cancelScanRef.current) return;
      const added = await scanRenderedPage(rendered, currentPage, controller.signal);
      if (added.length === 0) {
        toast('No blank fillable fields detected on this page.', { icon: 'ℹ️' });
      } else {
        setFields((prev) => [...prev, ...added]);
        setLastAiBatchIds(added.map((f) => f.id));
        toast.success(`✨ Added ${added.length} field(s) on page ${currentPage}! Drag to adjust any box.`);
      }
    } catch (error: any) {
      if (cancelScanRef.current || error?.name === 'AbortError') {
        toast('AI scan cancelled.');
      } else {
        toast.error(error instanceof Error ? error.message : 'AI detection failed.');
      }
    } finally {
      abortControllerRef.current = null;
      setIsDetecting(false);
      setDetectStatus('');
    }
  };

  const handleDetectAllPages = async () => {
    if (!data.file || isDetecting) return;
    const totalToScan = Math.min(numPages || 1, MAX_AUTO_SCAN_PAGES);
    const CONCURRENCY = 3;
    cancelScanRef.current = false;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsDetecting(true);
    const allAdded: Field[] = [];
    let session: Awaited<ReturnType<typeof openPdfForRendering>> | null = null;

    try {
      session = await openPdfForRendering(data.file);
      for (let start = 1; start <= totalToScan; start += CONCURRENCY) {
        if (cancelScanRef.current) break;
        const batchPages: number[] = [];
        for (let p = start; p < start + CONCURRENCY && p <= totalToScan; p += 1) {
          batchPages.push(p);
        }
        const label =
          batchPages.length === 1
            ? `Scanning page ${batchPages[0]} of ${totalToScan}...`
            : `Scanning pages ${batchPages[0]}–${batchPages[batchPages.length - 1]} of ${totalToScan}...`;
        setDetectStatus(label);

        const renderedBatch = await Promise.all(
          batchPages.map(async (p) => ({ pageNum: p, rendered: await session!.renderPage(p) }))
        );
        if (cancelScanRef.current) break;

        const results = await Promise.all(
          renderedBatch.map(({ pageNum, rendered }) => scanRenderedPage(rendered, pageNum, controller.signal))
        );
        const batchAdded = results.flat();
        if (batchAdded.length > 0) {
          allAdded.push(...batchAdded);
          setFields((prev) => [...prev, ...batchAdded]);
        }
      }

      if (allAdded.length > 0) {
        setLastAiBatchIds(allAdded.map((f) => f.id));
        toast.success(
          cancelScanRef.current
            ? `Stopped early — added ${allAdded.length} detected field(s).`
            : `✨ Auto-detected ${allAdded.length} field(s) across ${totalToScan} page(s)!`
        );
      } else if (!cancelScanRef.current) {
        toast('No blank fillable fields detected.', { icon: 'ℹ️' });
      }
    } catch (error: any) {
      if (cancelScanRef.current || error?.name === 'AbortError') {
        if (allAdded.length > 0) setLastAiBatchIds(allAdded.map((f) => f.id));
        toast('AI scan cancelled.');
      } else {
        toast.error(error instanceof Error ? error.message : 'AI detection failed.');
        if (allAdded.length > 0) setLastAiBatchIds(allAdded.map((f) => f.id));
      }
    } finally {
      if (session) await session.destroy();
      abortControllerRef.current = null;
      setIsDetecting(false);
      setDetectStatus('');
    }
  };

  const handleUndoAiBatch = () => {
    if (lastAiBatchIds.length === 0) return;
    const batchSet = new Set(lastAiBatchIds);
    setFields((prev) => prev.filter((f) => !batchSet.has(f.id)));
    setLastAiBatchIds([]);
    toast.success('Removed last AI-detected batch.');
  };

  // Signers who actually need fields placed (not cc/viewer recipients)
  const activeSigners = data.signers.filter((s) => !s.role || s.role === 'signer' || s.role === 'approver');

  const validateFields = () => {
    if (activeSigners.length > 0 && fields.length === 0) {
      toast.error('Please add at least one field to the document.');
      return false;
    }

    const activeSignerIndices = data.signers
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => !s.role || s.role === 'signer' || s.role === 'approver')
      .map(({ i }) => i);

    const fieldSignerIds = fields.map((f) => f.signerId);
    const missingSigner = activeSignerIndices.find((id) => !fieldSignerIds.includes(id));

    if (missingSigner !== undefined) {
      const name = data.signers[missingSigner]?.name || `Signer ${missingSigner + 1}`;
      toast.error(`"${name}" has no fields assigned. Please place at least one field for every signer.`);
      return false;
    }

    return true;
  };

  const handleContinue = () => {
    if (!validateFields()) return;
    try {
      onNext(fields);
    } catch (error) {
      console.error('Error saving fields:', error);
      toast.error('Error saving fields. Please try again.');
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-xl font-semibold">Step 3: Position Fields</CardTitle>

          {/* AI Auto-Detect Controls */}
          {data.file && activeSigners.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {isDetecting ? (
                <>
                  <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#1a1a1a] text-[#D4A832] text-xs font-semibold">
                    <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    {detectStatus}
                  </span>
                  <button
                    type="button"
                    onClick={handleStopScan}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-gray-300 text-gray-700 hover:bg-gray-50"
                  >
                    Stop
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleDetectCurrentPage}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] text-xs font-bold shadow-sm transition-colors cursor-pointer"
                  >
                    <span>✨</span>
                    <span>AI Detect Page {currentPage}</span>
                  </button>
                  {numPages > 1 && (
                    <button
                      type="button"
                      onClick={handleDetectAllPages}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a1a1a] hover:bg-black text-[#D4A832] text-xs font-bold shadow-sm transition-colors cursor-pointer"
                    >
                      <span>✨</span>
                      <span>AI Detect All ({Math.min(numPages, MAX_AUTO_SCAN_PAGES)})</span>
                    </button>
                  )}
                  {lastAiBatchIds.length > 0 && (
                    <button
                      type="button"
                      onClick={handleUndoAiBatch}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-gray-300 text-gray-700 hover:bg-gray-50"
                    >
                      Undo AI ({lastAiBatchIds.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveTemplate}
                    disabled={isSavingTemplate}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#D4A832] text-[#6B5416] bg-[#FEF8E2] hover:bg-[#fcf1c3] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSavingTemplate ? 'Saving...' : 'Save as Template'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-3">
          <div className="text-sm font-medium text-secondary-700 mb-1.5">Placing fields for:</div>
          <div className="flex items-center space-x-2 overflow-x-auto py-1">
            {activeSigners.length === 0 ? (
              <p className="text-xs text-secondary-400 italic">
                All recipients are CC / Read Only — no fields needed. You can continue.
              </p>
            ) : (
              activeSigners.map((signer) => {
                const originalIndex = data.signers.indexOf(signer);
                return (
                  <button
                    key={originalIndex}
                    className={`px-3 py-1 rounded-full text-sm whitespace-nowrap ${
                      activeSignerId === originalIndex
                        ? 'bg-primary-500 text-white'
                        : 'bg-secondary-100 text-secondary-700 hover:bg-secondary-200'
                    }`}
                    onClick={() => setActiveSignerId(originalIndex)}
                  >
                    {signer.name || `Signer ${originalIndex + 1}`}
                    {signer.role === 'approver' && <span className="ml-1 text-xs opacity-75">(Approver)</span>}
                  </button>
                );
              })
            )}
          </div>

          {data.signers.some((s) => s.role === 'cc' || s.role === 'viewer') && (
            <div className="mt-2 flex flex-wrap gap-2">
              {data.signers
                .filter((s) => s.role === 'cc' || s.role === 'viewer')
                .map((s, i) => (
                  <span key={i} className="text-xs px-2 py-0.5 rounded-full bg-secondary-100 text-secondary-500">
                    {s.role === 'cc' ? '📋' : '👁️'} {s.name || s.email} — {s.role === 'cc' ? 'receives copy' : 'read only'}
                  </span>
                ))}
            </div>
          )}
        </div>

        <div className="text-xs text-secondary-600 mb-2 bg-gray-50 border border-gray-200 rounded-md px-3 py-1.5">
          <strong>Fast tagging:</strong> Use <strong>✨ AI Detect</strong> to mark blank fields automatically — or pick a tool once and keep clicking every line (<strong>Multi</strong> mode stays on). Shortcuts: <kbd className="px-1 bg-white border rounded">T</kbd> Text · <kbd className="px-1 bg-white border rounded">S</kbd> Sign · <kbd className="px-1 bg-white border rounded">I</kbd> Initials · <kbd className="px-1 bg-white border rounded">D</kbd> Date · <kbd className="px-1 bg-white border rounded">C</kbd> Checkbox · <kbd className="px-1 bg-white border rounded">Esc</kbd> Move · <kbd className="px-1 bg-white border rounded">Ctrl+D</kbd> Duplicate · Double-click to rename.
        </div>

        <div className="border rounded-lg overflow-hidden" style={{ height: 'calc(100vh - 340px)', minHeight: 500 }}>
          {data.file ? (
            <PDFViewer
              file={data.file}
              mode="builder"
              fields={fields}
              signerId={activeSignerId}
              onFieldChange={setFields}
              onPageChange={setCurrentPage}
              onDocumentLoad={setNumPages}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-secondary-50">
              <p className="text-secondary-500">No document uploaded. Please go back to Step 1.</p>
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-between items-center">
          <Button variant="secondary" onClick={onBack}>
            Back
          </Button>
          <div className="flex items-center gap-3">
            <span className="text-xs text-secondary-500">{fields.length} field(s) placed</span>
            <Button onClick={handleContinue} disabled={activeSigners.length > 0 && fields.length === 0}>
              Review &amp; Send
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
