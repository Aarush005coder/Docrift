import { useQuery } from '@tanstack/react-query';
import { Badge } from '../../../components/common/StitchPrimitives';
import { apiRequest } from '../../../services/apiClient';
import { SettingsCard } from '../settingsShared';

interface HealthPayload {
  status: string;
  database: string;
  libreoffice_available: boolean;
  mermaid_cli_available?: boolean;
  ollama_enabled: boolean;
  openrouter_enabled: boolean;
}

export function AboutSection() {
  const healthQuery = useQuery<HealthPayload>({
    queryKey: ['system', 'health'],
    queryFn: () => apiRequest('/api/health/'),
  });

  const h = healthQuery.data;

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="About Docrift"
        description="Zero-paid-API AI document transformation platform built on Django REST Framework and React."
        headerRight={<Badge variant="status">v1.0 Production Architecture</Badge>}
      >
        <p className="font-body text-body-md text-light-on-surface">
          Docrift transforms text-heavy DOCX and TXT drafts into structured, visually rich,
          and fully editable documents while strictly preserving source facts, numbers, Unicode
          (including Devanagari), and user ownership.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm pt-gutter-xs font-body text-body-sm">
          <div className="p-gutter-sm rounded border border-light-outline-variant flex items-center justify-between">
            <span>Database Connectivity</span>
            <Badge variant={h?.database === 'ok' ? 'success' : 'error'}>
              {h?.database === 'ok' ? 'Connected' : 'Checking'}
            </Badge>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant flex items-center justify-between">
            <span>LibreOffice Headless (PDF Export)</span>
            <Badge variant={h?.libreoffice_available ? 'success' : 'status'}>
              {h?.libreoffice_available ? 'Available' : 'Not Configured'}
            </Badge>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant flex items-center justify-between">
            <span>Mermaid CLI Renderer</span>
            <Badge variant={h?.mermaid_cli_available ? 'success' : 'status'}>
              {h?.mermaid_cli_available ? 'Available' : 'SVG Fallback Active'}
            </Badge>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant flex items-center justify-between">
            <span>Zero-Paid-API Enforcement</span>
            <Badge variant="success">Active</Badge>
          </div>
        </div>
      </SettingsCard>
    </div>
  );
}
