import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import FollowupHistoryModal from './FollowupHistoryModal';
import { Check, Plus, X, Pencil, Bell, RotateCcw, ChevronDown, ChevronRight } from 'lucide-react';
import {
  type Followup, type Report, NEDENLER, ymd, addDays, isOpen, classify, daysWaiting, addFollowup, patchFollowup, closeFollowup, reopenFollowup, addLog, latestStatus, postpone, parseQuick, buildWeekly, fold, type Tone,
} from '../services/assistant/followups';

// Asistan > Takip sekmesi. Bekleyen işler (müşteri dönüşü, onay, başkasının işi…) tek yerde: süreye / müşteriye / projeye göre görünüm, tek satırlık hızlı ekleme,
// sabah raporu, işin günlüğü (durum notları ve geçmişi). Tüm değişiklikler `onChange` ile Sistem/Takip.md'ye yazılır (üst bileşen).

const border = '1px solid var(--border-color)';
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', background: 'var(--bg-hover)', border, color: 'var(--text-primary)', borderRadius: 8, padding: '4px 9px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' };
const btnP: React.CSSProperties = { ...btn, background: 'var(--accent-color)', border: '1px solid var(--accent-color)', color: 'var(--on-accent)' };
const inp: React.CSSProperties = { background: 'var(--bg-secondary)', border, color: 'var(--text-primary)', borderRadius: 8, padding: '6px 8px', fontSize: 12.5, fontFamily: 'inherit', boxSizing: 'border-box' };
const card: React.CSSProperties = { background: 'var(--bg-tertiary)', border, borderRadius: 10, padding: '8px 10px', fontSize: 12.5, lineHeight: 1.45 };
const lab: React.CSSProperties = { fontSize: 11.5, color: 'var(--text-muted)' };
const TONE_COLOR: Record<Tone, string> = { gecikti: 'var(--danger-color)', bugun: 'var(--warning-color)', yakinda: 'var(--accent-color)', bekliyor: 'var(--text-muted)' };
const TONE_ORDER: Record<Tone, number> = { gecikti: 0, bugun: 1, yakinda: 2, bekliyor: 3 };
const TONE_TITLE: Record<Tone, string> = { gecikti: 'Geciken', bugun: 'Bugün kontrol', yakinda: 'Yakında', bekliyor: 'Bekleyen' };
const whenLabel = (t: string): string => { const d = t.slice(0, 10), hm = t.slice(11, 16); const day = new Date(d + 'T00:00:00'); const dl = isNaN(day.getTime()) ? d : day.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }); return hm ? `${dl} ${hm}` : dl; };
const dayLabel = (s?: string) => { const d = s ? new Date(s + 'T00:00:00') : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }) : ''; };

export interface FollowSettings { time: string; onlyDue: boolean }
interface Props {
  items: Followup[]; projects: string[]; clients: Map<string, string>;
  report: Report | null; onCloseReport: () => void; onShowReport: () => void;
  settings: FollowSettings; onSettings: (s: FollowSettings) => void;
  onChange: (next: Followup[]) => void;
  /** Dışarıdan (kısayol, "takibe al") açılan form için ön değerler */
  preset?: { baslik?: string; proje?: string } | null;
}
type Mode = 'sure' | 'musteri' | 'proje';
interface Form { baslik: string; kim: string; proje: string; neden: string; kontrol: string }

