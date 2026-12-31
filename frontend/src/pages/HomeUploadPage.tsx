import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Edit3,
  FileCheck2,
  FileDown,
  FileText,
  GitBranch,
  Heading,
  ImagePlus,
  LayoutTemplate,
  Lock,
  ShieldCheck,
  Sparkles,
  Table2,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import { AppFooter } from '../components/layout/AppFooter';
import { AppHeader } from '../components/layout/AppHeader';
import { Badge, Button, StatusBanner } from '../components/common/StitchPrimitives';
import { EnhanceWithAIButton, resolveEnhanceWithAIDisabledReason } from '../components/ai/EnhanceWithAIButton';
import { ImportReportBanner, isExtractionFailureCode } from '../components/editor/ImportReportBanner';
import { AudienceSelector } from '../components/upload/AudienceSelector';
import {
  DEFAULT_AUDIENCE_PROFILE,
  formatAudienceLabel,
  getAudienceFormattingProfile,
} from '../features/audience/audienceCatalog';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest, apiUploadWithProgress, ApiError } from '../services/apiClient';
import { useAIReviewStore } from '../store/aiReviewStore';
import type { AIMode, AudienceProfile, DocumentStyleKey, DocumentSummary } from '../types/docupolish';

const STYLES: Array<{ key: DocumentStyleKey; label: string; description: string }> = [
  {
    key: 'professional',
    label: 'Professional',
    description: 'Structured margins, crisp tables, and executive callouts.',
  },
  {
    key: 'academic',
    label: 'Academic',
    description: 'Numbered sections, formal citations, and figure captions.',
  },
  {
    key: 'minimal',
    label: 'Minimal',
    description: 'Generous whitespace, quiet dividers, and clean type.',
  },
  {
    key: 'creative',
    label: 'Creative',
    description: 'Editorial pull quotes, visual timelines, and bold headers.',
  },
];

const VISUAL_TYPES = [
  'chart',
  'flowchart',
  'diagram',
  'timeline',
  'table',
  'callout',
  'image_placement',
  'visual_summary',
];

