import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Palette, Upload, X } from 'lucide-react';
import { Button, StatusBanner } from '../../components/common/StitchPrimitives';
import { DOCUMENT_FONTS } from '../formatting/formattingCatalog';
import { apiRequest, ApiError } from '../../services/apiClient';
import type { BrandKit } from './templateTypes';

const EMPTY_KIT: BrandKit = {
  organisation: '',
  author: '',
  tagline: '',
  heading_font: 'Noto Sans',
  body_font: 'Noto Sans',
  accent: '#3525CD',
  heading: '#1B1B24',
  muted: '#59636E',
  logo_data_url: '',
};

export function BrandKitModal({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<BrandKit>(EMPTY_KIT);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const kitQuery = useQuery<{ brand_kit: Partial<BrandKit> }>({
    queryKey: ['template-brand-kit'],
    queryFn: () => apiRequest('/api/templates/brand-kit/'),
    enabled: open,
  });

  useEffect(() => {
    if (open && kitQuery.data?.brand_kit) {
      setForm({ ...EMPTY_KIT, ...kitQuery.data.brand_kit });
      setErrorMsg(null);
    }
  }, [open, kitQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ brand_kit: BrandKit }>('/api/templates/brand-kit/', {
        method: 'PUT',
        body: JSON.stringify({ brand_kit: form }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['template-brand-kit'] });
      onSaved?.('Brand Kit saved for template smart fields and exports.');
      onOpenChange(false);
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Unable to save Brand Kit.'),
  });

  const handleLogoUpload = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Brand logo must be PNG, JPEG, or WebP.');
      return;
    }
    if (file.size > 350_000) {
      setErrorMsg('Brand logo image must be under 350 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, logo_data_url: reader.result as string }));
        setErrorMsg(null);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-light-inverse-surface/50 z-40" />
        <Dialog.Content
          aria-label="Brand Kit settings"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[94vw] max-w-[540px] max-h-[90vh] overflow-y-auto rounded-xl border border-light-outline-variant bg-light-surface-container-lowest p-6 shadow-2xl flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-2 border-b border-light-outline-variant pb-3">
            <div className="flex items-center gap-2">
              <Palette className="w-5 h-5 text-light-primary" aria-hidden="true" />
              <div>
                <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
                  Brand Kit &amp; Smart Fields
                </Dialog.Title>
                <Dialog.Description className="font-body text-body-sm text-light-on-surface-variant">
                  Fill organisation, author, colours, fonts, and logo once to auto-populate templates.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close brand kit modal"
                className="p-1 rounded border border-light-outline-variant"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {errorMsg && <StatusBanner tone="error" message={errorMsg} onDismiss={() => setErrorMsg(null)} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-[12px] font-label">
              Organisation Name
              <input
                type="text"
                value={form.organisation}
                onChange={(e) => setForm({ ...form, organisation: e.target.value })}
                placeholder="e.g., Acme Systems Pvt Ltd"
                className="h-9 rounded border border-light-outline-variant px-2.5 font-body text-[13px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-label">
              Default Author / Signatory
              <input
                type="text"
                value={form.author}
                onChange={(e) => setForm({ ...form, author: e.target.value })}
                placeholder="e.g., Dr. Kavita Sharma"
                className="h-9 rounded border border-light-outline-variant px-2.5 font-body text-[13px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-[12px] font-label">
              Heading Font
              <select
                value={form.heading_font}
                onChange={(e) => setForm({ ...form, heading_font: e.target.value })}
                className="h-9 rounded border border-light-outline-variant px-2 font-body text-[13px]"
              >
                {DOCUMENT_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-label">
              Body Font
              <select
                value={form.body_font}
                onChange={(e) => setForm({ ...form, body_font: e.target.value })}
                className="h-9 rounded border border-light-outline-variant px-2 font-body text-[13px]"
              >
                {DOCUMENT_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="flex flex-col gap-1 text-[12px] font-label">
              Accent
              <input
                type="color"
                value={form.accent}
                onChange={(e) => setForm({ ...form, accent: e.target.value })}
                className="w-full h-9 rounded border border-light-outline-variant cursor-pointer"
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-label">
              Heading
              <input
                type="color"
                value={form.heading}
                onChange={(e) => setForm({ ...form, heading: e.target.value })}
                className="w-full h-9 rounded border border-light-outline-variant cursor-pointer"
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-label">
              Muted
              <input
                type="color"
                value={form.muted}
                onChange={(e) => setForm({ ...form, muted: e.target.value })}
                className="w-full h-9 rounded border border-light-outline-variant cursor-pointer"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 rounded border border-light-outline-variant p-3">
            <div className="flex items-center gap-3">
              {form.logo_data_url ? (
                <img src={form.logo_data_url} alt="Brand logo preview" className="w-10 h-10 object-contain rounded border" />
              ) : (
                <div className="w-10 h-10 rounded border border-dashed border-light-outline-variant flex items-center justify-center text-[10px] text-light-on-surface-variant">
                  Logo
                </div>
              )}
              <div className="text-[12px] text-light-on-surface-variant">
                Optional PNG/JPEG/WebP brand mark
              </div>
            </div>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-light-outline-variant text-[12px] font-label cursor-pointer hover:bg-light-surface-container-low">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => handleLogoUpload(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
            <Button variant="tertiary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {saveMutation.isPending ? 'Saving...' : 'Save Brand Kit'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
