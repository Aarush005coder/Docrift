import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ArrowLeft,
  BarChart3,
  ChevronDown,
  Columns2,
  Download,
  FileText,
  FileWarning,
  GitBranch,
  GitCommitHorizontal,
  History,
  ImagePlus,
  ListTree,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Search,
  SeparatorHorizontal,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Undo2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { EnhanceWithAIButton, type AIButtonVisualState } from '../ai/EnhanceWithAIButton';
import { Badge, Button } from '../common/StitchPrimitives';
import type { AutosaveState } from '../../types/docupolish';

export interface EditorHeaderProps {
  title: string;
  autosaveState: AutosaveState;
  versionNumber: number;
  lastSavedAt: string | number | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  activeRightTab: string;
  rightSidebarOpen: boolean;
  mobileTab: 'document' | 'outline' | 'visuals';
  pendingSuggestionsCount: number;
  importNotesCount: number;
  showFindBar: boolean;
  enhanceWithAIDisabled: boolean;
  enhanceWithAIDisabledReason?: string;
  enhanceWithAIState?: AIButtonVisualState;
  enhanceWithAICount?: number;
  onOpenSuggestions: () => void;
  onOpenEnhanceWithAI: () => void;
  onOpenCharts: () => void;
  onOpenFlowcharts: () => void;
  onInsertTable: () => void;
  onInsertTimeline: () => void;
  onInsertPageBreak: () => void;
  onOpenImages: () => void;
  onOpenImportNotes: () => void;
  onToggleFindBar: () => void;
  onOpenCompare: () => void;
  onOpenHistory: () => void;
  onToggleRightSidebar: () => void;
  onExport: () => void;
  onSetMobileTab: (tab: 'document' | 'outline' | 'visuals') => void;
}

const MENU_ITEM_CLS =
  'flex items-center gap-2.5 w-full px-2.5 py-2 rounded-md text-left font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low focus:bg-light-surface-container-low focus:outline-none cursor-pointer data-[disabled]:opacity-40 data-[disabled]:pointer-events-none';

