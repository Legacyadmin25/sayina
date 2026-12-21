import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { toast } from 'react-hot-toast';
import axios from 'axios';
import FieldPlacer from './FieldPlacer';

// react-pdf uses browser-only APIs — must be loaded client-side only (no SSR)
const DocumentViewer = dynamic(() => import('./DocumentViewer'), { ssr: false, loading: () => (
  <div className="flex-1 flex items-center justify-center bg-secondary-50">
    <div className="flex items-center gap-2 text-secondary-400 text-sm">
      <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
      </svg>
      Loading document…
    </div>
  </div>
)});
import FieldInteractor, { SignatureData } from './FieldInteractor';
import { Field } from '@/lib/types/envelope';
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
  watermark,
  signerId = 0,
  documentId,
  isSubmitting = false
}: PDFViewerProps) {
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [activeTool, setActiveTool] = useState<import('@/lib/types/envelope').FieldType>('signature');
  const [isPlacing, setIsPlacing] = useState(false);
  const [activeSignerId, setActiveSignerId] = useState<number>(typeof signerId === 'number' ? signerId : 0);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translatedUrl, setTranslatedUrl] = useState<string | null>(null);
  const [showTranslated, setShowTranslated] = useState(false);
  const [translateProgress, setTranslateProgress] = useState(0);

  // Keep activeSignerId synced whenever parent changes signerId prop
  useEffect(() => {
    if (typeof signerId === 'number') {
      setActiveSignerId(signerId);
    }
  }, [signerId]);
  
  const { t, getAvailableLanguages, currentLanguage } = useTranslation();
  
  // Determine the source for the PDF (file or URL)
  const pdfSource = file || url;
  
  // Handle document load success
  const handleDocumentLoadSuccess = (pages: number) => {
    setNumPages(pages);
  };
  
  // Navigation functions
  const goToPrevPage = () => {
    setCurrentPage(prev => Math.max(prev - 1, 1));
  };
  
  const goToNextPage = () => {
    setCurrentPage(prev => Math.min(prev + 1, numPages));
  };
  
  // Zoom functions
  const zoomIn = () => {
    setScale(prev => Math.min(prev + 0.1, 3.0));
  };
  
  const zoomOut = () => {
    setScale(prev => Math.max(prev - 0.1, 0.5));
  };
  
  const resetZoom = () => {
    setScale(1.0);
  };
  
  // Handle field changes with error handling
  const handleFieldChange = (updatedFields: Field[]) => {
    try {
      if (onFieldChange) {
        onFieldChange(updatedFields);
      }
    } catch (error) {
      toast.error('Failed to update fields');
      console.error('Error updating fields:', error);
    }
  };
  
  // Handle signature submission (parent handles async request & success/error toasts)
  const handleSignSubmit = (data: SignatureData[]) => {
    if (onSignSubmit) {
      onSignSubmit(data);
    }
  };

  // Handle tool selection for field placement
  const handleToolSelect = (tool: import('@/lib/types/envelope').FieldType) => {
    setActiveTool(tool);
    setIsPlacing(true);
  };
  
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
        targetLanguage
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

  return (
    <div className="flex flex-col h-full rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="bg-white border-b border-secondary-200 p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2">
          <Button 
            variant="secondary" 
            size="sm" 
            onClick={goToPrevPage} 
            disabled={currentPage <= 1}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" />
            </svg>
          </Button>
          
          <span className="text-sm">
            {currentPage} / {numPages || '?'}
          </span>
          
          <Button 
            variant="secondary" 
            size="sm" 
            onClick={goToNextPage} 
            disabled={!numPages || currentPage >= numPages}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
            </svg>
          </Button>
        </div>

        <div className="flex items-center space-x-2">
          <Button 
            variant="secondary" 
            size="sm" 
            onClick={zoomOut} 
            disabled={scale <= 0.5}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M5 10a1 1 0 011-1h8a1 1 0 110 2H6a1 1 0 01-1-1z" clipRule="evenodd" />
            </svg>
          </Button>
          
          <span className="text-sm">{Math.round(scale * 100)}%</span>
          
          <Button 
            variant="secondary" 
            size="sm" 
            onClick={zoomIn} 
            disabled={scale >= 3}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 01-1 1h-1a1 1 0 110-2h1v-3a1 1 0 01-1-1z" clipRule="evenodd" />
            </svg>
          </Button>
          
          <Button 
            variant="secondary" 
            size="sm" 
            onClick={resetZoom}
          >
            Reset
          </Button>
          
          {/* Translation Button */}
          {documentId && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="default"
                  size="sm"
                  disabled={isTranslating}
                  className="ml-2"
                >
                  {isTranslating ? (
                    <>
                      <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      {t('translating')} ({translateProgress}%)
                    </>
                  ) : (
                    <>
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 mr-1" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M7 2a1 1 0 011 1v1h3a1 1 0 110 2H9.578l-.355 1.772a1 1 0 01-.983.776H6.416a1 1 0 01-.983-.776L5.078 6H3a1 1 0 110-2h3V3a1 1 0 011-1zm-.5 5a.5.5 0 100 1h1a.5.5 0 100-1h-1zm.5 2.5a.5.5 0 01.5.5v3a.5.5 0 01-1 0v-3a.5.5 0 01.5-.5zm2 0a.5.5 0 01.5.5v3a.5.5 0 01-1 0v-3a.5.5 0 01.5-.5z" clipRule="evenodd" />
                      </svg>
                      {t('translate')}
                    </>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-56 p-2">
                <div className="space-y-2">
                  <h3 className="font-medium text-sm">{t('select_language')}</h3>
                  <Select
                    onValueChange={(value) => translateDocument(value)}
                    defaultValue={currentLanguage}
                  >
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
          
          {/* Toggle between original and translated view */}
          {translatedUrl && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowTranslated(!showTranslated)}
              className="ml-2"
            >
              {showTranslated ? t('view_original') : t('view_translated')}
            </Button>
          )}
        </div>

        {mode === 'builder' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { key: 'signature', label: 'Signature', icon: '✍️' },
              { key: 'initials',  label: 'Initials',  icon: '🔤' },
              { key: 'text',      label: 'Text',      icon: '𝐓' },
              { key: 'date',      label: 'Date',      icon: '📅' },
              { key: 'checkbox',  label: 'Checkbox',  icon: '☑️' },
              { key: 'dropdown',  label: 'Dropdown',  icon: '▾' },
              { key: 'stamp',     label: 'Stamp',     icon: '🔴' },
            ] as { key: import('@/lib/types/envelope').FieldType; label: string; icon: string }[]).map(({ key, label, icon }) => (
              <button
                key={key}
                onClick={() => handleToolSelect(key)}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium border transition-colors ${
                  activeTool === key
                    ? 'bg-primary-500 text-white border-primary-500'
                    : 'bg-white text-secondary-700 border-secondary-200 hover:bg-secondary-50'
                }`}
              >
                <span>{icon}</span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* PDF Viewer + field overlay — scrollable area */}
      <div className="flex-1 overflow-auto bg-secondary-100">
        {/* Inner wrapper sized to the rendered PDF so scroll works correctly */}
        <div className="relative inline-block min-w-full">
          {/* Render the actual PDF document */}
          <DocumentViewer
            file={showTranslated && translatedUrl ? translatedUrl : (pdfSource as File | string)}
            onLoadSuccess={handleDocumentLoadSuccess}
            currentPage={currentPage}
            scale={scale}
            watermark={watermark}
          />

          {/* Overlay: field placer (builder), read-only preview, or field interactor (signer) */}
          {mode === 'builder' ? (
            <FieldPlacer
              currentPage={currentPage}
              scale={scale}
              activeTool={activeTool}
              isPlacing={isPlacing}
              setIsPlacing={setIsPlacing}
              activeSignerId={activeSignerId}
              fields={fields}
              onChange={handleFieldChange}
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
  );
}
