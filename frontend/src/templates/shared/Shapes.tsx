import type { CSSProperties } from 'react';

/** Original abstract architectural & geometric SVG artwork (no external/stock images). */

export function ArchitectureElevationSvg({
  ink = '#23262F',
  muted = '#8E929B',
  surface = '#E9E6DF',
  className = '',
}: {
  ink?: string;
  muted?: string;
  surface?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 600 280"
      className={`w-full h-full block ${className}`}
      role="img"
      aria-label="Abstract architectural facade geometry"
      preserveAspectRatio="xMidYMid slice"
    >
      <rect width="600" height="280" fill={surface} />
      {/* Sunlit volume panes */}
      <rect x="34" y="28" width="210" height="224" fill="#DCD8CE" />
      <rect x="260" y="54" width="170" height="198" fill="#CFCCC2" />
      <rect x="444" y="18" width="122" height="234" fill="#E3E0D8" />
      {/* Fine structural elevation lines */}
      <g stroke={ink} strokeWidth="1.2" fill="none">
        <line x1="20" y1="252" x2="580" y2="252" />
        <rect x="34" y="28" width="210" height="224" />
        <line x1="104" y1="28" x2="104" y2="252" />
        <line x1="174" y1="28" x2="174" y2="252" />
        <line x1="34" y1="98" x2="244" y2="98" />
        <line x1="34" y1="168" x2="244" y2="168" />
        <rect x="260" y="54" width="170" height="198" />
        <line x1="260" y1="120" x2="430" y2="120" />
        <line x1="260" y1="186" x2="430" y2="186" />
        <rect x="444" y="18" width="122" height="234" />
      </g>
      {/* Brise-soleil shadow louvers */}
      <g stroke={muted} strokeWidth="0.9">
        <line x1="460" y1="42" x2="550" y2="42" />
        <line x1="460" y1="54" x2="550" y2="54" />
        <line x1="460" y1="66" x2="550" y2="66" />
        <line x1="460" y1="78" x2="550" y2="78" />
        <line x1="460" y1="90" x2="550" y2="90" />
      </g>
      {/* Dark cantilevered shadow bay */}
      <rect x="104" y="98" width="70" height="154" fill={ink} opacity="0.88" />
    </svg>
  );
}

export function ArchitecturalSectionSvg({
  ink = '#23262F',
  surface = '#EFECE6',
  className = '',
}: {
  ink?: string;
  surface?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 600 220"
      className={`w-full h-full block ${className}`}
      role="img"
      aria-label="Architectural cross-section elevation drawing"
    >
      <rect width="600" height="220" fill={surface} />
      <g stroke={ink} strokeWidth="1.2" fill="none">
        <line x1="24" y1="190" x2="576" y2="190" />
        <line x1="60" y1="40" x2="60" y2="190" />
        <line x1="60" y1="40" x2="290" y2="40" />
        <line x1="290" y1="40" x2="360" y2="85" />
        <line x1="360" y1="85" x2="540" y2="85" />
        <line x1="540" y1="85" x2="540" y2="190" />
        <line x1="60" y1="115" x2="540" y2="115" strokeDasharray="4 4" />
        <rect x="115" y="128" width="90" height="62" fill={ink} fillOpacity="0.12" />
        <rect x="410" y="128" width="75" height="62" fill={ink} fillOpacity="0.82" />
      </g>
    </svg>
  );
}

export function EditorialGeometryBlock({
  navy = '#2B2D42',
  violet = '#6355A4',
  lilac = '#CDB4DB',
  slate = '#8D99AE',
  variant = 'circles',
  style = {},
}: {
  navy?: string;
  violet?: string;
  lilac?: string;
  slate?: string;
  variant?: 'circles' | 'cross' | 'squares';
  style?: CSSProperties;
}) {
  if (variant === 'cross') {
    return (
      <svg viewBox="0 0 120 120" style={style} className="w-full h-auto block" aria-hidden="true">
        <rect width="120" height="120" fill={lilac} fillOpacity="0.28" />
        <line x1="12" y1="12" x2="108" y2="108" stroke={navy} strokeWidth="1.2" />
        <line x1="108" y1="12" x2="12" y2="108" stroke={violet} strokeWidth="1.2" />
        <rect x="42" y="42" width="36" height="36" fill="none" stroke={navy} strokeWidth="1.5" />
        <rect x="54" y="54" width="12" height="12" fill={violet} />
      </svg>
    );
  }
  if (variant === 'squares') {
    return (
      <svg viewBox="0 0 120 96" style={style} className="w-full h-auto block" aria-hidden="true">
        <rect x="4" y="8" width="54" height="54" fill={navy} />
        <rect x="44" y="28" width="56" height="56" fill="none" stroke={violet} strokeWidth="2" />
        <rect x="86" y="10" width="22" height="22" fill={lilac} />
        <line x1="4" y1="88" x2="116" y2="88" stroke={slate} strokeWidth="1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 140 160" style={style} className="w-full h-auto block" aria-hidden="true">
      <circle cx="54" cy="56" r="38" fill={violet} />
      <circle cx="88" cy="96" r="36" fill={lilac} fillOpacity="0.72" />
      <circle cx="88" cy="96" r="36" fill="none" stroke={navy} strokeWidth="1.5" />
      <rect x="18" y="114" width="20" height="20" fill={navy} />
      <line x1="10" y1="20" x2="130" y2="144" stroke={slate} strokeWidth="1" />
    </svg>
  );
}