export function EditorHeader({
  title,
  autosaveState,
  versionNumber,
  lastSavedAt,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  activeRightTab,
  rightSidebarOpen,
  mobileTab,
  pendingSuggestionsCount,
  importNotesCount,
  showFindBar,
  enhanceWithAIDisabled,
  enhanceWithAIDisabledReason,
  enhanceWithAIState = 'idle',
  enhanceWithAICount,
  onOpenSuggestions,
  onOpenEnhanceWithAI,
  onOpenCharts,
  onOpenFlowcharts,
  onInsertTable,
  onInsertTimeline,
  onInsertPageBreak,
  onOpenImages,
  onOpenImportNotes,
  onToggleFindBar,
  onOpenCompare,
  onOpenHistory,
  onToggleRightSidebar,
  onExport,
  onSetMobileTab,
}: EditorHeaderProps) {
  const savedTime = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';

  const badgeVariant =
    autosaveState === 'saved'
      ? 'status'
      : autosaveState === 'saving' || autosaveState === 'unsaved'
        ? 'numeric'
        : 'warning';

  const badgeTitle = savedTime ? `Last saved at ${savedTime}` : undefined;

  return (
    <header className="w-full border-b border-light-outline-variant bg-light-surface-container-lowest/95 backdrop-blur-sm sticky top-0 z-20 shrink-0">
      {/* Main 3-Zone Header Bar */}
      <div className="w-full px-3 sm:px-4 h-[56px] flex items-center justify-between gap-2 md:gap-3 min-w-0">
        {/* LEFT: Branding & Dashboard Navigation */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Link
            to="/"
            aria-label="Docrift Home"
            className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-md hover:bg-light-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary shrink-0"
          >
            <img src="/docrift-logo.png" alt="Docrift logo" className="w-6 h-6 object-contain" />
          </Link>
          <span className="h-[20px] w-[1px] bg-light-outline-variant hidden sm:inline-block shrink-0" />
          <Link
            to="/dashboard"
            aria-label="Back to dashboard"
            className="inline-flex items-center gap-1.5 h-9 px-2 sm:px-2.5 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface shrink-0 whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline font-label text-label-md">Docs</span>
          </Link>
        </div>

        {/* CENTER: Gracefully Truncating Document Context & Autosave Status */}
        <div className="flex-1 min-w-0 flex items-center justify-start lg:justify-center gap-2 px-1">
          <span
            className="font-title text-title-sm text-light-on-surface truncate min-w-0"
            title={title}
          >
            {title}
          </span>
          <Badge
            variant={badgeVariant}
            title={badgeTitle}
            aria-live="polite"
            className="shrink-0 whitespace-nowrap text-[11px] sm:text-label-md px-2 sm:px-2.5 py-0.5"
          >
            {autosaveState === 'saved' ? (
              <>
                Saved · v{versionNumber}
                {savedTime ? <span className="hidden md:inline"> · {savedTime}</span> : null}
              </>
            ) : autosaveState === 'saving' ? (
              'Saving...'
            ) : autosaveState === 'unsaved' ? (
              'Unsaved Changes'
            ) : autosaveState === 'offline' ? (
              'Offline'
            ) : autosaveState === 'conflict' ? (
              'Conflict'
            ) : (
              'Save Failed'
            )}
          </Badge>
        </div>

        {/* RIGHT: Prioritized Actions + Overflow Menu + Primary Export */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Desktop Undo / Redo */}
          <div className="hidden lg:flex items-center gap-1 shrink-0">
            <Button
              variant="icon"
              aria-label="Undo last change"
              title="Undo"
              disabled={!canUndo}
              onClick={onUndo}
            >
              <Undo2 className="w-[17px] h-[17px]" aria-hidden="true" />
            </Button>
            <Button
              variant="icon"
              aria-label="Redo last change"
              title="Redo"
              disabled={!canRedo}
              onClick={onRedo}
            >
              <Redo2 className="w-[17px] h-[17px]" aria-hidden="true" />
            </Button>
          </div>

          <span className="h-[20px] w-[1px] bg-light-outline-variant hidden lg:inline-block mx-0.5 shrink-0" />

          {/* Desktop Primary Visual & AI Toolbar */}
          <div className="hidden lg:flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <EnhanceWithAIButton
              compact
              stableWidth
              size="sm"
              variant="secondary"
              aiState={enhanceWithAIState}
              reviewCount={enhanceWithAICount}
              disabled={enhanceWithAIDisabled}
              disabledReason={enhanceWithAIDisabledReason}
              onClick={onOpenEnhanceWithAI}
            />
            <button
              type="button"
              aria-pressed={rightSidebarOpen && activeRightTab === 'charts'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onOpenCharts}
              className={`inline-flex items-center gap-1 h-9 px-2.5 rounded-md font-label text-label-md transition-colors whitespace-nowrap shrink-0 ${
                rightSidebarOpen && activeRightTab === 'charts'
                  ? 'bg-[#F5F2FF] text-light-primary border border-light-primary/40'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Add Chart</span>
              <ChevronDown className="w-3 h-3 opacity-70 shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-pressed={rightSidebarOpen && activeRightTab === 'flowcharts'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onOpenFlowcharts}
              className={`inline-flex items-center gap-1 h-9 px-2.5 rounded-md font-label text-label-md transition-colors whitespace-nowrap shrink-0 ${
                rightSidebarOpen && activeRightTab === 'flowcharts'
                  ? 'bg-[#F5F2FF] text-light-primary border border-light-primary/40'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
              }`}
            >
              <GitBranch className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Add Flowchart</span>
              <ChevronDown className="w-3 h-3 opacity-70 shrink-0" aria-hidden="true" />
            </button>
          </div>

          {/* Spacious Wide-Desktop Inline Utilities */}
          {importNotesCount > 0 && (
            <Button
              variant="secondary"
              size="sm"
              className="hidden xl:inline-flex h-9 whitespace-nowrap shrink-0"
              onClick={onOpenImportNotes}
            >
              Import notes ({importNotesCount})
            </Button>
          )}
          <Button
            variant="tertiary"
            size="sm"
            aria-pressed={showFindBar}
            className="hidden 2xl:inline-flex h-9 whitespace-nowrap shrink-0"
            onClick={onToggleFindBar}
          >
            Find
          </Button>
          <Button
            variant="tertiary"
            size="sm"
            className="hidden 2xl:inline-flex h-9 whitespace-nowrap shrink-0"
            onClick={onOpenCompare}
          >
            Before / After
          </Button>
          <Button
            variant="tertiary"
            size="sm"
            className="hidden 2xl:inline-flex h-9 whitespace-nowrap shrink-0"
            onClick={onOpenHistory}
          >
            History
          </Button>

          {/* Overflow Menu: Keeps Secondary Actions Organized & Overlap-Free */}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button
                variant="secondary"
                size="sm"
                aria-label="More editor actions"
                title="More insert & document tools"
                className="relative h-9 w-9 sm:w-auto sm:px-2.5 lg:w-9 lg:px-0 shrink-0"
              >
                <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline lg:hidden">More</span>
                {importNotesCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="xl:hidden absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-light-primary ring-2 ring-light-surface-container-lowest"
                  />
                )}
              </Button>
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={6}
                collisionPadding={12}
                className="z-50 min-w-[236px] max-h-[80vh] overflow-y-auto rounded-lg border border-light-outline-variant bg-light-surface-container-lowest dark:bg-[#171c26] p-1.5 shadow-lg text-light-on-surface"
              >
                <div className="lg:hidden">
                  <DropdownMenu.Label className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-light-on-surface-variant">
                    AI Review
                  </DropdownMenu.Label>
                  <DropdownMenu.Item
                    disabled={enhanceWithAIDisabled}
                    onSelect={onOpenEnhanceWithAI}
                    className={MENU_ITEM_CLS}
                  >
                    <Sparkles className="w-4 h-4 text-light-primary shrink-0" aria-hidden="true" />
                    <span className="flex-1">Enhance with AI</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 h-px bg-light-outline-variant" />
                </div>

                <DropdownMenu.Label className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-light-on-surface-variant">
                  Insert Elements
                </DropdownMenu.Label>
                <DropdownMenu.Item onSelect={onOpenSuggestions} className={MENU_ITEM_CLS}>
                  <Sparkles className="w-4 h-4 text-light-primary shrink-0" aria-hidden="true" />
                  <span>Insert Visual (Suggestions)</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={onOpenImages} className={MENU_ITEM_CLS}>
                  <ImagePlus className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                  <span>Images Library</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={onInsertTable} className={MENU_ITEM_CLS}>
                  <Table2 className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                  <span>Add Table</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={onInsertTimeline} className={MENU_ITEM_CLS}>
                  <GitCommitHorizontal className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                  <span>Add Timeline</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={onInsertPageBreak} className={MENU_ITEM_CLS}>
                  <SeparatorHorizontal className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                  <span>Page Break</span>
                </DropdownMenu.Item>

                <DropdownMenu.Separator className="my-1 h-px bg-light-outline-variant" />

                <DropdownMenu.Label className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-light-on-surface-variant">
                  Document Tools
                </DropdownMenu.Label>
                {importNotesCount > 0 && (
                  <DropdownMenu.Item onSelect={onOpenImportNotes} className={MENU_ITEM_CLS}>
                    <FileWarning className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                    <span className="flex-1">Import notes</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-light-surface-container-low text-[11px] tabular-nums">
                      {importNotesCount}
                    </span>
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Item onSelect={onToggleFindBar} className={MENU_ITEM_CLS}>
                  <Search className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                  <span>Find &amp; Replace</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={onOpenCompare} className={MENU_ITEM_CLS}>
                  <Columns2 className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                  <span>Before / After</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={onOpenHistory} className={MENU_ITEM_CLS}>
                  <History className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                  <span>Version History</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>

          {/* Inspector Toggle */}
          <Button
            variant="icon"
            aria-label={rightSidebarOpen ? 'Collapse contextual sidebar' : 'Expand contextual sidebar'}
            aria-pressed={rightSidebarOpen}
            title={rightSidebarOpen ? 'Hide inspector sidebar' : 'Show inspector sidebar'}
            className="hidden lg:inline-flex shrink-0"
            onClick={onToggleRightSidebar}
          >
            {rightSidebarOpen ? (
              <PanelRightClose className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="w-4 h-4" aria-hidden="true" />
            )}
          </Button>

          {/* Primary Export Action */}
          <Button
            variant="primary"
            size="sm"
            onClick={onExport}
            className="h-9 px-2.5 sm:px-3.5 shrink-0 whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Export</span>
          </Button>
        </div>
      </div>

      {/* Mobile / Tablet Quick Action Strip */}
      <div className="flex lg:hidden items-center justify-between gap-2 px-3 py-1.5 border-t border-light-outline-variant bg-light-surface-container-low min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
          <button
            type="button"
            aria-label="Mobile Add Chart"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenCharts}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[12px] font-label border whitespace-nowrap shrink-0 ${
              mobileTab === 'visuals' && activeRightTab === 'charts'
                ? 'bg-[#F5F2FF] border-light-primary text-light-primary'
                : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Add Chart</span>
          </button>
          <button
            type="button"
            aria-label="Mobile Add Flowchart"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenFlowcharts}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[12px] font-label border whitespace-nowrap shrink-0 ${
              mobileTab === 'visuals' && activeRightTab === 'flowcharts'
                ? 'bg-[#F5F2FF] border-light-primary text-light-primary'
                : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Add Flowchart</span>
          </button>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label="Mobile Undo"
            disabled={!canUndo}
            onClick={onUndo}
            className="px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest text-[11px] font-label disabled:opacity-40 whitespace-nowrap"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Mobile Redo"
            disabled={!canRedo}
            onClick={onRedo}
            className="px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest text-[11px] font-label disabled:opacity-40 whitespace-nowrap"
          >
            Redo
          </button>
        </div>
      </div>

      {/* Mobile Tab Strip (Stitch Mobile Editor) */}
      <div
        role="tablist"
        aria-label="Editor views"
        className="grid grid-cols-3 lg:hidden border-t border-light-outline-variant bg-light-surface-container-lowest"
      >
        {(
          [
            { key: 'document', Icon: FileText, label: 'Document' },
            { key: 'outline', Icon: ListTree, label: 'Outline' },
            { key: 'visuals', Icon: SlidersHorizontal, label: `Visuals (${pendingSuggestionsCount})` },
          ] as const
        ).map((t, idx, arr) => {
          const TabIcon = t.Icon;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={mobileTab === t.key}
              onClick={() => onSetMobileTab(t.key)}
              onKeyDown={(e) => {
                let next = idx;
                if (e.key === 'ArrowRight') next = (idx + 1) % arr.length;
                else if (e.key === 'ArrowLeft') next = (idx - 1 + arr.length) % arr.length;
                else if (e.key === 'Home') next = 0;
                else if (e.key === 'End') next = arr.length - 1;
                else return;
                e.preventDefault();
                onSetMobileTab(arr[next].key);
                const sibling = e.currentTarget.parentElement?.children[next] as HTMLElement | undefined;
                sibling?.focus();
              }}
              className={`inline-flex items-center justify-center gap-gutter-xs py-gutter-sm font-label text-label-md ${
                mobileTab === t.key
                  ? 'border-b-2 border-light-primary text-light-primary'
                  : 'text-light-on-surface-variant'
              }`}
            >
              <TabIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>
    </header>
  );
}
