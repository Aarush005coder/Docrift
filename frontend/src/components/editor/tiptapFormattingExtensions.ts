import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import TextStyle from '@tiptap/extension-text-style';
import type { SemanticTextRole, TextAlignment } from '../../types/docupolish';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    richTextFormatting: {
      setFontFamily: (fontFamily: string) => ReturnType;
      unsetFontFamily: () => ReturnType;
      setFontSize: (fontSize: string) => ReturnType;
      unsetFontSize: () => ReturnType;
      setFontWeight: (fontWeight: string) => ReturnType;
      unsetFontWeight: () => ReturnType;
      setColor: (color: string) => ReturnType;
      unsetColor: () => ReturnType;
    };
    highlightMark: {
      setHighlight: (attributes?: { color: string }) => ReturnType;
      toggleHighlight: (attributes?: { color: string }) => ReturnType;
      unsetHighlight: () => ReturnType;
    };
    superscriptMark: {
      setSuperscript: () => ReturnType;
      toggleSuperscript: () => ReturnType;
      unsetSuperscript: () => ReturnType;
    };
    subscriptMark: {
      setSubscript: () => ReturnType;
      toggleSubscript: () => ReturnType;
      unsetSubscript: () => ReturnType;
    };
    paragraphFormatting: {
      setTextAlign: (alignment: TextAlignment) => ReturnType;
      setParagraphLineHeight: (lineHeight: string | null) => ReturnType;
      setParagraphSpacing: (spacing: {
        spaceBeforePt?: number | null;
        spaceAfterPt?: number | null;
      }) => ReturnType;
      setParagraphIndent: (indent: {
        indentLeftPt?: number | null;
        indentRightPt?: number | null;
        firstLineIndentPt?: number | null;
      }) => ReturnType;
      setTextDirection: (dir: 'ltr' | 'rtl') => ReturnType;
      setSemanticRole: (role: SemanticTextRole) => ReturnType;
    };
  }
}

export const RichTextStyle = TextStyle.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      fontFamily: {
        default: null,
        parseHTML: (el) => el.style.fontFamily?.replace(/['"]/g, '') || null,
        renderHTML: (attrs) =>
          attrs.fontFamily ? { style: `font-family: ${attrs.fontFamily}` } : {},
      },
      fontSize: {
        default: null,
        parseHTML: (el) => el.style.fontSize || null,
        renderHTML: (attrs) => (attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {}),
      },
      fontWeight: {
        default: null,
        parseHTML: (el) => el.style.fontWeight || null,
        renderHTML: (attrs) =>
          attrs.fontWeight ? { style: `font-weight: ${attrs.fontWeight}` } : {},
      },
      color: {
        default: null,
        parseHTML: (el) => el.style.color || null,
        renderHTML: (attrs) => (attrs.color ? { style: `color: ${attrs.color}` } : {}),
      },
    };
  },

  addCommands() {
    return {
      ...this.parent?.(),
      setFontFamily:
        (fontFamily: string) =>
        ({ chain }) =>
          chain().setMark(this.name, { fontFamily }).run(),
      unsetFontFamily:
        () =>
        ({ chain }) =>
          chain().setMark(this.name, { fontFamily: null }).removeEmptyTextStyle().run(),
      setFontSize:
        (fontSize: string) =>
        ({ chain }) =>
          chain().setMark(this.name, { fontSize }).run(),
      unsetFontSize:
        () =>
        ({ chain }) =>
          chain().setMark(this.name, { fontSize: null }).removeEmptyTextStyle().run(),
      setFontWeight:
        (fontWeight: string) =>
        ({ chain }) =>
          chain().setMark(this.name, { fontWeight }).run(),
      unsetFontWeight:
        () =>
        ({ chain }) =>
          chain().setMark(this.name, { fontWeight: null }).removeEmptyTextStyle().run(),
      setColor:
        (color: string) =>
        ({ chain }) =>
          chain().setMark(this.name, { color }).run(),
      unsetColor:
        () =>
        ({ chain }) =>
          chain().setMark(this.name, { color: null }).removeEmptyTextStyle().run(),
    };
  },
});

