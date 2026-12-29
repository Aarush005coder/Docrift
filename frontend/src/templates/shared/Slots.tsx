import type { CSSProperties, ReactNode } from 'react';
import type { TemplateSampleContent } from './types';

export function TextSlot({
  field,
  value,
  editable,
  onEditField,
  style,
  className = '',
  as: Tag = 'div',
}: {
  field: keyof TemplateSampleContent;
  value: string;
  editable?: boolean;
  onEditField?: (field: keyof TemplateSampleContent, value: string) => void;
  style?: CSSProperties;
  className?: string;
  as?: 'div' | 'p' | 'span' | 'h1' | 'h2' | 'h3';
}) {
  if (editable && onEditField) {
    return (
      <Tag
        contentEditable
        suppressContentEditableWarning
        onBlur={(e) => onEditField(field, e.currentTarget.textContent || '')}
        style={style}
        className={`outline-none focus:ring-1 focus:ring-light-primary/60 rounded-sm ${className}`}
      >
        {value}
      </Tag>
    );
  }
  return (
    <Tag style={style} className={className}>
      {value}
    </Tag>
  );
}

export function ImageSlot({
  caption,
  style = {},
  className = '',
  children,
}: {
  caption?: string;
  style?: CSSProperties;
  className?: string;
  children: ReactNode;
}) {
  return (
    <figure style={style} className={`m-0 overflow-hidden ${className}`}>
      {children}
      {caption && <figcaption className="mt-1 opacity-75 text-[0.75em]">{caption}</figcaption>}
    </figure>
  );
}
