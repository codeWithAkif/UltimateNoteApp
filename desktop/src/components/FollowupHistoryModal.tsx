import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Pencil, Trash2, Paperclip, Check, FileText, Download, Plus } from 'lucide-react';
import { platform } from '../services/platform';
import { shrinkImage, blobToDataUrl } from '../services/imageShrink';
import { isImagePath, validateFile, safeFileName, attachmentPath, MAX_ATTACHMENT_BYTES } from '../services/taskAttachments';
import {
  type Followup, type LogAttachment, addLog, editLog, deleteLog, attachToLog, detachFromLog, followAttachDir, isFollowAttachPath
} from '../services/assistant/followups';

// Bir işin geçmişi: sayfanın ortasında açılan dikey zaman çizelgesi. En yeni kayıt (işin son durumu) en üstte, eskiler aşağıya doğru.
// Her kayda belge eklenebilir/indirilebilir; kayıt metni ve zamanı düzeltilebilir, kayıt silinebilir.
// Dosyalar notlar kasasında "Ekler/takip/<iş>/" altında durur (görev ekleriyle aynı yol: kasayla birlikte senkronlanır).

const border = '1px solid var(--border-color)';
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', background: 'var(--bg-hover)', border, color: 'var(--text-primary)', borderRadius: 8, padding: '5px 10px', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' };
const btnP: React.CSSProperties = { ...btn, background: 'var(--accent-color)', border: '1px solid var(--accent-color)', color: 'var(--on-accent)' };
const btnI: React.CSSProperties = { ...btn, padding: '5px 7px', background: 'transparent', border: '1px solid transparent', color: 'var(--text-muted)' };
const inp: React.CSSProperties = { background: 'var(--bg-secondary)', border, color: 'var(--text-primary)', borderRadius: 8, padding: '7px 9px', fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box', minWidth: 0 };

const whenLabel = (t: string): string => {
  const d = t.slice(0, 10), hm = t.slice(11, 16);
  const day = new Date(d + 'T00:00:00');
  const dl = isNaN(day.getTime()) ? d : day.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'short' });
  return hm ? `${dl} · ${hm}` : dl;
};

// Seçilen dosyaları kasaya yazar; geçersiz olanlar atlanır, nedenleri döner (kullanıcıya gösterilir).
async function storeFiles(followId: string, files: File[]): Promise<{ ek: LogAttachment[]; problems: string[] }> {
  const ek: LogAttachment[] = [], problems: string[] = [];
  const folder = followAttachDir(followId), now = Date.now();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const bad = validateFile(f.name, f.size);
    if (bad) { problems.push(bad); continue; }
    try {
      const blob = await shrinkImage(f);
      const path = attachmentPath(folder, f.name, now + i);
      await platform.writeNote(path, await blobToDataUrl(blob));
      ek.push({ name: safeFileName(f.name), path });
    } catch (e: any) { problems.push(`"${f.name}" yazılamadı: ${String(e?.message || e)}`); }
  }
  return { ek, problems };
}

