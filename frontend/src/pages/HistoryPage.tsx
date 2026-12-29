import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Clock,
  Download,
  FileEdit,
  FilePlus2,
  FileUp,
  GitBranch,
  History as HistoryIcon,
  Image as ImageIcon,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import { AppHeader } from '../components/layout/AppHeader';
import { Badge, Button, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest } from '../services/apiClient';
import type { ActivityHistoryResponse } from '../types/docupolish';

const ACTIVITY_TYPE_OPTIONS = [
  { value: 'all', label: 'All activity types' },
  { value: 'document_created', label: 'Document Created' },
  { value: 'document_uploaded', label: 'Document Uploaded' },
  { value: 'document_enhanced', label: 'Document Enhanced' },
  { value: 'text_edited', label: 'Text Edited' },
  { value: 'image_modified', label: 'Image Modified' },
  { value: 'table_updated', label: 'Table Updated' },
  { value: 'chart_updated', label: 'Chart Updated' },
  { value: 'flowchart_updated', label: 'Flowchart Updated' },
  { value: 'document_renamed', label: 'Document Renamed' },
  { value: 'document_exported', label: 'Document Exported' },
  { value: 'document_restored', label: 'Document Restored' },
  { value: 'document_duplicated', label: 'Document Duplicated' },
  { value: 'document_deleted', label: 'Moved to Trash' },
  { value: 'settings_updated', label: 'Settings Updated' },
] as const;

