import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ExportFormattingSidebar } from '../components/editor/ExportFormattingSidebar';
import { apiDownloadBlob, ApiError } from '../services/apiClient';
import { BASE_DOCUMENT_SETTINGS, readSelectionFormattingState } from '../features/formatting/formattingCatalog';
import type { ExportJob } from '../types/docupolish';

function renderSidebar(activeJob: ExportJob, exportHistory: ExportJob[] = []) {
  return render(
    <MemoryRouter>
      <ExportFormattingSidebar
        docId="doc-1"
        activeTab="page"
        onChangeTab={() => {}}
        onCollapseSidebar={() => {}}
        autosaveState="saved"
        versionNumber={1}
        canUndo={false}
        canRedo={false}
        onUndo={() => {}}
        onRedo={() => {}}
        audienceLabel="General"
        hasActiveTextEditor={false}
        selectionState={readSelectionFormattingState(null, null, BASE_DOCUMENT_SETTINGS)}
        selectedBlock={null}
        recentFonts={[]}
        recentColors={[]}
        applyScope="document"
        onChangeApplyScope={() => {}}
        onApplyToEntireDocument={() => {}}
        onSetFontFamily={() => {}}
        onSetFontSizePt={() => {}}
        onSetFontWeight={() => {}}
        onToggleBold={() => {}}
        onToggleItalic={() => {}}
        onToggleUnderline={() => {}}
        onToggleStrike={() => {}}
        onToggleSuperscript={() => {}}
        onToggleSubscript={() => {}}
        onClearFormatting={() => {}}
        onSetColor={() => {}}
        onResetColor={() => {}}
        onSetHighlight={() => {}}
        onRemoveHighlight={() => {}}
        onSetTextAlign={() => {}}
        onSetLineHeight={() => {}}
        onSetParagraphSpacing={() => {}}
        onAdjustIndent={() => {}}
        onToggleBulletList={() => {}}
        onToggleNumberedList={() => {}}
        onSinkListItem={() => {}}
        onLiftListItem={() => {}}
        onSetTextDirection={() => {}}
        onApplySemanticRole={() => {}}
        onResetBlockStyle={() => {}}
        docSettings={BASE_DOCUMENT_SETTINGS}
        onUpdateDocSettings={() => {}}
        onUpdateSelectedBlock={() => {}}
        onDuplicateSelectedBlock={() => {}}
        onDeleteSelectedBlock={() => {}}
        pdfAvailable={true}
        isExporting={false}
        errorMsg={null}
        onDismissError={() => {}}
        onExport={() => {}}
        activeJob={activeJob}
        warnings={[]}
        chartFlowCount={0}
        imageCount={0}
        tableCount={0}
        exportHistory={exportHistory}
      />
    </MemoryRouter>,
  );
}

describe('Authenticated Export Blob Download', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:https://docrift.test/fake-export-url');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('downloads export via fetch with credentials: include, sets filename from Content-Disposition, and revokes object URL', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(new Blob(['%PDF-1.7 sample'], { type: 'application/pdf' }), {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="Q3_Report_Polished.pdf"',
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await apiDownloadBlob('/api/exports/exp-1/download/', 'fallback.pdf');
    expect(result.filename).toBe('Q3_Report_Polished.pdf');
    expect(result.size).toBeGreaterThan(0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.credentials).toBe('include');
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:https://docrift.test/fake-export-url');
  });

  it('surfaces meaningful ApiError messages for 401/403 not_authenticated, 403 permission, 404 missing, and 502 storage failures', async () => {
    const responses = [
      new Response(JSON.stringify({ code: 'not_authenticated', message: 'Authentication credentials were not provided.' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      }),
      new Response(JSON.stringify({ code: 'permission_denied', message: 'Forbidden' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      }),
      new Response(JSON.stringify({ code: 'export_file_missing', message: 'Exported file was not found in storage.' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      }),
      new Response(JSON.stringify({ code: 'storage_unauthorized', message: 'Document storage authorization failed. Verify Supabase S3 credentials.' }), {
        status: 502,
        headers: { 'content-type': 'application/json' },
      }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => responses.shift()!),
    );

    await expect(apiDownloadBlob('/api/exports/e1/download/', 'a.pdf')).rejects.toMatchObject({
      code: 'not_authenticated',
      status: 403,
      message: expect.stringMatching(/session is missing or expired/i),
    });
    await expect(apiDownloadBlob('/api/exports/e1/download/', 'a.pdf')).rejects.toMatchObject({
      code: 'permission_denied',
      status: 403,
    });
    await expect(apiDownloadBlob('/api/exports/e1/download/', 'a.pdf')).rejects.toBeInstanceOf(ApiError);
    await expect(apiDownloadBlob('/api/exports/e1/download/', 'a.pdf')).rejects.toMatchObject({
      code: 'storage_unauthorized',
      status: 502,
    });
  });

  it('uses authenticated button trigger instead of direct <a href> link in ExportFormattingSidebar and shows session error inline', async () => {
    const completedJob: ExportJob = {
      id: '61465af9-6b5c-4ff3-b4cf-c92e1e1c02a5',
      document_id: 'doc-1',
      version_number: 1,
      export_format: 'pdf',
      status: 'completed',
      output_filename: 'Quarterly_Review_Polished.pdf',
      file_size_bytes: 20480,
      checklist_warnings_json: [],
      error_code: '',
      error_message: '',
      download_url: '/api/exports/61465af9-6b5c-4ff3-b4cf-c92e1e1c02a5/download/',
      created_at: '2026-12-31T10:00:00Z',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ code: 'not_authenticated', message: 'Authentication credentials were not provided.' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    const { container } = renderSidebar(completedJob, [completedJob]);

    // Must not render any direct <a href="/api/exports/..."> link that bypasses authenticated fetch
    expect(container.querySelectorAll('a[href*="/api/exports/"]').length).toBe(0);

    const saveBtn = screen.getByRole('button', { name: 'Save File Now' });
    fireEvent.click(saveBtn);

    await waitFor(() =>
      expect(screen.getByText(/Your session is missing or expired/i)).toBeInTheDocument(),
    );
  });
});
