import { useEffect, useMemo, useRef } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import type { DocumentBlock, DocumentFormattingSettings, SemanticTextRole } from '../../types/docupolish';
import {
  blockToRichHtml,
  tiptapDocToBlockUpdate,
} from '../../features/formatting/formattingCatalog';
import {
  HighlightMark,
  ParagraphFormattingExtension,
  RichTextStyle,
  SubscriptMark,
  SuperscriptMark,
} from './tiptapFormattingExtensions';

export interface ActiveRichEditorInfo {
  blockId: string;
  editor: Editor;
  selectionFrom: number;
  selectionTo: number;
  coords: { top: number; left: number; bottom: number } | null;
}

function getPlainClassForBlock(block: DocumentBlock): string {
  const role = (
    block.meta as { paragraph_format?: { semantic_role?: SemanticTextRole } } | undefined
  )?.paragraph_format?.semantic_role;
  if (block.type === 'heading') {
    if (role === 'title') {
      return 'outline-none font-headline font-bold tracking-tight text-light-on-surface';
    }
    const lvl = block.level || 2;
    if (lvl === 1) return 'outline-none font-headline font-bold text-light-on-surface';
    if (lvl === 2) return 'outline-none font-headline font-semibold text-light-on-surface';
    if (lvl === 3) return 'outline-none font-headline font-semibold text-light-on-surface';
    return 'outline-none font-headline font-medium text-light-on-surface';
  }
  return 'outline-none font-body text-light-on-surface text-pretty';
}