export default function FollowupHistoryModal({ items, followId, onChange, onClose }: {
  items: Followup[]; followId: string; onChange: (next: Followup[]) => void; onClose: () => void;
}) {
  const f = items.find(x => x.id === followId);
  // Dosya yazılırken (await) liste değişmiş olabilir: kayıt anında en güncel liste kullanılır.
  const itemsRef = useRef(items); itemsRef.current = items;
  const [text, setText] = useState('');
  const [pending, setPending] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [eText, setEText] = useState('');
  const [eDate, setEDate] = useState('');
  const [eTime, setETime] = useState('');
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [big, setBig] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const fileNew = useRef<HTMLInputElement>(null);
  const fileFor = useRef<HTMLInputElement>(null);
  const attachIdx = useRef<number>(-1);

  const stateRef = useRef({ big, editIdx }); stateRef.current = { big, editIdx };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      // Önce açık olan en iç katman kapanır: büyük resim, sonra düzenleme, en son pencere.
      if (stateRef.current.big) setBig(null); else if (stateRef.current.editIdx !== null) setEditIdx(null); else onClose();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);

  // Ctrl+V: panodaki dosya/resim yeni kaydın belgelerine eklenir.
  useEffect(() => {
    const h = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files || []);
      if (files.length) { e.preventDefault(); setPending(p => [...p, ...files]); }
    };
    document.addEventListener('paste', h);
    return () => document.removeEventListener('paste', h);
  }, []);

  // Resim belgelerinin küçük önizlemeleri (en çok 12).
  const log = f?.log || [];
  const imgPaths = log.flatMap(e => (e.ek || []).map(a => a.path)).filter(isImagePath);
  useEffect(() => {
    let alive = true;
    imgPaths.filter(pth => previews[pth] === undefined).slice(0, 12).forEach(pth => {
      platform.readMedia(pth).then(d => { if (alive) setPreviews(p => ({ ...p, [pth]: d || '' })); }).catch(() => { if (alive) setPreviews(p => ({ ...p, [pth]: '' })); });
    });
    return () => { alive = false; };
  }, [imgPaths.join('|')]);

  if (!f) { return null; }

  const download = async (a: LogAttachment) => {
    try {
      const d = await platform.readMedia(a.path);
      if (!d) { setError('Dosya okunamadı (henüz senkronize olmamış olabilir).'); return; }
      const link = document.createElement('a');
      link.href = d; link.download = a.name; link.click();
    } catch (e: any) { setError(String(e?.message || e)); }
  };

  const addNew = async () => {
    if (busy || (!text.trim() && pending.length === 0)) return;
    setBusy(true); setError('');
    try {
      const { ek, problems } = await storeFiles(f.id, pending);
      if (problems.length) setError(problems.join(' '));
      if (!text.trim() && ek.length === 0) return; // tüm dosyalar geçersizdi, kayıt açılmaz
      onChange(addLog(itemsRef.current, f.id, text, new Date(), undefined, ek));
      setText(''); setPending([]);
    } finally { setBusy(false); }
  };

  const addFilesTo = async (idx: number, files: File[]) => {
    if (!files.length) return;
    setBusy(true); setError('');
    try {
      const { ek, problems } = await storeFiles(f.id, files);
      setError(problems.join(' '));
      if (ek.length) onChange(attachToLog(itemsRef.current, f.id, idx, ek));
    } finally { setBusy(false); }
  };

  const removeFile = async (idx: number, a: LogAttachment) => {
    if (!window.confirm(`"${a.name}" belgesi kaldırılsın mı? Dosya da silinir.`)) return;
    onChange(detachFromLog(itemsRef.current, f.id, idx, a.path));
    if (isFollowAttachPath(a.path)) await platform.deletePath(a.path).catch(() => undefined);
  };

  const removeEntry = async (idx: number) => {
    const e = log[idx]; if (!e) return;
    const n = (e.ek || []).length;
    if (!window.confirm(`Bu kayıt silinsin mi?\n\n"${e.text}"${n ? `\n\nEkli ${n} belge de silinir.` : ''}\n\nBu işlem geri alınamaz.`)) return;
    onChange(deleteLog(itemsRef.current, f.id, idx));
    if (editIdx === idx) setEditIdx(null);
    await Promise.all((e.ek || []).filter(a => isFollowAttachPath(a.path)).map(a => platform.deletePath(a.path).catch(() => undefined)));
  };

  const startEdit = (idx: number) => {
    const e = log[idx]; if (!e) return;
    setEditIdx(idx); setEText(e.text); setEDate(e.t.slice(0, 10)); setETime(e.t.slice(11, 16));
  };
  const saveEdit = () => {
    if (editIdx === null || !eText.trim() || !eDate) return;
    onChange(editLog(itemsRef.current, f.id, editIdx, { text: eText, t: eTime ? `${eDate} ${eTime}` : eDate }));
    setEditIdx(null);
  };

  const sub = [f.kim, f.proje, f.neden].filter(Boolean).join(' · ');
  const last = log.length - 1;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="İşin geçmişi" data-agent-ignore="1" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 2147483000, background: 'rgba(var(--sh-rgb), 0.6)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()}
        onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); const fl = Array.from(e.dataTransfer.files); setPending(p => [...p, ...fl]); }}
        style={{ width: 'min(680px, 100%)', maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box', background: 'var(--bg-secondary)', border, borderRadius: 16, padding: '22px 24px', color: 'var(--text-primary)', boxShadow: '0 24px 60px rgba(var(--sh-rgb), 0.5)', outline: over ? '2px dashed var(--accent-color)' : 'none' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Geçmiş</div>
            <div style={{ fontSize: 22, fontWeight: 700, overflowWrap: 'anywhere' }}>{f.baslik}</div>
            {sub && <div style={{ fontSize: 13.5, color: 'var(--text-muted)', marginTop: 2 }}>{sub}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Kapat" style={{ ...btn, padding: '6px 9px' }}><X size={16} /></button>
        </div>

        {/* Yeni kayıt: not ve/veya belge */}
        <div style={{ marginTop: 16, padding: 12, borderRadius: 12, background: 'var(--bg-tertiary)', border }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input style={{ ...inp, flex: '1 1 220px' }} value={text} onChange={e => setText(e.target.value)} placeholder="Yeni kayıt: ne oldu?" aria-label="Yeni kayıt"
              onKeyDown={e => { if (e.key === 'Enter') void addNew(); }} />
            <button type="button" style={btn} onClick={() => fileNew.current?.click()}><Paperclip size={14} /> Belge</button>
            <button type="button" style={{ ...btnP, opacity: busy || (!text.trim() && pending.length === 0) ? 0.6 : 1 }} disabled={busy || (!text.trim() && pending.length === 0)} onClick={() => void addNew()}><Plus size={14} /> {busy ? 'Ekleniyor…' : 'Ekle'}</button>
          </div>
          {pending.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {pending.map((p, i) => (
                <span key={i} style={{ ...btn, cursor: 'default', fontSize: 12 }}><FileText size={12} /> {p.name}
                  <button type="button" aria-label="Çıkar" onClick={() => setPending(prev => prev.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0, display: 'inline-flex' }}><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>Belgeyi sürükleyip bırakabilir ya da Ctrl+V ile yapıştırabilirsiniz (en çok {MAX_ATTACHMENT_BYTES / 1048576} MB; çalıştırılabilir dosyalar eklenemez).</div>
          <input ref={fileNew} type="file" multiple style={{ display: 'none' }} onChange={e => { const fl = Array.from(e.target.files || []); e.target.value = ''; setPending(p => [...p, ...fl]); }} />
          <input ref={fileFor} type="file" multiple style={{ display: 'none' }} onChange={e => { const fl = Array.from(e.target.files || []); e.target.value = ''; void addFilesTo(attachIdx.current, fl); }} />
        </div>
        {error && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--danger-color)', overflowWrap: 'anywhere' }}>{error}</div>}

        {/* Zaman çizelgesi: en yeni üstte */}
        {log.length === 0
          ? <div style={{ marginTop: 18, fontSize: 14, color: 'var(--text-muted)' }}>Bu işte henüz kayıt yok.</div>
          : (
            <div style={{ position: 'relative', marginTop: 20, paddingLeft: 30 }}>
              <div style={{ position: 'absolute', left: 8, top: 8, bottom: 8, width: 2, background: 'var(--border-color)' }} />
              {[...log].reverse().map((e, di) => {
                const idx = last - di, isLast = di === 0, editing = editIdx === idx;
                return (
                  <div key={idx + e.t} style={{ position: 'relative', marginBottom: 14 }}>
                    <span style={{ position: 'absolute', left: -29, top: 10, width: 16, height: 16, borderRadius: '50%', boxSizing: 'border-box', background: isLast ? 'var(--accent-color)' : 'var(--bg-secondary)', border: `3px solid ${isLast ? 'var(--accent-color)' : 'var(--text-muted)'}`, boxShadow: isLast ? '0 0 0 4px rgba(var(--sh-rgb), 0.18)' : 'none' }} />
                    <div style={{ padding: '10px 12px', borderRadius: 12, background: 'var(--bg-tertiary)', border, borderLeft: `4px solid ${isLast ? 'var(--accent-color)' : 'var(--border-color)'}` }}>
                      {editing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <input autoFocus style={{ ...inp, width: '100%' }} value={eText} onChange={ev => setEText(ev.target.value)} aria-label="Kayıt metni"
                            onKeyDown={ev => { if (ev.key === 'Enter') saveEdit(); }} />
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                            <input type="date" style={inp} value={eDate} onChange={ev => setEDate(ev.target.value)} aria-label="Tarih" />
                            <input type="time" style={inp} value={eTime} onChange={ev => setETime(ev.target.value)} aria-label="Saat" />
                            <span style={{ flex: 1 }} />
                            <button type="button" style={btn} onClick={() => setEditIdx(null)}>İptal</button>
                            <button type="button" style={{ ...btnP, opacity: eText.trim() && eDate ? 1 : 0.6 }} disabled={!eText.trim() || !eDate} onClick={saveEdit}><Check size={13} /> Kaydet</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', flex: 1 }}>{whenLabel(e.t)}{isLast && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--accent-color)' }}>son durum</span>}</div>
                            <button type="button" style={btnI} title="Belge ekle" aria-label="Belge ekle" onClick={() => { attachIdx.current = idx; fileFor.current?.click(); }}><Paperclip size={14} /></button>
                            <button type="button" style={btnI} title="Düzenle" aria-label="Düzenle" onClick={() => startEdit(idx)}><Pencil size={14} /></button>
                            <button type="button" style={btnI} title="Kaydı sil" aria-label="Kaydı sil" onClick={() => void removeEntry(idx)}><Trash2 size={14} /></button>
                          </div>
                          <div style={{ fontSize: 16, lineHeight: 1.4, marginTop: 2, overflowWrap: 'anywhere' }}>{e.text}</div>
                          {(e.ek || []).length > 0 && (
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                              {(e.ek || []).map(a => (
                                <div key={a.path} style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-secondary)', border, borderRadius: 8, padding: '5px 8px', maxWidth: '100%' }}>
                                  {isImagePath(a.path) && previews[a.path]
                                    ? <img src={previews[a.path]} alt={a.name} onClick={() => setBig(previews[a.path])} style={{ width: 48, height: 36, objectFit: 'cover', borderRadius: 5, cursor: 'zoom-in', flex: 'none' }} />
                                    : <FileText size={18} style={{ color: 'var(--text-muted)', flex: 'none' }} />}
                                  <span style={{ fontSize: 12.5, overflowWrap: 'anywhere', minWidth: 0 }}>{a.name}</span>
                                  <button type="button" style={{ ...btn, padding: '3px 8px', fontSize: 12 }} onClick={() => void download(a)} title="Bilgisayara indir"><Download size={12} /> İndir</button>
                                  <button type="button" style={btnI} title="Belgeyi kaldır" aria-label="Belgeyi kaldır" onClick={() => void removeFile(idx, a)}><X size={13} /></button>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" onClick={onClose} style={{ ...btnP, fontSize: 14, padding: '8px 20px' }}>Kapat</button>
        </div>
      </div>
      {big && (
        <div onClick={e => { e.stopPropagation(); setBig(null); }} style={{ position: 'fixed', inset: 0, background: 'rgba(var(--sh-rgb), 0.85)', display: 'grid', placeItems: 'center', cursor: 'zoom-out', padding: 16 }}>
          <img src={big} alt="Belge" style={{ maxWidth: '96vw', maxHeight: '92vh', borderRadius: 8 }} />
        </div>
      )}
    </div>,
    document.body
  );
}