export function HomeUploadPage() {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const templateIdParam = searchParams.get('template_id') || '';
  const docInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [ocrLanguage, setOcrLanguage] = useState<'auto' | 'eng' | 'hin' | 'hin+eng'>('auto');
  const [pastedText, setPastedText] = useState('');
  const [pastedTitle, setPastedTitle] = useState('');
  const [attachedImages, setAttachedImages] = useState<File[]>([]);
  const [selectedStyle, setSelectedStyle] = useState<DocumentStyleKey>(
    user?.preferences.default_style || 'professional',
  );
  const [showPrefs, setShowPrefs] = useState(false);
  const [audienceProfile, setAudienceProfile] = useState<AudienceProfile>(
    user?.preferences.audience_profile_json?.audience_type
      ? user.preferences.audience_profile_json
      : DEFAULT_AUDIENCE_PROFILE,
  );
  const [density, setDensity] = useState<'light' | 'balanced' | 'rich'>(
    user?.preferences.document_defaults_json?.visual_density ||
      user?.preferences.default_density ||
      'balanced',
  );
  const [pageSize, setPageSize] = useState<'A4' | 'Letter'>(
    user?.preferences.default_page_size || 'A4',
  );
  const [aiMode, setAiMode] = useState<AIMode>(user?.preferences.ai_mode || 'none');
  const [enhancementMode, setEnhancementMode] = useState<'auto' | 'manual'>(
    user?.preferences.general_settings_json?.default_processing_mode || 'auto',
  );
  const [allowedVisuals, setAllowedVisuals] = useState<string[]>(
    user?.preferences.allowed_visual_types?.length
      ? user.preferences.allowed_visual_types
      : VISUAL_TYPES,
  );
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorStage, setErrorStage] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const pendingDocIdRef = useRef<string | null>(null);
  const uploadedDocIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (user?.preferences.audience_profile_json?.audience_type) {
      setAudienceProfile(user.preferences.audience_profile_json);
    }
    if (user?.preferences.general_settings_json?.default_processing_mode) {
      setEnhancementMode(user.preferences.general_settings_json.default_processing_mode);
    }
    if (user?.preferences.document_defaults_json?.visual_density) {
      setDensity(user.preferences.document_defaults_json.visual_density);
    }
    if (user?.preferences.allowed_visual_types?.length) {
      setAllowedVisuals(user.preferences.allowed_visual_types);
    }
  }, [user?.preferences]);

  const audienceLabel = formatAudienceLabel(audienceProfile);

  const handleAudienceChange = (next: AudienceProfile) => {
    setAudienceProfile(next);
    const fp = getAudienceFormattingProfile(next);
    setDensity(fp.visual_density);
    setAnnouncement(`Audience set to ${formatAudienceLabel(next)}`);
  };

  const canEnhance =
    inputMode === 'file' ? Boolean(selectedFile) : pastedText.trim().length >= 20;

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setErrorCode(null);
    setErrorStage(null);
    pendingDocIdRef.current = null;
    uploadedDocIdRef.current = null;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.txt') && !lower.endsWith('.pdf')) {
      setErrorMsg('Please select a .docx, .txt, or .pdf file.');
      setErrorCode('unsupported_file_type');
      setAnnouncement('Unsupported file type. Please choose a DOCX, TXT, or PDF file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('File exceeds the 10 MB upload limit.');
      setErrorCode('file_too_large');
      setAnnouncement('File exceeds the 10 MB upload limit.');
      return;
    }
    setSelectedFile(file);
    setAnnouncement(`Selected ${file.name}`);
  };

  const handleImagePick = (files: FileList | null) => {
    if (!files) return;
    const valid: File[] = [];
    for (const f of Array.from(files)) {
      if (/\.(png|jpe?g|webp)$/i.test(f.name) && f.size <= 5 * 1024 * 1024) {
        valid.push(f);
      }
    }
    setAttachedImages((prev) => [...prev, ...valid].slice(0, 20));
  };

  const ensureSignedIn = async (): Promise<boolean> => {
    if (!user) {
      await apiRequest('/api/auth/guest/', { method: 'POST', body: '{}' });
      await refreshUser();
    }
    return true;
  };

  const handleTrySample = async () => {
    await ensureSignedIn();
    setErrorMsg(null);
    setSubmitting(true);
    setUploadProgress('Creating sample report...');
    try {
      const created = await apiRequest<{ document: DocumentSummary }>('/api/documents/', {
        method: 'POST',
        body: JSON.stringify({
          use_sample: true,
          template_id: templateIdParam || undefined,
          preferences: {
            style: selectedStyle,
            audience: audienceLabel,
            audience_profile: audienceProfile,
            density,
            page_size: pageSize,
            ai_mode: aiMode,
            auto_enhance: enhancementMode === 'auto',
            allowed_visual_types: allowedVisuals,
          },
        }),
      });
      await apiRequest(`/api/documents/${created.document.id}/analyze/`, {
        method: 'POST',
        body: JSON.stringify({ ai_mode: aiMode, auto_enhance: enhancementMode === 'auto' }),
      });
      navigate(`/documents/${created.document.id}/processing`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to start sample report.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleEnhance = async (openAiReviewAfter = false) => {
    if (!canEnhance) return;
    await ensureSignedIn();
    setErrorMsg(null);
    setErrorCode(null);
    setErrorStage(null);
    setSubmitting(true);
    setUploadPct(0);
    try {
      const isPdfUpload = inputMode === 'file' && selectedFile?.name.toLowerCase().endsWith('.pdf');
      const prefs = {
        style: selectedStyle,
        audience: audienceLabel,
        audience_profile: audienceProfile,
        density,
        page_size: pageSize,
        ai_mode: aiMode,
        ocr_language: isPdfUpload ? ocrLanguage : undefined,
        auto_enhance: openAiReviewAfter ? false : enhancementMode === 'auto',
        allowed_visual_types: allowedVisuals,
      };
      let docId = pendingDocIdRef.current;
      if (!docId) {
        setUploadProgress('Creating document workspace...');
        const created = await apiRequest<{ document: DocumentSummary }>('/api/documents/', {
          method: 'POST',
          body: JSON.stringify(
            inputMode === 'paste'
              ? {
                  title: pastedTitle || 'Pasted Document',
                  text_content: pastedText,
                  template_id: templateIdParam || undefined,
                  preferences: prefs,
                }
              : {
                  title: selectedFile?.name.replace(/\.(docx|txt|pdf)$/i, ''),
                  template_id: templateIdParam || undefined,
                  preferences: prefs,
                },
          ),
        });
        docId = created.document.id;
        pendingDocIdRef.current = docId;
      }

      if (inputMode === 'file' && selectedFile && uploadedDocIdRef.current !== docId) {
        setUploadProgress(`Uploading ${selectedFile.name} (0%)...`);
        const fd = new FormData();
        fd.append('file', selectedFile);
        if (isPdfUpload) {
          fd.append('ocr_language', ocrLanguage);
        }
        const uploadResult = await apiUploadWithProgress<{
          word_count?: number;
          import_report?: {
            is_scanned?: boolean;
            ocr_used?: boolean;
            ocr_page_count?: number;
            ocr_languages_used?: string[];
            ocr_status?: string;
          };
        }>(`/api/documents/${docId}/upload/`, fd, (pct) => {
          setUploadPct(pct);
          setUploadProgress(
            pct < 100
              ? `Uploading ${selectedFile.name} (${pct}%)...`
              : isPdfUpload
                ? `Uploaded ${selectedFile.name}. Extracting content and running OCR checks...`
                : `Uploaded ${selectedFile.name}. Validating and extracting content...`,
          );
        });
        uploadedDocIdRef.current = docId;
        if (uploadResult?.import_report?.ocr_used) {
          const pages = uploadResult.import_report.ocr_page_count || 1;
          const langs = uploadResult.import_report.ocr_languages_used?.join(', ') || 'eng';
          setUploadProgress(`OCR completed on ${pages} scanned page(s) (${langs}). Preparing workspace...`);
        } else {
          const wc = typeof uploadResult?.word_count === 'number' ? ` (${uploadResult.word_count} words)` : '';
          setUploadProgress(`Extracted document content${wc}. Starting enhancement...`);
        }
      }

      if (attachedImages.length > 0) {
        setUploadProgress(`Uploading ${attachedImages.length} image(s)...`);
        const imgFd = new FormData();
        attachedImages.forEach((f) => imgFd.append('files', f));
        await apiRequest(`/api/documents/${docId}/assets/`, {
          method: 'POST',
          body: imgFd,
        });
      }

      if (openAiReviewAfter) {
        pendingDocIdRef.current = null;
        uploadedDocIdRef.current = null;
        useAIReviewStore.getState().requestAutoStartFromNavigation(docId);
        navigate(`/documents/${docId}/editor?ai_review=1`);
        return;
      }

      setUploadProgress('Starting 7-stage enhancement...');
      await apiRequest(`/api/documents/${docId}/analyze/`, {
        method: 'POST',
        body: JSON.stringify({ ai_mode: aiMode, auto_enhance: enhancementMode === 'auto' }),
      });
      pendingDocIdRef.current = null;
      uploadedDocIdRef.current = null;
      navigate(`/documents/${docId}/processing`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Upload failed. Please try again.');
      setErrorCode(err instanceof ApiError ? err.code : 'upload_failed');
      setErrorStage(
        err instanceof ApiError && typeof err.details?.stage === 'string' ? err.details.stage : null,
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
      setUploadPct(0);
    }
  };

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col">
      <AppHeader
        activeStep={1}
        userEmail={user?.email}
        onLogout={logout}
        rightSlot={
          <Button variant="tertiary" size="sm" onClick={handleTrySample} disabled={submitting}>
            Sample Report
          </Button>
        }
      />

      <main className="flex-1 w-full">
        <div className="max-w-[960px] mx-auto px-gutter-md md:px-page-margin pt-gutter-xl pb-gutter-xl md:py-section flex flex-col gap-gutter-xl">
          {/* Hero Heading + Transformation Preview */}
          <section className="flex flex-col md:items-center md:text-center gap-gutter-md max-w-[740px] md:mx-auto">
            <span className="inline-flex items-center gap-1.5 w-fit px-3 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-primary">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>AI-Assisted Document Enhancement · DOCX, PDF &amp; TXT</span>
            </span>
            <h1 className="font-display text-display-lg-mobile md:text-display-lg text-light-on-surface text-balance">
              Turn ordinary documents into beautiful documents.
            </h1>
            <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant text-pretty max-w-prose">
              Transform plain DOCX, PDF, and TXT drafts into professionally structured, richly
              formatted, and visually engaging A4 documents—with charts, branching flowcharts, and
              full manual control.
            </p>
            <div className="flex flex-wrap items-center md:justify-center gap-gutter-sm pt-1">
              <a
                href="#upload-workspace"
                className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm min-h-[42px] rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors"
              >
                <span>Enhance My Document</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </a>
              <Link
                to="/templates"
                className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm min-h-[42px] rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-lg hover:bg-light-surface-container-low transition-colors"
              >
                <LayoutTemplate className="w-4 h-4 text-light-primary" aria-hidden="true" />
                <span>Explore Templates</span>
              </Link>
            </div>
          </section>

          {errorMsg && (
            <ImportReportBanner
              failed
              failureCode={errorCode || undefined}
              failureMessage={errorMsg}
              failureStage={errorStage || undefined}
              retryLabel={
                selectedFile && errorCode && !isExtractionFailureCode(errorCode)
                  ? 'Retry upload & enhance'
                  : 'Try another file'
              }
              onViewDetails={() => {}}
              onDismiss={() => {
                setErrorMsg(null);
                setErrorCode(null);
                setErrorStage(null);
              }}
              onRetry={() => {
                if (selectedFile && errorCode && !isExtractionFailureCode(errorCode)) {
                  void handleEnhance(false);
                } else {
                  setErrorMsg(null);
                  setErrorCode(null);
                  setErrorStage(null);
                  docInputRef.current?.click();
                }
              }}
            />
          )}
          {uploadProgress && (
            <div className="flex flex-col gap-2">
              <StatusBanner tone="info" message={uploadProgress} />
              {uploadPct > 0 && (
                <div
                  role="progressbar"
                  aria-valuenow={uploadPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Document upload progress"
                  className="w-full h-2 rounded-full bg-light-surface-container overflow-hidden border border-light-outline-variant"
                >
                  <div
                    className="h-full bg-light-primary transition-all duration-150"
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
              )}
            </div>
          )}
        {templateIdParam && (
          <StatusBanner
            tone="info"
            message="A selected template from the Document Templates library will automatically be applied to your document."
            action={
              <Button
                variant="tertiary"
                size="sm"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete('template_id');
                  setSearchParams(next, { replace: true });
                }}
              >
                Clear
              </Button>
            }
          />
        )}

        {/* Upload & Configuration Surface */}
        <section
          id="upload-workspace"
          className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg md:p-gutter-xl flex flex-col gap-gutter-lg md:gap-gutter-xl shadow-sm"
        >
          {/* 1. Document Input */}
          <div className="flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-gutter-md">
              <span className="font-title text-title-sm text-light-on-surface">
                1. Upload your document
              </span>
              <div className="flex items-center gap-gutter-xs">
                <button
                  type="button"
                  onClick={() => setInputMode('file')}
                  className={`px-gutter-sm py-gutter-xs rounded-full font-label text-label-md border ${
                    inputMode === 'file'
                      ? 'bg-light-surface-container-low border-light-primary text-light-primary'
                      : 'border-light-outline-variant text-light-on-surface-variant'
                  }`}
                >
                  Upload File
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('paste')}
                  className={`px-gutter-sm py-gutter-xs rounded-full font-label text-label-md border ${
                    inputMode === 'paste'
                      ? 'bg-light-surface-container-low border-light-primary text-light-primary'
                      : 'border-light-outline-variant text-light-on-surface-variant'
                  }`}
                >
                  Paste Text
                </button>
                <Badge variant="status">DOCX</Badge>
                <Badge variant="status">TXT</Badge>
                <Badge variant="status">PDF</Badge>
              </div>
            </div>

            {inputMode === 'file' ? (
              <>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    handleFilePick(e.dataTransfer.files?.[0]);
                  }}
                  className={`border-2 border-dashed rounded-md bg-light-surface p-gutter-lg md:p-gutter-xl flex flex-col items-center justify-center text-center gap-gutter-md transition-colors duration-state-change ${
                    dragActive ? 'border-light-primary bg-light-surface-container-low' : 'border-light-outline-variant hover:border-light-primary'
                  }`}
                >
                  <input
                    ref={docInputRef}
                    id="doc-upload-input"
                    aria-label="Upload document file"
                    type="file"
                    accept=".docx,.txt,.pdf"
                    className="sr-only"
                    onChange={(e) => handleFilePick(e.target.files?.[0])}
                  />
                  <div className="w-[48px] h-[48px] rounded-full bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-primary">
                    <UploadCloud className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <p className="font-title text-title-md text-light-on-surface">
                      Drag and drop your DOCX, PDF, or TXT file here
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Supports DOCX, PDF (including scanned PDFs via OCR), and TXT up to 10 MB. Your
                      original document stays private and editable.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-gutter-sm">
                    <Button variant="secondary" size="sm" onClick={() => docInputRef.current?.click()}>
                      Browse Files
                    </Button>
                    <Button variant="tertiary" size="sm" onClick={handleTrySample}>
                      Try Sample Report
                    </Button>
                  </div>
                </div>

                {selectedFile ? (
                  <div className="flex flex-col gap-gutter-xs">
                    <div className="bg-light-surface-container-low border border-light-outline-variant rounded px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md">
                      <div className="flex items-center gap-gutter-sm min-w-0">
                        <FileText className="w-5 h-5 text-light-primary shrink-0" aria-hidden="true" />
                        <span className="font-label text-label-lg text-light-on-surface truncate">
                          {selectedFile.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-light-surface-container text-[11px] font-mono uppercase text-light-primary shrink-0">
                          {selectedFile.name.split('.').pop() || 'file'}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums shrink-0">
                          {selectedFile.size >= 1024 * 1024
                            ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                            : `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Remove uploaded document"
                        onClick={() => {
                          setSelectedFile(null);
                          setAnnouncement('Document removed. Upload a file or click Sample Report to continue.');
                        }}
                        className="inline-flex items-center justify-center w-[32px] h-[32px] rounded text-light-on-surface-variant hover:bg-light-surface-container shrink-0"
                      >
                        <X className="w-[18px] h-[18px]" aria-hidden="true" />
                      </button>
                    </div>
                    {selectedFile.name.toLowerCase().endsWith('.pdf') && (
                      <div className="flex flex-wrap items-center justify-between gap-gutter-sm px-gutter-md py-gutter-xs rounded border border-light-outline-variant bg-light-surface text-body-sm">
                        <label
                          htmlFor="pdf-ocr-language"
                          className="font-label text-label-md text-light-on-surface-variant"
                        >
                          Scanned PDF OCR language
                        </label>
                        <select
                          id="pdf-ocr-language"
                          aria-label="Scanned PDF OCR language"
                          value={ocrLanguage}
                          onChange={(e) =>
                            setOcrLanguage(e.target.value as 'auto' | 'eng' | 'hin' | 'hin+eng')
                          }
                          className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-1 font-body text-body-sm text-light-on-surface"
                        >
                          <option value="auto">Auto-detect (English / Hindi)</option>
                          <option value="eng">English (eng)</option>
                          <option value="hin">Hindi (hin)</option>
                          <option value="hin+eng">Hindi + English (hin+eng)</option>
                        </select>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    No document selected. Upload a DOCX, PDF, or TXT file, or click Sample Report
                    above to continue.
                  </p>
                )}
              </>
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                <input
                  type="text"
                  placeholder="Document title (optional)"
                  aria-label="Document title"
                  value={pastedTitle}
                  onChange={(e) => setPastedTitle(e.target.value)}
                  className="rounded border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md"
                />
                <textarea
                  rows={7}
                  aria-label="Paste document text"
                  placeholder="Paste plain text, report drafts, or meeting notes here..."
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  className="rounded border border-light-outline-variant p-gutter-md font-body text-body-md"
                />
                <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                  {pastedText.trim() ? pastedText.trim().split(/\s+/).length : 0} words
                </span>
              </div>
            )}
          </div>

          {/* 2. Optional Image Upload */}
          <div className="flex flex-col gap-gutter-sm pt-gutter-md border-t border-light-outline-variant">
            <div className="flex flex-wrap items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-sm">
                <span className="font-title text-title-sm text-light-on-surface">
                  2. Add your own images
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  (Optional)
                </span>
              </div>
              <input
                ref={imgInputRef}
                aria-label="Upload optional images"
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp"
                className="sr-only"
                onChange={(e) => handleImagePick(e.target.files)}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => imgInputRef.current?.click()}
                className="shrink-0"
              >
                <ImagePlus className="w-4 h-4" aria-hidden="true" />
                <span>Upload Images</span>
              </Button>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Include company photos, product shots, or logos. Docrift strips location metadata
              and suggests where each image fits best.
            </p>
            {attachedImages.length > 0 && (
              <div className="flex flex-wrap gap-gutter-xs">
                {attachedImages.map((img, i) => (
                  <span
                    key={`${img.name}-${i}`}
                    className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-md"
                  >
                    {img.name}
                    <button
                      type="button"
                      aria-label={`Remove ${img.name}`}
                      onClick={() =>
                        setAttachedImages((prev) => prev.filter((_, idx) => idx !== i))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* 3. Structured Audience & Education-Level Selector (Always Visible) */}
          <div className="pt-gutter-md border-t border-light-outline-variant">
            <AudienceSelector value={audienceProfile} onChange={handleAudienceChange} />
          </div>

          {/* 4. Document Style Selector */}
          <div className="flex flex-col gap-gutter-md pt-gutter-md border-t border-light-outline-variant">
            <div className="flex items-center justify-between">
              <span className="font-title text-title-sm text-light-on-surface">
                4. Choose a document style
              </span>
              <button
                type="button"
                onClick={() => setShowPrefs((s) => !s)}
                className="font-label text-label-md text-light-primary hover:underline"
              >
                {showPrefs ? 'Hide preferences' : 'Preferences (optional)'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-sm md:gap-gutter-md items-stretch">
              {STYLES.map((st) => {
                const selected = selectedStyle === st.key;
                return (
                  <div
                    key={st.key}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    onClick={() => {
                      setSelectedStyle(st.key);
                      setAnnouncement(`${st.label} style selected.`);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedStyle(st.key);
                        setAnnouncement(`${st.label} style selected.`);
                      }
                    }}
                    className={`h-full rounded-md p-gutter-md flex flex-col gap-gutter-xs cursor-pointer transition-colors duration-state-change ${
                      selected
                        ? 'bg-light-surface-container-low border-2 border-light-primary'
                        : 'bg-light-surface-container-lowest border border-light-outline-variant hover:border-light-primary'
                    }`}
                  >
                    <header className="flex items-center justify-between gap-gutter-sm">
                      <h2 className="font-title text-title-sm text-light-on-surface">{st.label}</h2>
                      {selected ? (
                        <CheckCircle2 className="w-[18px] h-[18px] text-light-primary shrink-0" aria-hidden="true" />
                      ) : (
                        <Circle className="w-[18px] h-[18px] text-light-on-surface-variant shrink-0" aria-hidden="true" />
                      )}
                    </header>
                    <p className="hidden md:block font-body text-body-sm text-light-on-surface-variant">
                      {st.description}
                    </p>
                  </div>
                );
              })}
            </div>

            {showPrefs && (
              <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-gutter-md grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
                <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface-variant">
                  Visual density
                  <select
                    value={density}
                    onChange={(e) => setDensity(e.target.value as 'light' | 'balanced' | 'rich')}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs text-light-on-surface"
                  >
                    <option value="light">Light (up to 3 visuals)</option>
                    <option value="balanced">Balanced (up to 6 visuals)</option>
                    <option value="rich">Rich (up to 10 visuals)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface-variant">
                  Page size
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(e.target.value as 'A4' | 'Letter')}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs text-light-on-surface"
                  >
                    <option value="A4">A4 (210 × 297 mm)</option>
                    <option value="Letter">US Letter (8.5 × 11 in)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface-variant">
                  AI analysis mode
                  <select
                    value={aiMode}
                    onChange={(e) => setAiMode(e.target.value as AIMode)}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs text-light-on-surface"
                  >
                    <option value="none">Rule-based only (Offline, Zero AI)</option>
                    <option value="local_only">Local AI only (Ollama)</option>
                    <option value="cloud_with_consent">
                      Cloud AI (OpenRouter Free — requires consent in Settings)
                    </option>
                  </select>
                </label>
                <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface-variant">
                  Enhancement mode
                  <select
                    aria-label="Enhancement mode"
                    value={enhancementMode}
                    onChange={(e) => setEnhancementMode(e.target.value as 'auto' | 'manual')}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs text-light-on-surface"
                  >
                    <option value="auto">Automatically enhance document (Recommended)</option>
                    <option value="manual">Suggest visuals for manual approval</option>
                  </select>
                </label>
                <div className="md:col-span-2 flex flex-wrap gap-gutter-sm pt-gutter-xs">
                  {VISUAL_TYPES.map((vt) => {
                    const checked = allowedVisuals.includes(vt);
                    return (
                      <label
                        key={vt}
                        className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAllowedVisuals((prev) =>
                              checked ? prev.filter((x) => x !== vt) : [...prev, vt],
                            )
                          }
                        />
                        <span>{vt.replace('_', ' ')}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Primary Action Row */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-md pt-gutter-md border-t border-light-outline-variant">
            <div className="flex flex-col gap-gutter-xs">
              <p className="font-label text-label-md text-light-on-surface">
                Audience: <span className="text-light-primary">{audienceLabel}</span> · Style:{' '}
                <span className="capitalize">{selectedStyle}</span>
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {enhancementMode === 'auto'
                  ? 'Formats your draft and inserts relevant visuals automatically—everything stays editable.'
                  : 'Generates grounded suggestions for manual approval in the editor.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-gutter-sm shrink-0">
              <EnhanceWithAIButton
                variant="secondary"
                size="lg"
                disabled={
                  submitting ||
                  resolveEnhanceWithAIDisabledReason({
                    isDocumentEmpty: !canEnhance,
                  }).disabled
                }
                disabledReason={
                  !canEnhance ? 'Upload a document or paste text first.' : undefined
                }
                onClick={() => void handleEnhance(true)}
              />
              <Button
                variant="primary"
                size="lg"
                disabled={!canEnhance || submitting}
                aria-disabled={!canEnhance || submitting}
                onClick={() => void handleEnhance(false)}
                className="w-full sm:w-auto shrink-0"
              >
                <span>{submitting ? 'Preparing...' : 'Enhance My Document'}</span>
                <ArrowRight className="w-[18px] h-[18px]" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </section>
        </div>

        {/* Before & After Document Preview + Full 10 SaaS Landing Sections */}
        <div className="border-t border-light-outline-variant bg-light-surface-container-lowest">
          <div className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl flex flex-col gap-gutter-xl">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-stretch">
              <div className="rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg flex flex-col gap-gutter-sm">
                <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">
                  Before · Plain Draft (DOCX / PDF / TXT)
                </span>
                <div className="rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-md font-mono text-[12px] text-light-on-surface-variant leading-relaxed flex flex-col gap-2">
                  <p className="text-light-on-surface font-semibold">Q3 Operations Overview</p>
                  <p>Solar generation rose across all three sites: North 92 MWh, East 110 MWh, West 78 MWh.</p>
                  <p>Step 1 inspect inverters. Step 2 validate grid sync. Step 3 archive telemetry.</p>
                </div>
              </div>
              <div className="rounded-md border border-light-primary/30 bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm">
                <span className="font-label text-label-sm uppercase tracking-wider text-light-primary">
                  After · Polished A4 Docrift Document
                </span>
                <div className="rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-md flex flex-col gap-2.5 shadow-sm">
                  <div className="flex items-center justify-between border-b border-light-outline-variant pb-1.5">
                    <span className="font-headline text-title-sm text-light-on-surface">
                      Q3 Operations Overview
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-light-primary/10 text-light-primary font-label text-[11px]">
                      A4 · 210×297 mm
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-body text-light-on-surface-variant">
                    <div className="rounded bg-light-surface-container-low p-2">
                      <span className="block font-label text-light-on-surface">North Site</span>
                      <span className="text-light-primary font-semibold">92 MWh</span>
                    </div>
                    <div className="rounded bg-light-surface-container-low p-2">
                      <span className="block font-label text-light-on-surface">East Site</span>
                      <span className="text-light-primary font-semibold">110 MWh</span>
                    </div>
                    <div className="rounded bg-light-surface-container-low p-2">
                      <span className="block font-label text-light-on-surface">West Site</span>
                      <span className="text-light-primary font-semibold">78 MWh</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: How Docrift Works */}
        <section
          id="how-it-works"
          aria-label="How Docrift works"
          className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl md:py-section flex flex-col gap-gutter-lg"
        >
          <div className="flex flex-col gap-1 max-w-2xl">
            <span className="font-label text-label-md text-light-primary uppercase tracking-wider">
              Workflow
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface">
              How Docrift transforms raw files in four clear steps
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md items-stretch">
            {[
              {
                Icon: Upload,
                step: '01',
                title: 'Upload DOCX, PDF, or TXT',
                desc: 'Drop in an existing document, scanned PDF (with OCR fallback), or paste plain notes along with optional images.',
              },
              {
                Icon: Heading,
                step: '02',
                title: 'Structure & Extract',
                desc: 'Preserves your exact wording while inferring semantic headings, bullet lists, tables, and visual opportunities.',
              },
              {
                Icon: Edit3,
                step: '03',
                title: 'Customize in Editor',
                desc: 'Zoom, inspect, and confirm every visual, edit text directly with Tiptap formatting, or apply any A4 template.',
              },
              {
                Icon: FileDown,
                step: '04',
                title: 'Export A4 PDF & DOCX',
                desc: 'Download uniform 210 × 297 mm print-ready PDFs or fully editable DOCX files with embedded graphics.',
              },
            ].map((item) => {
              const CardIcon = item.Icon;
              return (
                <div
                  key={item.step}
                  className="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-9 h-9 rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-primary">
                      <CardIcon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-label-sm text-light-on-surface-variant">
                      {item.step}
                    </span>
                  </div>
                  <h3 className="font-title text-title-sm text-light-on-surface">{item.title}</h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 3: Document Enhancement Features */}
        <section
          id="features"
          className="border-y border-light-outline-variant bg-light-surface-container-lowest"
        >
          <div className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl md:py-section flex flex-col gap-gutter-lg">
            <div className="flex flex-col gap-1 max-w-2xl">
              <span className="font-label text-label-md text-light-primary uppercase tracking-wider">
                Capabilities
              </span>
              <h2 className="font-headline text-headline-md text-light-on-surface">
                Built for accuracy, hierarchy, and real editing control
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
              {[
                {
                  Icon: Heading,
                  title: 'Semantic Heading Hierarchy',
                  desc: 'Automatically distinguishes Document Title, H1–H4 headings, body copy, and captions with proportional point scaling.',
                },
                {
                  Icon: Table2,
                  title: 'Tables & List Formatting',
                  desc: 'Converts flat enumerated lines into crisp bullet/numbered lists and structured comparison tables without invented metrics.',
                },
                {
                  Icon: Sparkles,
                  title: 'Audience-Tuned Readability',
                  desc: 'Adapts spacing, font sizes, and visual density for School Classes 1–10, Class 11–12 streams, College fields, or Business.',
                },
                {
                  Icon: FileCheck2,
                  title: 'Visual Confirm & Zoom Review',
                  desc: 'Inspect any chart, image, table, or diagram up close, zoom cleanly, and confirm individually before exporting.',
                },
                {
                  Icon: Clock,
                  title: 'Autosave & Version History',
                  desc: 'Debounced persistence saves every change with optimistic conflict checks, revision diffs, and one-click restore.',
                },
                {
                  Icon: FileText,
                  title: 'PDF Ingestion & OCR Fallback',
                  desc: 'Extracts selectable text, multi-page tables, and page metadata—plus automatic Tesseract OCR when scanning image PDFs.',
                },
              ].map((feat) => {
                const FeatIcon = feat.Icon;
                return (
                  <div
                    key={feat.title}
                    className="rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg flex flex-col gap-gutter-xs"
                  >
                    <FeatIcon className="w-5 h-5 text-light-primary mb-1" aria-hidden="true" />
                    <h3 className="font-title text-title-sm text-light-on-surface">{feat.title}</h3>
                    <p className="font-body text-body-sm text-light-on-surface-variant">{feat.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 4: Smart Visual Generation */}
        <section className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl md:py-section flex flex-col gap-gutter-lg">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md">
            <div className="flex flex-col gap-1 max-w-2xl">
              <span className="font-label text-label-md text-light-primary uppercase tracking-wider">
                Visual Studio
              </span>
              <h2 className="font-headline text-headline-md text-light-on-surface">
                Charts, branching flowcharts, timelines, and tables grounded in your text
              </h2>
            </div>
            <Link
              to="/templates"
              className="font-label text-label-md text-light-primary hover:underline shrink-0"
            >
              Browse document templates →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="flex items-center gap-2 text-light-primary">
                <BarChart3 className="w-5 h-5" aria-hidden="true" />
                <h3 className="font-title text-title-sm text-light-on-surface">16 Chart Types</h3>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Generate Bar, Line, Area, Donut, Radar, Funnel, Waterfall, or CSV-backed charts using
                only verified numbers from your document.
              </p>
              <div className="mt-auto pt-2 flex items-end gap-2 h-14 px-2 border-t border-light-outline-variant/70">
                <span className="w-5 h-5 bg-light-primary/30 rounded-t" />
                <span className="w-5 h-9 bg-light-primary/60 rounded-t" />
                <span className="w-5 h-11 bg-light-primary rounded-t" />
                <span className="w-5 h-7 bg-light-primary/45 rounded-t" />
              </div>
            </div>

            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="flex items-center gap-2 text-light-primary">
                <GitBranch className="w-5 h-5" aria-hidden="true" />
                <h3 className="font-title text-title-sm text-light-on-surface">
                  Branching Flowcharts &amp; Diagrams
                </h3>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Switch seamlessly between Horizontal and Vertical layouts, add decision diamonds,
                child/sibling branches, and labeled edge connectors.
              </p>
              <div className="mt-auto pt-2 flex items-center gap-2 h-14 border-t border-light-outline-variant/70 text-[11px] font-label text-light-on-surface">
                <span className="px-2 py-1 rounded border border-light-primary/40 bg-light-surface-container-low">
                  Intake
                </span>
                <span className="text-light-on-surface-variant">→</span>
                <span className="px-2 py-1 rounded border border-light-primary bg-light-primary/10 text-light-primary">
                  Decision
                </span>
                <span className="text-light-on-surface-variant">→</span>
                <span className="px-2 py-1 rounded border border-light-outline-variant bg-light-surface">
                  Branch B
                </span>
              </div>
            </div>

            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="flex items-center gap-2 text-light-primary">
                <Table2 className="w-5 h-5" aria-hidden="true" />
                <h3 className="font-title text-title-sm text-light-on-surface">
                  Timelines &amp; Comparison Tables
                </h3>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Keep chronological timelines separate from branching workflows, with editable rows,
                reorder handles, and crisp print styling.
              </p>
              <div className="mt-auto pt-2 flex flex-col gap-1 h-14 justify-center border-t border-light-outline-variant/70">
                <div className="h-2 rounded bg-light-primary/20 w-4/5" />
                <div className="h-2 rounded bg-light-outline-variant/50 w-full" />
                <div className="h-2 rounded bg-light-outline-variant/40 w-3/4" />
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Template Gallery Preview */}
        <section className="border-y border-light-outline-variant bg-light-surface-container-lowest">
          <div className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl md:py-section flex flex-col gap-gutter-lg">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
              <div className="flex flex-col gap-1 max-w-2xl">
                <span className="font-label text-label-md text-light-primary uppercase tracking-wider">
                  Template Library
                </span>
                <h2 className="font-headline text-headline-md text-light-on-surface">
                  Distinct A4 layouts for academic, technical, and business work
                </h2>
              </div>
              <Link
                to="/templates"
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low shrink-0"
              >
                <LayoutTemplate className="w-4 h-4 text-light-primary" aria-hidden="true" />
                <span>Open Template Library</span>
              </Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-md">
              {[
                { name: 'Modern Classic', tag: 'Modern', bar: '#3525CD' },
                { name: 'Academic Notes', tag: 'Academic', bar: '#1D4E89' },
                { name: 'Business Report', tag: 'Corporate', bar: '#0F172A' },
                { name: 'Technical Documentation', tag: 'Engineering', bar: '#0F766E' },
              ].map((tpl) => (
                <Link
                  key={tpl.name}
                  to="/templates"
                  className="group rounded-md border border-light-outline-variant bg-light-surface p-gutter-md flex flex-col gap-gutter-sm hover:border-light-primary transition-colors"
                >
                  <div className="w-full aspect-[210/297] rounded border border-light-outline-variant bg-light-surface-container-lowest p-3 flex flex-col gap-2 overflow-hidden">
                    <div className="h-1.5 w-12 rounded-full" style={{ backgroundColor: tpl.bar }} />
                    <div className="h-2.5 w-4/5 rounded bg-light-on-surface/80" />
                    <div className="h-1.5 w-full rounded bg-light-outline-variant/60" />
                    <div className="h-1.5 w-5/6 rounded bg-light-outline-variant/60" />
                    <div className="mt-2 h-14 rounded border border-light-outline-variant bg-light-surface-container-low" />
                    <div className="mt-auto flex justify-between text-[9px] text-light-on-surface-variant font-mono">
                      <span>A4</span>
                      <span>210×297</span>
                    </div>
                  </div>
                  <div className="flex flex-col">
                    <span className="font-title text-title-sm text-light-on-surface group-hover:text-light-primary">
                      {tpl.name}
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      {tpl.tag} · A4 Portrait
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Section 6 & 7: Document Editor Preview + PDF & DOCX Export */}
        <section className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl md:py-section grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-stretch">
          <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg flex flex-col gap-gutter-md justify-between">
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-primary uppercase tracking-wider">
                Document Editor
              </span>
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                Live outline, contextual formatting, and drag-and-drop blocks
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Edit rich text inline, reorder blocks, inspect source citations, switch fonts or
                margins per selection, and compare versions without leaving your draft.
              </p>
            </div>
            <div className="pt-2">
              <Button variant="secondary" size="sm" onClick={handleTrySample} disabled={submitting}>
                Open Interactive Sample in Editor
              </Button>
            </div>
          </div>

          <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg flex flex-col gap-gutter-md justify-between">
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-primary uppercase tracking-wider">
                DOCX &amp; PDF Export
              </span>
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                Uniform A4 page dimensions and clean LibreOffice PDF conversion
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Every exported PDF page honors exact 210 × 297 mm A4 proportions, zoom-fit diagram
                rendering, consistent margins, and native DOCX styles you can edit later in Word.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-label-sm font-label text-light-on-surface-variant">
              <span className="px-2.5 py-1 rounded bg-light-surface-container-low border border-light-outline-variant">
                A4 Portrait &amp; Landscape
              </span>
              <span className="px-2.5 py-1 rounded bg-light-surface-container-low border border-light-outline-variant">
                Editable .docx
              </span>
              <span className="px-2.5 py-1 rounded bg-light-surface-container-low border border-light-outline-variant">
                Print-Ready .pdf
              </span>
            </div>
          </div>
        </section>

        {/* Section 8: Security & Privacy */}
        <section
          id="security"
          className="border-y border-light-outline-variant bg-light-surface-container-lowest"
        >
          <div className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl md:py-section flex flex-col gap-gutter-lg">
            <div className="flex flex-col gap-1 max-w-2xl">
              <span className="font-label text-label-md text-light-primary uppercase tracking-wider">
                Security &amp; Privacy
              </span>
              <h2 className="font-headline text-headline-md text-light-on-surface">
                Private by default, validated at every layer
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
              {[
                {
                  Icon: Lock,
                  title: 'Owner-Scoped Documents',
                  desc: 'Every document, uploaded asset, version snapshot, and export artifact is strictly scoped to your authenticated account.',
                },
                {
                  Icon: ShieldCheck,
                  title: 'Deep Upload Sanitization',
                  desc: 'Rejects macro-enabled files, XXE payloads, and active PDF scripts while automatically stripping EXIF GPS metadata from photos.',
                },
                {
                  Icon: Sparkles,
                  title: 'Explicit Cloud AI Consent',
                  desc: 'Runs completely offline with rule-based extraction by default, or uses local Ollama. Cloud free-tier models run only when explicitly enabled.',
                },
              ].map((sec) => {
                const SecIcon = sec.Icon;
                return (
                  <div
                    key={sec.title}
                    className="rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg flex flex-col gap-gutter-xs"
                  >
                    <SecIcon className="w-5 h-5 text-light-primary mb-1" aria-hidden="true" />
                    <h3 className="font-title text-title-sm text-light-on-surface">{sec.title}</h3>
                    <p className="font-body text-body-sm text-light-on-surface-variant">{sec.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 9: FAQ */}
        <section
          id="faq"
          className="max-w-[960px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl md:py-section flex flex-col gap-gutter-lg"
        >
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md text-light-primary uppercase tracking-wider">
              Questions
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Frequently asked questions
            </h2>
          </div>
          <div className="flex flex-col divide-y divide-light-outline-variant border border-light-outline-variant rounded-md bg-light-surface-container-lowest">
            {[
              {
                q: 'Which file formats can I upload to Docrift?',
                a: 'You can upload .docx, .pdf, and .txt files up to 10 MB, or paste plain text directly. Image uploads accept .png, .jpg, .jpeg, and .webp up to 5 MB each.',
              },
              {
                q: 'Can Docrift handle scanned PDFs and multi-page tables?',
                a: 'Yes. Selectable text, headings, lists, and tables are extracted page by page. When a PDF page contains scanned images without selectable text, Docrift automatically uses local Tesseract OCR and notifies you in the import report.',
              },
              {
                q: 'Will enhancing my document change or fabricate my facts or numbers?',
                a: 'No. Docrift preserves your wording and numerical values. Visual charts and tables cite the source block in your document, and nothing is finalized without your ability to edit or revert.',
              },
              {
                q: 'Can I customize fonts, layout, and diagrams after converting a PDF?',
                a: 'Yes. Once extracted, every PDF, DOCX, or TXT upload becomes an editable Docrift document where you can edit paragraphs, adjust templates and A4 margins, add flowcharts or charts, and export cleanly to DOCX or PDF.',
              },
            ].map((item, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div key={item.q} className="p-gutter-md md:p-gutter-lg">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-gutter-md text-left font-title text-title-sm text-light-on-surface"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-light-on-surface-variant shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <p className="mt-2 font-body text-body-sm text-light-on-surface-variant leading-relaxed">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>
      <AppFooter />
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
    </div>
  );
}
