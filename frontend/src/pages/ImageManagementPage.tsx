import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, ConfirmDialog, StatusBanner } from '../components/common/StitchPrimitives';
import { apiRequest, ApiError } from '../services/apiClient';
import type { DocumentContent, DocumentSummary, UploadedAsset } from '../types/docupolish';

export function ImageManagementPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [banner, setBanner] = useState<{ tone: 'success' | 'error'; msg: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UploadedAsset | null>(null);

  const docQuery = useQuery<{ document: DocumentSummary }>({
    queryKey: ['document', id],
    queryFn: () => apiRequest(`/api/documents/${id}/`),
    enabled: Boolean(id),
  });

  const assetsQuery = useQuery<{ count: number; results: UploadedAsset[] }>({
    queryKey: ['assets', id],
    queryFn: () => apiRequest(`/api/documents/${id}/assets/`),
    enabled: Boolean(id),
  });

  const contentQuery = useQuery<{ version_number: number; content_json: DocumentContent }>({
    queryKey: ['editor-content', id],
    queryFn: () => apiRequest(`/api/documents/${id}/content/`),
    enabled: Boolean(id),
  });

  const uploadMutation = useMutation({
    mutationFn: async (files: FileList) => {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      return apiRequest(`/api/documents/${id}/assets/`, { method: 'POST', body: fd });
    },
    onSuccess: () => {
      setBanner({ tone: 'success', msg: 'Images uploaded and metadata stripped.' });
      queryClient.invalidateQueries({ queryKey: ['assets', id] });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        msg: err instanceof ApiError ? err.message : 'Unable to upload images.',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (assetId: string) =>
      apiRequest<void>(`/api/assets/${assetId}/`, { method: 'DELETE' }),
    onSuccess: () => {
      setBanner({ tone: 'success', msg: 'Image removed from library.' });
      queryClient.invalidateQueries({ queryKey: ['assets', id] });
    },
  });

  const transformMutation = useMutation({
    mutationFn: ({ assetId, body }: { assetId: string; body: Record<string, unknown> }) =>
      apiRequest(`/api/assets/${assetId}/transform/`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      setBanner({ tone: 'success', msg: 'Image updated.' });
      queryClient.invalidateQueries({ queryKey: ['assets', id] });
    },
  });

  const insertMutation = useMutation({
    mutationFn: (asset: UploadedAsset) =>
      apiRequest(`/api/documents/${id}/blocks/`, {
        method: 'POST',
        body: JSON.stringify({
          version_number: contentQuery.data?.version_number || 1,
          block: {
            type: 'image',
            text: asset.original_filename,
            asset_id: asset.id,
            alt_text: asset.alt_text || asset.original_filename,
            caption: asset.caption || `Figure — ${asset.original_filename}`,
            width_pct: 100,
            origin: 'user',
          },
        }),
      }),
    onSuccess: () => {
      setBanner({ tone: 'success', msg: 'Image inserted into your document.' });
      queryClient.invalidateQueries({ queryKey: ['editor-content', id] });
    },
  });

  const placedAssetIds = new Set(
    (contentQuery.data?.content_json.blocks || [])
      .filter((b) => b.type === 'image' && b.asset_id)
      .map((b) => b.asset_id),
  );
  const assets = assetsQuery.data?.results || [];

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <header className="w-full border-b border-light-outline-variant bg-light-surface-container-lowest">
        <div className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin h-[56px] md:h-[64px] flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-md min-w-0">
            <Link
              to={`/documents/${id}/editor`}
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_back
              </span>
              <span className="font-label text-label-md">Back to Editor</span>
            </Link>
            <span className="h-[20px] w-[1px] bg-light-outline-variant hidden sm:inline" />
            <span className="font-title text-title-md text-light-on-surface truncate">
              Image Library — {docQuery.data?.document.title || 'Document'}
            </span>
          </div>
          <input
            ref={inputRef}
            aria-label="Upload images"
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.webp"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) uploadMutation.mutate(e.target.files);
            }}
          />
          <Button onClick={() => inputRef.current?.click()} size="sm">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add_photo_alternate
            </span>
            <span>Upload More Images</span>
          </Button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl flex flex-col gap-gutter-xl">
        {banner && (
          <StatusBanner
            tone={banner.tone}
            message={banner.msg}
            onDismiss={() => setBanner(null)}
          />
        )}

        <section
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) uploadMutation.mutate(e.dataTransfer.files);
          }}
          className="border-2 border-dashed border-light-outline-variant rounded-md bg-light-surface-container-lowest p-gutter-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-gutter-md hover:border-light-primary"
        >
          <div className="flex items-center gap-gutter-md">
            <div className="w-[44px] h-[44px] rounded-full bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-primary shrink-0">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                collections
              </span>
            </div>
            <div>
              <h1 className="font-headline text-headline-sm text-light-on-surface">
                Drag and drop multiple images here
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Supports JPG, PNG, and WebP (max 5 MB each, up to 20 per document). Location EXIF is
                automatically stripped.
              </p>
            </div>
          </div>
          <Button variant="secondary" onClick={() => inputRef.current?.click()}>
            Browse Images
          </Button>
        </section>

        <section className="flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md text-light-on-surface">
            Uploaded Images ({assets.length})
          </h2>

          {assets.length === 0 ? (
            <div className="border border-light-outline-variant rounded-md bg-light-surface-container-lowest p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-[28px] text-light-on-surface-variant">
                image_not_supported
              </span>
              <p className="font-title text-title-sm">No uploaded images</p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Use Browse Images above to attach photos or logos to your document.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg items-stretch">
              {assets.map((asset) => {
                const isPlaced = placedAssetIds.has(asset.id);
                return (
                  <article
                    key={asset.id}
                    className="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative">
                        <img
                          src={asset.file_url}
                          alt={asset.alt_text || asset.original_filename}
                          className="w-full h-[180px] object-cover"
                        />
                        <div className="absolute top-gutter-sm left-gutter-sm">
                          <Badge variant={isPlaced ? 'success' : 'status'}>
                            {isPlaced ? 'Placed in Document' : 'Suggested'}
                          </Badge>
                        </div>
                      </div>
                      <div className="p-gutter-md flex flex-col gap-gutter-xs">
                        <h3 className="font-title text-title-sm text-light-on-surface truncate">
                          {asset.original_filename}
                        </h3>
                        <p className="font-body text-body-sm text-light-primary">
                          {asset.recommendation_reason || 'Available to place in any section'}
                        </p>
                        <p className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                          {asset.width_px}×{asset.height_px}px
                        </p>
                      </div>
                    </div>
                    <footer className="px-gutter-md pb-gutter-md flex flex-wrap items-center justify-between gap-gutter-xs pt-gutter-xs border-t border-light-outline-variant">
                      <Button
                        size="sm"
                        variant={isPlaced ? 'secondary' : 'primary'}
                        onClick={() => insertMutation.mutate(asset)}
                      >
                        {isPlaced ? 'Insert Again' : 'Insert'}
                      </Button>
                      <Button
                        size="sm"
                        variant="tertiary"
                        onClick={() =>
                          transformMutation.mutate({ assetId: asset.id, body: { rotate_deg: 90 } })
                        }
                      >
                        Rotate 90°
                      </Button>
                      <Button
                        size="sm"
                        variant="tertiary"
                        onClick={() =>
                          transformMutation.mutate({
                            assetId: asset.id,
                            body: { crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 } },
                          })
                        }
                      >
                        Trim 10%
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        aria-label={`Delete ${asset.original_filename}`}
                        onClick={() => setDeleteTarget(asset)}
                      >
                        Delete
                      </Button>
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete uploaded image?"
        description={`Remove "${deleteTarget?.original_filename}" permanently from this document's library?`}
        confirmLabel="Delete Image"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
