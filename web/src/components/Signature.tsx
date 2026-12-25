/** A barcode drawn from the record's own id: the same workflow always gets the same mark. Decorative. */
export function Signature({ id, className = '' }: { id: string; className?: string }) {
  const hex = id.replace(/^wf_/, '').slice(0, 16);
  let x = 0, d = '';
  for (const ch of hex) {
    const v = parseInt(ch, 16) || 0;
    const bar = 1 + (v & 3), gap = 1 + (v >> 2);
    d += `M${x} 0h${bar}v10h-${bar}z`;
    x += bar + gap;
  }
  return <svg className={`signature ${className}`} viewBox={`0 0 ${Math.max(1, x - 1)} 10`} preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d={d} fill="currentColor" /></svg>;
}
