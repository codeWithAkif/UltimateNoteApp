import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { parseQuick, NEDENLER } from '../services/assistant/followups';

// Hızlı takip ekleme (Ctrl+Shift+B, her ekranda): tek satır yaz, Enter'a bas. "Ahmet'ten teklif onayı, perşembe" gibi cümleden kimden/ne zaman çıkarılır.
// Proje bağlantısı isteğe bağlıdır. Esc kapatır.

const border = '1px solid var(--border-color)';
const inp: React.CSSProperties = { background: 'var(--bg-secondary)', border, color: 'var(--text-primary)', borderRadius: 8, padding: '8px 10px', fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' };
const dayLabel = (s?: string) => { const d = s ? new Date(s + 'T00:00:00') : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }) : ''; };

export default function FollowupQuickAdd({ preset, projects, onSave, onClose }: {
  preset?: { baslik?: string; proje?: string } | null; projects: string[];
  onSave: (v: { baslik: string; kim?: string; proje?: string; neden?: string; kontrol?: string }) => Promise<void> | void; onClose: () => void;
}) {
  const [text, setText] = useState(preset?.baslik || '');
  const [proje, setProje] = useState(preset?.proje || '');
  const [neden, setNeden] = useState('');
  const [kontrol, setKontrol] = useState('');
  const [done, setDone] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const pq = useMemo(() => parseQuick(text), [text]);
  const submit = async () => {
    if (!pq.baslik.trim()) return;
    await onSave({ baslik: pq.baslik, kim: pq.kim, proje: proje || undefined, neden: neden || undefined, kontrol: kontrol || pq.kontrol });
    setDone(true); setTimeout(onClose, 700);
  };
  return (
    <div role="dialog" aria-label="Hızlı takip ekle" data-agent-ignore="1" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 2147483000, background: 'rgba(var(--sh-rgb), 0.5)', display: 'grid', placeItems: 'start center', paddingTop: '14vh' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(560px, 92vw)', background: 'var(--bg-secondary)', border, borderRadius: 14, padding: 16, boxShadow: '0 20px 50px rgba(var(--sh-rgb), 0.5)', display: 'flex', flexDirection: 'column', gap: 10, color: 'var(--text-primary)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>Ne bekliyorsun?<span style={{ flex: 1 }} /><button type="button" onClick={onClose} aria-label="Kapat" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={16} /></button></div>
        <input ref={ref} style={inp} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void submit(); }} placeholder="Örn: Ahmet'ten teklif onayı, perşembe" aria-label="Takip edilecek iş" />
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)', minHeight: 18 }}>
          {text.trim() ? <>Anlaşılan: <b style={{ color: 'var(--text-primary)' }}>{pq.baslik}</b>{pq.kim ? ` · kimden: ${pq.kim}` : ''}{(kontrol || pq.kontrol) ? ` · kontrol: ${dayLabel(kontrol || pq.kontrol)}` : ' · kontrol tarihi yok (raporda yalnız bekleme süresi görünür)'}</> : 'Kim, ne ve ne zaman kontrol edeceğinizi yazın; tarih sözcükleri (yarın, perşembe, 3 gün sonra, 20.12) otomatik ayrılır.'}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input style={{ ...inp, flex: '1 1 150px', fontSize: 13 }} list="follow-quick-projects" value={proje} placeholder="Proje (isteğe bağlı)" onChange={e => setProje(e.target.value)} aria-label="Proje" />
          <datalist id="follow-quick-projects">{projects.map(n => <option key={n} value={n} />)}</datalist>
          <select style={{ ...inp, fontSize: 13 }} value={neden} onChange={e => setNeden(e.target.value)} aria-label="Neden"><option value="">Neden</option>{NEDENLER.map(n => <option key={n} value={n}>{n}</option>)}</select>
          <input style={{ ...inp, fontSize: 13 }} type="date" value={kontrol} onChange={e => setKontrol(e.target.value)} aria-label="Kontrol tarihi" />
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" onClick={() => void submit()} disabled={!pq.baslik.trim() || done} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--accent-color)', color: 'var(--on-accent)', border: 'none', borderRadius: 8, padding: '8px 14px', fontWeight: 600, cursor: 'pointer', opacity: pq.baslik.trim() ? 1 : 0.5 }}><Plus size={14} /> Takibe al</button>
          {done && <span style={{ color: 'var(--success-color)', fontSize: 13 }}>Eklendi ✓</span>}
          <span style={{ flex: 1 }} /><span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Enter: ekle · Esc: kapat</span>
        </div>
      </div>
    </div>
  );
}
