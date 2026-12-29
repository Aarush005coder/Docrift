import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  FolderHeart,
  Layers,
  Palette,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AppHeader } from '../components/layout/AppHeader';
import {
  Button,
  ConfirmDialog,
  StatusBanner,
} from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { ApplyTemplateModal } from '../features/templates/ApplyTemplateModal';
import { BrandKitModal } from '../features/templates/BrandKitModal';
import { TemplateCard } from '../features/templates/TemplateCard';
import { TemplateCustomizerModal } from '../features/templates/TemplateCustomizerModal';
import { TemplatePreviewModal } from '../features/templates/TemplatePreviewModal';
import type { TemplateCategoryItem, TemplateItem } from '../features/templates/templateTypes';
import { apiRequest, ApiError } from '../services/apiClient';
import type { DocumentSummary } from '../types/docupolish';

interface TemplateListResponse {
  count: number;
  results: TemplateItem[];
}

interface CategoriesResponse {
  categories: TemplateCategoryItem[];
}

interface MyTemplatesResponse {
  created: TemplateItem[];
  favorites: TemplateItem[];
  recently_used: TemplateItem[];
}

const FALLBACK_CATEGORIES: TemplateCategoryItem[] = [
  { key: 'all', label: 'All Templates', count: 0 },
  { key: 'modern', label: 'Modern', count: 0 },
  { key: 'design', label: 'Design', count: 0 },
  { key: 'minimal', label: 'Minimal', count: 0 },
  { key: 'professional', label: 'Professional', count: 0 },
  { key: 'academic', label: 'Academic', count: 0 },
  { key: 'resume_cv', label: 'Resume & CV', count: 0 },
  { key: 'letters_correspondence', label: 'Letters & Correspondence', count: 0 },
  { key: 'finance_billing', label: 'Finance & Billing', count: 0 },
  { key: 'legal_agreements', label: 'Legal & Agreements', count: 0 },
  { key: 'marketing_sales', label: 'Marketing & Sales', count: 0 },
  { key: 'technical_developer', label: 'Technical & Developer', count: 0 },
  { key: 'education_teaching', label: 'Education & Teaching', count: 0 },
  { key: 'certificates_events', label: 'Certificates & Events', count: 0 },
  { key: 'government_applications', label: 'Government & Applications', count: 0 },
];

const INITIAL_PAGE_SIZE = 24;

