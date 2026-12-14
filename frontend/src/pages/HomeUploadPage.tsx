import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppHeader } from '../components/layout/AppHeader';
import { Badge, Button, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest, ApiError } from '../services/apiClient';
import type { AIMode, DocumentStyleKey, DocumentSummary } from '../types/docupolish';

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
  const docInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [pastedTitle, setPastedTitle] = useState('');
  const [attachedImages, setAttachedImages] = useState<File[]>([]);
  const [selectedStyle, setSelectedStyle] = useState<DocumentStyleKey>(
    user?.preferences.default_style || 'professional',
  );
  const [showPrefs, setShowPrefs] = useState(false);
  const [audience, setAudience] = useState(user?.preferences.default_audience || 'General readers');
  const [density, setDensity] = useState<'light' | 'balanced' | 'rich'>(
    user?.preferences.default_density || 'balanced',
  );
  const [pageSize, setPageSize] = useState<'A4' | 'Letter'>(
    user?.preferences.default_page_size || 'A4',
  );
  const [aiMode, setAiMode] = useState<AIMode>(user?.preferences.ai_mode || 'none');
  const [allowedVisuals, setAllowedVisuals] = useState<string[]>(VISUAL_TYPES);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canEnhance =
    inputMode === 'file' ? Boolean(selectedFile) : pastedText.trim().length >= 20;

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.txt') && !lower.endsWith('.pdf')) {
      setErrorMsg('Please select a .docx, .txt, or .pdf file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('File exceeds the 10 MB upload limit.');
      return;
    }
    setSelectedFile(file);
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
          preferences: {
            style: selectedStyle,
            audience,
            density,
            page_size: pageSize,
            ai_mode: aiMode,
            allowed_visual_types: allowedVisuals,
          },
        }),
      });
      await apiRequest(`/api/documents/${created.document.id}/analyze/`, {
        method: 'POST',
        body: JSON.stringify({ ai_mode: aiMode }),
      });
      navigate(`/documents/${created.document.id}/processing`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to start sample report.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleEnhance = async () => {
    if (!canEnhance) return;
    await ensureSignedIn();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      setUploadProgress('Creating document workspace...');
      const prefs = {
        style: selectedStyle,
        audience,
        density,
        page_size: pageSize,
        ai_mode: aiMode,
        allowed_visual_types: allowedVisuals,
      };
      const created = await apiRequest<{ document: DocumentSummary }>('/api/documents/', {
        method: 'POST',
        body: JSON.stringify(
          inputMode === 'paste'
            ? { title: pastedTitle || 'Pasted Document', text_content: pastedText, preferences: prefs }
            : { title: selectedFile?.name.replace(/\.(docx|txt)$/i, ''), preferences: prefs },
        ),
      });
      const docId = created.document.id;

      if (inputMode === 'file' && selectedFile) {
        setUploadProgress('Validating and uploading document...');
        const fd = new FormData();
        fd.append('file', selectedFile);
        await apiRequest(`/api/documents/${docId}/upload/`, {
          method: 'POST',
          body: fd,
        });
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

      setUploadProgress('Starting 5-stage analysis...');
      await apiRequest(`/api/documents/${docId}/analyze/`, {
        method: 'POST',
        body: JSON.stringify({ ai_mode: aiMode }),
      });
      navigate(`/documents/${docId}/processing`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Upload failed. Please try again.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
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

      <main className="flex-1 w-full max-w-[960px] mx-auto px-gutter-md md:px-page-margin py-gutter-lg md:py-section flex flex-col gap-gutter-xl">
        {/* Hero Heading */}
        <section className="flex flex-col md:items-center md:text-center gap-gutter-md max-w-[680px] md:mx-auto">
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-light-on-surface text-balance">
            Turn ordinary documents into beautiful documents.
          </h1>
          <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant text-pretty max-w-prose">
            Upload a plain DOCX or TXT file. DocuPolish structures your headings, recommends
            relevant diagrams and charts, and gives you full control over every page.
          </p>
        </section>

        {errorMsg && (
          <StatusBanner tone="error" message={errorMsg} onDismiss={() => setErrorMsg(null)} />
        )}
        {uploadProgress && <StatusBanner tone="info" message={uploadProgress} />}

        {/* Upload & Configuration Surface */}
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md md:p-gutter-xl flex flex-col gap-gutter-lg md:gap-gutter-xl">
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
                    <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                      upload_file
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <p className="font-title text-title-md text-light-on-surface">
                      Drag and drop your DOCX or TXT file here
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Up to 10 MB. Your text stays private and editable.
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

                {selectedFile && (
                  <div className="bg-light-surface-container-low border border-light-outline-variant rounded px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <span
                        className="material-symbols-outlined text-[20px] text-light-primary shrink-0"
                        aria-hidden="true"
                      >
                        description
                      </span>
                      <span className="font-label text-label-lg text-light-on-surface truncate">
                        {selectedFile.name}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums shrink-0">
                        {(selectedFile.size / 1024).toFixed(0)} KB
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove uploaded document"
                      onClick={() => setSelectedFile(null)}
                      className="inline-flex items-center justify-center w-[32px] h-[32px] rounded text-light-on-surface-variant hover:bg-light-surface-container"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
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
            <div className="flex items-center justify-between gap-gutter-md">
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
              <Button variant="secondary" size="sm" onClick={() => imgInputRef.current?.click()}>
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  add_photo_alternate
                </span>
                <span>Upload Images</span>
              </Button>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Include company photos, product shots, or logos. DocuPolish strips location metadata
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

          {/* 3. Document Style Selector */}
          <div className="flex flex-col gap-gutter-md pt-gutter-md border-t border-light-outline-variant">
            <div className="flex items-center justify-between">
              <span className="font-title text-title-sm text-light-on-surface">
                3. Choose a document style
              </span>
              <button
                type="button"
                onClick={() => setShowPrefs((s) => !s)}
                className="font-label text-label-md text-light-primary hover:underline"
              >
                {showPrefs ? 'Hide preferences' : 'Preferences (optional)'}
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm md:gap-gutter-md items-stretch">
              {STYLES.map((st) => {
                const selected = selectedStyle === st.key;
                return (
                  <div
                    key={st.key}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    onClick={() => setSelectedStyle(st.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedStyle(st.key);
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
                      <span
                        className={`material-symbols-outlined text-[18px] ${
                          selected ? 'text-light-primary' : 'text-light-on-surface-variant'
                        }`}
                        style={{ fontVariationSettings: selected ? "'FILL' 1" : "'FILL' 0" }}
                        aria-hidden="true"
                      >
                        {selected ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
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
                  Audience
                  <input
                    type="text"
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs text-light-on-surface"
                  />
                </label>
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
            <p className="font-body text-body-sm text-light-on-surface-variant">
              You can adjust every chart, image, and section before exporting.
            </p>
            <Button
              variant="primary"
              size="lg"
              disabled={!canEnhance || submitting}
              onClick={handleEnhance}
              className="w-full md:w-auto"
            >
              <span>{submitting ? 'Preparing...' : 'Enhance My Document'}</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </Button>
          </div>
        </section>

        {/* 3-Step Process Explanation */}
        <section
          aria-label="How DocuPolish works"
          className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md md:gap-gutter-lg items-stretch"
        >
          {[
            {
              icon: 'upload',
              title: 'Upload',
              desc: 'Drop in a plain DOCX or TXT draft along with any images you want included.',
            },
            {
              icon: 'edit_document',
              title: 'Review',
              desc: 'Accept, replace, resize, or reorder suggested charts, tables, and flowcharts.',
            },
            {
              icon: 'download',
              title: 'Export',
              desc: 'Download a print-ready PDF or fully editable DOCX with clean formatting.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-xs"
            >
              <div className="flex items-center gap-gutter-sm text-light-primary">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="font-title text-title-sm text-light-on-surface">{item.title}</span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">{item.desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