export default function FollowupsPanel(p: Props) {
  const today = ymd(new Date());
  const [text, setText] = useState(p.preset?.baslik || '');
  const [adv, setAdv] = useState(!!p.preset?.proje);
  const [extra, setExtra] = useState<{ proje: string; neden: string; kontrol: string }>({ proje: p.preset?.proje || '', neden: '', kontrol: '' });
  const [mode, setMode] = useState<Mode>(() => { try { const v = localStorage.getItem('followup_mode_v1'); return v === 'musteri' || v === 'proje' ? v : 'sure'; } catch { return 'sure'; } });
  const [edit, setEdit] = useState<string | null>(null);
  const [form, setForm] = useState<Form>({ baslik: '', kim: '', proje: '', neden: '', kontrol: '' });
  const [showClosed, setShowClosed] = useState(false);
  const [showWeekly, setShowWeekly] = useState(false);
  // Durum notu (günlük) formu: hangi işte açık, metni ve isteğe bağlı yeni kontrol tarihi; geçmişi açık olan işler
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteDate, setNoteDate] = useState('');
  // Geçmiş penceresi: hangi işin geçmişi açık (sayfanın ortasında zaman çizelgesi)
  const [histFor, setHistFor] = useState<string | null>(null);
  const [showSet, setShowSet] = useState(false);
  const chooseMode = (m: Mode) => { setMode(m); try { localStorage.setItem('followup_mode_v1', m); } catch { /* yoksay */ } };

  const open = useMemo(() => p.items.filter(isOpen), [p.items]);
  const closed = useMemo(() => p.items.filter(f => !isOpen(f) && f.kapandi && f.kapandi >= addDays(today, -14)).sort((a, b) => (b.kapandi || '').localeCompare(a.kapandi || '')), [p.items, today]);
  const pq = useMemo(() => parseQuick(text), [text]);
  const clientOf = (f: Followup) => (f.proje && p.clients.get(fold(f.proje))) || '';
  const weekly = useMemo(() => buildWeekly(p.items, new Date()), [p.items]);

  // Kapatılan kategoriler (akordiyon). Görünüme göre ayrı tutulur ve hatırlanır: her açılışta yeniden kapatmak gerekmesin.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => { try { return new Set<string>(JSON.parse(localStorage.getItem('followup_collapsed_v1') || '[]')); } catch { return new Set(); } });
  const toggleGroup = (id: string) => setCollapsed(prev => {
    const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id);
    try { localStorage.setItem('followup_collapsed_v1', JSON.stringify([...n])); } catch { /* yoksay */ }
    return n;
  });

  const sortRows = (rows: Followup[]) => [...rows].sort((a, b) => { const ca = classify(a, today), cb = classify(b, today); return TONE_ORDER[ca.tone] - TONE_ORDER[cb.tone] || cb.late - ca.late || daysWaiting(b, today) - daysWaiting(a, today); });
  const groups: { key: string; title: string; rows: Followup[] }[] = useMemo(() => {
    if (mode === 'sure') {
      const by = new Map<Tone, Followup[]>();
      for (const f of sortRows(open)) { const t = classify(f, today).tone; by.set(t, [...(by.get(t) || []), f]); }
      return (['gecikti', 'bugun', 'yakinda', 'bekliyor'] as Tone[]).filter(t => by.has(t)).map(t => ({ key: t, title: TONE_TITLE[t], rows: by.get(t)! }));
    }
    const by = new Map<string, Followup[]>();
    for (const f of open) { const k = mode === 'musteri' ? (clientOf(f) || f.kim || 'Belirtilmemiş') : (f.proje || 'Projesiz'); by.set(k, [...(by.get(k) || []), f]); }
    return [...by.entries()].map(([k, rows]) => ({ key: k, title: k, rows: sortRows(rows) })).sort((a, b) => a.title.localeCompare(b.title, 'tr'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, today, p.clients]);

  const add = () => {
    const b = pq.baslik.trim(); if (!b) return;
    p.onChange(addFollowup(p.items, { baslik: b, kim: pq.kim, proje: extra.proje, neden: extra.neden, kontrol: extra.kontrol || pq.kontrol }));
    setText(''); setExtra({ proje: '', neden: '', kontrol: '' });
  };
  const startEdit = (f: Followup) => { setEdit(f.id); setForm({ baslik: f.baslik, kim: f.kim || '', proje: f.proje || '', neden: f.neden || '', kontrol: f.kontrol || '' }); };
  const saveEdit = () => { if (!edit || !form.baslik.trim()) return; p.onChange(patchFollowup(p.items, edit, { baslik: form.baslik.trim(), kim: form.kim.trim() || undefined, proje: form.proje.trim() || undefined, neden: form.neden || undefined, kontrol: form.kontrol || undefined })); setEdit(null); };

  const saveNote = () => {
    if (!noteFor || !noteText.trim()) return;
    p.onChange(addLog(p.items, noteFor, noteText, new Date(), noteDate || undefined));
    setNoteFor(null); setNoteText(''); setNoteDate('');
  };

  // Bileşen değil işlev: iç bileşen her çizimde yeniden oluşup düzenleme kutularının odağını kaybettirirdi
  const renderRow = (f: Followup) => {
    const c = classify(f, today), w = daysWaiting(f, today);
    if (edit === f.id) return (
      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <input style={inp} value={form.baslik} onChange={e => setForm({ ...form, baslik: e.target.value })} aria-label="Başlık" />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <input style={{ ...inp, flex: '1 1 110px' }} value={form.kim} placeholder="Kimden / neyden" onChange={e => setForm({ ...form, kim: e.target.value })} aria-label="Kimden" />
          <input style={{ ...inp, flex: '1 1 110px' }} list="follow-projects" value={form.proje} placeholder="Proje (isteğe bağlı)" onChange={e => setForm({ ...form, proje: e.target.value })} aria-label="Proje" />
          <select style={inp} value={form.neden} onChange={e => setForm({ ...form, neden: e.target.value })} aria-label="Neden"><option value="">Neden</option>{form.neden && !(NEDENLER as readonly string[]).includes(form.neden) && <option value={form.neden}>{form.neden}</option>}{NEDENLER.map(n => <option key={n} value={n}>{n}</option>)}</select>
          <input style={inp} type="date" value={form.kontrol} onChange={e => setForm({ ...form, kontrol: e.target.value })} aria-label="Kontrol tarihi" />
        </div>
        <div style={{ display: 'flex', gap: 6 }}><button type="button" style={btnP} onClick={saveEdit}><Check size={13} /> Kaydet</button><button type="button" style={btn} onClick={() => setEdit(null)}>İptal</button></div>
      </div>
    );
    const meta = [f.kim, f.proje, clientOf(f) && clientOf(f) !== f.kim ? clientOf(f) : '', f.neden].filter(Boolean).join(' · ');
    const son = latestStatus(f);
    const noting = noteFor === f.id;
    return (
      <div style={{ ...card, display: 'flex', gap: 9, alignItems: 'flex-start', borderLeft: `3px solid ${TONE_COLOR[c.tone]}` }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{f.baslik}</div>
          {son && <div style={{ marginTop: 2, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>↳ {son.text}<span style={lab}> · {whenLabel(son.t)}</span></div>}
          <div style={lab}>{meta ? meta + ' · ' : ''}{w} gündür takipte{f.kontrol ? ` · kontrol ${dayLabel(f.kontrol)}${c.tone === 'gecikti' ? ` (${c.late} gün gecikti)` : ''}` : c.tone === 'gecikti' ? ' · uzun süredir hareket yok' : ''}</div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
            <button type="button" style={btnP} onClick={() => { setNoteFor(noting ? null : f.id); setNoteText(''); setNoteDate(''); }} title="İşin son durumunu yaz (geçmişe eklenir)"><Plus size={13} /> Durum ekle</button>
            <button type="button" style={btn} onClick={() => p.onChange(closeFollowup(p.items, f.id, 'geldi', today))} title="İş bitti: kapat"><Check size={13} /> Bitti</button>
            <select style={{ ...btn, paddingRight: 4 }} value="" aria-label="Ertele" onChange={e => { const n = Number(e.target.value); if (n) p.onChange(postpone(p.items, f.id, n, today)); }}>
              <option value="">Ertele…</option><option value="1">Yarın</option><option value="3">3 gün</option><option value="7">1 hafta</option><option value="14">2 hafta</option>
            </select>
            {f.log.length > 0 && <button type="button" style={btn} onClick={() => setHistFor(f.id)}>Geçmiş ({f.log.length})</button>}
            <button type="button" style={btn} onClick={() => startEdit(f)} aria-label="Düzenle"><Pencil size={12} /></button>
            <button type="button" style={btn} onClick={() => p.onChange(closeFollowup(p.items, f.id, 'vazgecildi', today))} title="Vazgeçildi: listeden kalkar" aria-label="Vazgeç"><X size={12} /> Vazgeç</button>
          </div>
          {noting && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              <input autoFocus style={inp} value={noteText} onChange={e => setNoteText(e.target.value)} placeholder="Ne oldu? Örn: Yetki geldi, incelemeye başladım" aria-label="Durum notu"
                onKeyDown={e => { if (e.key === 'Enter') saveNote(); else if (e.key === 'Escape') { e.stopPropagation(); setNoteFor(null); } }} />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <label style={{ ...lab, display: 'flex', alignItems: 'center', gap: 6 }}>Yeni kontrol tarihi <input type="date" style={inp} value={noteDate} onChange={e => setNoteDate(e.target.value)} aria-label="Yeni kontrol tarihi" /></label>
                <button type="button" style={btnP} onClick={saveNote} disabled={!noteText.trim()}><Check size={13} /> Kaydet</button>
                <button type="button" style={btn} onClick={() => setNoteFor(null)}>İptal</button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <datalist id="follow-projects">{p.projects.map(n => <option key={n} value={n} />)}</datalist>

      {p.report && (
        <div style={{ ...card, borderColor: 'var(--accent-color)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}><Bell size={14} /> Bugünün takip raporu<span style={{ flex: 1 }} /><button type="button" style={{ ...btn, padding: '2px 6px' }} onClick={p.onCloseReport} aria-label="Raporu kapat"><X size={12} /></button></div>
          <div style={lab}>{p.report.open} iş bekliyor{p.report.counts.gecikti ? ` · ${p.report.counts.gecikti} gecikmiş` : ''}{p.report.counts.bugun ? ` · ${p.report.counts.bugun} bugün kontrol` : ''}</div>
          {p.report.sections.map(s => (
            <div key={s.key} style={{ marginTop: 6 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: s.key === 'gecikti' ? 'var(--danger-color)' : s.key === 'bugun' ? 'var(--warning-color)' : 'var(--accent-color)' }}>{s.baslik}</div>
              {s.rows.map(r => <div key={r.id} style={{ fontSize: 12.5 }}>• {r.baslik} <span style={lab}>({r.alt})</span></div>)}
            </div>
          ))}
          {p.report.haftalik && (
            <div style={{ marginTop: 8, paddingTop: 6, borderTop: border, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5 }}>Haftalık özet: <b>{p.report.haftalik.kapanan.length}</b> kapandı · <b>{p.report.haftalik.bekleyen}</b> bekliyor</span>
              <button type="button" style={btn} onClick={() => setShowWeekly(true)}>Büyük aç</button>
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <input style={{ ...inp, flex: 1 }} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} placeholder="Takip konusu. Örn: Ahmet'ten Api yetki dönüşü, perşembe" aria-label="Yeni takip" />
          <button type="button" style={btnP} onClick={add} disabled={!pq.baslik.trim()} aria-label="Ekle"><Plus size={14} /> Ekle</button>
        </div>
        {text.trim() && <div style={lab}>Anlaşılan: <b>{pq.baslik}</b>{pq.kim ? ` · kimden: ${pq.kim}` : ''}{(extra.kontrol || pq.kontrol) ? ` · kontrol: ${dayLabel(extra.kontrol || pq.kontrol)}` : ' · kontrol tarihi yok'}</div>}
        <button type="button" style={{ ...btn, alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--text-muted)', padding: 0 }} onClick={() => setAdv(v => !v)}>{adv ? '− Ayrıntıları gizle' : '+ Proje, neden ve tarih ekle'}</button>
        {adv && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <input style={{ ...inp, flex: '1 1 130px' }} list="follow-projects" value={extra.proje} placeholder="Proje (isteğe bağlı)" onChange={e => setExtra({ ...extra, proje: e.target.value })} aria-label="Proje" />
            <select style={inp} value={extra.neden} onChange={e => setExtra({ ...extra, neden: e.target.value })} aria-label="Neden"><option value="">Neden</option>{NEDENLER.map(n => <option key={n} value={n}>{n}</option>)}</select>
            <input style={inp} type="date" value={extra.kontrol} onChange={e => setExtra({ ...extra, kontrol: e.target.value })} aria-label="Kontrol tarihi" />
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
        {([['sure', 'Süreye göre'], ['musteri', 'Müşteri / kişi'], ['proje', 'Proje']] as [Mode, string][]).map(([m, t]) => (
          <button key={m} type="button" style={{ ...btn, ...(mode === m ? { background: 'rgba(var(--accent-rgb), 0.18)', borderColor: 'var(--accent-color)' } : null) }} onClick={() => chooseMode(m)} aria-pressed={mode === m}>{t}</button>
        ))}
        <span style={{ flex: 1 }} />
        <button type="button" style={btn} onClick={() => setShowWeekly(v => !v)}>Haftalık özet</button>
      </div>
      {histFor && <FollowupHistoryModal items={p.items} followId={histFor} onChange={p.onChange} onClose={() => setHistFor(null)} />}
      {showWeekly && <WeeklyModal w={weekly} open={open} today={today} onClose={() => setShowWeekly(false)} />}

      {open.length === 0 && <div style={{ ...card, color: 'var(--text-muted)' }}>Takipte iş yok. Bir konuyu yukarıya yazın (örn. müşteriden yetki dönüşü); ilerledikçe “Durum ekle” ile not düşersiniz, geçmişi saklanır ve sabah raporunda son durumuyla hatırlatılır.</div>}
      {/* Ayraç: üstteki görünüm düğmeleri ile listeyi birbirinden ayırır */}
      {groups.length > 0 && <div style={{ borderTop: border, marginTop: 6 }} />}
      {groups.map(g => {
        const id = `${mode}:${g.key}`, shut = collapsed.has(id);
        // Kapalı kategoride ivedi iş gözden kaçmasın: geciken ya da bugünkü iş varsa başlıkta renkli nokta durur.
        const urgent = g.rows.some(f => classify(f, today).tone === 'gecikti') ? TONE_COLOR.gecikti : g.rows.some(f => classify(f, today).tone === 'bugun') ? TONE_COLOR.bugun : '';
        return (
          <div key={g.key} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button type="button" onClick={() => toggleGroup(id)} aria-expanded={!shut}
              style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', background: 'transparent', border: 'none', borderBottom: border, padding: '8px 2px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: mode === 'sure' ? TONE_COLOR[g.key as Tone] : 'var(--text-secondary)' }}>
              {shut ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{g.title} · {g.rows.length}</span>
              {shut && urgent && <span aria-label="İvedi iş var" style={{ width: 8, height: 8, borderRadius: '50%', background: urgent, flex: 'none' }} />}
            </button>
            {!shut && (
              // İçteki kartlar girintili ve gölgeli: kategorinin altında, bir adım önde dururlar.
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginLeft: 7, paddingLeft: 12, borderLeft: '2px solid var(--border-color)', marginBottom: 4 }}>
                {g.rows.map(f => <div key={f.id} style={{ borderRadius: 10, boxShadow: '0 4px 14px rgba(var(--sh-rgb), 0.28)' }}>{renderRow(f)}</div>)}
              </div>
            )}
          </div>
        );
      })}

      {closed.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button type="button" style={{ ...btn, justifyContent: 'space-between' }} onClick={() => setShowClosed(v => !v)} aria-expanded={showClosed}><span>Son 14 günde kapananlar ({closed.length})</span><span>{showClosed ? '−' : '+'}</span></button>
          {showClosed && closed.map(f => (
            <div key={f.id} style={{ ...card, opacity: 0.85 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ textDecoration: 'line-through', overflowWrap: 'anywhere' }}>{f.baslik}</div><div style={lab}>{f.durum === 'geldi' ? 'bitti' : 'vazgeçildi'} · {dayLabel(f.kapandi)}{f.kim ? ` · ${f.kim}` : ''}</div></div>
                {f.log.length > 0 && <button type="button" style={btn} onClick={() => setHistFor(f.id)}>Geçmiş</button>}
                <button type="button" style={btn} onClick={() => p.onChange(reopenFollowup(p.items, f.id))}><RotateCcw size={12} /> Geri aç</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button type="button" style={{ ...btn, background: 'none', border: 'none', padding: 0, justifyContent: 'space-between' }} onClick={() => setShowSet(v => !v)} aria-expanded={showSet}><span>Sabah raporu ayarları</span><span>{showSet ? '−' : '+'}</span></button>
        {showSet && (
          <>
            <label style={{ ...lab, display: 'flex', alignItems: 'center', gap: 8 }}>Saat <input type="time" style={inp} value={p.settings.time} onChange={e => /^\d{2}:\d{2}$/.test(e.target.value) && p.onSettings({ ...p.settings, time: e.target.value })} aria-label="Rapor saati" /></label>
            <label style={{ ...lab, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={p.settings.onlyDue} onChange={e => p.onSettings({ ...p.settings, onlyDue: e.target.checked })} style={{ accentColor: 'var(--accent-color)' }} /> Yalnız kontrol günü gelen ya da geciken iş varsa rapor ver</label>
            <div style={lab}>Program kapalıyken açılışta (o gün rapor verilmediyse) hemen gösterilir. Masaüstünde bildirim yalnız program çalışırken gelir; telefonda aynı saate yerel bildirim kurulur. Pazartesi günleri haftalık özet de eklenir.</div>
            <button type="button" style={{ ...btn, alignSelf: 'flex-start' }} onClick={p.onShowReport}><Bell size={12} /> Raporu şimdi göster</button>
          </>
        )}
      </div>
    </div>
  );
}

// Bir işin geçmişi: en yeni kayıt üstte; her kayıt tarih-saat ve metin olarak ayrı satır.
// Haftalık özet: sayfanın ortasında büyük yazılı pencere. Her madde ayrı bir satır kartı (renkli sol şerit, ayrı boşluk) olduğundan tek tek ayırt edilir. Esc, dışarı tıklama ya da Kapat ile kapanır.
function WeeklyModal({ w, open, today, onClose }: { w: ReturnType<typeof buildWeekly>; open: Followup[]; today: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  const longest = [...open].sort((a, b) => daysWaiting(b, today) - daysWaiting(a, today)).slice(0, 8);
  const row = (color: string): React.CSSProperties => ({ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 10, background: 'var(--bg-tertiary)', border, borderLeft: `5px solid ${color}`, fontSize: 16, lineHeight: 1.35 });
  const sub: React.CSSProperties = { fontSize: 13.5, color: 'var(--text-muted)', marginTop: 2 };
  const head = (t: string, n: number): React.ReactNode => <div style={{ margin: '20px 0 8px', fontSize: 13, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>{t} <span style={{ color: 'var(--text-muted)' }}>· {n}</span></div>;
  const tile = (n: number, t: string, color: string) => (
    <div style={{ flex: '1 1 150px', padding: '12px 14px', borderRadius: 12, background: 'var(--bg-tertiary)', border, borderTop: `4px solid ${color}` }}>
      <div style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.1, color }}>{n}</div>
      <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 2 }}>{t}</div>
    </div>
  );
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Haftalık özet" data-agent-ignore="1" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 2147483000, background: 'rgba(var(--sh-rgb), 0.6)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(680px, 100%)', maxHeight: '88vh', overflowY: 'auto', boxSizing: 'border-box', background: 'var(--bg-secondary)', border, borderRadius: 16, padding: '22px 24px', color: 'var(--text-primary)', boxShadow: '0 24px 60px rgba(var(--sh-rgb), 0.5)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 24, fontWeight: 700 }}>Haftalık özet</div>
            <div style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 2 }}>{dayLabel(addDays(today, -7))} – {dayLabel(today)} · son 7 gün</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Kapat" style={{ ...btn, padding: '6px 9px' }}><X size={16} /></button>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
          {tile(w.kapanan.length, 'bitti', 'var(--success-color)')}
          {tile(w.vazgecilen, 'vazgeçildi', 'var(--text-muted)')}
          {tile(w.bekleyen, 'hâlâ bekliyor', 'var(--warning-color)')}
        </div>

        {head('Bu hafta kapananlar', w.kapanan.length)}
        {w.kapanan.length === 0
          ? <div style={{ ...row('var(--border-color)'), color: 'var(--text-muted)' }}>Bu hafta kapanan iş yok.</div>
          : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{w.kapanan.slice(0, 12).map(f => (
            <div key={f.id} style={row('var(--success-color)')}>
              <Check size={20} style={{ color: 'var(--success-color)', flex: 'none' }} />
              <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{f.baslik}</div><div style={sub}>{[f.kim, f.proje].filter(Boolean).join(' · ')}{f.kim || f.proje ? ' · ' : ''}{dayLabel(f.kapandi)} kapandı</div></div>
            </div>))}</div>}

        {head('En uzun süredir bekleyenler', longest.length)}
        {longest.length === 0
          ? <div style={{ ...row('var(--border-color)'), color: 'var(--text-muted)' }}>Bekleyen iş yok.</div>
          : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{longest.map(f => {
            const d = daysWaiting(f, today), color = d >= 7 ? 'var(--danger-color)' : d >= 3 ? 'var(--warning-color)' : 'var(--accent-color)';
            return (
              <div key={f.id} style={row(color)}>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{f.baslik}</div><div style={sub}>{[f.kim, f.proje, f.neden].filter(Boolean).join(' · ')}{f.kontrol ? `${f.kim || f.proje || f.neden ? ' · ' : ''}kontrol ${dayLabel(f.kontrol)}` : ''}</div></div>
                <div style={{ textAlign: 'right', flex: 'none' }}><div style={{ fontSize: 24, fontWeight: 700, lineHeight: 1, color }}>{d}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>gündür</div></div>
              </div>);
          })}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
          <button type="button" onClick={onClose} style={{ ...btnP, fontSize: 14, padding: '8px 20px' }}>Kapat</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