export function TemplatesPage() {
  const { user, logout } = useAuth();
  const isAuthenticated = Boolean(user);
  const queryClient = useQueryClient();
  const importInputRef = useRef<HTMLInputElement>(null);

  const [viewMode, setViewMode] = useState<'library' | 'my'>('library');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [purposeFilter, setPurposeFilter] = useState('');
  const [orientationFilter, setOrientationFilter] = useState('');
  const [columnsFilter, setColumnsFilter] = useState('');
  const [atsOnly, setAtsOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [recommendDocId, setRecommendDocId] = useState('');
  const [sortBy, setSortBy] = useState('recommended');
  const [flatView, setFlatView] = useState(false);
  const [visibleCount, setVisibleCount] = useState(INITIAL_PAGE_SIZE);

  const [notice, setNotice] = useState<{
    tone: 'info' | 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [previewTarget, setPreviewTarget] = useState<TemplateItem | null>(null);
  const [applyTarget, setApplyTarget] = useState<TemplateItem | null>(null);
  const [brandKitOpen, setBrandKitOpen] = useState(false);
  const [customizerState, setCustomizerState] = useState<{
    open: boolean;
    mode: 'create' | 'edit' | 'customize_copy';
    template: TemplateItem | null;
  }>({ open: false, mode: 'create', template: null });
  const [deleteTarget, setDeleteTarget] = useState<TemplateItem | null>(null);
  const [renameTarget, setRenameTarget] = useState<TemplateItem | null>(null);
  const [renameValue, setRenameValue] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setVisibleCount(INITIAL_PAGE_SIZE);
  }, [debouncedSearch, category, purposeFilter, orientationFilter, columnsFilter, atsOnly, favoritesOnly, sortBy]);

  const categoriesQuery = useQuery<CategoriesResponse>({
    queryKey: ['template-categories'],
    queryFn: () => apiRequest('/api/templates/categories/'),
  });

  const userDocsQuery = useQuery<{ count: number; results: DocumentSummary[] }>({
    queryKey: ['documents', 'template-recommend-picker'],
    queryFn: () => apiRequest('/api/documents/?page_size=20'),
    enabled: isAuthenticated && viewMode === 'library',
  });

  const filterParams = useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedSearch) params.set('q', debouncedSearch);
    if (category && category !== 'all') params.set('category', category);
    if (purposeFilter) params.set('purpose', purposeFilter);
    if (orientationFilter) params.set('orientation', orientationFilter);
    if (columnsFilter) params.set('columns', columnsFilter);
    if (atsOnly) params.set('ats_friendly', 'true');
    if (favoritesOnly) params.set('scope', 'favorites');
    if (recommendDocId) params.set('document_id', recommendDocId);
    if (sortBy) params.set('sort', sortBy);
    return params.toString();
  }, [
    debouncedSearch,
    category,
    purposeFilter,
    orientationFilter,
    columnsFilter,
    atsOnly,
    favoritesOnly,
    recommendDocId,
    sortBy,
  ]);

  const listQuery = useQuery<TemplateListResponse>({
    queryKey: ['templates-library', filterParams],
    queryFn: () => apiRequest(`/api/templates/${filterParams ? `?${filterParams}` : ''}`),
    enabled: viewMode === 'library',
  });

  const myTemplatesQuery = useQuery<MyTemplatesResponse>({
    queryKey: ['templates-my'],
    queryFn: () => apiRequest('/api/templates/my-templates/'),
    enabled: viewMode === 'my' && isAuthenticated,
  });

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['templates-library'] });
    await queryClient.invalidateQueries({ queryKey: ['template-categories'] });
    await queryClient.invalidateQueries({ queryKey: ['templates-my'] });
  };

  const favoriteMutation = useMutation({
    mutationFn: (tplId: string) =>
      apiRequest<{ template_id: string; is_favorite: boolean }>(`/api/templates/${tplId}/favourite/`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: async (res) => {
      setNotice({
        tone: 'success',
        text: res.is_favorite ? 'Added to Favorites.' : 'Removed from Favorites.',
      });
      await invalidateAll();
    },
    onError: (err) => {
      setNotice({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Sign in to save favorite templates.',
      });
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: (tpl: TemplateItem) =>
      apiRequest<{ template: TemplateItem }>(`/api/templates/${tpl.id}/duplicate/`, {
        method: 'POST',
        body: JSON.stringify({ name: `${tpl.name} (Copy)` }),
      }),
    onSuccess: async (res) => {
      setNotice({
        tone: 'success',
        text: `Saved "${res.template.name}" to My Templates.`,
      });
      await invalidateAll();
    },
    onError: (err) => {
      setNotice({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Could not duplicate template.',
      });
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      apiRequest<{ template: TemplateItem }>(`/api/templates/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }),
    onSuccess: async (res) => {
      setRenameTarget(null);
      setNotice({ tone: 'success', text: `Renamed template to "${res.template.name}".` });
      await invalidateAll();
    },
    onError: (err) => {
      setNotice({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Could not rename template.',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/api/templates/${id}/`, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      setDeleteTarget(null);
      setNotice({ tone: 'success', text: 'Custom template deleted.' });
      await invalidateAll();
    },
    onError: (err) => {
      setNotice({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Could not delete template.',
      });
    },
  });

  const importMutation = useMutation({
    mutationFn: (jsonPayload: Record<string, unknown>) =>
      apiRequest<{ template: TemplateItem }>('/api/templates/import/', {
        method: 'POST',
        body: JSON.stringify(jsonPayload),
      }),
    onSuccess: async (res) => {
      setNotice({
        tone: 'success',
        text: `Imported validated template "${res.template.name}".`,
      });
      await invalidateAll();
    },
    onError: (err) => {
      setNotice({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Invalid template JSON payload.',
      });
    },
  });

  const handleExportJson = async (tpl: TemplateItem) => {
    try {
      const data = await apiRequest<Record<string, unknown>>(`/api/templates/${tpl.id}/export/`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${tpl.slug || tpl.name.toLowerCase().replace(/\s+/g, '-')}.template.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice({ tone: 'success', text: `Exported "${tpl.name}" configuration as JSON.` });
    } catch {
      setNotice({ tone: 'error', text: 'Could not export template JSON.' });
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt) as Record<string, unknown>;
      importMutation.mutate(parsed);
    } catch {
      setNotice({ tone: 'error', text: 'Uploaded file is not valid JSON.' });
    }
  };

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      category !== 'all' ||
      purposeFilter ||
      orientationFilter ||
      columnsFilter ||
      atsOnly ||
      favoritesOnly ||
      sortBy !== 'recommended',
  );

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setCategory('all');
    setPurposeFilter('');
    setOrientationFilter('');
    setColumnsFilter('');
    setAtsOnly(false);
    setFavoritesOnly(false);
    setSortBy('recommended');
  };

  const categories = categoriesQuery.data?.categories?.length
    ? categoriesQuery.data.categories
    : FALLBACK_CATEGORIES;

  const libraryItems = listQuery.data?.results || [];
  const visibleItems = libraryItems.slice(0, visibleCount);
  const remainingCount = Math.max(0, libraryItems.length - visibleItems.length);
  const recommendedItems = libraryItems.filter((t) => t.recommendation?.is_recommended);
  const topRecommendation = recommendedItems[0];

  const openCreateModal = () => {
    if (!isAuthenticated) {
      setNotice({
        tone: 'warning',
        text: 'Please sign in to create and save private personal templates.',
      });
      return;
    }
    setCustomizerState({ open: true, mode: 'create', template: null });
  };

  const renderCard = (tpl: TemplateItem) => (
    <TemplateCard
      key={tpl.id}
      template={tpl}
      flat={flatView}
      onPreview={() => setPreviewTarget(tpl)}
      onUseTemplate={() => setApplyTarget(tpl)}
      onToggleFavorite={() => favoriteMutation.mutate(tpl.id)}
      onDuplicate={() => duplicateMutation.mutate(tpl)}
      onExportJson={() => void handleExportJson(tpl)}
      onEditCustom={
        tpl.is_owner && !tpl.is_builtin
          ? () => setCustomizerState({ open: true, mode: 'edit', template: tpl })
          : undefined
      }
      onRenameCustom={
        tpl.is_owner && !tpl.is_builtin
          ? () => {
              setRenameTarget(tpl);
              setRenameValue(tpl.name);
            }
          : undefined
      }
      onDeleteCustom={tpl.is_owner && !tpl.is_builtin ? () => setDeleteTarget(tpl) : undefined}
    />
  );

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col">
      <AppHeader userEmail={user?.email} onLogout={logout} />

      <main className="max-w-[1320px] w-full mx-auto px-gutter-md sm:px-gutter-xl py-gutter-lg flex flex-col gap-5">
        {/* Header Bar */}
        <section className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 bg-light-surface-container-lowest border border-light-outline-variant/90 rounded-2xl px-6 py-5 shadow-[0_1px_3px_rgba(27,27,36,0.04)]">
          <div className="max-w-xl">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-headline text-[24px] sm:text-[26px] font-bold tracking-tight text-light-on-surface">
                Document Templates
              </h1>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#3525CD] dark:bg-[#232049] dark:text-[#B9B6FF] font-label text-[11.5px] font-semibold tabular-nums">
                {listQuery.data?.count ?? categories[0]?.count ?? 165} layouts
              </span>
            </div>
            <p className="font-body text-[13.5px] text-light-on-surface-variant mt-1 leading-relaxed">
              165 structured A4 layouts across 14 categories. Every preview, DOCX, and PDF exports
              from the same versioned template rules while keeping your text and visuals intact.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative flex-1 sm:flex-initial sm:w-[230px]">
              <Search
                className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search templates"
                placeholder="Search templates, topics..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (viewMode !== 'library') setViewMode('library');
                }}
                className="w-full h-[38px] pl-9 pr-3 rounded-lg border border-light-outline-variant bg-light-surface-container-low/70 font-body text-[13px] text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-light-primary focus:bg-light-surface-container-lowest transition-colors"
              />
            </div>

            <Button
              variant="secondary"
              size="md"
              onClick={() => setBrandKitOpen(true)}
              className="whitespace-nowrap shrink-0 h-[38px]"
            >
              <Palette className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Brand Kit</span>
            </Button>

            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label="Import template JSON file"
              onChange={(e) => {
                void handleImportFile(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
            <Button
              variant="secondary"
              size="md"
              onClick={() => importInputRef.current?.click()}
              className="whitespace-nowrap shrink-0 h-[38px]"
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Import JSON</span>
            </Button>

            <Button
              variant={viewMode === 'my' ? 'primary' : 'secondary'}
              size="md"
              onClick={() => setViewMode((v) => (v === 'my' ? 'library' : 'my'))}
              className="whitespace-nowrap shrink-0 h-[38px]"
            >
              <FolderHeart className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{viewMode === 'my' ? 'All Library' : 'My Templates'}</span>
            </Button>

            <Button
              variant="primary"
              size="md"
              onClick={openCreateModal}
              className="whitespace-nowrap shrink-0 h-[38px]"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Create Template</span>
            </Button>
          </div>
        </section>

        {notice && (
          <StatusBanner
            tone={notice.tone}
            message={notice.text}
            onDismiss={() => setNotice(null)}
          />
        )}

        {viewMode === 'library' ? (
          <>
            {/* 14-Category Navigation */}
            <nav aria-label="Template categories" className="flex flex-wrap items-center gap-1.5">
              {categories.map((cat) => {
                const active = category === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategory(cat.key)}
                    className={`px-3 py-1.5 rounded-full font-label text-[12px] font-medium transition-all border ${
                      active
                        ? 'bg-light-primary text-light-on-primary border-light-primary shadow-sm'
                        : 'bg-light-surface-container-lowest text-light-on-surface-variant border-light-outline-variant/80 hover:text-light-on-surface hover:border-light-outline'
                    }`}
                  >
                    {cat.label}
                    {cat.count > 0 && (
                      <span
                        className={`ml-1.5 text-[11px] tabular-nums ${
                          active ? 'opacity-85' : 'opacity-65'
                        }`}
                      >
                        {cat.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Filter & Sort Controls */}
            <section
              aria-label="Template filters"
              className="bg-light-surface-container-lowest border border-light-outline-variant/80 rounded-xl px-4 py-3 flex flex-col gap-2.5 shadow-[0_1px_2px_rgba(27,27,36,0.03)]"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex items-center gap-1.5 font-label text-[11.5px] font-semibold uppercase tracking-wider text-light-on-surface-variant">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-light-primary" aria-hidden="true" />
                  <span>Filter &amp; Sort</span>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 font-label text-[12px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={atsOnly}
                      onChange={(e) => setAtsOnly(e.target.checked)}
                    />
                    <span>ATS-Friendly Only</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 font-label text-[12px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={favoritesOnly}
                      onChange={(e) => setFavoritesOnly(e.target.checked)}
                    />
                    <span>Favorites Only</span>
                  </label>
                  <button
                    type="button"
                    aria-pressed={flatView}
                    onClick={() => setFlatView((v) => !v)}
                    className={`px-2.5 py-1 rounded border font-label text-[11.5px] transition-colors ${
                      flatView
                        ? 'border-light-primary bg-light-primary/10 text-light-primary'
                        : 'border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant'
                    }`}
                  >
                    Flat View
                  </button>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="inline-flex items-center gap-1 text-[12px] font-label font-medium text-light-primary hover:underline"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Clear Filters</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-on-surface-variant">
                    Purpose
                  </span>
                  <select
                    aria-label="Filter by purpose"
                    value={purposeFilter}
                    onChange={(e) => setPurposeFilter(e.target.value)}
                    className="h-[34px] rounded-lg border border-light-outline-variant bg-light-surface-container-low/60 px-2.5 font-body text-[12.5px] text-light-on-surface"
                  >
                    <option value="">All purposes</option>
                    <option value="report">Report</option>
                    <option value="resume">Resume / CV</option>
                    <option value="invoice">Invoice &amp; Finance</option>
                    <option value="letter">Letter</option>
                    <option value="legal">Legal Draft</option>
                    <option value="technical">Technical Spec</option>
                    <option value="certificate">Certificate / Event</option>
                    <option value="hindi">Hindi / Government</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-on-surface-variant">
                    Orientation
                  </span>
                  <select
                    aria-label="Filter by document layout"
                    value={orientationFilter}
                    onChange={(e) => setOrientationFilter(e.target.value)}
                    className="h-[34px] rounded-lg border border-light-outline-variant bg-light-surface-container-low/60 px-2.5 font-body text-[12.5px] text-light-on-surface"
                  >
                    <option value="">Portrait &amp; Landscape</option>
                    <option value="portrait">Portrait (210×297mm)</option>
                    <option value="landscape">Landscape (297×210mm)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-on-surface-variant">
                    Columns
                  </span>
                  <select
                    aria-label="Filter by column count"
                    value={columnsFilter}
                    onChange={(e) => setColumnsFilter(e.target.value)}
                    className="h-[34px] rounded-lg border border-light-outline-variant bg-light-surface-container-low/60 px-2.5 font-body text-[12.5px] text-light-on-surface"
                  >
                    <option value="">All columns</option>
                    <option value="1">Single Column (1)</option>
                    <option value="2">Two Columns (2)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-on-surface-variant">
                    Match Document Structure
                  </span>
                  <select
                    aria-label="Recommend for document"
                    value={recommendDocId}
                    onChange={(e) => setRecommendDocId(e.target.value)}
                    className="h-[34px] rounded-lg border border-light-outline-variant bg-light-surface-container-low/60 px-2.5 font-body text-[12.5px] text-light-on-surface"
                  >
                    <option value="">Saved audience profile</option>
                    {(userDocsQuery.data?.results || []).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-on-surface-variant">
                    Sort by
                  </span>
                  <select
                    aria-label="Sort templates"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="h-[34px] rounded-lg border border-light-outline-variant bg-light-surface-container-low/60 px-2.5 font-body text-[12.5px] text-light-on-surface"
                  >
                    <option value="recommended">Recommended</option>
                    <option value="alphabetical">A to Z</option>
                    <option value="z_a">Z to A</option>
                    <option value="recent_added">Recently Added</option>
                    <option value="most_used">Most Used</option>
                    <option value="favorites">My Favorites</option>
                  </select>
                </label>

                <div className="flex items-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={clearFilters}
                    disabled={!hasActiveFilters}
                    className="w-full h-[34px]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Clear Filters</span>
                  </Button>
                </div>
              </div>
            </section>

            {/* Structure-Aware Recommendation Context */}
            {recommendedItems.length > 0 && topRecommendation && (
              <div className="flex items-center justify-between flex-wrap gap-2 px-4 py-2.5 rounded-xl bg-[#F5F2FF]/80 dark:bg-[#191A2B] border border-light-primary/20">
                <div className="flex items-center gap-2 font-body text-[13px] text-light-on-surface">
                  <Sparkles className="w-4 h-4 text-light-primary shrink-0" aria-hidden="true" />
                  <span>
                    <strong>{recommendedItems.length}</strong> templates recommended — Top match{' '}
                    <strong>{topRecommendation.name}</strong>:{' '}
                    <span className="text-light-on-surface-variant">
                      {topRecommendation.recommendation.reason}
                    </span>
                  </span>
                </div>
                {isAuthenticated && (
                  <Link
                    to="/settings"
                    className="font-label text-[12px] font-medium text-light-primary hover:underline"
                  >
                    Adjust defaults
                  </Link>
                )}
              </div>
            )}

            {/* Main 3-Column Gallery Grid + Lazy Load More */}
            {listQuery.isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-[380px] rounded-xl border border-light-outline-variant bg-light-surface-container-lowest animate-pulse"
                  />
                ))}
              </div>
            ) : listQuery.isError ? (
              <StatusBanner
                tone="error"
                message={
                  listQuery.error instanceof Error
                    ? listQuery.error.message
                    : 'Failed to load templates.'
                }
                action={
                  <Button variant="secondary" size="sm" onClick={() => void listQuery.refetch()}>
                    Retry
                  </Button>
                }
              />
            ) : libraryItems.length === 0 ? (
              <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-2xl p-10 text-center flex flex-col items-center gap-3">
                <Layers className="w-9 h-9 text-light-on-surface-variant" aria-hidden="true" />
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  No templates match your filters
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant max-w-md">
                  Try clearing one or more filters or broadening your search terms to view all 165
                  built-in and personal document layouts.
                </p>
                <Button variant="primary" size="sm" onClick={clearFilters}>
                  Clear Filters
                </Button>
              </section>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {visibleItems.map(renderCard)}
                </div>
                {remainingCount > 0 && (
                  <div className="flex justify-center pt-2">
                    <Button
                      variant="secondary"
                      onClick={() => setVisibleCount((c) => c + INITIAL_PAGE_SIZE)}
                    >
                      Load More Templates ({remainingCount} remaining)
                    </Button>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          /* My Templates View */
          <section className="flex flex-col gap-gutter-lg" aria-label="My Templates">
            {!isAuthenticated ? (
              <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-xl p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                <Bookmark className="w-8 h-8 text-light-primary" aria-hidden="true" />
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  Sign in to manage My Templates
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant max-w-md">
                  Your saved personal templates, favorites, and recently used layouts are stored
                  privately under your account.
                </p>
                <div className="flex items-center gap-gutter-sm">
                  <Link to="/signin">
                    <Button variant="primary" size="md">
                      Sign In
                    </Button>
                  </Link>
                  <Button variant="secondary" size="md" onClick={() => setViewMode('library')}>
                    Browse Public Library
                  </Button>
                </div>
              </div>
            ) : myTemplatesQuery.isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-[300px] rounded-xl border border-light-outline-variant bg-light-surface-container-lowest animate-pulse"
                  />
                ))}
              </div>
            ) : myTemplatesQuery.isError ? (
              <StatusBanner
                tone="error"
                message="Could not load My Templates."
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void myTemplatesQuery.refetch()}
                  >
                    Retry
                  </Button>
                }
              />
            ) : (
              <>
                <div className="flex flex-col gap-gutter-md">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="font-headline text-headline-sm text-light-on-surface">
                        Your Custom Templates
                      </h2>
                      <p className="font-body text-body-xs text-light-on-surface-variant">
                        Private to your account. Edit, rename, duplicate, export JSON, or delete.
                      </p>
                    </div>
                    <Button variant="secondary" size="sm" onClick={openCreateModal}>
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      New Custom Template
                    </Button>
                  </div>
                  {(myTemplatesQuery.data?.created || []).length === 0 ? (
                    <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg text-center">
                      <p className="font-body text-body-sm text-light-on-surface-variant">
                        You have not created any custom templates yet. Create one, import JSON, or
                        duplicate any built-in layout.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
                      {(myTemplatesQuery.data?.created || []).map(renderCard)}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-gutter-md">
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    Favorite Templates
                  </h2>
                  {(myTemplatesQuery.data?.favorites || []).length === 0 ? (
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Click the heart icon on any template card to bookmark it here.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
                      {(myTemplatesQuery.data?.favorites || []).map(renderCard)}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-gutter-md">
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    Recently Used
                  </h2>
                  {(myTemplatesQuery.data?.recently_used || []).length === 0 ? (
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Templates you apply to new or existing documents appear here.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
                      {(myTemplatesQuery.data?.recently_used || []).map(renderCard)}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        )}
      </main>

      {/* Multi-Page Preview + Side-by-Side Comparison + My Doc Content Toggle */}
      <TemplatePreviewModal
        template={previewTarget}
        allTemplates={libraryItems}
        open={Boolean(previewTarget)}
        onOpenChange={(next) => {
          if (!next) setPreviewTarget(null);
        }}
        onApplyTemplate={(tpl) => {
          setPreviewTarget(null);
          setApplyTarget(tpl);
        }}
        onCustomizeCopy={(tpl) => {
          setPreviewTarget(null);
          if (!isAuthenticated) {
            setNotice({
              tone: 'warning',
              text: 'Please sign in to customize and save a personal copy.',
            });
            return;
          }
          setCustomizerState({ open: true, mode: 'customize_copy', template: tpl });
        }}
      />

      {/* Apply / Revert / Smart Fields Modal */}
      <ApplyTemplateModal
        template={applyTarget}
        open={Boolean(applyTarget)}
        onOpenChange={(next) => {
          if (!next) setApplyTarget(null);
        }}
        onApplied={(msg) => {
          setNotice({ tone: 'success', text: msg });
          void invalidateAll();
        }}
      />

      {/* Brand Kit Modal */}
      <BrandKitModal
        open={brandKitOpen}
        onOpenChange={setBrandKitOpen}
        onSaved={(msg) => setNotice({ tone: 'success', text: msg })}
      />

      {/* Customizer / Create Modal */}
      <TemplateCustomizerModal
        initialTemplate={customizerState.template}
        mode={customizerState.mode}
        open={customizerState.open}
        onOpenChange={(next) => setCustomizerState((s) => ({ ...s, open: next }))}
        onSaved={(_tpl, msg) => {
          setNotice({ tone: 'success', text: msg });
          void invalidateAll();
        }}
      />

      {/* Rename Custom Template Dialog */}
      <Dialog.Root
        open={Boolean(renameTarget)}
        onOpenChange={(next) => {
          if (!next) setRenameTarget(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/35 z-40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[92vw] max-w-[420px] bg-light-surface-container-lowest border border-light-outline-variant rounded-xl shadow-lg p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
                Rename Template
              </Dialog.Title>
              <button
                type="button"
                aria-label="Close rename modal"
                onClick={() => setRenameTarget(null)}
                className="p-1.5 rounded hover:bg-light-surface-container-low"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">Template name</span>
              <input
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="h-[40px] px-3 rounded border border-light-outline-variant bg-light-surface font-body text-body-sm"
              />
            </label>
            <div className="flex items-center justify-end gap-gutter-sm">
              <Button variant="tertiary" onClick={() => setRenameTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!renameValue.trim() || renameMutation.isPending}
                onClick={() => {
                  if (renameTarget) {
                    renameMutation.mutate({ id: renameTarget.id, name: renameValue.trim() });
                  }
                }}
              >
                {renameMutation.isPending ? 'Saving...' : 'Save Name'}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Delete Custom Template Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        title="Delete custom template?"
        description={`Are you sure you want to delete "${deleteTarget?.name || 'this template'}"? Existing documents that previously used it will keep their saved formatting.`}
        confirmLabel="Delete Template"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