export const HighlightMark = Mark.create({
  name: 'highlight',
  addOptions() {
    return { HTMLAttributes: {} };
  },
  addAttributes() {
    return {
      color: {
        default: '#FEF08A',
        parseHTML: (el) => el.getAttribute('data-color') || el.style.backgroundColor || '#FEF08A',
        renderHTML: (attrs) =>
          attrs.color
            ? {
                'data-color': attrs.color,
                style: `background-color: ${attrs.color}; border-radius: 2px; padding: 0 1px;`,
              }
            : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: 'mark' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0];
  },
  addCommands() {
    return {
      setHighlight:
        (attributes) =>
        ({ commands }) =>
          commands.setMark(this.name, attributes),
      toggleHighlight:
        (attributes) =>
        ({ commands }) =>
          commands.toggleMark(this.name, attributes),
      unsetHighlight:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});

export const SuperscriptMark = Mark.create({
  name: 'superscript',
  excludes: 'subscript',
  parseHTML() {
    return [
      { tag: 'sup' },
      {
        style: 'vertical-align',
        getAttrs: (val) => (val === 'super' ? {} : false),
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['sup', HTMLAttributes, 0];
  },
  addCommands() {
    return {
      setSuperscript:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleSuperscript:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetSuperscript:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});

export const SubscriptMark = Mark.create({
  name: 'subscript',
  excludes: 'superscript',
  parseHTML() {
    return [
      { tag: 'sub' },
      {
        style: 'vertical-align',
        getAttrs: (val) => (val === 'sub' ? {} : false),
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['sub', HTMLAttributes, 0];
  },
  addCommands() {
    return {
      setSubscript:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleSubscript:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetSubscript:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});

const BLOCK_TYPES = ['heading', 'paragraph', 'blockquote'];

export const ParagraphFormattingExtension = Extension.create({
  name: 'paragraphFormatting',

  addGlobalAttributes() {
    return [
      {
        types: BLOCK_TYPES,
        attributes: {
          textAlign: {
            default: 'left',
            parseHTML: (el) => (el.style.textAlign as TextAlignment) || 'left',
            renderHTML: (attrs) =>
              attrs.textAlign && attrs.textAlign !== 'left'
                ? { style: `text-align: ${attrs.textAlign}` }
                : {},
          },
          lineHeight: {
            default: null,
            parseHTML: (el) => el.style.lineHeight || null,
            renderHTML: (attrs) =>
              attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}` } : {},
          },
          spaceBeforePt: {
            default: null,
            parseHTML: (el) => {
              const v = el.getAttribute('data-space-before');
              return v ? Number(v) : null;
            },
            renderHTML: (attrs) =>
              typeof attrs.spaceBeforePt === 'number'
                ? {
                    'data-space-before': String(attrs.spaceBeforePt),
                    style: `margin-top: ${attrs.spaceBeforePt}pt`,
                  }
                : {},
          },
          spaceAfterPt: {
            default: null,
            parseHTML: (el) => {
              const v = el.getAttribute('data-space-after');
              return v ? Number(v) : null;
            },
            renderHTML: (attrs) =>
              typeof attrs.spaceAfterPt === 'number'
                ? {
                    'data-space-after': String(attrs.spaceAfterPt),
                    style: `margin-bottom: ${attrs.spaceAfterPt}pt`,
                  }
                : {},
          },
          indentLeftPt: {
            default: null,
            parseHTML: (el) => {
              const v = el.getAttribute('data-indent-left');
              return v ? Number(v) : null;
            },
            renderHTML: (attrs) =>
              typeof attrs.indentLeftPt === 'number' && attrs.indentLeftPt > 0
                ? {
                    'data-indent-left': String(attrs.indentLeftPt),
                    style: `padding-left: ${attrs.indentLeftPt}pt`,
                  }
                : {},
          },
          indentRightPt: {
            default: null,
            parseHTML: (el) => {
              const v = el.getAttribute('data-indent-right');
              return v ? Number(v) : null;
            },
            renderHTML: (attrs) =>
              typeof attrs.indentRightPt === 'number' && attrs.indentRightPt > 0
                ? {
                    'data-indent-right': String(attrs.indentRightPt),
                    style: `padding-right: ${attrs.indentRightPt}pt`,
                  }
                : {},
          },
          firstLineIndentPt: {
            default: null,
            parseHTML: (el) => {
              const v = el.getAttribute('data-first-indent');
              return v ? Number(v) : null;
            },
            renderHTML: (attrs) =>
              typeof attrs.firstLineIndentPt === 'number' && attrs.firstLineIndentPt !== 0
                ? {
                    'data-first-indent': String(attrs.firstLineIndentPt),
                    style: `text-indent: ${attrs.firstLineIndentPt}pt`,
                  }
                : {},
          },
          dir: {
            default: 'ltr',
            parseHTML: (el) => (el.getAttribute('dir') as 'ltr' | 'rtl') || 'ltr',
            renderHTML: (attrs) => (attrs.dir === 'rtl' ? { dir: 'rtl' } : {}),
          },
          semanticRole: {
            default: null,
            parseHTML: (el) =>
              (el.getAttribute('data-semantic-role') as SemanticTextRole) || null,
            renderHTML: (attrs) =>
              attrs.semanticRole ? { 'data-semantic-role': String(attrs.semanticRole) } : {},
          },
        },
      },
    ];
  },

  addCommands() {
    const updateAllBlockAttrs =
      (attrs: Record<string, unknown>) =>
      ({ commands }: { commands: { updateAttributes: (t: string, a: Record<string, unknown>) => boolean } }) =>
        BLOCK_TYPES.every((type) => commands.updateAttributes(type, attrs));

    return {
      setTextAlign: (textAlign) => updateAllBlockAttrs({ textAlign }),
      setParagraphLineHeight: (lineHeight) => updateAllBlockAttrs({ lineHeight }),
      setParagraphSpacing: (spacing) => {
        const next: Record<string, unknown> = {};
        if (spacing.spaceBeforePt !== undefined) next.spaceBeforePt = spacing.spaceBeforePt;
        if (spacing.spaceAfterPt !== undefined) next.spaceAfterPt = spacing.spaceAfterPt;
        return updateAllBlockAttrs(next);
      },
      setParagraphIndent: (indent) => {
        const next: Record<string, unknown> = {};
        if (indent.indentLeftPt !== undefined) next.indentLeftPt = indent.indentLeftPt;
        if (indent.indentRightPt !== undefined) next.indentRightPt = indent.indentRightPt;
        if (indent.firstLineIndentPt !== undefined) {
          next.firstLineIndentPt = indent.firstLineIndentPt;
        }
        return updateAllBlockAttrs(next);
      },
      setTextDirection: (dir) => updateAllBlockAttrs({ dir }),
      setSemanticRole: (semanticRole) => updateAllBlockAttrs({ semanticRole }),
    };
  },
});
