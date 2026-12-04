import React from 'react';

// Ortak görev durumu işareti: uygulamanın her yerinde (Plan, Kanban, Görevler) aynı dört durum aynı görünür.
// bitti = yeşil dolu + onay · sırada = turuncu yarım dolu · yapılacak = boş kutu · beklemede = mor kesikli kutu.

export type MarkStatus = 'done' | 'doing' | 'todo' | 'wait';
export const MARK_COLORS = { done: '#7fc98a', doing: '#e8a65d', todo: '#8c8677', wait: '#a78bda' } as const;
export const MARK_LABEL: Record<MarkStatus, string> = { done: 'bitti', doing: 'sırada', todo: 'yapılacak', wait: 'beklemede' };

/** Kanban sütun anahtarından dört duruma: özel sütunlar "yapılacak" sayılır. */
export const markFromKanban = (col: string | undefined | null): MarkStatus => {
  switch (col) {
    case 'done': return 'done';
    case 'inprogress': case 'review': case 'test': case 'son-kontrol': return 'doing';
    case 'park': case 'blocked': return 'wait';
    default: return 'todo';
  }
};

export default function StatusMark({ s, size = 16, onClick, label, title, style }: { s: MarkStatus; size?: number; onClick?: () => void; label?: string; title?: string; style?: React.CSSProperties }) {
  const c = MARK_COLORS[s], r = Math.max(4, Math.round(size * 0.29)), bw = size >= 20 ? 2 : 1.5;
  const box: React.CSSProperties = {
    flex: 'none', width: size, height: size, borderRadius: r, boxSizing: 'border-box', display: 'inline-grid', placeItems: 'center', padding: 0, position: 'relative',
    cursor: onClick ? 'pointer' : 'default', border: `${bw}px ${s === 'wait' ? 'dashed' : 'solid'} ${c}`,
    background: s === 'done' ? c : s === 'doing' ? `linear-gradient(90deg, ${c} 50%, transparent 50%)` : 'transparent',
    color: '#0f2414', ...style,
  };
  const content = s === 'done' ? <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8.5l3.4 3.2L13 4.6" /></svg> : null;
  return onClick
    ? <button type="button" onClick={(e) => { e.stopPropagation(); onClick(); }} aria-label={label ?? MARK_LABEL[s]} title={title} style={box}>{content}</button>
    : <span role="img" aria-label={label ?? MARK_LABEL[s]} title={title} style={box}>{content}</span>;
}
