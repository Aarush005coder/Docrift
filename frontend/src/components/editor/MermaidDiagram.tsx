import { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';

let initialized = false;

export function MermaidDiagram({
  code,
  fallbackNodes,
}: {
  code: string;
  fallbackNodes?: Array<{ id: string; label: string }>;
}) {
  const uid = useId().replace(/:/g, '_');
  const [svg, setSvg] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (!code.trim()) {
      setFailed(true);
      return;
    }
    if (!initialized) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'neutral',
      });
      initialized = true;
    }
    mermaid
      .render(`mmd_${uid}`, code)
      .then((res) => {
        if (active) {
          setSvg(res.svg);
          setFailed(false);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [code, uid]);

  if (failed || !svg) {
    const nodes = fallbackNodes || [];
    return (
      <div className="flex flex-wrap items-center gap-gutter-sm p-gutter-md bg-light-surface rounded border border-light-outline-variant">
        {nodes.map((n, i) => (
          <div key={n.id} className="flex items-center gap-gutter-sm">
            <span className="px-gutter-sm py-gutter-xs rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-md text-light-on-surface">
              {n.label}
            </span>
            {i < nodes.length - 1 && (
              <span className="material-symbols-outlined text-[16px] text-light-primary">
                arrow_forward
              </span>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className="w-full overflow-x-auto flex justify-center py-gutter-xs"
      // Rendered with Mermaid securityLevel: 'strict'
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
