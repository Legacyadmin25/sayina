import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { toast } from 'react-hot-toast';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import PDFViewer from '@/components/ui/PDF/PDFViewer';
import { Field, FieldType } from '@/lib/types/envelope';
import {
  getTemplateDetail,
  fetchTemplateFileAsFile,
  updateTemplateFields,
  detectPageFields,
  TemplateDetail,
} from '@/lib/api/api';
import { renderPdfPageToImage, openPdfForRendering, RenderedPdfPage } from '@/lib/pdfPageRenderer';

const MAX_AUTO_SCAN_PAGES = 15;

export default function EditTemplatePage() {
  const router = useRouter();
  const { id } = router.query;

  const [template, setTemplate] = useState<TemplateDetail | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [fields, setFields] = useState<Field[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [numPages, setNumPages] = useState(1);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const [isDetecting, setIsDetecting] = useState(false);
  const [detectStatus, setDetectStatus] = useState('');
  const [lastAiBatchIds, setLastAiBatchIds] = useState<string[]>([]);
  const cancelScanRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!router.isReady || !id || typeof id !== 'string') return;
    let active = true;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const detail = await getTemplateDetail(id);
        if (!active) return;

        if (detail.form_mode === 'builder') {
          router.replace(`/forms/builder?id=${detail.id}`);
          return;
        }

        if (!detail.is_owner) {
          setError('You do not have permission to edit this template.');
          setIsLoading(false);
          return;
        }

        const file = await fetchTemplateFileAsFile(id, detail.file_name || `${detail.name}.pdf`);
        if (!active) return;

        const mappedFields: Field[] = (detail.fields || []).map((f) => ({
          id: f.id || `field-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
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

        setTemplate(detail);
        setPdfFile(file);
        setName(detail.name || '');
        setDescription(detail.description || '');
        setFields(mappedFields);
        setIsDirty(false);
      } catch (err: any) {
        if (!active) return;
        setError(err?.message || 'Failed to load template.');
      } finally {
        if (active) setIsLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [router.isReady, id, router]);

  const handleFieldsChange = (next: Field[]) => {
    setFields(next);
    setIsDirty(true);
  };

  const handleSave = async () => {
    if (!template || isSaving) return;
    if (!name.trim()) {
      toast.error('Please enter a template name.');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await updateTemplateFields(template.id, {
        name: name.trim(),
        description: description.trim(),
        fields: fields.map((f) => ({
          type: f.type,
          page: f.page,
          x: f.x,
          y: f.y,
          width: f.width,
          height: f.height,
          required: f.required !== false,
          label: (f.label || f.type).slice(0, 64),
          group_name: f.groupName?.trim() || null,
          signer_role: 'signer',
        })),
      });

      setTemplate(updated);
      setIsDirty(false);
      toast.success(
        'Template saved! All future documents & public form submissions will use these fields.'
      );
    } catch (err: any) {
      toast.error(err?.message || 'Could not save template.');
    } finally {
      setIsSaving(false);
    }
  };

  const mapDetectedToFields = (
    detected: Awaited<ReturnType<typeof detectPageFields>>,
    pageNum: number
  ): Field[] =>
    detected.map((field) => ({
      id: `field-ai-${field.type}-${pageNum}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: field.type,
      label: field.label,
      x: field.x,
      y: field.y,
      width: field.width,
      height: field.height,
      page: pageNum,
      signerId: 0,
      required: field.required,
      ...(field.group_name ? { groupName: field.group_name } : {}),
    }));

  const scanRenderedPage = async (
    rendered: RenderedPdfPage,
    pageNum: number,
    signal?: AbortSignal
  ): Promise<Field[]> => {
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
    if (!pdfFile || isDetecting) return;
    cancelScanRef.current = false;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsDetecting(true);
    setDetectStatus(`Scanning page ${currentPage}...`);
    try {
      const rendered = await renderPdfPageToImage(pdfFile, currentPage);
      if (cancelScanRef.current) return;
      const added = await scanRenderedPage(rendered, currentPage, controller.signal);
      if (added.length === 0) {
        toast('No blank fillable fields detected on this page.', { icon: 'ℹ️' });
      } else {
        setFields((prev) => [...prev, ...added]);
        setIsDirty(true);
        setLastAiBatchIds(added.map((f) => f.id));
        toast.success(`Added ${added.length} field(s) on page ${currentPage}!`);
      }
    } catch (err: any) {
      if (cancelScanRef.current || err?.name === 'AbortError') {
        toast('AI scan cancelled.');
      } else {
        toast.error(err instanceof Error ? err.message : 'AI detection failed.');
      }
    } finally {
      abortControllerRef.current = null;
      setIsDetecting(false);
      setDetectStatus('');
    }
  };

  const handleDetectAllPages = async () => {
    if (!pdfFile || isDetecting) return;
    const totalToScan = Math.min(numPages || 1, MAX_AUTO_SCAN_PAGES);
    const CONCURRENCY = 3;
    cancelScanRef.current = false;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsDetecting(true);
    const allAdded: Field[] = [];
    let session: Awaited<ReturnType<typeof openPdfForRendering>> | null = null;

    try {
      session = await openPdfForRendering(pdfFile);
      for (let start = 1; start <= totalToScan; start += CONCURRENCY) {
        if (cancelScanRef.current) break;
        const batchPages: number[] = [];
        for (let p = start; p < start + CONCURRENCY && p <= totalToScan; p += 1) {
          batchPages.push(p);
        }
        setDetectStatus(
          batchPages.length === 1
            ? `Scanning page ${batchPages[0]} of ${totalToScan}...`
            : `Scanning pages ${batchPages[0]}–${batchPages[batchPages.length - 1]} of ${totalToScan}...`
        );

        const renderedBatch = await Promise.all(
          batchPages.map(async (p) => ({ pageNum: p, rendered: await session!.renderPage(p) }))
        );
        if (cancelScanRef.current) break;

        const results = await Promise.all(
          renderedBatch.map(({ pageNum, rendered }) =>
            scanRenderedPage(rendered, pageNum, controller.signal)
          )
        );
        const batchAdded = results.flat();
        if (batchAdded.length > 0) {
          allAdded.push(...batchAdded);
          setFields((prev) => [...prev, ...batchAdded]);
          setIsDirty(true);
        }
      }

      if (allAdded.length > 0) {
        setLastAiBatchIds(allAdded.map((f) => f.id));
        toast.success(
          cancelScanRef.current
            ? `Stopped early — added ${allAdded.length} detected field(s).`
            : `Auto-detected ${allAdded.length} field(s) across ${totalToScan} page(s)!`
        );
      } else if (!cancelScanRef.current) {
        toast('No blank fillable fields detected.', { icon: 'ℹ️' });
      }
    } catch (err: any) {
      if (cancelScanRef.current || err?.name === 'AbortError') {
        if (allAdded.length > 0) setLastAiBatchIds(allAdded.map((f) => f.id));
        toast('AI scan cancelled.');
      } else {
        toast.error(err instanceof Error ? err.message : 'AI detection failed.');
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
    setIsDirty(true);
    setLastAiBatchIds([]);
    toast.success('Removed last AI-detected batch.');
  };

  if (isLoading) {
    return (
      <DashboardLayout title="Edit Template" activePage="templates">
        <div className="bg-white rounded-xl shadow-sm p-12 text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-[#D4A832] border-t-transparent mb-3" />
          <p className="text-gray-500 text-sm">Loading template PDF and saved fields...</p>
        </div>
      </DashboardLayout>
    );
  }

  if (error || !template || !pdfFile) {
    return (
      <DashboardLayout title="Edit Template" activePage="templates">
        <div className="bg-white rounded-xl shadow-sm p-8 max-w-lg mx-auto text-center">
          <h2 className="text-lg font-bold text-gray-900 mb-2">Unable to Open Template</h2>
          <p className="text-sm text-gray-600 mb-5">{error || 'Template could not be loaded.'}</p>
          <Link
            href="/templates"
            className="inline-flex items-center justify-center bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-semibold px-5 py-2 rounded-lg text-sm transition-colors"
          >
            ← Back to Templates
          </Link>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title={`Edit Template: ${name || template.name}`} activePage="templates">
      {/* Header Controls */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 mb-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <Link
              href="/templates"
              className="text-xs font-semibold text-gray-600 hover:text-gray-900 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors"
            >
              ← Back to Templates
            </Link>
            {template.public_form_enabled && template.public_slug && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-50 text-green-700 border border-green-200 text-[11px] font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
                Public Form live (/f/{template.public_slug}) — saving updates the live form without changing your link or QR code.
              </span>
            )}
          </div>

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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FEF8E2] hover:bg-[#fcf1c3] border border-[#D4A832] text-[#6B5416] text-xs font-bold transition-colors cursor-pointer"
                >
                  <span>✨</span>
                  <span>AI Detect Page {currentPage}</span>
                </button>
                {numPages > 1 && (
                  <button
                    type="button"
                    onClick={handleDetectAllPages}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a1a1a] hover:bg-black text-[#D4A832] text-xs font-bold transition-colors cursor-pointer"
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
              </>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] text-xs font-bold shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <span className="inline-block animate-spin rounded-full h-3.5 w-3.5 border-2 border-black border-t-transparent" />
                  Saving...
                </>
              ) : (
                <>
                  <span>Save Template</span>
                  {isDirty && <span className="w-2 h-2 rounded-full bg-red-600" title="Unsaved changes" />}
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Template Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setIsDirty(true);
              }}
              placeholder="e.g. Joining Form"
              className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50 focus:border-[#D4A832]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Description (optional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setIsDirty(true);
              }}
              placeholder="Short note about this template..."
              className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#D4A832]/50 focus:border-[#D4A832]"
            />
          </div>
        </div>
      </div>

      {/* PDF Field Editor Workspace */}
      <div
        className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm"
        style={{ height: 'calc(100vh - 280px)', minHeight: 540 }}
      >
        <PDFViewer
          file={pdfFile}
          mode="builder"
          fields={fields}
          signerId={0}
          onFieldChange={handleFieldsChange}
          onPageChange={setCurrentPage}
          onDocumentLoad={setNumPages}
        />
      </div>
    </DashboardLayout>
  );
}
