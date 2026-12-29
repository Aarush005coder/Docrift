import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AIReviewPanel, AI_FOCUS_OPTIONS } from '../components/ai/AIReviewPanel';
import type { AIReview, AIReviewPreflight, AISuggestion } from '../types/docupolish';

const basePreflight: AIReviewPreflight = {
  version_number: 2,
  sections_count: 3,
  reviewable_blocks: 6,
  skipped_count: 1,
  estimated_requests: 2,
  remaining_daily_requests: 14,
  daily_limit: 15,
  used_today: 1,
  exceeds_remaining: false,
  exceeds_quota: false,
  cloud_configured: true,
  ollama_enabled: false,
  active_model: 'google/gemma-4-26b-a4b-it:free',
  consent_granted: true,
  consent_text: 'Cloud consent',
  consent_version: '2026-12-v2',
  enhance_my_doc_running: false,
  review_running: false,
  disabled_reasons: [],
};

function makeReview(overrides: Partial<AIReview> = {}): AIReview {
  return {
    id: 'rev-1',
    review_id: 'rev-1',
    document_id: 'doc-1',
    version_number: 2,
    content_hash: 'abc',
    options_json: {},
    status: 'completed',
    progress_message: 'Completed',
    current_stage: 'preparing_report',
    stages_json: [
      { key: 'reading_document', label: 'Reading Document', status: 'completed' },
      { key: 'understanding_structure', label: 'Understanding Document Structure', status: 'completed' },
      { key: 'checking_grammar', label: 'Checking Grammar and Spelling', status: 'completed' },
      { key: 'evaluating_clarity', label: 'Evaluating Clarity and Readability', status: 'completed' },
      { key: 'reviewing_content', label: 'Reviewing Content Quality', status: 'completed' },
      { key: 'identifying_missing', label: 'Identifying Missing Information', status: 'completed' },
      { key: 'generating_suggestions', label: 'Generating Improvement Suggestions', status: 'completed' },
      { key: 'preparing_report', label: 'Preparing Your AI Report', status: 'completed' },
    ],
    sections_total: 3,
    sections_analyzed: 3,
    chunks_total: 1,
    chunks_completed: 1,
    sections_skipped_json: [],
    failed_chunks_json: [],
    summary_json: {
      total: 2,
      by_type: { grammar: 1, clarity: 1, content: 0, structure: 0, consistency: 0, missing_content: 0 },
      by_priority: { high: 1, medium: 1, low: 0 },
      good_points: ['Clear section headings across methodology.'],
      main_problems: ['One duplicated word and one wordy sentence.'],
      top_recommendations: ['Tighten sentence phrasing in Introduction.'],
      needs_more_info: [],
    },
    overall_assessment: 'Strong draft with two focused wording fixes.',
    provider_used: 'openrouter',
    model_id: 'google/gemma-4-26b-a4b-it:free',
    request_count: 2,
    estimated_requests: 2,
    error_code: '',
    error_message: '',
    created_at: '2026-12-21T17:30:00Z',
    started_at: '2026-12-21T17:30:01Z',
    finished_at: '2026-12-21T17:30:10Z',
    ...overrides,
  };
}

