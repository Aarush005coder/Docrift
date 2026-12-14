import { useEffect } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import type { DocumentBlock } from '../../types/docupolish';

function blockToHtml(block: DocumentBlock): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (block.type === 'heading') {
    const lvl = Math.min(Math.max(block.level || 2, 1), 6);
    return `<h${lvl}>${esc(block.text)}</h${lvl}>`;
  }
  if (block.type === 'bullet_list') {
    return `<ul>${(block.items || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
  }
  if (block.type === 'numbered_list') {
    return `<ol>${(block.items || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ol>`;
  }
  return `<p>${esc(block.text)}</p>`;
}

export function TiptapTextBlock({
  block,
  onChangeText,
  onSelect,
}: {
  block: DocumentBlock;
  onChangeText: (text: string, items?: string[]) => void;
  onSelect: () => void;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
      }),
      Underline,
    ],
    content: blockToHtml(block),
    editorProps: {
      attributes: {
        class:
          block.type === 'heading'
            ? 'outline-none font-headline text-headline-md text-light-on-surface'
            : 'outline-none font-body text-body-md text-light-on-surface text-pretty',
      },
    },
    onFocus: () => onSelect(),
    onBlur: ({ editor: ed }) => {
      if (block.type === 'bullet_list' || block.type === 'numbered_list') {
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
        if (plain !== block.text) {
          onChangeText(plain);
        }
      }
    },
  });

  useEffect(() => {
    if (editor && !editor.isFocused) {
      const nextHtml = blockToHtml(block);
      if (editor.getHTML() !== nextHtml) {
        editor.commands.setContent(nextHtml, false);
      }
    }
  }, [block, editor]);

  return <EditorContent editor={editor} />;
}
