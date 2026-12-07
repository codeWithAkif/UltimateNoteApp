import React from 'react';

// Ortak görev durumu işareti: uygulamanın her yerinde (Plan, Kanban, Görevler) aynı dört durum aynı görünür.
// bitti = dolu + onay · sırada = yarım dolu · yapılacak = boş kutu · beklemede = kesikli kutu.
// Görünüm (renkler, kutu biçimi: yuvarlak / kırık köşe / cam halka / [x] / mürekkep) tamamen temadan gelir: theme/themes.css içindeki `.sm` kuralları.

export type MarkStatus = 'done' | 'doing' | 'todo' | 'wait';
export const MARK_COLORS = { done: 'var(--st-done)', doing: 'var(--st-doing)', todo: 'var(--st-todo)', wait: 'var(--st-wait)' } as const;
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
  const st: React.CSSProperties = { width: size, height: size, ...style };
  const check = s === 'done' ? <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8.5l3.4 3.2L13 4.6" /></svg> : null;
  return onClick
    ? <button type="button" className="sm" data-s={s} onClick={(e) => { e.stopPropagation(); onClick(); }} aria-label={label ?? MARK_LABEL[s]} title={title} style={st}>{check}</button>
    : <span className="sm" data-s={s} role="img" aria-label={label ?? MARK_LABEL[s]} title={title} style={st}>{check}</span>;
}