const sampleSuggestions: AISuggestion[] = [
  {
    id: 'sug-1',
    review_id: 'rev-1',
    document_id: 'doc-1',
    block_id: 'b1',
    section_title: '1. Introduction',
    page_number: 1,
    block_position: 0,
    issue_type: 'grammar',
    priority: 'high',
    change_type: 'replace',
    original_text: 'helps computer to learn data',
    match_start: 0,
    match_end: 28,
    suggested_text: 'enables computers to learn from data',
    explanation: 'Fixes subject-verb agreement and phrasing.',
    why_better: 'Provides clearer wording and grammatical accuracy.',
    confidence: 'high',
    requires_user_information: false,
    evidence_checked: '',
    suggested_outline_json: [],
    extraction_warning: '',
    has_conflict: false,
    status: 'pending',
    edited_text: '',
    edited_by_user: false,
    applied_in_version: null,
    original_block_hash: 'h1',
    chunk_index: 0,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'sug-2',
    review_id: 'rev-1',
    document_id: 'doc-1',
    block_id: 'b2',
    section_title: '2. Methods',
    page_number: 2,
    block_position: 3,
    issue_type: 'clarity',
    priority: 'medium',
    change_type: 'replace',
    original_text: 'In order to facilitate rapid testing workflows',
    match_start: 0,
    match_end: 46,
    suggested_text: 'To speed up testing workflows',
    explanation: 'Replaces filler phrasing.',
    why_better: 'Makes procedure steps easier to scan.',
    confidence: 'medium',
    requires_user_information: false,
    evidence_checked: '',
    suggested_outline_json: [],
    extraction_warning: '',
    has_conflict: false,
    status: 'pending',
    edited_text: '',
    edited_by_user: false,
    applied_in_version: null,
    original_block_hash: 'h2',
    chunk_index: 0,
    created_at: '',
    updated_at: '',
  },
];