export function TiptapTextBlock({
  block,
  onChangeText,
  onSelect,
  richMode = false,
  docDefaults,
  onActiveEditorChange,
  onRichBlockChange,
  highlightSnippet,
}: {
  block: DocumentBlock;
  onChangeText: (text: string, items?: string[]) => void;
  onSelect: () => void;
  richMode?: boolean;
  docDefaults?: DocumentFormattingSettings;
  onActiveEditorChange?: (info: ActiveRichEditorInfo) => void;
  onRichBlockChange?: (
    blockId: string,
    patch: Partial<DocumentBlock>,
    label?: string,
  ) => void;
  highlightSnippet?: string | null;
}) {
  const blockRef = useRef(block);
  blockRef.current = block;
  const lastSerializedRef = useRef<string>('');
  const syncTimerRef = useRef<number | null>(null);

  const initialHtml = useMemo(() => blockToRichHtml(block), [block]);

  const paraFmt = (
    block.meta as
      | {
          paragraph_format?: {
            semantic_role?: SemanticTextRole;
            space_before_pt?: number;
            space_after_pt?: number;
            line_spacing?: number;
            indent_left_pt?: number;
          };
        }
      | undefined
  )?.paragraph_format;

  const role = (paraFmt?.semantic_role || '') as SemanticTextRole | '';

  const semanticWrapperClass =
    role === 'quote'
      ? 'border-l-2 border-light-outline pl-gutter-md italic text-light-on-surface-variant'
      : role === 'callout'
        ? 'border-l-4 border-light-primary bg-light-surface-container-low/70 px-gutter-md py-gutter-sm rounded-r-md'
        : role === 'caption'
          ? 'text-light-on-surface-variant italic'
          : role === 'subtitle'
            ? 'text-light-on-surface-variant'
            : '';

  const emitActiveState = (ed: Editor) => {
    if (!onActiveEditorChange) return;
    const { from, to } = ed.state.selection;
    let coords: { top: number; left: number; bottom: number } | null = null;
    if (to > from) {
      try {
        const start = ed.view.coordsAtPos(from);
        const end = ed.view.coordsAtPos(to);
        coords = {
          top: Math.min(start.top, end.top),
          left: (start.left + end.left) / 2,
          bottom: Math.max(start.bottom, end.bottom),
        };
      } catch {
        coords = null;
      }
    }
    onActiveEditorChange({
      blockId: blockRef.current.id,
      editor: ed,
      selectionFrom: from,
      selectionTo: to,
      coords,
    });
  };

  const commitRichChange = (ed: Editor, label = 'Format or edit text') => {
    const cur = blockRef.current;
    if (richMode && onRichBlockChange) {
      const update = tiptapDocToBlockUpdate(cur, ed);
      const fingerprint = JSON.stringify({
        type: update.type,
        level: update.level,
        text: update.text,
        items: update.items,
        rich_runs: (update.meta as Record<string, unknown>)?.rich_runs,
        paragraph_format: (update.meta as Record<string, unknown>)?.paragraph_format,
      });
      if (fingerprint === lastSerializedRef.current) return;
      lastSerializedRef.current = fingerprint;
      onRichBlockChange(cur.id, update, label);
      return;
    }

    if (cur.type === 'bullet_list' || cur.type === 'numbered_list') {
      const doc = ed.getJSON();
      const items: string[] = [];
      const listNode = doc.content?.[0];
      for (const li of listNode?.content || []) {
        const txt = (li.content || [])
          .flatMap((p) => (p.content || []).map((t) => t.text || ''))
          .join('');
        if (txt.trim()) items.push(txt.trim());
      }
      onChangeText(items.join('\n'), items);
    } else {
      const plain = ed.getText();
      if (plain !== cur.text) {
        onChangeText(plain);
      }
    }
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
      }),
      Underline,
      RichTextStyle,
      HighlightMark,
      SuperscriptMark,
      SubscriptMark,
      ParagraphFormattingExtension,
    ],
    content: initialHtml,
    editorProps: {
      attributes: {
        class: `${getPlainClassForBlock(block)} ${semanticWrapperClass}`.trim(),
      },
    },
    onCreate: ({ editor: ed }) => {
      if (richMode) {
        const update = tiptapDocToBlockUpdate(blockRef.current, ed);
        lastSerializedRef.current = JSON.stringify({
          type: update.type,
          level: update.level,
          text: update.text,
          items: update.items,
          rich_runs: (update.meta as Record<string, unknown>)?.rich_runs,
          paragraph_format: (update.meta as Record<string, unknown>)?.paragraph_format,
        });
      }
    },
    onFocus: ({ editor: ed }) => {
      onSelect();
      emitActiveState(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      emitActiveState(ed);
    },
    onUpdate: ({ editor: ed }) => {
      emitActiveState(ed);
      if (!richMode) return;
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => {
        commitRichChange(ed, 'Edit formatted content');
      }, 220);
    },
    onBlur: ({ editor: ed }) => {
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      commitRichChange(ed);
    },
  });

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!editor) return;
    if (!editor.isFocused) {
      const nextHtml = blockToRichHtml(block);
      if (editor.getHTML() !== nextHtml) {
        editor.commands.setContent(nextHtml, false);
        if (richMode) {
          const update = tiptapDocToBlockUpdate(block, editor);
          lastSerializedRef.current = JSON.stringify({
            type: update.type,
            level: update.level,
            text: update.text,
            items: update.items,
            rich_runs: (update.meta as Record<string, unknown>)?.rich_runs,
            paragraph_format: (update.meta as Record<string, unknown>)?.paragraph_format,
          });
        }
      }
    }
  }, [block, editor, richMode]);

  const dynamicStyle = useMemo(() => {
    const isHeading = block.type === 'heading';
    const hs = docDefaults?.heading_styles;
    const titlePt = hs?.title_pt ?? 28;
    const h1Pt = hs?.h1_pt ?? 22;
    const h2Pt = hs?.h2_pt ?? 18;
    const h3Pt = hs?.h3_pt ?? 15;
    const h4Pt = hs?.h4_pt ?? 13;
    const bodyPt = docDefaults?.body_font_size_pt ?? 11;

    const computedSize = isHeading
      ? role === 'title'
        ? `${titlePt}pt`
        : block.level === 1
          ? `${h1Pt}pt`
          : block.level === 2
            ? `${h2Pt}pt`
            : block.level === 3
              ? `${h3Pt}pt`
              : `${h4Pt}pt`
      : role === 'subtitle'
        ? '15pt'
        : role === 'caption'
          ? '9.5pt'
          : `${bodyPt}pt`;

    const computedWeight = isHeading
      ? role === 'title' || block.level === 1
        ? 700
        : 600
      : role === 'subtitle'
        ? 500
        : 400;

    const styleObj: React.CSSProperties = {
      fontSize: computedSize,
      fontWeight: computedWeight,
      lineHeight: String(
        paraFmt?.line_spacing ??
          (isHeading ? (role === 'title' ? 1.15 : 1.22) : docDefaults?.default_line_height ?? 1.35),
      ),
      marginTop:
        paraFmt?.space_before_pt != null ? `${paraFmt.space_before_pt}pt` : undefined,
      marginBottom:
        paraFmt?.space_after_pt != null ? `${paraFmt.space_after_pt}pt` : undefined,
    };

    if (docDefaults) {
      styleObj.fontFamily = isHeading
        ? docDefaults.heading_font_family
        : docDefaults.default_font_family;
      if (richMode) {
        styleObj.color = isHeading
          ? block.level === 1 && role !== 'title'
            ? docDefaults.accent_color || docDefaults.heading_color
            : docDefaults.heading_color
          : role === 'caption'
            ? '#464555'
            : '#1B1B24';
      }
    }
    return styleObj;
  }, [
    richMode,
    docDefaults,
    block.type,
    block.level,
    role,
    paraFmt?.line_spacing,
    paraFmt?.space_before_pt,
    paraFmt?.space_after_pt,
  ]);

  const effectiveRoleAttr =
    role || (block.type === 'heading' ? `h${Math.min(Math.max(block.level || 2, 1), 4)}` : 'normal');

  return (
    <div style={dynamicStyle} data-semantic-role={effectiveRoleAttr} className="docupolish-rich-block">
      {highlightSnippet && (
        <div
          aria-live="polite"
          className="mb-1 px-2 py-0.5 rounded bg-warning-container/70 border border-warning/40 font-body text-[11px] text-on-warning-container"
        >
          Targeted quote: &ldquo;{highlightSnippet}&rdquo;
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
