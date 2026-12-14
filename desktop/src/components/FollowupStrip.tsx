import React from 'react';
import { Bell } from 'lucide-react';
import { type Followup, checksInRange, classify, isOpen, ymd } from '../services/assistant/followups';

// Takvim üstünde ince şerit: görünen aralıkta kontrol günü olan takip işleri ve geciken sayısı. Tıklayınca Asistan > Takip açılır.
const dayLabel = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });

export default function FollowupStrip({ items, from, to }: { items: Followup[]; from: string; to: string }) {
  const today = ymd(new Date());
  const inRange = checksInRange(items, from, to);
  const overdue = items.filter(f => isOpen(f) && classify(f, today).tone === 'gecikti' && !inRange.includes(f)).length;
  if (!inRange.length && !overdue) return null;
  const open = () => window.dispatchEvent(new CustomEvent('open-takip'));
  const chip: React.CSSProperties = { cursor: 'pointer', border: '1px solid var(--border-color)', background: 'var(--bg-tertiary)', color: 'var(--text-primary)', borderRadius: 999, padding: '2px 10px', fontSize: 12, fontFamily: 'inherit', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
  return (
    <div role="region" aria-label="Takip edilen işler" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '6px 12px', margin: '0 0 6px', border: '1px solid var(--border-color)', borderRadius: 10, background: 'rgba(var(--accent-rgb), 0.06)', fontSize: 12, color: 'var(--text-secondary)' }}>
      <Bell size={13} aria-hidden="true" /> <b style={{ color: 'var(--text-primary)' }}>Takip</b>
      {inRange.slice(0, 4).map(f => {
        const late = classify(f, today).tone === 'gecikti';
        return <button key={f.id} type="button" style={{ ...chip, borderColor: late ? 'var(--danger-color)' : 'var(--border-color)' }} onClick={open} title={`${f.baslik}${f.kim ? ' · ' + f.kim : ''}`}>{dayLabel(f.kontrol || '')} · {[f.kim, f.baslik].filter(Boolean).join(': ')}</button>;
      })}
      {inRange.length > 4 && <button type="button" style={chip} onClick={open}>+{inRange.length - 4}</button>}
      {overdue > 0 && <button type="button" style={{ ...chip, color: 'var(--danger-color)', borderColor: 'var(--danger-color)' }} onClick={open}>{overdue} geciken</button>}
    </div>
  );
}