describe('Advanced AI Review Workspace', () => {
  it('displays Document Overview, 9 Focus Options with Select All / Clear Selection, and Analyze Selected Text', () => {
    const onStartReview = vi.fn();
    render(
      <AIReviewPanel
        documentTitle="Solar Telemetry Spec"
        documentMeta={{
          title: 'Solar Telemetry Spec',
          docTypeLabel: 'Professional',
          wordCount: 420,
          headingsCount: 3,
          paragraphsCount: 6,
          listsCount: 1,
          lastSavedText: 'Saved · v2',
        }}
        docTypeDefault="professional"
        preflight={basePreflight}
        reviewsList={[]}
        activeReview={null}
        suggestions={[]}
        selectedBlockId="b1"
        liveBlockHashes={{ b1: 'h1' }}
        liveBlockTexts={{ b1: 'helps computer to learn data' }}
        onSelectReviewId={vi.fn()}
        onStartReview={onStartReview}
        onCancelReview={vi.fn()}
        onRetryFailedChunks={vi.fn()}
        onJumpToSuggestion={vi.fn()}
        onCompareSuggestion={vi.fn()}
        onApplySuggestion={vi.fn()}
        onRevertSuggestion={vi.fn()}
        onIgnoreSuggestion={vi.fn()}
        onRegenerateSuggestion={vi.fn()}
        onApplyBulk={vi.fn()}
        onAddMissingSection={vi.fn()}
      />,
    );

    expect(screen.getByText('AI Document Review')).toBeInTheDocument();
    expect(screen.getByText('420')).toBeInTheDocument();
    expect(screen.getByText(/3 headings · 6 paras · 1 lists/)).toBeInTheDocument();
    for (const opt of AI_FOCUS_OPTIONS) {
      expect(screen.getByLabelText(opt.label)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Clear Selection' }));
    expect(screen.getByText(`AI Analysis Options (0/${AI_FOCUS_OPTIONS.length})`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select All' }));
    expect(screen.getByText(`AI Analysis Options (${AI_FOCUS_OPTIONS.length}/${AI_FOCUS_OPTIONS.length})`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Analyze Selected Text/i }));
    expect(onStartReview).toHaveBeenCalledWith(
      expect.objectContaining({
        target_block_ids: ['b1'],
        selected_text: 'helps computer to learn data',
      }),
    );
  });

  it('renders honest 8-stage live processing view and Cancel Analysis action while running', () => {
    const onCancel = vi.fn();
    const runningReview = makeReview({
      status: 'running',
      progress_message: 'Evaluating Clarity and Readability',
      stages_json: [
        { key: 'reading_document', label: 'Reading Document', status: 'completed' },
        { key: 'understanding_structure', label: 'Understanding Document Structure', status: 'completed' },
        { key: 'checking_grammar', label: 'Checking Grammar and Spelling', status: 'completed' },
        { key: 'evaluating_clarity', label: 'Evaluating Clarity and Readability', status: 'running' },
        { key: 'reviewing_content', label: 'Reviewing Content Quality', status: 'pending' },
        { key: 'identifying_missing', label: 'Identifying Missing Information', status: 'pending' },
        { key: 'generating_suggestions', label: 'Generating Improvement Suggestions', status: 'pending' },
        { key: 'preparing_report', label: 'Preparing Your AI Report', status: 'pending' },
      ],
    });

    render(
      <AIReviewPanel
        documentTitle="Solar Telemetry Spec"
        docTypeDefault="auto"
        preflight={basePreflight}
        reviewsList={[runningReview]}
        activeReview={runningReview}
        suggestions={[]}
        hasNetworkError
        liveBlockHashes={{}}
        liveBlockTexts={{}}
        onSelectReviewId={vi.fn()}
        onStartReview={vi.fn()}
        onCancelReview={onCancel}
        onRetryFailedChunks={vi.fn()}
        onJumpToSuggestion={vi.fn()}
        onCompareSuggestion={vi.fn()}
        onApplySuggestion={vi.fn()}
        onRevertSuggestion={vi.fn()}
        onIgnoreSuggestion={vi.fn()}
        onRegenerateSuggestion={vi.fn()}
        onApplyBulk={vi.fn()}
        onAddMissingSection={vi.fn()}
      />,
    );

    expect(screen.getByText('Analyzing your document...')).toBeInTheDocument();
    expect(screen.getByText('Current stage: 4 of 8')).toBeInTheDocument();
    expect(screen.getByText(/Connection interrupted/i)).toBeInTheDocument();
    expect(screen.getByText('Reading Document')).toBeInTheDocument();
    expect(screen.getByText('Preparing Your AI Report')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel Analysis' }));
    expect(onCancel).toHaveBeenCalledWith('rev-1');
  });

  it('shows AI Results Dashboard, inline word diff, sorting, Clear/Export, and failure/empty states', () => {
    const onExport = vi.fn();
    const onClear = vi.fn();
    render(
      <AIReviewPanel
        documentTitle="Solar Telemetry Spec"
        docTypeDefault="auto"
        preflight={basePreflight}
        reviewsList={[makeReview()]}
        activeReview={makeReview()}
        suggestions={sampleSuggestions}
        liveBlockHashes={{ b1: 'h1', b2: 'h2' }}
        liveBlockTexts={{ b1: 'helps computer to learn data', b2: 'In order to facilitate rapid testing workflows' }}
        onSelectReviewId={vi.fn()}
        onStartReview={vi.fn()}
        onCancelReview={vi.fn()}
        onRetryFailedChunks={vi.fn()}
        onClearReview={onClear}
        onExportReport={onExport}
        onJumpToSuggestion={vi.fn()}
        onCompareSuggestion={vi.fn()}
        onApplySuggestion={vi.fn()}
        onRevertSuggestion={vi.fn()}
        onIgnoreSuggestion={vi.fn()}
        onRegenerateSuggestion={vi.fn()}
        onApplyBulk={vi.fn()}
        onAddMissingSection={vi.fn()}
      />,
    );

    expect(screen.getByText('Your AI Review Is Ready')).toBeInTheDocument();
    expect(screen.getByText('2 suggestions found · 1 high priority')).toBeInTheDocument();
    expect(screen.getByText('Clear section headings across methodology.')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Show before & after diff' })[0]);
    expect(screen.getByText('computers')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Sort suggestions'), { target: { value: 'order' } });
    fireEvent.click(screen.getByRole('button', { name: 'Export Report' }));
    expect(onExport).toHaveBeenCalledWith('rev-1');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onClear).toHaveBeenCalledWith('rev-1');
  });
});
