import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppHeader } from '../components/layout/AppHeader';
import { Badge, Button, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest } from '../services/apiClient';
import type { DocumentStyleKey } from '../types/docupolish';

interface TemplateItem {
  id: string;
  name: string;
  description: string;
  theme_slug: DocumentStyleKey;
  brand_kit_json: { accent?: string; header?: string; footer?: string };
}

export function TemplatesPage() {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [styleKey, setStyleKey] = useState<DocumentStyleKey>('professional');
  const [accent, setAccent] = useState('#3525CD');
  const [headerText, setHeaderText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const tplQuery = useQuery<{ count: number; results: TemplateItem[] }>({
    queryKey: ['templates'],
    queryFn: () => apiRequest('/api/templates/'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/templates/', {
        method: 'POST',
        body: JSON.stringify({
          name: name || 'Custom Brand Kit',
          description,
          style_key: styleKey,
          brand_kit_json: { accent, header: headerText },
        }),
      }),
    onSuccess: () => {
      setName('');
      setDescription('');
      setNotice('Template and brand kit saved.');
      queryClient.invalidateQueries({ queryKey: ['templates'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest<void>(`/api/templates/${id}/`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['templates'] }),
  });

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader userEmail={user?.email} onLogout={logout} />
      <main className="flex-1 w-full max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl flex flex-col gap-gutter-lg">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface">
            Templates & Brand Kits
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Save reusable document styles, accent colors, and running headers.
          </p>
        </div>

        {notice && (
          <StatusBanner tone="success" message={notice} onDismiss={() => setNotice(null)} />
        )}

        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg grid grid-cols-1 md:grid-cols-4 gap-gutter-md items-end">
          <label className="flex flex-col gap-gutter-xs font-label text-label-md">
            Template name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Quarterly Kit"
              className="rounded border border-light-outline-variant px-gutter-sm py-gutter-xs"
            />
          </label>
          <label className="flex flex-col gap-gutter-xs font-label text-label-md">
            Style preset
            <select
              value={styleKey}
              onChange={(e) => setStyleKey(e.target.value as DocumentStyleKey)}
              className="rounded border border-light-outline-variant px-gutter-sm py-gutter-xs"
            >
              <option value="professional">Professional</option>
              <option value="academic">Academic</option>
              <option value="minimal">Minimal</option>
              <option value="creative">Creative</option>
            </select>
          </label>
          <label className="flex flex-col gap-gutter-xs font-label text-label-md">
            Running header
            <input
              value={headerText}
              onChange={(e) => setHeaderText(e.target.value)}
              placeholder="Confidential"
              className="rounded border border-light-outline-variant px-gutter-sm py-gutter-xs"
            />
          </label>
          <div className="flex items-center gap-gutter-sm">
            <input
              aria-label="Brand accent color"
              type="color"
              value={accent}
              onChange={(e) => setAccent(e.target.value)}
              className="h-[38px] w-[48px] rounded border border-light-outline-variant"
            />
            <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending}>
              Save Template
            </Button>
          </div>
        </section>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
          {(tplQuery.data?.results || []).map((t) => (
            <article
              key={t.id}
              className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col justify-between gap-gutter-md"
            >
              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <h2 className="font-title text-title-md">{t.name}</h2>
                  <Badge variant="status">{t.theme_slug}</Badge>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {t.brand_kit_json.header || 'Standard running header'}
                </p>
              </div>
              <div className="flex justify-end pt-gutter-sm border-t border-light-outline-variant">
                <Button size="sm" variant="danger" onClick={() => deleteMutation.mutate(t.id)}>
                  Delete
                </Button>
              </div>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
