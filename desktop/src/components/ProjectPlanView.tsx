import React, { useEffect, useMemo, useState } from 'react';
import { parsePlan, setTaskMarker, type PlanStatus, type PlanTask } from '../services/planParse';
import StatusMark, { MARK_COLORS } from './StatusMark';

// Yol haritası görünümü: proje notunun `##` başlıklarını evre kartlarına, görev satırlarını dört durumlu işaretlere çevirir (notun biçimi değişmez).
// Durumlar: bitti (yeşil, üstü çizili) · sırada (turuncu yarım dolu + rozet) · yapılacak (boş kutu) · beklemede (mor kesikli kutu, altta ayrı bölüm).
// İşarete tıklamak notun satırındaki işareti değiştirir: yapılacak → sırada → bitti → yapılacak.

const C = MARK_COLORS;
const NEXT: Record<PlanStatus, ' ' | '/' | 'x' | '~'> = { todo: '/', doing: 'x', done: ' ', wait: ' ' };

const CSS = `
.pp{max-width:980px;margin:0 auto;padding:6px 4px 40px;color:var(--text-primary)}
.pp h2{margin:0 0 4px;font-size:26px;letter-spacing:-.01em}
.pp-sub{color:var(--text-muted);font-size:14px;margin-bottom:14px}
.pp-bar{display:flex;height:10px;border-radius:6px;overflow:hidden;background:var(--bg-tertiary)}
.pp-bar i{display:block;height:100%}
.pp-leg{display:flex;flex-wrap:wrap;gap:6px 18px;margin:12px 0 18px;font-size:13px;color:var(--text-muted)}
.pp-leg span{display:inline-flex;align-items:center;gap:7px}.pp-leg b{width:11px;height:11px;border-radius:50%;display:inline-block}
.pp-card{border:1px solid var(--border-color);background:var(--bg-secondary);border-radius:12px;margin-bottom:12px;overflow:hidden}
.pp-head{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:14px 18px;background:none;border:none;color:inherit;font:inherit;cursor:pointer;text-align:left}
.pp-head:hover{background:var(--bg-hover)}
.pp-title{font-size:16px;font-weight:700}
.pp-cnt{font-size:13px;color:var(--text-muted);font-variant-numeric:tabular-nums}
.pp-card.full .pp-title{color:var(--text-secondary)}
.pp-list{padding:2px 18px 14px;display:flex;flex-direction:column;gap:2px}
.pp-row{display:flex;align-items:center;gap:12px;padding:6px 0;font-size:15px;line-height:1.4}
.pp-row.done .pp-t{text-decoration:line-through;color:var(--text-muted)}
.pp-t{flex:1;min-width:0;overflow-wrap:anywhere}
.pp-follow{flex:none;cursor:pointer;font:inherit;font-size:11.5px;padding:2px 10px;border-radius:999px;border:1px solid ${C.wait};background:transparent;color:${C.wait}}
.pp-follow:hover{background:rgba(var(--accent-rgb),.12)}
.pp-chip{flex:none;font-size:11.5px;padding:2px 10px;border-radius:999px;border:1px solid ${C.doing};color:${C.doing}}
.pp-sec{margin:26px 0 10px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:${C.wait};font-weight:700}
.pp-empty{padding:30px;text-align:center;color:var(--text-muted);border:1px dashed var(--border-color);border-radius:12px;font-size:14px;line-height:1.7}
.pp-wp{font-size:12.5px;color:var(--text-muted);margin:0 0 2px}
`;

const Icon: React.FC<{ s: PlanStatus; onClick?: () => void; label: string }> = ({ s, onClick, label }) => (
  <StatusMark s={s} size={24} onClick={onClick} label={label} title={onClick ? 'Durumu değiştir: yapılacak → sırada → bitti' : undefined} />
);

