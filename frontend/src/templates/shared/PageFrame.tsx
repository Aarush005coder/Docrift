import type { CSSProperties, ReactNode } from 'react';
import type { TemplateTokens } from './types';

export const A4_PORTRAIT_W_MM = 210;
export const A4_PORTRAIT_H_MM = 297;
export const A4_BASE_PORTRAIT_W = 595;
export const A4_BASE_PORTRAIT_H = 842;

export function PageFrame({
  tokens,
  isThumbnail = false,
  baseWidthPx,
  baseHeightPx,
  scale = 1,
  className = '',
  style = {},
  children,
}: {
  tokens: TemplateTokens;
  isThumbnail?: boolean;
  baseWidthPx?: number;
  baseHeightPx?: number;
  scale?: number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const isLandscape = tokens.orientation === 'landscape';
  const defaultW = isLandscape ? A4_BASE_PORTRAIT_H : A4_BASE_PORTRAIT_W;
  const defaultH = isLandscape ? A4_BASE_PORTRAIT_W : A4_BASE_PORTRAIT_H;
  const w = baseWidthPx || defaultW;
  const h = baseHeightPx || defaultH;

  return (
    <article
      data-layout-id={tokens.layoutId}
      data-layout-version={tokens.version}
      data-page-aspect={isLandscape ? '297/210' : '210/297'}
      style={{
        width: `${w}px`,
        height: `${h}px`,
        backgroundColor: tokens.colors.paper,
        color: tokens.colors.ink,
        fontFamily: `"${tokens.fonts.body}", "Nirmala UI", sans-serif`,
        position: 'relative',
        overflow: 'hidden',
        boxSizing: 'border-box',
        transform: scale === 1 ? undefined : `scale(${scale})`,
        transformOrigin: 'top left',
        userSelect: isThumbnail ? 'none' : 'text',
        ...style,
      }}
      className={`select-text ${className}`}
    >
      {children}
    </article>
  );
}