function ActivityTypeIcon({ type }: { type: string }) {
  const cls = 'w-4 h-4 text-light-primary shrink-0';
  switch (type) {
    case 'document_created':
      return <FilePlus2 className={cls} aria-hidden="true" />;
    case 'document_uploaded':
      return <FileUp className={cls} aria-hidden="true" />;
    case 'document_enhanced':
      return <Sparkles className={cls} aria-hidden="true" />;
    case 'image_modified':
      return <ImageIcon className={cls} aria-hidden="true" />;
    case 'table_updated':
      return <Table2 className={cls} aria-hidden="true" />;
    case 'chart_updated':
      return <BarChart3 className={cls} aria-hidden="true" />;
    case 'flowchart_updated':
      return <GitBranch className={cls} aria-hidden="true" />;
    case 'document_exported':
      return <Download className={cls} aria-hidden="true" />;
    case 'document_restored':
      return <RotateCcw className={cls} aria-hidden="true" />;
    case 'document_deleted':
      return <Trash2 className="w-4 h-4 text-light-error shrink-0" aria-hidden="true" />;
    case 'settings_updated':
      return <Settings className={cls} aria-hidden="true" />;
    default:
      return <FileEdit className={cls} aria-hidden="true" />;
  }
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export function HistoryPage() {
  const { user, logout } = useAuth();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activityType, setActivityType] = useState('all');
  const [dateRange, setDateRange] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [sortOrder, setSortOrder] = useState<'-created_at' | 'created_at'>('-created_at');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 200);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const queryParams = new URLSearchParams();
  if (debouncedSearch) queryParams.set('q', debouncedSearch);
  if (activityType !== 'all') queryParams.set('type', activityType);
  if (dateRange !== 'all') queryParams.set('range', dateRange);
  queryParams.set('sort', sortOrder);
  queryParams.set('page', String(page));
  queryParams.set('page_size', '20');

  const historyQuery = useQuery<ActivityHistoryResponse>({
    queryKey: ['history', debouncedSearch, activityType, dateRange, sortOrder, page],
    queryFn: () => apiRequest<ActivityHistoryResponse>(`/api/history/?${queryParams.toString()}`),
  });

  const hasFilters = Boolean(debouncedSearch || activityType !== 'all' || dateRange !== 'all');
  const recentDocs = historyQuery.data?.recently_opened || [];
  const entries = historyQuery.data?.results || [];
  const totalCount = historyQuery.data?.count || 0;

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col">
      <AppHeader userEmail={user?.email} onLogout={logout} />

      <main className="flex-1 w-full max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl flex flex-col gap-gutter-xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-light-outline-variant pb-gutter-md">
          <div className="flex items-start gap-gutter-sm">
            <div className="w-10 h-10 rounded-md bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center shrink-0">
              <HistoryIcon className="w-5 h-5 text-light-primary" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-headline text-headline-lg text-light-on-surface">
                Activity History
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Your private, persistent timeline of documents, visual edits, exports, restorations,
                and settings updates.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-gutter-sm">
            <Badge variant="numeric">
              {(historyQuery.data?.total_entries ?? totalCount).toLocaleString()} events
            </Badge>
            <Link
              to="/dashboard"
              className="inline-flex items-center px-gutter-md py-gutter-xs rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
            >
              My Documents
            </Link>
          </div>
        </div>

        {/* Recently Opened Documents Strip */}
        <section aria-label="Recently opened documents" className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-title-md text-light-on-surface">
              Recently Opened Documents
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Synced to your account across sessions
            </span>
          </div>

          {recentDocs.length === 0 ? (
            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-md font-body text-body-sm text-light-on-surface-variant">
              Documents you create, upload, or open will appear here for quick access.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
              {recentDocs.map((doc) => (
                <article
                  key={doc.id}
                  className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-md flex flex-col justify-between gap-gutter-sm"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-gutter-xs">
                      <h3 className="font-title text-title-sm text-light-on-surface line-clamp-1">
                        {doc.title}
                      </h3>
                      <Badge variant="status">v{doc.current_version}</Badge>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {doc.last_opened_at
                          ? `Opened ${formatDateTime(doc.last_opened_at)}`
                          : `Updated ${formatDateTime(doc.updated_at)}`}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-gutter-xs pt-gutter-xs border-t border-light-outline-variant">
                    <span className="font-body text-[12px] text-light-on-surface-variant tabular-nums">
                      {doc.word_count.toLocaleString()} words
                    </span>
                    <div className="flex items-center gap-gutter-xs">
                      <Link
                        to={`/documents/${doc.id}/editor`}
                        className="px-2.5 py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container"
                      >
                        Open
                      </Link>
                      <Link
                        to={`/documents/${doc.id}/export`}
                        className="px-2.5 py-1 rounded border border-light-outline-variant text-light-on-surface font-label text-label-sm hover:bg-light-surface-container-low"
                      >
                        Export
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Search & Filter Controls */}
        <section
          aria-label="Filter activity history"
          className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-md flex flex-wrap items-center gap-gutter-sm"
        >
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search activity history"
              placeholder="Search activity or document name..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest pl-9 pr-3 py-2 font-body text-body-sm text-light-on-surface"
            />
          </div>

          <select
            aria-label="Filter by activity type"
            value={activityType}
            onChange={(e) => {
              setActivityType(e.target.value);
              setPage(1);
            }}
            className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-label text-label-md text-light-on-surface"
          >
            {ACTIVITY_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by date range"
            value={dateRange}
            onChange={(e) => {
              setDateRange(e.target.value as 'all' | 'today' | '7d' | '30d');
              setPage(1);
            }}
            className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-label text-label-md text-light-on-surface"
          >
            <option value="all">All time</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>

          <select
            aria-label="Sort activity order"
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value as '-created_at' | 'created_at');
              setPage(1);
            }}
            className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-label text-label-md text-light-on-surface"
          >
            <option value="-created_at">Newest first</option>
            <option value="created_at">Oldest first</option>
          </select>

          {hasFilters && (
            <Button
              size="sm"
              variant="tertiary"
              onClick={() => {
                setSearchInput('');
                setDebouncedSearch('');
                setActivityType('all');
                setDateRange('all');
                setPage(1);
              }}
            >
              Clear Filters
            </Button>
          )}
        </section>

        {/* Activity Feed */}
        <section aria-label="Activity timeline" className="flex flex-col gap-gutter-sm">
          {historyQuery.isError && (
            <StatusBanner
              tone="error"
              message="Unable to load your activity history right now."
              action={
                <Button size="sm" variant="secondary" onClick={() => historyQuery.refetch()}>
                  Retry
                </Button>
              }
            />
          )}

          {historyQuery.isLoading ? (
            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-xl text-center font-body text-body-md text-light-on-surface-variant">
              Loading activity history...
            </div>
          ) : entries.length === 0 ? (
            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-xl flex flex-col items-center gap-gutter-sm text-center">
              <HistoryIcon className="w-8 h-8 text-light-on-surface-variant" aria-hidden="true" />
              <p className="font-title text-title-md text-light-on-surface">
                {hasFilters ? 'No activity matches your filters' : 'No activity recorded yet'}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant max-w-[440px]">
                {hasFilters
                  ? 'Try broadening your search keywords, activity type, or date range.'
                  : 'Upload or edit a document, export a PDF/DOCX, or customize your settings to build your timeline.'}
              </p>
            </div>
          ) : (
            <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest divide-y divide-light-outline-variant">
              {entries.map((item) => {
                const versionNum = item.metadata_json?.version_number;
                const exportFmt = item.metadata_json?.export_format;
                return (
                  <article
                    key={item.id}
                    className="p-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm hover:bg-light-surface transition-colors"
                  >
                    <div className="flex items-start gap-gutter-sm min-w-0">
                      <div className="w-8 h-8 rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center shrink-0 mt-0.5">
                        <ActivityTypeIcon type={item.activity_type} />
                      </div>
                      <div className="min-w-0 flex flex-col gap-0.5">
                        <div className="flex items-center gap-gutter-xs flex-wrap">
                          <span className="font-title text-title-sm text-light-on-surface">
                            {item.title}
                          </span>
                          <Badge variant="status">{item.activity_label}</Badge>
                          {typeof versionNum === 'number' && (
                            <Badge variant="numeric">v{versionNum}</Badge>
                          )}
                          {typeof exportFmt === 'string' && exportFmt && (
                            <Badge variant="success">{exportFmt.toUpperCase()}</Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-gutter-sm flex-wrap font-body text-body-sm text-light-on-surface-variant">
                          {item.document_name && (
                            <span>
                              Document: <strong className="text-light-on-surface">{item.document_name}</strong>
                              {item.document_deleted ? ' (In Trash)' : ''}
                            </span>
                          )}
                          <span className="tabular-nums">{formatDateTime(item.created_at)}</span>
                        </div>
                      </div>
                    </div>

                    {item.document_id && !item.document_deleted && (
                      <div className="flex items-center gap-gutter-xs shrink-0">
                        <Link
                          to={`/documents/${item.document_id}/editor`}
                          className="inline-flex items-center px-gutter-sm py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm text-light-primary hover:bg-light-surface-container-low"
                        >
                          Open Document
                        </Link>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {(historyQuery.data?.next || historyQuery.data?.previous) && (
            <div className="flex items-center justify-between pt-gutter-sm">
              <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                Page {page} · {totalCount.toLocaleString()} total entries
              </span>
              <div className="flex items-center gap-gutter-xs">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!historyQuery.data?.previous || page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!historyQuery.data?.next}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