export default function ProjectPlanView({ name, content, onSaveNote, takipProje }: { name: string; content: string; onSaveNote?: (text: string) => Promise<void> | void; takipProje?: string }) {
  const [local, setLocal] = useState<string | null>(null); // kaydedilen metin not yenilenene kadar yerelde tutulur: tıklama anında görünür
  useEffect(() => { setLocal(null); }, [content]);
  const text = local ?? content;
  const plan = useMemo(() => parsePlan(text), [text]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const c = plan.counts, whole = c.total + c.wait || 1;
  const isOpen = (title: string, full: boolean) => (title in open ? open[title] : !full); // biten evreler varsayılan katlı
  const toggle = (t: PlanTask) => { if (!onSaveNote) return; const next = setTaskMarker(text, t.line, NEXT[t.status]); setLocal(next); void onSaveNote(next); };

  if (plan.phases.length === 0) {
    return (
      <div className="pp"><style>{CSS}</style>
        <h2>{plan.title || name}</h2>
        <div className="pp-empty">Bu notta henüz görev yok.<br />Başlıkların (<code>## Faz 1</code>) altına <code>- [ ] iş</code> satırları yazın: her başlık bir evre kartı olur.<br /><code>[/]</code> sırada · <code>[x]</code> bitti · <code>[~]</code> beklemede</div>
      </div>
    );
  }
  return (
    <div className="pp"><style>{CSS}</style>
      <h2>{plan.title || name}</h2>
      <div className="pp-sub">{plan.current ? <>sırada <b>{plan.current}</b> · </> : null}{c.done} / {c.total} iş bitti{c.wait ? ` · ${c.wait} beklemede` : ''}</div>
      <div className="pp-bar" role="img" aria-label={`${c.done} bitti, ${c.doing} sırada, ${c.todo} yapılacak, ${c.wait} beklemede`}>
        <i style={{ width: `${(c.done / whole) * 100}%`, background: C.done }} />
        <i style={{ width: `${(c.doing / whole) * 100}%`, background: C.doing }} />
        <i style={{ width: `${(c.wait / whole) * 100}%`, background: C.wait, opacity: 0.8 }} />
      </div>
      <div className="pp-leg">
        <span><b style={{ background: C.done }} />Bitti</span><span><b style={{ background: C.doing }} />Sırada</span>
        <span><b style={{ background: C.todo }} />Yapılacak</span><span><b style={{ background: C.wait }} />Beklemede</span>
      </div>

      {plan.phases.filter(p => !p.waiting).map(p => {
        const real = p.tasks.filter(t => t.status !== 'wait'), done = real.filter(t => t.status === 'done').length, full = real.length > 0 && done === real.length, show = isOpen(p.title, full);
        if (!real.length) return null;
        return (
          <div key={p.title} className={`pp-card${full ? ' full' : ''}`}>
            <button type="button" className="pp-head" onClick={() => setOpen(o => ({ ...o, [p.title]: !show }))} aria-expanded={show}>
              <span className="pp-title">{p.title}</span><span className="pp-cnt">{done}/{real.length}</span>
            </button>
            {show && (
              <div className="pp-list">
                {real.map(t => (
                  <div key={t.line} className={`pp-row ${t.status}`} style={{ paddingLeft: t.indent * 22 }}>
                    <Icon s={t.status} onClick={onSaveNote ? () => toggle(t) : undefined} label={`${t.text}: ${t.status === 'done' ? 'bitti' : t.status === 'doing' ? 'sırada' : 'yapılacak'}`} />
                    <span className="pp-t">{t.text}</span>
                    {t.status === 'doing' && <span className="pp-chip">sırada</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {plan.waiting.length > 0 && (
        <>
          <div className="pp-sec">Beklemeye aldıklarımız</div>
          <div className="pp-card">
            <div className="pp-head" style={{ cursor: 'default' }}><span className="pp-title">Şimdilik durdu</span><span className="pp-cnt">{plan.waiting.length}</span></div>
            <div className="pp-list">
              {plan.waiting.map(({ phase, task }) => (
                <div key={task.line} className="pp-row wait">
                  <Icon s="wait" onClick={onSaveNote ? () => toggle(task) : undefined} label={`${task.text}: beklemede`} />
                  <span className="pp-t">{task.text}{phase ? <span className="pp-wp"> · {phase}</span> : null}</span>
                  {takipProje && <button type="button" className="pp-follow" onClick={() => window.dispatchEvent(new CustomEvent('followup-quick-add', { detail: { baslik: task.text, proje: takipProje } }))} title="Asistan > Takip: sabah raporunda hatırlatılır">Takibe al</button>}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
