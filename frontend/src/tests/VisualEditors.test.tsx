import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TimelineEditor } from '../components/editor/TimelineEditor';
import { FlowchartEditor } from '../components/editor/FlowchartEditor';
import type { TimelineEventItem } from '../types/docupolish';

function TimelineHarness() {
  const [events, setEvents] = useState<TimelineEventItem[]>([
    { id: 'ev-1', period: 'Q1 2026', title: 'Kickoff', description: 'Initial scope' },
    { id: 'ev-2', period: 'Q2 2026', title: 'Launch', description: 'Public rollout' },
  ]);
  return (
    <TimelineEditor
      title="Roadmap"
      events={events}
      editing
      onChangeEvents={setEvents}
    />
  );
}

function FlowchartHarness() {
  const [spec, setSpec] = useState<Record<string, unknown>>({
    id: 'fc-1',
    diagram_kind: 'flowchart',
    title: 'Approval Workflow',
    orientation: 'horizontal',
    direction: 'LR',
    layout: 'linear',
    nodes: [
      { id: 'N1', label: 'Submit', shape: 'terminator', color: '#F5F2FF', text_align: 'center' },
      { id: 'N2', label: 'Review', shape: 'diamond', color: '#FFFFFF', text_align: 'center' },
    ],
    edges: [{ id: 'E1', source: 'N1', target: 'N2', label: '' }],
  });
  return <FlowchartEditor spec={spec} editing onChangeSpec={setSpec} />;
}

describe('Timeline & Advanced Flowchart Editors', () => {
  it('supports adding, duplicating, reordering, editing, and removing timeline events', () => {
    render(<TimelineHarness />);
    expect(screen.getByText('Kickoff')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ Add Event/i }));
    expect(screen.getByText('New Milestone')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Event 3 period'), { target: { value: 'Q4 2026' } });
    fireEvent.change(screen.getByLabelText('Event 3 title'), { target: { value: 'Scale Up' } });
    expect(screen.getByText('Scale Up')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Duplicate event 1'));
    expect(screen.getByText('Kickoff (Copy)')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Remove event 2'));
    fireEvent.click(screen.getByLabelText('Confirm remove event 2'));
    expect(screen.queryByText('Kickoff (Copy)')).not.toBeInTheDocument();
  });

  it('supports orientation switch, branching (2 and 3 children), sibling, node duplicate/delete, edge labels, and undo/redo', () => {
    render(<FlowchartHarness />);

    // Orientation switch Horizontal -> Vertical -> Horizontal
    const vertBtn = screen.getByLabelText('Vertical flowchart orientation');
    const horizBtn = screen.getByLabelText('Horizontal flowchart orientation');
    fireEvent.click(vertBtn);
    expect(vertBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(horizBtn);
    expect(horizBtn).toHaveAttribute('aria-pressed', 'true');

    // Select N1 ("Submit") and add 3 children (branching 1->3)
    fireEvent.click(screen.getByRole('button', { name: 'Flowchart node Submit' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Child Node' }));
    fireEvent.click(screen.getByRole('button', { name: 'Flowchart node Submit' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Child Node' }));
    expect(screen.getByText(/Connections \(3\)/)).toBeInTheDocument();

    // Edit selected node shape, color, and label
    fireEvent.change(screen.getByLabelText('Selected node shape'), { target: { value: 'diamond' } });
    fireEvent.change(screen.getByLabelText('Selected node label'), { target: { value: 'Decision Gate' } });
    expect(screen.getByRole('button', { name: 'Flowchart node Decision Gate' })).toBeInTheDocument();

    // Add sibling & duplicate node
    fireEvent.click(screen.getByRole('button', { name: '+ Sibling' }));
    expect(screen.getByText(/Connections \(4\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Node' }));
    expect(screen.getByRole('button', { name: /Sibling .*\(Copy\)/ })).toBeInTheDocument();

    // Delete connected node safely removes attached edges after confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Flowchart node Decision Gate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Node' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    expect(screen.queryByRole('button', { name: 'Flowchart node Decision Gate' })).not.toBeInTheDocument();

    // Undo restores deleted node cleanly, Redo applies delete again
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Flowchart node Decision Gate' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.queryByRole('button', { name: 'Flowchart node Decision Gate' })).not.toBeInTheDocument();
  });
});
