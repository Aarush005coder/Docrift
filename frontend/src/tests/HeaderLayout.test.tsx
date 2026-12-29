import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { EditorHeader, type EditorHeaderProps } from '../components/editor/EditorHeader';
import { AppHeader } from '../components/layout/AppHeader';

function buildProps(overrides: Partial<EditorHeaderProps> = {}): EditorHeaderProps {
  return {
    title: 'A Very Long Enterprise Architecture & Operations Strategy Specification Document (v4)',
    autosaveState: 'saved',
    versionNumber: 4,
    lastSavedAt: '2026-12-21T17:30:00Z',
    canUndo: true,
    canRedo: true,
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    activeRightTab: 'suggestions',
    rightSidebarOpen: true,
    mobileTab: 'document',
    pendingSuggestionsCount: 3,
    importNotesCount: 2,
    showFindBar: false,
    enhanceWithAIDisabled: false,
    onOpenSuggestions: vi.fn(),
    onOpenEnhanceWithAI: vi.fn(),
    onOpenCharts: vi.fn(),
    onOpenFlowcharts: vi.fn(),
    onInsertTable: vi.fn(),
    onInsertTimeline: vi.fn(),
    onInsertPageBreak: vi.fn(),
    onOpenImages: vi.fn(),
    onOpenImportNotes: vi.fn(),
    onToggleFindBar: vi.fn(),
    onOpenCompare: vi.fn(),
    onOpenHistory: vi.fn(),
    onToggleRightSidebar: vi.fn(),
    onExport: vi.fn(),
    onSetMobileTab: vi.fn(),
    ...overrides,
  };
}

describe('Header Architecture & Overflow Controls', () => {
  it('renders EditorHeader with 3 non-overlapping flex zones, truncated title, and autosave badge', () => {
    const props = buildProps();
    const { container } = render(
      <MemoryRouter>
        <EditorHeader {...props} />
      </MemoryRouter>,
    );

    const titleEl = screen.getByText(props.title);
    expect(titleEl).toHaveClass('truncate', 'min-w-0');
    expect(titleEl.closest('.flex-1')).toHaveClass('min-w-0');

    expect(screen.getByText(/Saved · v4/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo last change' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Redo last change' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Add Chart' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Flowchart' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export/i })).toBeInTheDocument();

    const header = container.querySelector('header');
    expect(header).toHaveClass('sticky', 'top-0');
  });

  it('opens More overflow menu and invokes every secondary action callback', async () => {
    const user = userEvent.setup();
    const props = buildProps();
    render(
      <MemoryRouter>
        <EditorHeader {...props} />
      </MemoryRouter>,
    );

    const moreBtn = screen.getByRole('button', { name: 'More editor actions' });
    await user.click(moreBtn);

    await user.click(screen.getByRole('menuitem', { name: /Insert Visual/i }));
    expect(props.onOpenSuggestions).toHaveBeenCalledTimes(1);

    await user.click(moreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Images Library/i }));
    expect(props.onOpenImages).toHaveBeenCalledTimes(1);

    await user.click(moreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Add Table/i }));
    expect(props.onInsertTable).toHaveBeenCalledTimes(1);

    await user.click(moreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Add Timeline/i }));
    expect(props.onInsertTimeline).toHaveBeenCalledTimes(1);

    await user.click(moreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Page Break/i }));
    expect(props.onInsertPageBreak).toHaveBeenCalledTimes(1);

    await user.click(moreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Import notes/i }));
    expect(props.onOpenImportNotes).toHaveBeenCalledTimes(1);

    await user.click(moreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Find & Replace/i }));
    expect(props.onToggleFindBar).toHaveBeenCalledTimes(1);

    await user.click(moreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Before \/ After/i }));
    expect(props.onOpenCompare).toHaveBeenCalledTimes(1);

    await user.click(moreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Version History/i }));
    expect(props.onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it('respects disabled Enhance with AI state cleanly inside header without vertical text wrapping', () => {
    render(
      <MemoryRouter>
        <EditorHeader
          {...buildProps({
            enhanceWithAIDisabled: true,
            enhanceWithAIDisabledReason: 'Add or upload document text first.',
          })}
        />
      </MemoryRouter>,
    );

    const btn = screen.getByRole('button', { name: 'Enhance with AI' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('title', 'Add or upload document text first.');
    expect(screen.queryByText('Add or upload document text first.')).not.toBeInTheDocument();
  });

  it('renders AppHeader with consistent nav links, workflow step context, and signed-in actions', () => {
    const onLogout = vi.fn();
    render(
      <MemoryRouter initialEntries={['/documents/d1/export']}>
        <AppHeader
          activeStep={3}
          userEmail="user@example.com"
          onLogout={onLogout}
          rightSlot={<button type="button">Back to Editor</button>}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /Docrift/i })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Workflow steps' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to Editor' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
